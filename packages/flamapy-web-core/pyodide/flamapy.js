/* eslint-disable no-unused-vars */
/* eslint-disable no-undef */
class Flamapy {
  // assets: { bridge, pyodide, wheels }, absolute addresses (the last two are folders).
  constructor(assets) {
    this.assets = assets;
    this.pyodide = null;
    this.isValid = false;
    this.pluginsConfig = null;
  }

  // Which flamapy plugins boot: the ones the user installed, plus the preinstalled ones
  // the user hasn't removed. `choices` maps plugin key -> installed (true/false) and only
  // records the user's decisions; plugins without a decision follow `preinstalled`.
  static bootPlugins(config, choices = {}) {
    return config.plugins.filter(
      (plugin) => plugin.available !== false && (choices[plugin.key] ?? plugin.preinstalled === true)
    );
  }

  async loadFlamapy(choices = {}) {
    importScripts(new URL("pyodide.js", this.assets.pyodide).href);
    const [pythonFile, configResponse] = await Promise.all([
      fetch(this.assets.bridge),
      // Always ask the server: with the list of an earlier version, which browsers may keep,
      // the old wheels boot under the new bridge.
      fetch(new URL("plugins.conf.json", this.assets.wheels), { cache: "no-cache" }),
    ]);
    this.pluginsConfig = await configResponse.json();

    const pyodideInstance = await loadPyodide({ indexURL: this.assets.pyodide });
    await pyodideInstance.loadPackage("micropip");

    const plugins = Flamapy.bootPlugins(this.pluginsConfig, choices);
    this.bootedPlugins = plugins.map((plugin) => plugin.key);

    // Packages Pyodide serves itself (e.g. python-sat), then the wheels: core + plugins.
    const pyodidePackages = plugins.flatMap((plugin) => plugin.pyodidePackages ?? []);
    if (pyodidePackages.length > 0) {
      await pyodideInstance.loadPackage(pyodidePackages);
    }
    const allWheels = [
      ...this.pluginsConfig.core.wheels,
      ...plugins.flatMap((plugin) => plugin.wheels),
    ];

    const installStatements = allWheels
      .map((w) => `await micropip.install(${JSON.stringify(this.wheelUrl(w))}, deps=False)`)
      .join("\n");

    await pyodideInstance.runPythonAsync(`
import micropip
${installStatements}
`);

    await pyodideInstance.runPythonAsync(await pythonFile.text());
    pyodideInstance.FS.mkdir("export");

    this.pyodide = pyodideInstance;
  }

  // A served wheel (its file name), or an address: absolute, or a path next to the
  // wheels' folder ("flamapy/<file>", as earlier versions remembered them).
  wheelUrl(wheel) {
    const folder = this.assets.wheels;
    return new URL(wheel, wheel.includes("/") ? new URL("..", folder) : folder).href;
  }

  // The plugins.conf.json the worker booted from, plus which plugins it installed.
  getPluginsConfig() {
    return { ...this.pluginsConfig, bootedPlugins: this.bootedPlugins };
  }

  // Capability catalog (solver backends + analysis/structural operations) derived
  // from the installed flamapy plugins. The IDE builds its solver tabs and
  // operation menus from this instead of a hardcoded table, so a plugin installed
  // at runtime (installPlugin) surfaces without any IDE code change.
  async getPluginCatalog() {
    const json = await this.pyodide.runPythonAsync(`get_plugin_catalog()`);
    return JSON.parse(json);
  }

  // Install one plugin's wheels at runtime and return the refreshed catalog.
  // `wheelRefs` are served wheels (file names) or URLs (see wheelUrl). `deps=False`
  // mirrors loadFlamapy, so the caller must list every dependency wheel;
  // `pyodidePackages` covers native packages served by Pyodide (e.g. python-sat).
  async installPlugin(data) {
    const { wheelRefs = [], pyodidePackages = [] } = data || {};
    await this.pyodide.loadPackage("micropip");
    if (pyodidePackages.length > 0) {
      await this.pyodide.loadPackage(pyodidePackages);
    }
    this.pyodide.globals.set("wheel_refs", JSON.stringify(wheelRefs.map((ref) => this.wheelUrl(ref))));
    await this.pyodide.runPythonAsync(`
import micropip, json
for _ref in json.loads(wheel_refs):
    await micropip.install(_ref, deps=False)
`);
    const catalog = await this.pyodide.runPythonAsync(`refresh_plugins()`);
    return JSON.parse(catalog);
  }

  // Lets the main thread interrupt a running Python operation (SIGINT) via a
  // SharedArrayBuffer; only available when the page is cross-origin isolated.
  setInterruptBuffer(buffer) {
    this.pyodide.setInterruptBuffer(buffer);
  }

  // All Python entry points are called with their inputs passed through
  // pyodide.globals — never interpolated into the Python source — so values
  // can't break out of (or inject into) the executed snippet.

  requireValidModel() {
    if (!this.isValid) {
      throw new Error("The model is not valid. Validate it before running operations.");
    }
  }

  async validateModel(code) {
    this.pyodide.globals.set("code", code);
    const jsonResult = await this.pyodide.runPythonAsync(
      `
with open("uvlfile.uvl", "w") as text_file:
    text_file.write(code)

process_uvl_file('uvlfile.uvl')
      `
    );
    const result = JSON.parse(jsonResult);
    this.isValid = result.valid;
    return result;
  }

  // Model metrics are requested separately from validation: some of them are
  // full analyses (core features, atomic sets) and must not run per keystroke.
  async getModelInformation() {
    this.requireValidModel();
    const jsonResult = await this.pyodide.runPythonAsync(
      `get_model_information_json()`
    );
    return JSON.parse(jsonResult);
  }

  // The same metrics one by one, so that a slow one does not hold the others.
  async getMetricNames() {
    return JSON.parse(await this.pyodide.runPythonAsync(`get_metric_names()`));
  }

  async getMetric(name) {
    this.requireValidModel();
    this.pyodide.globals.set("metric_name", name);
    return JSON.parse(await this.pyodide.runPythonAsync(`get_metric(metric_name)`));
  }

  async executeFacadeOperation(action) {
    this.requireValidModel();
    this.pyodide.globals.set("facade_method", action.method);
    this.pyodide.globals.set("facade_args", JSON.stringify(action.args || {}));
    // withData: {display, data} instead of display text only (for IDE plugins).
    this.pyodide.globals.set("facade_with_data", Boolean(action.withData));
    // asView: an OperationResult (table, configurations, ...) for the output panel.
    this.pyodide.globals.set("facade_as_view", Boolean(action.asView));
    const result = await this.pyodide.runPythonAsync(
      `execute_facade_operation(facade_method, facade_args, facade_with_data, facade_as_view)`
    );
    return { label: action.label, result };
  }

  async executeFacadeOperationWithConfig(data) {
    this.requireValidModel();
    const { action, configs } = data;
    this.pyodide.globals.set("facade_method", action.method);
    this.pyodide.globals.set("facade_args", JSON.stringify(action.args || {}));
    this.pyodide.globals.set("facade_configs", JSON.stringify(configs || {}));
    const result = await this.pyodide.runPythonAsync(
      `execute_facade_operation_with_config(facade_method, facade_configs, facade_args)`
    );
    return { label: action.label, result };
  }

  async downloadFile(action) {
    this.requireValidModel();
    this.pyodide.globals.set("export_format", action.value);
    return await this.pyodide.runPythonAsync(
      `execute_export_transformation(export_format)`
    );
  }

  async importModel(fileExtension, fileContent) {
    this.pyodide.globals.set("file_extension", fileExtension);
    this.pyodide.globals.set("file_content", fileContent);
    return await this.pyodide.runPythonAsync(
      `execute_import_transformation(file_extension, file_content)`
    );
  }

  async getfeatureTree() {
    const jsonResult = await this.pyodide.runPythonAsync(
      `json.dumps(feature_tree(fm.fm_model.root))`
    );
    return JSON.parse(jsonResult);
  }

  async getFeatures() {
    const result = await this.pyodide.runPythonAsync(`json.dumps(get_features())`);
    return JSON.parse(result);
  }

  async getNumericalAttributes() {
    return await this.pyodide.runPythonAsync(`get_numerical_attributes()`);
  }

  async getConfigurationDistribution() {
    return await this.pyodide.runPythonAsync(`get_configuration_distribution()`);
  }

  async getFeatureInclusionProbabilities() {
    return await this.pyodide.runPythonAsync(`get_feature_inclusion_probabilities()`);
  }

  async getFeatureFlowMap(attributeName) {
    this.pyodide.globals.set("ffm_attribute", attributeName);
    return await this.pyodide.runPythonAsync(`get_feature_flow_map(ffm_attribute)`);
  }

  async executeAttributeOptimization(data) {
    this.requireValidModel();
    this.pyodide.globals.set("attr_goals_json", JSON.stringify(data.goals));
    this.pyodide.globals.set("attr_backend", data.backend || "z3");
    const jsonResult = await this.pyodide.runPythonAsync(
      `execute_attribute_optimization(json.loads(attr_goals_json), attr_backend)`
    );
    const goals = data.goals.map((item) => `${item.goal} ${item.attribute}`).join(", ");
    const response = { label: `Optimum Configurations (Goals: ${goals})`, result: JSON.parse(jsonResult) };
    return response;
  }

  async startConfigurator() {
    const result = await this.pyodide.runPythonAsync(`start_configurator()`);
    return JSON.parse(result);
  }

  async answerQuestion(answer) {
    this.pyodide.globals.set("answer", answer);
    const result = await this.pyodide.runPythonAsync(`answer_question(answer)`);
    return JSON.parse(result);
  }

  async undoAnswer() {
    const result = await this.pyodide.runPythonAsync(`undo_answer()`);
    return JSON.parse(result);
  }
}

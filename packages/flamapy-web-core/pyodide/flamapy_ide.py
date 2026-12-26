import json, math, os, re, sys, warnings
from flamapy.interfaces.python import FLAMAFeatureModel
from antlr4 import CommonTokenStream, FileStream
from uvl.UVLCustomLexer import UVLCustomLexer
from uvl.UVLPythonParser import UVLPythonParser
from antlr4.error.ErrorListener import ErrorListener
from flamapy.core.discover import DiscoverMetamodels
from flamapy.core.exceptions import FlamaException, NoCompatibleBackendError
from flamapy.metamodels.fm_metamodel.transformations import GlencoeReader, AFMReader, FeatureIDEReader, JSONReader, XMLReader, UVLReader, GlencoeWriter
from flamapy.metamodels.configurator_metamodel.transformation import FmToConfigurator
from flamapy.metamodels.fm_metamodel.operations import FMLanguageLevel
from flamapy.metamodels.fm_metamodel.models import AttributeType
from flamapy.metamodels.configuration_metamodel.models import Configuration

# Python refuses to write integers of more than 4,300 digits, and large models have more
# configurations than that.
sys.set_int_max_str_digits(0)

try:
    from flamapy.metamodels.z3_metamodel.transformations import FmToZ3
    from flamapy.metamodels.z3_metamodel.operations import Z3AttributeOptimization
    from flamapy.metamodels.z3_metamodel.operations.interfaces import OptimizationGoal
    _z3_available = True
except ImportError:
    _z3_available = False
else:
    import z3
    # Z3 tries two solvers in turn, and in the WebAssembly build (4.13.4) the first one never
    # ends on constraints with integers. The second one alone gives the same answers.
    z3.set_param('combined_solver.ignore_solver1', True)

# SAT MaxSAT optimization is a newer flamapy-sat operation; guard the import so the IDE
# keeps working against flamapy-sat releases that predate it.
try:
    from flamapy.metamodels.pysat_metamodel.transformations import FmToPysat
    from flamapy.metamodels.pysat_metamodel.operations import PySATAttributeOptimization
    from flamapy.core.operations import OptimizationGoal as _CoreOptimizationGoal
    _sat_optimization_available = True
except ImportError:
    _sat_optimization_available = False


fm = None
configurator = None

  
# Custom error listener
class CustomErrorListener(ErrorListener):
    def __init__(self):
        self.errors = []
        self.warnings = []

    def syntaxError(self, recognizer, offendingSymbol, line, column, msg, e):
        if "namespaces" in msg:
            warning_message = (
                f"The UVL has the following warning that prevents reading it: "
                f"Line {line}:{column} - {msg}"
            )
            self.warnings.append(warning_message)
        else:
            error_message = (
                f"The UVL has the following error that prevents reading it: "
                f"Line {line}:{column} - {msg}"
            )
            self.errors.append(error_message)
def _without_api_advice(message):
    """An error message of flamapy without its advice on arguments, which the IDE does not
    offer: "Correct the model, or pass allow_malformed_model=True to ..." """
    return re.sub(r"(?:,? or (?:pass|write with)|;) \w+=\w+[^.]*(?=\.|$)", "", str(message))


def find_duplicates(items):
	seen = set()
	duplicates = set()
	for item in items:
		if item in seen:
			duplicates.add(item)
		else:
			seen.add(item)
	return list(duplicates)


def _syntax_problems(file_path):
    """Every syntax error of a model, with its line, and the warnings. This parser is many
    times slower than flamapy's reader: only for models that the reader refuses."""
    listener = CustomErrorListener()
    lexer = UVLCustomLexer(FileStream(file_path, encoding="utf-8"))
    lexer.removeErrorListeners()
    lexer.addErrorListener(listener)
    parser = UVLPythonParser(CommonTokenStream(lexer))
    parser.removeErrorListeners()
    parser.addErrorListener(listener)
    parser.featureModel()
    return listener


def _read_model(file_path):
    # The reader only warns about the characters it cannot read, and goes on without them.
    # Here they are errors: the model would not be the one that the user sees.
    with warnings.catch_warnings():
        warnings.filterwarnings("error", message=".*skipped characters", category=UserWarning)
        return FLAMAFeatureModel(file_path)


# Function to process UVL file. Model metrics are NOT computed here: validation runs on
# (debounced) keystrokes and some metrics (core features, atomic sets) are full analyses.
# The IDE requests them separately (get_metric).
def process_uvl_file(file_path):
    global fm
    try:
        model = _read_model(file_path)
    except Exception as error:
        try:
            problems = _syntax_problems(file_path)
        except Exception:
            problems = CustomErrorListener()  # the reader's error is all there is
        if problems.errors or problems.warnings:
            return json.dumps({'valid': False, 'errors': problems.errors, 'warnings': problems.warnings})
        return json.dumps({'valid': False, 'errors': [_without_api_advice(error)]})
    fm = model
    duplicated_features = find_duplicates(fm.fm_model.get_features())
    if duplicated_features:
        return json.dumps({'valid': False, 'errors': [
            'The following feature is duplicated: {}'.format(name) for name in duplicated_features]})
    return json.dumps({'valid': True})


_NOT_AVAILABLE = "Not available: no installed solver computes it exactly for this model"


def _metric(operation):
    """The value of a metric, or a note when no solver supports the model: e.g. the atomic
    sets of a model with numbers. The other metrics are still useful."""
    try:
        return operation().value
    except NoCompatibleBackendError:
        return _NOT_AVAILABLE


# The quick ones first: the IDE shows each as soon as it has it.
_METRICS = {
    'Language Level': lambda: get_language_level(fm),
    'Average Branching Factor': lambda: _metric(fm.average_branching_factor),
    'Leaf Number': lambda: _metric(fm.count_leafs),
    'Estimated Number of Configurations': lambda: _metric(fm.estimated_number_of_configurations),
    'Max Depth': lambda: _metric(fm.max_depth),
    'Leaf Features': lambda: _metric(fm.leaf_features),
    'Core Features': lambda: _metric(fm.core_features),
    'Atomic Sets': lambda: _metric(fm.atomic_sets),
}


def get_model_information():
    return {name: metric() for name, metric in _METRICS.items()}


def get_model_information_json():
    return json.dumps(get_model_information())


def get_metric_names():
    return json.dumps(list(_METRICS))


def get_metric(name):
    return json.dumps(_METRICS[name]())


def get_language_level(fm: FLAMAFeatureModel):
    levels = FMLanguageLevel().execute(fm.fm_model).get_result()
    major_level = levels.major.name.capitalize()
    minors_levels = ', '.join([m.name.replace('_', ' ').capitalize() for m in levels.minors])
    minors_suffix = " ({})".format(minors_levels) if minors_levels else ""
    return "{}{}".format(major_level, minors_suffix)


# ---------------------------------------------------------------------------
# Plugin capability catalog + runtime plugin installation
#
# The IDE builds its solver tabs and operations menus from the *installed*
# flamapy plugins instead of a hardcoded table, so a plugin installed at runtime
# (see install_plugin) surfaces its solver and operations with no IDE code change.
# All derivation happens here, against the shipped flamapy wheels — the framework
# itself is untouched.
# ---------------------------------------------------------------------------

# Backend token (what the facade's ``backend=`` kwarg and the UI tabs use) derived
# from a plugin's model extension. Only ``pysat`` differs from its token ("sat");
# the facade encodes the same one-off as ``_BACKEND_ALIAS = {"sat": "pysat"}``.
_EXTENSION_TO_BACKEND = {"pysat": "sat"}

# Extensions that are not selectable analysis backends: the base feature model
# (structural operations run on it directly) and configuration models (their
# operations need a configuration input and are driven from the config panel), and the
# diagnosis model (its explanations have no solver to choose).
_NON_BACKEND_EXTENSIONS = {"fm", "configuration", "configurator", "pysat_diagnosis"}


def _humanize_operation(name: str) -> str:
    """A readable default label for an operation whose method name is snake_case."""
    return name.replace('_', ' ').capitalize()


def _input_kind(inp) -> str:
    """Map a framework Input to the IDE's InputSpec kind (see @flamapy/ide-plugin-api).

    The framework does not tag an input as "a feature name", so features are inferred
    from a name convention; everything else follows the Python type. Unknown types fall
    back to a text field.
    """
    import typing

    origin = typing.get_origin(inp.type) or inp.type
    names_feature = (
        inp.name.endswith("_name") or inp.name.endswith("_names")
        or "feature" in inp.name or inp.name in ("variable", "variables")
    )
    if inp.type is bool:
        return "boolean"
    if inp.type is int:
        return "integer"
    if inp.type is float:
        return "number"
    if origin in (list, tuple, set, frozenset):
        return "features" if names_feature else "string"
    if names_feature:
        return "feature"
    return "string"


def _json_safe(value):
    """Plain JSON data for a facade result: containers recursed, other objects as str."""
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else str(value)
    if isinstance(value, dict):
        return {str(k): _json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [_json_safe(v) for v in value]
    return str(value)


def _input_spec(inp) -> dict:
    """One InputSpec for the IDE's input form, from a framework Input."""
    spec = {
        "name": inp.name,
        "kind": _input_kind(inp),
        "label": _humanize_operation(inp.name),
        "required": bool(inp.required),
    }
    default = _json_safe(inp.default)
    if default is not None and not isinstance(default, (list, dict)):
        spec["default"] = default
    return spec


# Inputs that the generic input form cannot ask for.
_HIDDEN_INPUT_KINDS = frozenset({'configuration', 'file'})


def _catalog_from_discovery(dm: DiscoverMetamodels) -> dict:
    """Build the plugin/operation catalog from a discovery instance.

    Returns ``{plugins: [...], operations: [...]}`` where each operation carries the
    backend tokens that implement it (derived, since the descriptor's ``backends``
    field is not populated in flamapy 2.6). Only analysis operations ('operation'
    kind) are included; producers, transformers and the operations that need a configuration
    are surfaced through their own dedicated UI. Operations that need a file are left out
    too: a server path means nothing in the browser. When those inputs are optional (e.g. the
    partial configuration of ``configurations_number``), only the input is left out.
    """
    plugins: dict[str, dict] = {}   # backend token -> {name, extension}
    operations = []

    def plugin_backend(plugin):
        try:
            extension = plugin.get_extension()
        except Exception:
            return None
        if not extension or extension in _NON_BACKEND_EXTENSIONS:
            return None
        return _EXTENSION_TO_BACKEND.get(extension, extension), extension

    for name, descriptor in dm.available_operations().items():
        if descriptor.kind != 'operation':
            continue
        if any(inp.required and inp.kind in _HIDDEN_INPUT_KINDS for inp in descriptor.inputs):
            continue

        backends = []
        for plugin in dm.get_plugins_with_operation(descriptor.operation):
            resolved = plugin_backend(plugin)
            if resolved is None:
                continue
            token, extension = resolved
            backends.append(token)
            plugins.setdefault(token, {"name": plugin.name, "extension": extension})

        backends = sorted(set(backends))
        operations.append({
            "method": name,
            "operation": descriptor.operation,
            "label": _humanize_operation(name),
            "structural": len(backends) == 0,
            "backends": backends,
            "selectableBackend": bool(descriptor.selectable_backend),
            "inputs": [_input_spec(inp) for inp in descriptor.inputs
                       if inp.kind not in _HIDDEN_INPUT_KINDS],
            "doc": (descriptor.doc or "").strip(),
        })

    catalog_plugins = [
        {"backend": token, "name": info["name"], "extension": info["extension"]}
        for token, info in sorted(plugins.items())
    ]
    return {"plugins": catalog_plugins, "operations": operations}


def get_plugin_catalog():
    """JSON capability catalog of the installed plugins, for the IDE to build its UI."""
    return json.dumps(_catalog_from_discovery(DiscoverMetamodels()))


def refresh_plugins():
    """Re-scan installed plugins and re-init the facade so new operations are callable.

    The actual ``micropip.install`` of a plugin wheel happens on the JS side (see
    flamapy.js), where the async loader lives. This performs the Python-side
    re-initialisation the frozen facade needs afterwards, and returns the refreshed
    catalog so the worker can hand the UI the new surface.
    """
    import importlib
    from flamapy.interfaces.python import flamapy_feature_model as _ffm

    importlib.invalidate_caches()
    # Rebuild the module-level discovery the facade + producers share, then re-run the
    # installer so the new operations are added as methods on the FLAMAFeatureModel
    # class. Methods live on the class, so the existing ``fm`` instance sees them and
    # its loaded model is preserved.
    _ffm._DISCOVERY = DiscoverMetamodels()
    _ffm._install_operations(_ffm.FLAMAFeatureModel)
    # The loaded instance carries its own discovery (built at construction, before the
    # new plugin existed); re-scan it too so new backends/transformations resolve, and
    # drop its cached fm->backend models so they rebuild against the new plugin set.
    if fm is not None:
        fm.discover_metamodel.reload()
        fm._backend_models = {}
    return get_plugin_catalog()


def _facade_display_item(item):
    """Render a single result item as a readable one-line string."""
    if isinstance(item, dict):
        return ", ".join("{}: {}".format(k, v) for k, v in item.items())
    if isinstance(item, (list, tuple, set)):
        return ", ".join(str(i) for i in item)
    return str(item)


_NOT_COMPUTED = (
    "The operation could not be computed. The required plugin may be "
    "unavailable or the operation may not be supported for this model."
)


def _serialize_facade_result(result):
    """JSON-serialize any facade result for display in the IDE output panel.

    The facade returns ``None`` when an operation cannot be computed (missing
    plugin or unsupported model); that is surfaced as a readable message.
    """
    if result is None:
        return json.dumps(_NOT_COMPUTED)
    if isinstance(result, bool) or isinstance(result, (int, float, str)):
        return json.dumps(result)
    if isinstance(result, dict):
        return json.dumps(
            ["{}: {}".format(k, _facade_display_item(v)) for k, v in result.items()]
        )
    if isinstance(result, (list, tuple, set)):
        return json.dumps([_facade_display_item(i) for i in result])
    return json.dumps(str(result))


def _cell(value):
    """One table cell: scalars as they are, collections joined, other objects as text."""
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else str(value)
    if isinstance(value, dict):
        return ", ".join("{}: {}".format(k, _cell(v)) for k, v in value.items())
    if isinstance(value, (list, tuple, set, frozenset)):
        return ", ".join(str(_cell(v)) for v in value)
    return str(value)


def _is_selection(value) -> bool:
    """A configuration given as a plain {feature: selected} dict (e.g. sampling's results)."""
    return isinstance(value, dict) and bool(value) and all(isinstance(v, bool) for v in value.values())


def _configuration_view(configuration) -> dict:
    """A configuration as selected / deselected feature names (typed ones as `name = value`),
    in the model's feature order."""
    elements = configuration.elements if isinstance(configuration, Configuration) else configuration
    order = {}
    if fm is not None:
        order = {feature.name: i for i, feature in enumerate(fm.fm_model.get_features())}
    selected, deselected = [], []
    for element, value in sorted(elements.items(), key=lambda item: order.get(str(item[0]), len(order))):
        if value is False:
            deselected.append(str(element))
        elif value is True or value is None:
            selected.append(str(element))
        else:
            selected.append("{} = {}".format(element, value))
    view = {"selected": selected}
    if deselected:
        view["deselected"] = deselected
    return view


def _records_table(records, names=None) -> dict:
    """A table of dict records, a column per key (first-seen order); `names` adds a Name column."""
    keys = list(dict.fromkeys(key for record in records for key in record))
    columns = [_humanize_operation(str(k)) for k in keys]
    rows = [[_cell(record.get(key)) for key in keys] for record in records]
    if names is not None:
        columns = ["Name", *columns]
        rows = [[str(name), *row] for name, row in zip(names, rows)]
    return {"kind": "table", "columns": columns, "rows": rows}


def _result_view(name: str, result) -> dict:
    """A facade result as an OperationResult (see @flamapy/ide-plugin-api), so the IDE
    shows flamapy's operations with the same views as plugin operations: configurations,
    tables, or text."""
    if result is None:
        return {"kind": "text", "value": _NOT_COMPUTED}
    if isinstance(result, Configuration):
        return {"kind": "configuration", **_configuration_view(result)}
    if isinstance(result, dict):
        if result and all(isinstance(v, dict) for v in result.values()):
            return _records_table(list(result.values()), names=list(result))
        return {
            "kind": "table",
            "columns": ["Name", _humanize_operation(name)],
            "rows": [[str(k), _cell(v)] for k, v in result.items()],
        }
    if isinstance(result, (list, set, frozenset)):
        items = list(result)
        if items and all(isinstance(i, Configuration) or _is_selection(i) for i in items):
            return {"kind": "configurations",
                    "configurations": [_configuration_view(i) for i in items]}
        if items and all(isinstance(i, dict) for i in items):
            return _records_table(items)
        return {"kind": "table", "columns": [_humanize_operation(name)],
                "rows": [[_cell(i)] for i in items]}
    return {"kind": "text", "value": str(_cell(result))}


def _solver_token(extension):
    """The solver that a result comes from, as the IDE names it (None for structural operations)."""
    if extension in (None, 'fm'):
        return None
    if extension == 'pysat_diagnosis':
        return 'sat'
    return _EXTENSION_TO_BACKEND.get(extension, extension)


def _provenance(envelope) -> dict:
    """Where a result comes from (a ResultProvenance, see @flamapy/ide-plugin-api): the solver
    and, when the result is not exact, why."""
    provenance = {"exact": envelope.exact}
    solver = _solver_token(envelope.backend)
    if solver:
        provenance["solver"] = solver
    if envelope.caveats:
        provenance["caveats"] = list(envelope.caveats)
    return provenance


def _refusal(name: str, backend, error) -> str:
    """Why no result is given for this model, with the solver to choose instead, if any."""
    level = get_language_level(fm)
    try:
        other = _solver_token(fm.plan(name).target_extension)
    except FlamaException:
        other = None
    if backend not in (None, 'auto') and other:
        return ("{} would ignore some constraints of this model, whose language level is {}. "
                "Choose the {} solver instead.").format(backend.upper(), level, other.upper())
    # The planner does not choose a solver for models over its size limit for the operation,
    # but the user can.
    too_large = re.findall(r"(\w+): model has (\d+) features, declared limit is (\d+)", str(error))
    if too_large:
        extension, n_features, limit = max(too_large, key=lambda found: int(found[2]))
        solver = _solver_token(extension).upper()
        return ("This model has {} features, and {} is chosen automatically for this operation "
                "only up to {}. To try anyway, choose the {} solver: it may take very long or run "
                "out of memory.").format(n_features, solver, limit, solver)
    return ("No installed solver can run this operation exactly on this model, whose language "
            "level is {}.").format(level)


def _call_facade(name: str, method, args: dict):
    try:
        return method(**args)
    except NoCompatibleBackendError as error:
        raise NoCompatibleBackendError(_refusal(name, args.get('backend'), error)) from None


def execute_facade_operation(
    name: str, args_json: str = "{}", with_data: bool = False, as_view: bool = False
):
    """Run any FLAMAFeatureModel facade method by name and JSON-serialize its result.

    ``args_json`` is a JSON object whose keys are forwarded as keyword arguments
    (e.g. {"backend": "sat"}). The facade hides backend selection and result
    post-processing, so this single dispatcher replaces the per-backend routing.

    With ``with_data`` the result is ``{"display": <as without>, "data": <the raw
    result as plain JSON>}``, so IDE plugins get structured results, not display text.
    With ``as_view`` it is an OperationResult for the IDE's output panel, with its provenance.
    """
    args = json.loads(args_json) if args_json else {}
    method = getattr(fm, name, None)
    if not callable(method):
        message = "Unknown operation '{}'.".format(name)
        return json.dumps({"kind": "text", "value": message} if as_view else message)
    envelope = _call_facade(name, method, args)
    result = envelope.value
    if as_view:
        return json.dumps({**_result_view(name, result), "provenance": _provenance(envelope)})
    display = _serialize_facade_result(result)
    if not with_data:
        return display
    return json.dumps({"display": json.loads(display), "data": _json_safe(result)})


def execute_facade_operation_with_config(
    name: str, configs_json: str = "{}", args_json: str = "{}"
):
    """Run a facade method that needs one or more configuration inputs.

    ``configs_json`` maps each configuration keyword argument (e.g. "configuration_path",
    "test_case_path") to a {feature: value} mapping, passed straight to the facade — which
    accepts a mapping, a Configuration, or a path. ``args_json`` carries the remaining
    scalar kwargs (e.g. backend, full_configuration, max_diagnoses).
    """
    args = json.loads(args_json) if args_json else {}
    configs = json.loads(configs_json) if configs_json else {}
    method = getattr(fm, name, None)
    if not callable(method):
        return json.dumps("Unknown operation '{}'.".format(name))
    args.update(configs)
    return _serialize_facade_result(_call_facade(name, method, args).value)


def execute_export_transformation(transformation: str):
    dm = DiscoverMetamodels()
    feature_model = fm.fm_model
    try:
        if transformation == 'gfm.json':
            result = GlencoeWriter('exported_model.{}'.format(transformation), fm.fm_model).transform()
        else:
            result = dm.use_transformation_m2t(feature_model,'exported_model.{}'.format(transformation))
    except FlamaException as error:
        raise type(error)(_without_api_advice(error)) from None
    os.remove('exported_model.{}'.format(transformation))
    return result

_IMPORT_READERS = {
    'gfm.json': GlencoeReader,
    'afm': AFMReader,
    'fide': FeatureIDEReader,
    'json': JSONReader,
    'xml': XMLReader,
    'uvl': UVLReader,
}


def execute_import_transformation(file_extension: str, file_content: str):
    reader = _IMPORT_READERS.get(file_extension)
    if reader is None:
        raise Exception("not_supported")
    path = "import.{}".format(file_extension)
    with open(path, "w") as text_file:
        text_file.write(file_content)
    try:
        feature_model = reader(path).transform()
    except FlamaException:
        raise  # says what is wrong
    except (ValueError, SyntaxError) as error:  # of the JSON and XML parsers
        raise FlamaException("The file is not well formed: {}.".format(error)) from error
    except KeyError as error:
        raise FlamaException("The file has no {}, which this format needs.".format(error)) from error
    except Exception as error:
        raise FlamaException("The content of the file is not a feature model in the "
                             ".{} format.".format(file_extension)) from error
    finally:
        os.remove(path)
    result = DiscoverMetamodels().use_transformation_m2t(feature_model, 'import.uvl')
    os.remove("import.uvl")
    return result

def _attribute_text(value):
    if isinstance(value, bool):
        return str(value).lower()
    if isinstance(value, list):
        return '[' + ', '.join(_attribute_text(item) for item in value) + ']'
    return '' if value is None else str(value)

def _tree_attributes(node):
    """The attributes as names and values. The reader gives `n {a 1}` as `n` and `n.a`:
    only `n.a` says something."""
    attributes = node.get_attributes()
    return [{'name': attribute.name, 'value': _attribute_text(attribute.default_value)}
            for attribute in attributes
            if attribute.default_value is not None
            or not any(other.name.startswith(attribute.name + '.') for other in attributes)]

def feature_tree(node):
    res = dict()
    res['name'] = node.name
    res['attributes'] = dict()
    res['attributes']['isMandatory'] = node.is_mandatory()
    res['attributes']['isOptional'] = node.is_optional()
    res['attributes']['isAbstract'] = node.is_abstract
    res['attributes']['isMultifeature'] = node.is_multifeature()
    res['attributes']['featureCardinality'] = dict()
    res['attributes']['featureCardinality']['min'] = node.feature_cardinality.min
    res['attributes']['featureCardinality']['max'] = node.feature_cardinality.max
    res['attributes']['isNumerical'] = node.is_numerical()
    res['attributes']['isString'] = node.is_string()
    res['attributes']['featureType'] = node.feature_type.value
    res['attributes']['attributes'] = _tree_attributes(node)
    # How the children are grouped: they come in the same order, `size` in each relation.
    res['attributes']['relations'] = [{'min': relation.card_min, 'max': relation.card_max,
                                       'size': len(relation.children)}
                                      for relation in node.get_relations()]

    if node.get_children():
        res['attributes']['isAlternativeGroup'] = node.is_alternative_group()
        res['attributes']['isOrGroup'] = node.is_or_group()
        res['attributes']['isCardinalityGroup'] = node.is_cardinality_group()
        if node.is_cardinality_group():
            res['attributes']['cardinalityGroup'] = dict()
            cardinalityGroup = [relation for relation in node.get_relations() if relation.is_cardinal()]
            res['attributes']['cardinalityGroup']['min'] = cardinalityGroup[0].card_min if cardinalityGroup else None
            res['attributes']['cardinalityGroup']['max'] = cardinalityGroup[0].card_max if cardinalityGroup else None
        res['children'] = [feature_tree(child) for child in node.get_children()]
    return res

def get_features():
    if fm:
        features = [feature.name for feature in fm.fm_model.get_features()]
        return features

def get_numerical_attributes():
    if fm:
        attributes = {attr.name for attr in fm.fm_model.get_attributes() if attr.attribute_type in [AttributeType.INTEGER, AttributeType.REAL]}
        return list(attributes)

# JavaScript numbers are exact up to here, and larger integers become BigInts, which the
# charts cannot draw.
_MAX_SAFE_INTEGER = 2 ** 53 - 1


def get_configuration_distribution():
    from flamapy.metamodels.bdd_metamodel.operations.bdd_product_distribution import descriptive_statistics

    envelope = fm.product_distribution()
    configdist = envelope.value
    unit = 'configurations'
    counts = configdist
    if max(configdist) > _MAX_SAFE_INTEGER:
        total = sum(configdist)
        unit, counts = 'percent', [count * 100 / total for count in configdist]
    dist_stats = {e: round(v, 2) for e, v in descriptive_statistics(configdist).items()}
    return {'x': list(range(len(configdist))), 'y': counts, 'unit': unit,
            'descriptive_statistics': dist_stats,
            'provenance': _provenance(envelope)}

def get_feature_inclusion_probabilities():
    envelope = fm.feature_inclusion_probability()
    prob = envelope.value
    n_features = len(prob)
    x_axis = [x / 100.0 for x in range(0, 101, 1)]
    y_axis = [round(sum(math.isclose(x, round(p, 2), abs_tol=1e-4) for p in prob.values()) / n_features, 2) * 100 for x in x_axis]
    colors = ['rgb(231, 74, 59)'] + ['rgb(126, 157, 188)'] * (len(x_axis) - 2) + ['rgb(28, 200, 138)']
    colors[50] = 'rgb(246, 194, 62)'
    return {'x': x_axis, 'y': y_axis, 'colors': colors, 'provenance': _provenance(envelope)}

def get_feature_flow_map(attribute_name: str):
    def get_feature_value(feature):
        attrs = feature.get_attributes()
        if not attrs:
            return None
        for attr in attrs:
            if attr.name == attribute_name:
                return attr.default_value
        return None

    def build_node(feature):
        node = {
            "name": feature.name,
            "value": get_feature_value(feature)
        }
        children = feature.get_children()
        if children:
            node["children"] = [build_node(child) for child in children]
        return node
    return build_node(fm.fm_model.root)

def execute_attribute_optimization(attributes_goals, backend='z3'):
    if backend == 'sat':
        return _execute_attribute_optimization_sat(attributes_goals)

    if not _z3_available:
        return json.dumps({'results_str': ["Z3 plugin is not installed."], 'objectives': [], 'solutions': []})

    feature_model = fm.fm_model
    z3_model = FmToZ3(feature_model).transform()

    attribute_optimization_op = Z3AttributeOptimization()
    attributes = dict()
    for attr_goal_dict in attributes_goals:
        attr_name = attr_goal_dict['attribute']
        goal_str = attr_goal_dict['goal']
        attributes[attr_name] = OptimizationGoal.MINIMIZE if goal_str == 'Minimize' else OptimizationGoal.MAXIMIZE
    attribute_optimization_op.set_attributes(attributes)

    configurations_with_values = attribute_optimization_op.execute(z3_model).get_result()
    results_str = []
    results = {'objectives': list(attributes.keys()), 
               'solutions': []}
    for i, config_value in enumerate(configurations_with_values, 1):
        config, values = config_value
        config_str = ', '.join(f'{f}={v}' if not isinstance(v, bool) else f'{f}' for f,v in config.elements.items() if config.is_selected(f))
        values_str = ', '.join(f'{k}={v}' for k,v in values.items())
        results_str.append(f'Config. {i}: {config_str} | {values_str}')
        attr_values = [values[attr] for attr in attributes.keys()]
        results['solutions'].append({'name': f'Config. {i}', 'configuration': config_str, 'values': attr_values})
    results['results_str'] = results_str
    return json.dumps(results)

def _execute_attribute_optimization_sat(attributes_goals):
    if not _sat_optimization_available:
        return json.dumps({'objectives': [], 'solutions': [],
                           'results_str': ["SAT attribute optimization is not available in this build."]})
    if len(attributes_goals) != 1:
        return json.dumps({'objectives': [], 'solutions': [],
                           'results_str': ["The SAT backend optimizes a single attribute. Select exactly "
                                           "one, or use z3 for multi-objective optimization."]})

    attr_name = attributes_goals[0]['attribute']
    goal_str = attributes_goals[0]['goal']
    goal = _CoreOptimizationGoal.MINIMIZE if goal_str == 'Minimize' else _CoreOptimizationGoal.MAXIMIZE

    sat_model = FmToPysat(fm.fm_model).transform()
    op = PySATAttributeOptimization()
    op.set_attributes({attr_name: goal})
    configurations = op.execute(sat_model).get_result()
    optimum = op.get_optimum().get(attr_name)

    results_str = []
    results = {'objectives': [attr_name], 'solutions': []}
    for i, config in enumerate(configurations, 1):
        config_str = ', '.join(f'{f}' for f in config.elements if config.is_selected(f))
        results_str.append(f'Config. {i}: {config_str} | {attr_name}={optimum}')
        results['solutions'].append({'name': f'Config. {i}', 'configuration': config_str,
                                     'values': [optimum]})
    results['results_str'] = results_str
    return json.dumps(results)

def start_configurator():
    global configurator
    configurator = FmToConfigurator(fm.fm_model).transform()
    configurator.start()
    
    result = configurator.get_current_status()
    return json.dumps(result)

def answer_question(answer):
    valid = configurator.answer_question(answer)

    result = dict()
    result['valid'] = valid
    if valid:
        if configurator.next_question():
            result['nextQuestion'] = configurator.get_current_status()
        else:
            result['configuration'] = configurator._get_configuration()
    else:
        result['contradiction'] = {'msg': 'The selected choice is incompatible with the model definition. Please choose another option.'}
    
    result['history'] = configurator._get_configuration()
    return json.dumps(result)

def undo_answer():
    configurator.previous_question()

    result = configurator.get_current_status()
    result['history'] = configurator._get_configuration()

    return json.dumps(result)

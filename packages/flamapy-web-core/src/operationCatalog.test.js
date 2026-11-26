import { describe, it, expect } from "vitest";
import {
  runsRemotely,
  solverLabel,
  solverOptionsFromCatalog,
  installedBackends,
  structuralOperationsFromCatalog,
  analysisOperationsForSolver,
} from "./operationCatalog";

// A catalog shaped like get_plugin_catalog() in public/flamapy/flamapy_ide.py.
// Defaults sat/bdd/z3 plus a runtime-installed extra backend "sdd".
const catalog = {
  plugins: [
    { backend: "sat", name: "pysat_metamodel", extension: "pysat" },
    { backend: "bdd", name: "bdd_metamodel", extension: "bdd" },
    { backend: "z3", name: "z3_metamodel", extension: "z3" },
    { backend: "sdd", name: "sdd_metamodel", extension: "sdd" },
  ],
  operations: [
    { method: "metrics", operation: "Metrics", structural: true, backends: [], inputs: [] },
    { method: "atomic_sets", operation: "AtomicSets", structural: true, backends: [], inputs: [] },
    { method: "satisfiable", operation: "Satisfiable", structural: false, backends: ["sat", "bdd", "z3", "sdd"], inputs: [] },
    { method: "backbone", operation: "Backbone", structural: false, backends: ["sat"], inputs: [] },
    { method: "unique_features", operation: "UniqueFeatures", structural: false, backends: ["bdd"], inputs: [] },
    { method: "sampling", operation: "Sampling", structural: false, backends: ["sat", "bdd"],
      inputs: [{ name: "size", kind: "integer", required: true }] },
    // A framework operation that is NOT in the curated UI and is only on default
    // backends: must stay hidden (kept off the menu, as in the pre-catalog IDE).
    { method: "product_distribution", operation: "BDDProductDistribution", structural: false, backends: ["bdd"], inputs: [] },
    // A novel operation contributed only by the installed extra backend: must show.
    { method: "sdd_special", operation: "SddSpecial", structural: false, backends: ["sdd"], inputs: [] },
  ],
};

describe("solverOptionsFromCatalog", () => {
  it("makes one uppercase tab per installed backend", () => {
    expect(solverOptionsFromCatalog(catalog)).toEqual([
      { value: "sat", label: "SAT" },
      { value: "bdd", label: "BDD" },
      { value: "z3", label: "Z3" },
      { value: "sdd", label: "SDD" },
    ]);
  });

  it("is empty for a missing catalog", () => {
    expect(solverOptionsFromCatalog(null)).toEqual([]);
  });
});

describe("installedBackends", () => {
  it("lists the backend tokens", () => {
    expect(installedBackends(catalog)).toEqual(["sat", "bdd", "z3", "sdd"]);
  });
});

describe("structuralOperationsFromCatalog", () => {
  it("returns curated structural ops in menu order", () => {
    const ops = structuralOperationsFromCatalog(catalog);
    expect(ops.map((o) => o.method)).toEqual(["metrics", "atomic_sets"]);
    expect(ops.every((o) => !o.backendAware)).toBe(true);
  });
});

describe("analysisOperationsForSolver", () => {
  it("derives backendAware from the backend count", () => {
    const sat = analysisOperationsForSolver(catalog, "sat");
    expect(sat.find((o) => o.method === "satisfiable").backendAware).toBe(true);
    expect(sat.find((o) => o.method === "backbone").backendAware).toBe(false);
  });

  it("filters operations to the selected backend", () => {
    const bdd = analysisOperationsForSolver(catalog, "bdd").map((o) => o.method);
    expect(bdd).toContain("unique_features");
    expect(bdd).not.toContain("backbone");
  });

  it("hides framework operations that are not curated and only on default backends", () => {
    const bdd = analysisOperationsForSolver(catalog, "bdd").map((o) => o.method);
    expect(bdd).not.toContain("product_distribution");
  });

  it("surfaces a novel operation from a runtime-installed extra backend", () => {
    const sdd = analysisOperationsForSolver(catalog, "sdd").map((o) => o.method);
    expect(sdd).toContain("sdd_special"); // not curated, but from a non-default backend
    expect(sdd).toContain("satisfiable"); // curated op the extra also implements
  });

  it("carries the curated inputs onto the action", () => {
    const sampling = analysisOperationsForSolver(catalog, "sat").find((o) => o.method === "sampling");
    expect(sampling.inputs).toEqual([
      { name: "size", kind: "integer", label: "Sample size", min: 1, default: 1, required: true },
    ]);
  });

  it("derives every input of a plugin operation, with its doc as the tooltip", () => {
    const withPlugin = {
      ...catalog,
      plugins: [...catalog.plugins, { backend: "fmcooler", name: "fmcooler_metamodel", extension: "fmcooler" }],
      operations: [
        ...catalog.operations,
        {
          method: "fmcooler_optimization",
          operation: "FMCoolerOptimization",
          structural: false,
          backends: ["fmcooler"],
          doc: "Optimise a configuration with simulated annealing.",
          inputs: [
            { name: "criteria", kind: "string", label: "Criteria", required: true },
            { name: "reads", kind: "integer", label: "Reads", required: false, default: 100 },
            { name: "legacy", kind: "scalar", required: false },
          ],
        },
      ],
    };
    const [op] = analysisOperationsForSolver(withPlugin, "fmcooler");
    expect(op.title).toBe("Optimise a configuration with simulated annealing.");
    expect(op.inputs).toEqual([
      { name: "criteria", kind: "string", label: "Criteria", required: true },
      { name: "reads", kind: "integer", label: "Reads", required: false, default: 100 },
      { name: "legacy", kind: "string", label: "Legacy", required: false },
    ]);
  });

  it("leaves attribute optimization to the plugin that contributes it", () => {
    for (const solver of ["sat", "z3", "bdd"]) {
      expect(analysisOperationsForSolver(catalog, solver).some((o) => o.label === "Attribute optimization")).toBe(false);
    }
  });

  it("returns nothing when no solver is selected", () => {
    expect(analysisOperationsForSolver(catalog, null)).toEqual([]);
  });
});

// A plugin with many operations sorts them into categories (the group the bridge reports).
describe("a backend with categorised operations (stronggraph)", () => {
  const sg = {
    plugins: [
      { backend: "sat", name: "pysat_metamodel", extension: "pysat" },
      { backend: "stronggraph", name: "stronggraph_metamodel", extension: "stronggraph" },
    ],
    operations: [
      { method: "core_features", operation: "CoreFeatures", structural: false, backends: ["sat", "stronggraph"], inputs: [] },
      { method: "sg_depth", label: "Depth", operation: "StrongGraphDepth", structural: false, backends: ["stronggraph"], group: "Hierarchy", inputs: [] },
      { method: "sg_levels", label: "Levels", operation: "StrongGraphLevels", structural: false, backends: ["stronggraph"], group: "Hierarchy", inputs: [] },
      { method: "sg_conflicts_of", label: "Conflicts of", operation: "StrongGraphConflictsOf", structural: false, backends: ["stronggraph"], group: "Conflicts",
        inputs: [{ name: "feature", kind: "feature", required: true }] },
      { method: "sg_feature_table", label: "Feature table", operation: "StrongGraphFeatureTable", structural: false, backends: ["stronggraph"], group: "Features", inputs: [] },
      { method: "sg_degree_distribution", label: "Degree distribution", operation: "StrongGraphDegreeDistribution", structural: false, backends: ["stronggraph"], group: "Patterns",
        inputs: [{ name: "graph", kind: "enum", default: "requires", options: [{ value: "requires", label: "Requires" }] }] },
    ],
  };

  it("labels the tab SG, not STRONGGRAPH, and keeps the other labels", () => {
    expect(solverLabel("stronggraph")).toBe("SG");
    expect(solverLabel("sat")).toBe("SAT");
    expect(solverOptionsFromCatalog(sg).map((o) => o.label)).toEqual(["SAT", "SG"]);
    expect(solverOptionsFromCatalog(sg)[1].title).toMatch(/StrongGraph/);
  });

  it("lists the operations in category sections, built-ins first inside Features", () => {
    const menu = analysisOperationsForSolver(sg, "stronggraph");
    const outline = menu.map((o) => (o.type === "section" ? `# ${o.label}` : o.method));
    expect(outline).toEqual([
      "# Features", "core_features", "sg_feature_table",
      "# Hierarchy", "sg_depth", "sg_levels",
      "# Conflicts", "sg_conflicts_of",
      "# Patterns", "sg_degree_distribution",
    ]);
  });

  it("carries the form fields of an operation, enum ones included", () => {
    const menu = analysisOperationsForSolver(sg, "stronggraph");
    expect(menu.find((o) => o.method === "sg_conflicts_of").inputs[0]).toMatchObject({ kind: "feature", required: true });
    expect(menu.find((o) => o.method === "sg_degree_distribution").inputs[0].kind).toBe("enum");
  });

  it("leaves the menus of the built-in solvers flat, as before", () => {
    const menu = analysisOperationsForSolver(sg, "sat");
    expect(menu.some((o) => o.type === "section")).toBe(false);
  });
});

describe("runsRemotely", () => {
  it("offloads what the core solvers do, and structural operations", () => {
    expect(runsRemotely({ backends: ["sat", "bdd"] })).toBe(true);
    expect(runsRemotely({ backends: ["bdd", "stronggraph"] })).toBe(true);
    expect(runsRemotely({ backends: [] })).toBe(true);
    expect(runsRemotely({})).toBe(true);
  });

  it("keeps in the browser what only a plugin does, or is run with a plugin as its backend", () => {
    expect(runsRemotely({ backends: ["stronggraph"] })).toBe(false);
    expect(runsRemotely({ backends: ["sat", "stronggraph"] }, { backend: "stronggraph" })).toBe(false);
    expect(runsRemotely({ backends: ["sat", "stronggraph"] }, { backend: "sat" })).toBe(true);
  });
});

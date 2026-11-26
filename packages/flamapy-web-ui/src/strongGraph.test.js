import { describe, it, expect } from "vitest";
import {
  DENSE_LINKS, adjacent, buildGraph, defaultMode, featuresWithStatus, graphCounts, matching, neighborhood,
  variableFeatures,
} from "./strongGraph";

// What get_strong_graph() returns for a small phone model.
const data = {
  name: "Phone",
  engine: "pysat",
  features: [
    { name: "LCD", status: "variable", abstract: false, atomicSet: null },
    { name: "OLED", status: "variable", abstract: false, atomicSet: 0 },
    { name: "GPS", status: "variable", abstract: false, atomicSet: null },
    { name: "Fast", status: "variable", abstract: false, atomicSet: 0 },
    { name: "Camera", status: "variable", abstract: true, atomicSet: null },
    { name: "Phone", status: "core", abstract: false, atomicSet: null },
    { name: "Ghost", status: "dead", abstract: false, atomicSet: null },
  ],
  complete: {
    requires: [["GPS", "OLED"], ["GPS", "Camera"], ["OLED", "Fast"], ["Fast", "OLED"], ["Fast", "Camera"],
      ["OLED", "Camera"]],
    excludes: [["LCD", "OLED"], ["LCD", "GPS"], ["LCD", "Fast"]],
    atleastone: [["LCD", "OLED"]],
  },
  reduced: {
    requires: [["GPS", "OLED"], ["OLED", "Camera"]],
    excludes: [["LCD", "OLED"]],
    atleastone: [["LCD", "OLED"]],
  },
  atomicSets: [["OLED", "Fast"]],
};

describe("buildGraph", () => {
  it("draws only the variable features as nodes", () => {
    const { nodes } = buildGraph(data, { mode: "complete" });
    expect(nodes.map((n) => n.id)).toEqual(["LCD", "OLED", "GPS", "Fast", "Camera"]);
    expect(nodes.find((n) => n.id === "Camera").abstract).toBe(true);
    expect(nodes.find((n) => n.id === "OLED").atomicSet).toBe(0);
  });

  it("merges two arrows between the same features into one line with two heads", () => {
    const { links } = buildGraph(data, { mode: "complete", shown: { excludes: false, atleastone: false } });
    const requires = links.filter((l) => l.type === "requires");
    expect(requires).toHaveLength(5); // 6 arrows, OLED <-> Fast is one line
    expect(requires.filter((l) => l.bidirectional).map((l) => [l.source, l.target])).toEqual([["OLED", "Fast"]]);
  });

  it("keeps a feature pair once in the undirected graphs, whatever the order", () => {
    const flipped = { ...data, complete: { ...data.complete, excludes: [["LCD", "OLED"], ["OLED", "LCD"]] } };
    const { links } = buildGraph(flipped, { mode: "complete", shown: { requires: false, atleastone: false } });
    expect(links).toHaveLength(1);
  });

  it("shows only the graphs that are on", () => {
    const only = (shown) => buildGraph(data, { mode: "complete", shown }).links.map((l) => l.type);
    expect(new Set(only({ requires: false, atleastone: false }))).toEqual(new Set(["excludes"]));
    expect(new Set(only({ requires: false, excludes: false }))).toEqual(new Set(["atleastone"]));
  });

  it("uses the skeleton and primitive links in the reduced form, tying atomic sets with dotted links", () => {
    const { links } = buildGraph(data, { mode: "reduced" });
    expect(links.filter((l) => l.type === "requires")).toHaveLength(2);
    const atomic = links.filter((l) => l.type === "atomic");
    expect(atomic).toHaveLength(1);
    // OLED is in the skeleton, so it is the one the other member of its set hangs from
    expect([atomic[0].source, atomic[0].target]).toEqual(["OLED", "Fast"]);
  });

  it("does not add atomic links to the complete form (the members already require each other)", () => {
    expect(buildGraph(data, { mode: "complete" }).links.some((l) => l.type === "atomic")).toBe(false);
  });

  it("copes with a model that has no at-least-one graph", () => {
    const without = { ...data, complete: { ...data.complete, atleastone: null }, reduced: { ...data.reduced, atleastone: null } };
    expect(buildGraph(without, { mode: "complete" }).links.some((l) => l.type === "atleastone")).toBe(false);
  });

  it("ignores links to features that are not nodes", () => {
    const odd = { ...data, reduced: { ...data.reduced, requires: [["GPS", "Phone"], ["GPS", "OLED"]] } };
    expect(buildGraph(odd, { mode: "reduced", shown: { excludes: false, atleastone: false } })
      .links.filter((l) => l.type === "requires")).toHaveLength(1);
  });
});

describe("model facts", () => {
  it("splits the features by status", () => {
    expect(variableFeatures(data)).toHaveLength(5);
    expect(featuresWithStatus(data, "core")).toEqual(["Phone"]);
    expect(featuresWithStatus(data, "dead")).toEqual(["Ghost"]);
  });

  it("counts the links of each graph in both forms", () => {
    const c = graphCounts(data);
    expect(c).toMatchObject({ variable: 5, core: 1, dead: 1, atomicSets: 1 });
    expect(c.complete).toEqual({ requires: 6, excludes: 3, atleastone: 1 });
    expect(c.reduced).toEqual({ requires: 2, excludes: 1, atleastone: 1 });
  });

  it("opens dense models on the reduced form", () => {
    expect(defaultMode(data)).toBe("complete");
    const many = Array.from({ length: DENSE_LINKS + 1 }, (_, i) => [`a${i}`, `b${i}`]);
    expect(defaultMode({ complete: { requires: many, excludes: [], atleastone: null } })).toBe("reduced");
  });
});

describe("neighborhood", () => {
  it("reads what a feature has around it from the complete graphs", () => {
    expect(neighborhood(data, "OLED")).toEqual({
      status: "variable", abstract: false,
      requires: ["Fast", "Camera"], requiredBy: ["GPS", "Fast"], excludes: ["LCD"], atleastone: ["LCD"],
      atomicSet: ["Fast"],
    });
  });

  it("knows core features and unknown ones", () => {
    expect(neighborhood(data, "Phone")).toMatchObject({ status: "core", requires: [], excludes: [] });
    expect(neighborhood(data, "nothing").status).toBeNull();
  });

  it("has no at-least-one list when the graph was not computed", () => {
    const without = { ...data, complete: { ...data.complete, atleastone: null } };
    expect(neighborhood(without, "OLED").atleastone).toBeNull();
  });
});

describe("adjacent and matching", () => {
  it("finds the features linked to one, with string or resolved (object) ends", () => {
    const links = [{ source: "a", target: "b" }, { source: { id: "c" }, target: { id: "a" } }, { source: "x", target: "y" }];
    expect([...adjacent(links, "a")].sort()).toEqual(["a", "b", "c"]);
  });

  it("matches names ignoring case, and matches everything for an empty search", () => {
    const nodes = [{ id: "OLED" }, { id: "Oleander" }, { id: "GPS" }];
    expect([...matching(nodes, "ole")].sort()).toEqual(["OLED", "Oleander"]);
    expect(matching(nodes, "  ")).toBeNull();
  });
});

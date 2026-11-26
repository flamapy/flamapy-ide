// The data side of the "Strong graphs" view: from what the engine returns
// (public/flamapy/flamapy_ide.py get_strong_graph) to the nodes and links the view draws.
// No DOM and no d3 here, so it is tested on its own.
//
// What the engine returns:
//   features:   [{ name, status: "variable" | "core" | "dead", abstract, atomicSet }]
//   complete:   { requires, excludes, atleastone }   pairs [a, b]; atleastone is null when not computed
//   reduced:    the same graphs in their readable form: the skeleton of "requires" and the
//               primitive conflicts / at-least-one lines
//   atomicSets: [[feature, ...], ...]
//
// Meaning of the graphs: "requires" a -> b: every product with a has b. "excludes" a -- b: no product
// has both. "atleastone" a -- b: every product has a or b.

export const GRAPHS = ["requires", "excludes", "atleastone"];

export const GRAPH_LABELS = {
  requires: "Requires",
  excludes: "Excludes",
  atleastone: "At least one",
  atomic: "Atomic set",
};

export const GRAPH_HELP = {
  requires: "a → b: every product with a also has b",
  excludes: "a — b: no product has both",
  atleastone: "a — b: every product has a or b",
  atomic: "Features that always go together",
};

// Above this many links, the complete graphs are too dense to read: the view opens on the reduced ones.
export const DENSE_LINKS = 400;

export function variableFeatures(data) {
  return (data?.features ?? []).filter((f) => f.status === "variable");
}

export function featuresWithStatus(data, status) {
  return (data?.features ?? []).filter((f) => f.status === status).map((f) => f.name);
}

function linkCount(graphs) {
  return GRAPHS.reduce((total, g) => total + (graphs?.[g]?.length ?? 0), 0);
}

export function defaultMode(data) {
  return linkCount(data?.complete) > DENSE_LINKS ? "reduced" : "complete";
}

// How many features and links each graph has, in both forms (the panel's summary).
export function graphCounts(data) {
  const count = (graphs, g) => (graphs?.[g] ? graphs[g].length : null);
  return {
    variable: variableFeatures(data).length,
    core: featuresWithStatus(data, "core").length,
    dead: featuresWithStatus(data, "dead").length,
    atomicSets: (data?.atomicSets ?? []).length,
    complete: Object.fromEntries(GRAPHS.map((g) => [g, count(data?.complete, g)])),
    reduced: Object.fromEntries(GRAPHS.map((g) => [g, count(data?.reduced, g)])),
  };
}

const pairKey = (a, b) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

// Two arrows a -> b and b -> a are one line with two heads (atomic sets make many of them).
function mergeArrows(pairs) {
  const arrows = new Set(pairs.map(([a, b]) => `${a}\u0000${b}`));
  const seen = new Set();
  const links = [];
  for (const [a, b] of pairs) {
    const key = pairKey(a, b);
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ source: a, target: b, type: "requires", bidirectional: arrows.has(`${b}\u0000${a}`) });
  }
  return links;
}

function undirected(pairs, type) {
  const seen = new Set();
  const links = [];
  for (const [a, b] of pairs) {
    const key = pairKey(a, b);
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ source: a, target: b, type, bidirectional: false });
  }
  return links;
}

// In the reduced form every atomic set has one feature in the skeleton and the primitive links (the
// others are implied by it). Each of the rest is tied to that one with a dotted line, so that the
// set is still seen as a group.
function atomicLinks(data, links) {
  const uses = new Map();
  for (const link of links) {
    uses.set(link.source, (uses.get(link.source) ?? 0) + 1);
    uses.set(link.target, (uses.get(link.target) ?? 0) + 1);
  }
  const out = [];
  for (const members of data.atomicSets ?? []) {
    const rep = members.reduce((best, m) => ((uses.get(m) ?? 0) > (uses.get(best) ?? 0) ? m : best), members[0]);
    for (const member of members) {
      if (member !== rep) out.push({ source: rep, target: member, type: "atomic", bidirectional: false });
    }
  }
  return out;
}

/**
 * The nodes and links to draw.
 * @param {object} data what the engine returned
 * @param {{mode?: "reduced"|"complete", shown?: Record<string, boolean>}} options the form of the graphs
 *   and which of them are on
 */
export function buildGraph(data, { mode = "reduced", shown = {} } = {}) {
  const on = (g) => shown[g] !== false;
  const source = (mode === "complete" ? data?.complete : data?.reduced) ?? {};
  const nodes = variableFeatures(data).map((f) => ({
    id: f.name,
    abstract: Boolean(f.abstract),
    atomicSet: f.atomicSet ?? null,
  }));
  const known = new Set(nodes.map((n) => n.id));
  const inGraph = (link) => known.has(link.source) && known.has(link.target);

  let links = [];
  if (on("requires") && source.requires) links = links.concat(mergeArrows(source.requires));
  if (on("excludes") && source.excludes) links = links.concat(undirected(source.excludes, "excludes"));
  if (on("atleastone") && source.atleastone) links = links.concat(undirected(source.atleastone, "atleastone"));
  links = links.filter(inGraph);
  if (mode === "reduced") {
    links = links.concat(atomicLinks(data, links).filter(inGraph));
  }
  return { nodes, links };
}

/**
 * What a feature has around it, in the complete graphs (the whole truth, whatever form is drawn).
 */
export function neighborhood(data, name) {
  const complete = data?.complete ?? {};
  const pick = (pairs, from, to) => (pairs ?? []).filter((p) => p[from] === name).map((p) => p[to]);
  const either = (pairs) =>
    (pairs ?? []).filter((p) => p[0] === name || p[1] === name).map((p) => (p[0] === name ? p[1] : p[0]));
  const feature = (data?.features ?? []).find((f) => f.name === name);
  const set = (data?.atomicSets ?? []).find((members) => members.includes(name));
  return {
    status: feature?.status ?? null,
    abstract: Boolean(feature?.abstract),
    requires: pick(complete.requires, 0, 1),
    requiredBy: pick(complete.requires, 1, 0),
    excludes: either(complete.excludes),
    atleastone: complete.atleastone ? either(complete.atleastone) : null,
    atomicSet: set ? set.filter((m) => m !== name) : [],
  };
}

// The names directly linked to `name` in the links being drawn (to dim everything else).
export function adjacent(links, name) {
  const near = new Set([name]);
  for (const link of links) {
    const s = typeof link.source === "object" ? link.source.id : link.source;
    const t = typeof link.target === "object" ? link.target.id : link.target;
    if (s === name) near.add(t);
    if (t === name) near.add(s);
  }
  return near;
}

// The features whose name contains the text, ignoring case.
export function matching(nodes, query) {
  const text = (query ?? "").trim().toLowerCase();
  if (!text) return null;
  return new Set(nodes.filter((n) => n.id.toLowerCase().includes(text)).map((n) => n.id));
}

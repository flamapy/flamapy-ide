// What the feature graph shows, and the size of its boxes. Without React, to test it alone.

export const DEFAULT_OPTIONS = {
  attributes: false,
  /** Attributes the user does not want to see; new ones are shown. */
  hiddenAttributes: [],
  types: true,
  orientation: "vertical",
  /** Levels open below the root; 0: all. */
  levels: 0,
};

export const HEADER_HEIGHT = 60;
export const LINE_HEIGHT = 16;
const MAX_LINES = 8;
const MAX_CHARACTERS = 25;

/** The names of the attributes in the tree, sorted. */
export function attributeNames(tree) {
  const names = new Set();
  const pending = tree ? [tree] : [];
  while (pending.length > 0) {
    const node = pending.pop();
    for (const { name } of node.attributes?.attributes ?? []) names.add(name);
    pending.push(...(node.children ?? []));
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

const cut = (text) =>
  text.length > MAX_CHARACTERS ? `${text.slice(0, MAX_CHARACTERS - 1)}…` : text;

/** The lines under the name of a feature: `text` fits the box, `full` is for its tooltip. */
export function attributeLines(node, options) {
  if (!options.attributes) return [];
  const all = (node.attributes?.attributes ?? [])
    .filter(({ name }) => !options.hiddenAttributes.includes(name))
    .map(({ name, value }) => (value === "" ? name : `${name} = ${value}`));
  const shown = all.length > MAX_LINES ? all.slice(0, MAX_LINES - 1) : all;
  const lines = shown.map((full) => ({ text: cut(full), full }));
  if (shown.length < all.length) {
    const rest = all.slice(shown.length);
    lines.push({ text: `+${rest.length} more`, full: rest.join("\n") });
  }
  return lines;
}

export function boxHeight(node, options) {
  const lines = attributeLines(node, options).length;
  return HEADER_HEIGHT + (lines > 0 ? lines * LINE_HEIGHT + 8 : 0);
}

export const boxWidth = (options) => (options.attributes ? 180 : 130);

/** The height of the tallest box: the graph has the same distance between all levels. */
export function tallestBox(tree, options) {
  let height = HEADER_HEIGHT;
  const pending = tree ? [tree] : [];
  while (pending.length > 0) {
    const node = pending.pop();
    height = Math.max(height, boxHeight(node, options));
    pending.push(...(node.children ?? []));
  }
  return height;
}

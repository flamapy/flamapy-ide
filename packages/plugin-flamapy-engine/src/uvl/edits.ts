import type { TextEdit } from '@flamapy/ide-plugin-api';

import { uvlName, uvlNames, type TreeLine, type UvlNames } from './names';

// Changes of a model as edits of its text, which keep the rest as it is: the comments, the
// order and the format. They do not check that the model is valid: flamapy does.

export interface TreeNode extends TreeLine {
  parent?: TreeNode;
  children: TreeNode[];
}

/** The features and the groups, one inside of the other. */
export function uvlTree(lines: TreeLine[]): TreeNode[] {
  const roots: TreeNode[] = [];
  const open: TreeNode[] = [];
  for (const line of lines) {
    while (open.length > 0 && open[open.length - 1]!.indent >= line.indent) open.pop();
    const parent = open[open.length - 1];
    const node: TreeNode = { ...line, parent, children: [] };
    (parent?.children ?? roots).push(node);
    open.push(node);
  }
  return roots;
}

function lastOf(node: TreeNode): TreeNode {
  const last = node.children[node.children.length - 1];
  return last ? lastOf(last) : node;
}

function featuresOf(node: TreeNode): string[] {
  return [...(node.feature === undefined ? [] : [node.feature]), ...node.children.flatMap(featuresOf)];
}

function find(nodes: TreeNode[], feature: string): TreeNode | undefined {
  for (const node of nodes) {
    const found = node.feature === feature ? node : find(node.children, feature);
    if (found) return found;
  }
  return undefined;
}

function read(text: string, feature: string): { names: UvlNames; roots: TreeNode[]; node: TreeNode } {
  const names = uvlNames(text);
  const roots = uvlTree(names.lines);
  const node = find(roots, feature);
  if (!node) throw new Error(`'${feature}' is not in the text of the model.`);
  return { names, roots, node };
}

const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');
const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1;
/** Before the line break, and after a comment at the end of the line. */
function lineEnd(text: string, at: number): number {
  const next = text.indexOf('\n', at);
  const end = next < 0 ? text.length : next;
  return text[end - 1] === '\r' ? end - 1 : end;
}
const nextLine = (text: string, at: number) => {
  const next = text.indexOf('\n', at);
  return next < 0 ? text.length : next + 1;
};
const indentOf = (text: string, node: TreeNode) => text.slice(lineStart(text, node.start), node.start);

/** What each level of the text adds: tabs, or some spaces. */
function stepOf(text: string, nodes: TreeNode[]): string {
  for (const node of nodes) {
    const [child] = node.children;
    if (child) return indentOf(text, child).slice(indentOf(text, node).length);
  }
  return indentOf(text, nodes[0]!) || '    ';
}

/** The lines of a feature or a group: with what is below it, and the comments just above. */
function linesOf(text: string, node: TreeNode): { start: number; end: number } {
  let start = lineStart(text, node.start);
  while (start > 0 && text.slice(lineStart(text, start - 1), start).trimStart().startsWith('//')) {
    start = lineStart(text, start - 1);
  }
  return { start, end: nextLine(text, lastOf(node).end) };
}

/** Deletes whole lines. */
function cut(text: string, ranges: { start: number; end: number }[]): TextEdit[] {
  const merged: { start: number; end: number }[] = [];
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged.map(({ start, end }) => {
    // At the end of a text without a last line break, the one before goes.
    const open = end === text.length && !text.endsWith('\n') && start > 0;
    return { start: open ? lineEnd(text, start - 1) : start, end, newText: '' };
  });
}

/** Writes another name wherever the feature is, constraints included. */
export function renameFeature(text: string, feature: string, newName: string): TextEdit[] {
  return read(text, feature)
    .names.uses.filter(({ name }) => name === feature)
    .map(({ start, end }) => ({ start, end, newText: uvlName(newName) }));
}

/** Adds a feature below another one, in its last group of that kind or in a new one. */
export function addFeature(text: string, parent: string, name: string, group: string): TextEdit[] {
  const { roots, node } = read(text, parent);
  const eol = eolOf(text);
  const step = stepOf(text, roots);
  const known = [...node.children].reverse().find((child) => child.group === group);
  const [sibling] = known?.children ?? [];
  const at = lineEnd(text, lastOf(known ?? node).end);
  const groupIndent = known
    ? indentOf(text, known)
    : node.children[0] ? indentOf(text, node.children[0]) : indentOf(text, node) + step;
  const line = `${eol}${sibling ? indentOf(text, sibling) : groupIndent + step}${uvlName(name)}`;
  return [{ start: at, end: at, newText: known ? line : `${eol}${groupIndent}${group}${line}` }];
}

/** The group where a feature is: 'mandatory', 'or', '[1..2]'... The root is in none. */
export function groupOf(text: string, feature: string): string | undefined {
  return read(text, feature).node.parent?.group;
}

/** Makes an optional feature mandatory, or the other way round. */
export function setOptional(text: string, feature: string, optional: boolean): TextEdit[] {
  const [from, to] = optional ? ['mandatory', 'optional'] : ['optional', 'mandatory'];
  const { node } = read(text, feature);
  const group = node.parent;
  const owner = group?.parent;
  if (!group || !owner || group.group !== from) {
    throw new Error(`'${feature}' is not in a group of ${from} features.`);
  }
  if (group.children.length === 1) return [{ start: group.nameStart, end: group.nameEnd, newText: to }];

  const eol = eolOf(text);
  const lines = linesOf(text, node);
  const block = text.slice(lines.start, lineEnd(text, lastOf(node).end));
  const other = owner.children.find((child) => child.group === to);
  // The same depth in both groups: the lines can move as they are.
  if (other && (!other.children[0] || other.children[0].indent === node.indent)) {
    const at = lineEnd(text, lastOf(other).end);
    return [...cut(text, [lines]), { start: at, end: at, newText: `${eol}${block}` }];
  }
  // A new group, the mandatory one before: how models are usually written.
  const header = `${indentOf(text, group)}${to}${eol}${block}`;
  if (!optional) {
    const at = lineStart(text, group.start);
    return [...cut(text, [lines]), { start: at, end: at, newText: `${header}${eol}` }];
  }
  const at = nextLine(text, lastOf(group).end);
  return [...cut(text, [lines]), { start: at, end: at, newText: at > 0 && text[at - 1] !== '\n' ? `${eol}${header}` : `${header}${eol}` }];
}

export interface Removal {
  /** The feature and those below it. */
  features: string[];
  /** The constraints that name some of them, as they are written: they go too. */
  constraints: string[];
  edits: TextEdit[];
}

export function removeFeature(text: string, feature: string): Removal {
  const { names, node } = read(text, feature);
  const group = node.parent;
  if (!group) throw new Error(`'${feature}' is the root of the model.`);
  // A group is not empty.
  const lines = linesOf(text, group.children.length === 1 ? group : node);
  const features = featuresOf(node);
  const gone = new Set(features);
  const constraints = names.constraints.filter((constraint) => [...constraint.features].some((name) => gone.has(name)));

  const other = names.uses.find(({ name, start }) =>
    gone.has(name) && !(start >= lines.start && start < lines.end) &&
    !constraints.some((constraint) => start >= constraint.start && start < constraint.end));
  if (other) throw new Error(`'${other.name}' is in a constraint written among the attributes of another feature.`);

  const ranges = constraints.map(({ start, end }) => ({ start: lineStart(text, start), end: nextLine(text, end) }));
  if (ranges.length > 0 && constraints.length === names.constraints.length) {
    // Nor is the block of constraints: its heading goes too.
    const header = text.slice(0, ranges[0]!.start).lastIndexOf('\nconstraints') + 1;
    ranges.push({ start: header, end: ranges[ranges.length - 1]!.end });
  }
  return {
    features,
    constraints: constraints.map(({ start, end }) => text.slice(start, end)),
    edits: cut(text, [lines, ...ranges]),
  };
}

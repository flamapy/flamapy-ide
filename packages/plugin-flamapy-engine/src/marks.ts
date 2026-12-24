import type { OperationRun } from '@flamapy/ide-plugin-api';

/** Some features to point out, and why. */
export interface Mark {
  text: string;
  color: string;
  features: string[];
}

const PROBLEM = '#dc2626';
const WARNING = '#d97706';
const RESULT = '#0d9488';

const COLORS: Record<string, string> = {
  dead_features: PROBLEM,
  false_optional_features: WARNING,
};

/**
 * The features to point out in a view of the model for the result of an operation, or null when the
 * result is not about some features (a number, a list of configurations...).
 */
export function marksOf({ id, label, result }: OperationRun, known: ReadonlySet<string>): Mark[] | null {
  const mark = (features: string[], text = label, color = COLORS[id] ?? RESULT): Mark => ({ text, color, features });

  if (result.kind === 'text' && id === 'satisfiable') {
    return result.value === 'False'
      ? [{ text: 'The model has no valid configuration', color: PROBLEM, features: [...known].slice(0, 1) }]
      : null;
  }

  if (result.kind === 'configuration') {
    // A typed feature comes as `name = value`.
    const names = result.selected.map((entry) =>
      known.has(entry) ? entry : entry.slice(0, Math.max(0, entry.lastIndexOf(' = '))));
    return [mark(names.filter((name) => known.has(name)))];
  }

  if (result.kind !== 'table') return null;
  const { columns, rows } = result;

  if (id === 'backbone') {
    const row = (name: string) => namesIn(String(rows.find(([first]) => first === name)?.[1] ?? ''), known);
    return [mark(row('core'), 'Core features'), mark(row('dead'), 'Dead features', PROBLEM)];
  }
  // 'There are none' is also an answer.
  if (rows.length === 0) return id.endsWith('_features') ? [mark([])] : null;

  // The first column with nothing but features.
  const column = columns.findIndex((_, i) => rows.every((row) => known.has(String(row[i]))));
  return column === -1 ? null : [mark(rows.map((row) => String(row[column])))];
}

/** The features of a cell such as `A, B, C`; names can have commas too. */
function namesIn(cell: string, known: ReadonlySet<string>): string[] {
  const parts = cell.split(', ');
  const found: string[] = [];
  for (let i = 0; i < parts.length; ) {
    let end = parts.length;
    while (end > i && !known.has(parts.slice(i, end).join(', '))) end--;
    if (end > i) found.push(parts.slice(i, end).join(', '));
    i = Math.max(end, i + 1);
  }
  return found;
}

import type { Marker } from '@flamapy/ide-plugin-api';

import type { ValidationResult } from './services';

const asList = (messages: unknown): string[] =>
  messages == null ? [] : (Array.isArray(messages) ? messages : [messages]).map(String);

/** Where `name` starts in a line (1-based), as a whole word when there is one. */
function columnOf(name: string, line: string): number | undefined {
  const word = /[\p{L}\p{N}_]/u;
  let first = -1;
  for (let at = line.indexOf(name); name && at !== -1; at = line.indexOf(name, at + 1)) {
    if (first === -1) {
      first = at;
    }
    if (!word.test(line[at - 1] ?? '') && !word.test(line[at + name.length] ?? '')) {
      return at + 1;
    }
  }
  return first === -1 ? undefined : first + 1;
}

/** The places that a message of flamapy talks about. It gives them in its text. */
function locate(message: string, severity: Marker['severity'], lines: string[]): Marker[] {
  // A syntax error: "...: Line 3:8 - mismatched input". Its columns start at 0.
  const [, line, column, reason] = /\bLine (\d+):(\d+) - ([\s\S]*)$/.exec(message) ?? [];
  if (reason !== undefined) {
    return [{ message: reason, severity, line: Number(line), column: Number(column) + 1 }];
  }
  // "Malformed model: feature 'B' is declared twice (lines 4 and 5); a constraint uses ..."
  const problems = message
    .replace(/^Malformed model: /, '')
    .replace(/\. Correct the model\.?$/, '')
    .split(/(?<=\(lines? [\d, and]+\)); /);
  return problems.flatMap((problem): Marker[] => {
    const name = /'(.*?)'(?= |,|$)/.exec(problem)?.[1] ?? '';
    const where = / \(lines? ([\d, and]+)\)/.exec(problem)?.[1] ?? '';
    const numbers = [...new Set((where.match(/\d+/g) ?? []).map(Number))];
    if (numbers.length === 0) {
      // No line in the message: the first one with the name, if there is a name.
      const index = lines.findIndex((line) => columnOf(name, line) !== undefined);
      numbers.push(...(index === -1 ? [] : [index + 1]));
    }
    if (numbers.length === 0) {
      return [{ message: problem, severity }];
    }
    return numbers.map((line) => ({
      message: problem,
      severity,
      line,
      column: columnOf(name, lines[line - 1] ?? ''),
    }));
  });
}

/** The errors and warnings of a validation, each at its place in the text of the model. */
export function markersFrom(validation: ValidationResult | null, text: string): Marker[] {
  if (!validation || validation.valid) {
    return [];
  }
  const lines = text.split(/\r\n|\r|\n/);
  return [
    ...asList(validation.errors).flatMap((message) => locate(message, 'error', lines)),
    ...asList(validation.warnings).flatMap((message) => locate(message, 'warning', lines)),
  ];
}

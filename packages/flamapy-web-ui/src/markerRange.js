// What to underline for a marker: the name or symbol at its column, or without a column
// (or with one in the indentation) the text of the line.
export function markerRange({ line = 1, column }, model) {
  const lineNumber = Math.min(Math.max(line, 1), model.getLineCount());
  const content = model.getLineContent(lineNumber);
  const start = (column ?? 1) - 1;
  const token = /^(?:"[^"]*"|'[^']*'|[\p{L}\p{N}_]+|\S)/u.exec(content.slice(start));
  const from = token ? start : content.length - content.trimStart().length;
  const to = token && column ? start + token[0].length : content.trimEnd().length;
  return {
    startLineNumber: lineNumber,
    endLineNumber: lineNumber,
    startColumn: Math.min(from, to) + 1,
    endColumn: Math.max(to, Math.min(from, to) + 1) + 1,
  };
}

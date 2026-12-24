// Changes parts of the text of a Monaco editor, as one step for undo. `edits` are those of a
// DocumentChange: offsets of the text before.
export function applyTextEdits(editor, edits) {
  const model = editor.getModel();
  if (!model) return;
  const position = (offset) => {
    const { lineNumber, column } = model.getPositionAt(offset);
    return [lineNumber, column];
  };
  editor.pushUndoStop();
  editor.executeEdits("applyTextEdits", edits.map(({ start, end, newText }) => {
    const [startLineNumber, startColumn] = position(start);
    const [endLineNumber, endColumn] = position(end);
    return { range: { startLineNumber, startColumn, endLineNumber, endColumn }, text: newText };
  }));
  editor.pushUndoStop();
}

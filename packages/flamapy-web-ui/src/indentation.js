/** For models that have no indentation yet. */
export const INDENTATION = { insertSpaces: false, tabSize: 4 };

/**
 * Makes a new line go in with the tabs or the spaces of the model, whenever a whole text comes:
 * UVL counts them differently, so a model with both is wrong although it looks right.
 */
export function followIndentation(model) {
  const detect = () => model.detectIndentation(INDENTATION.insertSpaces, INDENTATION.tabSize);
  detect();
  return model.onDidChangeContent(({ isFlush, changes }) => {
    const [first] = changes;
    if (isFlush || (changes.length === 1 && first.rangeOffset === 0 && first.text.length === model.getValueLength())) detect();
  });
}

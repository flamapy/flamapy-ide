import type { DocumentStore, TextEdit } from '@flamapy/ide-plugin-api';

import type { AnalysisService, ModelEditorService } from './services';
import { addFeature, groupOf, removeFeature, renameFeature, setOptional } from './uvl/edits';
import { nameProblem, uvlNames } from './uvl/names';

const ORIGIN = 'flamapy.engine.modelEditor';

/** Changes the model in its text, and takes back what flamapy does not accept. */
export function createModelEditor(
  documents: DocumentStore,
  analysis: Pick<AnalysisService, 'ensureValidated'>,
): ModelEditorService {
  const problemOf = (name: string, current?: string) => {
    if (name === current) return undefined;
    const taken = uvlNames(documents.getText()).uses.some((use) => use.name === name);
    return nameProblem(name) ?? (taken ? `There is already a feature '${name}'.` : undefined);
  };
  const checkName = (name: string, current?: string) => {
    const problem = problemOf(name, current);
    if (problem) throw new Error(problem);
  };

  async function change(edit: (text: string) => TextEdit[]): Promise<void> {
    if (!(await analysis.ensureValidated())?.valid) {
      throw new Error('The model is not valid: fix its text first.');
    }
    const before = documents.getText();
    documents.applyEdits(edit(before), ORIGIN);
    const after = documents.getText();
    const validation = await analysis.ensureValidated();
    // Without a result (the engine restarts) nobody says that it is wrong.
    if (!validation || validation.valid || documents.getText() !== after) return;
    documents.undo();
    if (documents.getText() !== before) documents.setText(before, ORIGIN);
    await analysis.ensureValidated();
    throw new Error(`flamapy does not accept that change: ${validation.errors?.[0] ?? 'the model would not be valid.'}`);
  }

  return {
    nameProblem: problemOf,
    groupOf: (feature) => groupOf(documents.getText(), feature),
    addFeature: (parent, name, group) =>
      change((text) => {
        checkName(name);
        return addFeature(text, parent, name, group);
      }),
    renameFeature: async (feature, newName) => {
      if (newName === feature) return;
      await change((text) => {
        checkName(newName, feature);
        return renameFeature(text, feature, newName);
      });
    },
    setOptional: (feature, optional) => change((text) => setOptional(text, feature, optional)),
    removalOf(feature) {
      const { features, constraints } = removeFeature(documents.getText(), feature);
      return { features, constraints };
    },
    removeFeature: (feature) => change((text) => removeFeature(text, feature).edits),
  };
}

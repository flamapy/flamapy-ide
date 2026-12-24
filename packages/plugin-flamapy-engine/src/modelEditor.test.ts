import { createDocumentStore } from '@flamapy/ide-plugin-api';
import { expect, it } from 'vitest';

import { createModelEditor } from './modelEditor';

const MODEL = 'features\n    A\n        optional\n            B\n            C\nconstraints\n    B => C\n';

/** flamapy accepts everything without the word `bad`. */
function setup(text = MODEL) {
  const documents = createDocumentStore(text);
  const editor = createModelEditor(documents, {
    ensureValidated: async () => {
      const valid = !documents.getText().includes('bad');
      return { valid, errors: valid ? [] : ['Line 4: bad'] };
    },
  });
  return { documents, editor };
}

it('changes the text of the model', async () => {
  const { documents, editor } = setup();
  await editor.addFeature('B', 'D', 'mandatory');
  await editor.renameFeature('C', 'my C');
  await editor.setOptional('B', false);
  expect(editor.groupOf('B')).toBe('mandatory');
  expect(editor.removalOf('B')).toEqual({ features: ['B', 'D'], constraints: ['B => "my C"'] });
  await editor.removeFeature('B');
  expect(documents.getText()).toBe('features\n    A\n        optional\n            "my C"\n');
});

it('says what is wrong with a name', async () => {
  const { documents, editor } = setup();
  expect(editor.nameProblem('B')).toMatch(/already/);
  expect(editor.nameProblem('B', 'B')).toBeUndefined();
  expect(editor.nameProblem(' ')).toMatch(/empty/);
  await expect(editor.addFeature('A', 'B', 'optional')).rejects.toThrow(/already/);
  await expect(editor.renameFeature('C', 'B')).rejects.toThrow(/already/);
  expect(documents.getText()).toBe(MODEL);
});

it('takes back what flamapy does not accept, and leaves a model with errors alone', async () => {
  const { documents, editor } = setup();
  await expect(editor.renameFeature('B', 'bad')).rejects.toThrow('flamapy does not accept that change: Line 4: bad');
  expect(documents.getText()).toBe(MODEL);
  await expect(setup('features\n    bad\n').editor.addFeature('bad', 'B', 'optional')).rejects.toThrow(/fix its text/);
});

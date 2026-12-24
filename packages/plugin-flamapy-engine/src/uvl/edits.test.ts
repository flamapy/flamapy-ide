import { createDocumentStore } from '@flamapy/ide-plugin-api';
import type { TextEdit } from '@flamapy/ide-plugin-api';
import { describe, expect, it } from 'vitest';

import { addFeature, groupOf, removeFeature, renameFeature, setOptional, uvlTree } from './edits';
import { uvlNames } from './names';

const apply = (text: string, edits: TextEdit[]) => {
  const document = createDocumentStore(text);
  document.applyEdits(edits, 'test');
  return document.getText();
};

const PHONE = `features
    Phone {abstract}
        mandatory
            Screen // the big one
                alternative
                    Basic
                    HD
        optional
            GPS
            // Not for all.
            "The Camera" {Price 3,
                Weight 2}
                [1..2]
                    Flash
            Integer Zoom
constraints
    GPS => HD // needs it
    "The Camera".Price > 2
    // The last one.
    Flash => Basic
`;
const windows = (text: string) => text.replaceAll('\n', '\r\n');

/** The same change in a text with the line breaks of Windows. */
function both(text: string, change: (text: string) => TextEdit[]): string {
  const result = apply(text, change(text));
  expect(apply(windows(text), change(windows(text)))).toBe(windows(result));
  return result;
}

it('reads the tree', () => {
  const [phone] = uvlTree(uvlNames(PHONE).lines);
  expect(phone!.children.map(({ group, children }) => [group, children.map(({ feature }) => feature)])).toEqual([
    ['mandatory', ['Screen']], ['optional', ['GPS', 'The Camera', 'Zoom']],
  ]);
  expect(['Phone', 'HD', 'GPS', 'Flash'].map((feature) => groupOf(PHONE, feature))).toEqual([
    undefined, 'alternative', 'optional', '[1..2]',
  ]);
  expect(() => groupOf(PHONE, 'Radio')).toThrow("'Radio' is not in the text");
});

it('renames a feature, also in the constraints', () => {
  expect(both(PHONE, (text) => renameFeature(text, 'GPS', 'Location'))).toBe(PHONE.replaceAll('GPS', 'Location'));
  expect(both(PHONE, (text) => renameFeature(text, 'The Camera', 'Camera'))).toBe(PHONE.replaceAll('"The Camera"', 'Camera'));
  expect(both(PHONE, (text) => renameFeature(text, 'HD', 'or'))).toBe(PHONE.replaceAll('HD', '"or"'));
});

it('adds a feature in the group that there is, or in a new one', () => {
  const add = (parent: string, name: string, group: string) => both(PHONE, (text) => addFeature(text, parent, name, group));
  expect(add('Phone', 'Radio', 'mandatory')).toContain('                    HD\n            Radio\n        optional');
  expect(add('Phone', 'my radio', 'or')).toContain('            Integer Zoom\n        or\n            "my radio"\nconstraints');
  expect(add('Basic', 'Grey', 'optional')).toContain('Basic\n                        optional\n                            Grey\n                    HD');
  expect(both('features\n\tA', (text) => addFeature(text, 'A', 'B', 'optional'))).toBe('features\n\tA\n\t\toptional\n\t\t\tB');
});

describe('mandatory and optional', () => {
  it('moves the feature with what it has to the other group', () => {
    expect(both(PHONE, (text) => setOptional(text, 'The Camera', false))).toContain(`                    HD
            // Not for all.
            "The Camera" {Price 3,
                Weight 2}
                [1..2]
                    Flash
        optional
            GPS
            Integer Zoom
constraints`);
  });

  it('changes the group of the only feature', () => {
    const one = 'features\n    A\n        optional\n            B\n';
    expect(both(one, (text) => setOptional(text, 'B', false))).toBe(one.replace('optional', 'mandatory'));
  });

  it('makes a new group, and takes it back', () => {
    for (const end of ['', '\n']) {
      const two = `features\n    A\n        optional\n            B\n            C${end}`;
      expect(both(two, (text) => setOptional(text, 'C', false))).toBe(
        `features\n    A\n        mandatory\n            C\n        optional\n            B${end}`,
      );
      const must = two.replace('optional', 'mandatory');
      expect(both(must, (text) => setOptional(text, 'C', true))).toBe(
        `features\n    A\n        mandatory\n            B\n        optional\n            C${end}`,
      );
      expect(both(must, (text) => setOptional(text, 'B', true))).toBe(
        `features\n    A\n        mandatory\n            C\n        optional\n            B${end}`,
      );
    }
  });

  it('is not for the features of other groups', () => {
    expect(() => setOptional(PHONE, 'HD', true)).toThrow("'HD' is not in a group of mandatory features.");
  });
});

describe('deleting a feature', () => {
  it('deletes what is below it, and the constraints that name them', () => {
    const { features, constraints } = removeFeature(PHONE, 'The Camera');
    expect(features).toEqual(['The Camera', 'Flash']);
    expect(constraints).toEqual(['"The Camera".Price > 2', 'Flash => Basic']);
    expect(both(PHONE, (text) => removeFeature(text, 'The Camera').edits)).toBe(`features
    Phone {abstract}
        mandatory
            Screen // the big one
                alternative
                    Basic
                    HD
        optional
            GPS
            Integer Zoom
constraints
    GPS => HD // needs it
    // The last one.
`);
  });

  it('leaves no empty groups nor an empty block of constraints', () => {
    for (const end of ['', '\n']) {
      const text = `features\n    A\n        mandatory\n            B\n        optional\n            C\nconstraints\n    B => C${end}`;
      expect(both(text, (model) => removeFeature(model, 'C').edits)).toBe(`features\n    A\n        mandatory\n            B${end}`);
    }
  });

  it('is not possible for the root, or where it would break an attribute', () => {
    expect(() => removeFeature(PHONE, 'Phone')).toThrow('is the root');
    const text = 'features\n    A {constraint B => C}\n        optional\n            B\n            C\n';
    expect(() => removeFeature(text, 'B')).toThrow('among the attributes');
  });
});

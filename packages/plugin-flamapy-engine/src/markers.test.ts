import { describe, expect, it } from 'vitest';

import { markersFrom } from './markers';

const invalid = (...errors: string[]) => ({ valid: false, errors });

describe('markersFrom', () => {
  it('puts a syntax error at its line and column', () => {
    const message =
      "The UVL has the following error that prevents reading it: Line 3:8 - mismatched input 'optionall'";
    expect(markersFrom(invalid(message), '')).toEqual([
      { message: "mismatched input 'optionall'", severity: 'error', line: 3, column: 9 },
    ]);
  });

  it('marks every line of every problem of a malformed model', () => {
    const text = 'features\n    A\n        optional\n            B\n            B\nconstraints\n    AZ | Z\n';
    const markers = markersFrom(
      invalid(
        "Malformed model: feature 'B' is declared twice (lines 4 and 5); a constraint uses 'Z', which is not declared (line 7). Correct the model.",
      ),
      text,
    );
    expect(markers.map(({ line, column }) => [line, column])).toEqual([[4, 13], [5, 13], [7, 10]]);
    expect(markers[2]?.message).toBe("a constraint uses 'Z', which is not declared (line 7)");
  });

  it('marks a line once although a message repeats it', () => {
    const message = "Malformed model: attribute 'x' of feature 'A' is declared twice (lines 2 and 2). Correct the model.";
    expect(markersFrom(invalid(message), 'features\n    A {x 1, x 2}')).toMatchObject([{ line: 2, column: 8 }]);
  });

  it('finds the name when the message has no line, and copes with neither', () => {
    const message = "Malformed model: the imported model 'foo' was not found. Correct the model.";
    expect(markersFrom(invalid(message), 'imports\n    foo\nfeatures')).toMatchObject([{ line: 2, column: 5 }]);
    expect(markersFrom(invalid('Something else'), 'features')).toEqual([
      { message: 'Something else', severity: 'error' },
    ]);
  });

  it('has nothing for a valid model', () => {
    expect(markersFrom({ valid: true }, 'features')).toEqual([]);
    expect(markersFrom(null, '')).toEqual([]);
  });
});

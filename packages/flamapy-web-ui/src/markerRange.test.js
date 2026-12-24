import { describe, expect, it } from "vitest";
import { markerRange } from "./markerRange";

const text = ['features', '    "Big Pizza" {x 1}', '    A@  ', ""];
const model = { getLineCount: () => text.length, getLineContent: (n) => text[n - 1] };
const range = (marker) => {
  const { startLineNumber, endLineNumber, startColumn, endColumn } = markerRange(marker, model);
  expect(endLineNumber).toBe(startLineNumber);
  return [startLineNumber, startColumn, endColumn];
};

describe("markerRange", () => {
  it("covers the name, the quoted name or the symbol at the column", () => {
    expect(range({ line: 2, column: 18 })).toEqual([2, 18, 19]);
    expect(range({ line: 2, column: 5 })).toEqual([2, 5, 16]);
    expect(range({ line: 3, column: 6 })).toEqual([3, 6, 7]);
  });

  it("covers the text of the line without a column, or in the indentation", () => {
    expect(range({ line: 3 })).toEqual([3, 5, 7]);
    expect(range({ line: 3, column: 1 })).toEqual([3, 5, 7]);
    expect(range({})).toEqual([1, 1, 9]);
  });

  it("stays inside the text", () => {
    expect(range({ line: 9, column: 3 })).toEqual([4, 1, 2]);
  });
});

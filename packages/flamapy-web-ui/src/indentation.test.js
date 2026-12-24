import { expect, it, vi } from "vitest";
import { followIndentation } from "./indentation";

it("looks at the indentation when a whole text comes, not when somebody writes", () => {
  let changed;
  const model = {
    detectIndentation: vi.fn(),
    getValueLength: () => 10,
    onDidChangeContent: (listener) => { changed = listener; return { dispose() {} }; },
  };
  followIndentation(model);
  expect(model.detectIndentation).toHaveBeenCalledTimes(1);
  changed({ isFlush: false, changes: [{ rangeOffset: 4, text: "a" }] });
  changed({ isFlush: false, changes: [{ rangeOffset: 0, text: "a" }] });
  expect(model.detectIndentation).toHaveBeenCalledTimes(1);
  changed({ isFlush: true, changes: [] });
  changed({ isFlush: false, changes: [{ rangeOffset: 0, text: "0123456789" }] });
  expect(model.detectIndentation).toHaveBeenCalledTimes(3);
});

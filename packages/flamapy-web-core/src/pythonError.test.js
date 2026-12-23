import { describe, it, expect } from "vitest";
import { readablePythonError } from "./pythonError";

const frames = `Traceback (most recent call last):
  File "/lib/python312.zip/_pyodide/_base.py", line 596, in eval_code_async
    await CodeRunner(
          ^^^^^^^^^^^
  File "<exec>", line 1, in <module>
`;

describe("readablePythonError", () => {
  it("gives only the message of a flamapy exception", () => {
    const error = `${frames}flamapy.core.exceptions.NoCompatibleBackendError: Choose the Z3 solver.\n`;
    expect(readablePythonError(error)).toBe("Choose the Z3 solver.");
  });

  it("keeps the class of any other exception, and all the lines of its message", () => {
    expect(readablePythonError(`${frames}ValueError: one\n  two\nthree`)).toBe("ValueError: one\n  two\nthree");
    expect(readablePythonError(`${frames}KeyboardInterrupt`)).toBe("KeyboardInterrupt");
  });

  it("takes the last of several chained exceptions", () => {
    const chained = `${frames}KeyError: 'a'\n\nDuring handling of the above exception, another exception occurred:\n\n${frames}TypeError: b`;
    expect(readablePythonError(chained)).toBe("TypeError: b");
  });

  it("leaves messages without a traceback as they are", () => {
    expect(readablePythonError("The model is not valid.")).toBe("The model is not valid.");
    expect(readablePythonError(undefined)).toBe("");
  });
});

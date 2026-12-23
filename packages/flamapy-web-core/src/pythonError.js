// The message of an error raised in the Python bridge. Pyodide gives the whole traceback;
// the user needs its last exception only.

const TRACEBACK = "Traceback (most recent call last):";
// The framework's own exceptions say what is wrong with the model: their class adds nothing.
const FLAMAPY_EXCEPTION = /^flamapy\.core\.exceptions\.\w+: /;

export function readablePythonError(message) {
  const text = String(message ?? "");
  const start = text.lastIndexOf(TRACEBACK);
  if (start === -1) return text;
  // The frames are indented; the exception (its message may have more lines) comes after them.
  const lines = text.slice(start + TRACEBACK.length).replace(/^\n/, "").split("\n");
  const exception = lines.findIndex((line) => line !== "" && !/^\s/.test(line));
  if (exception === -1) return text;
  return lines.slice(exception).join("\n").trim().replace(FLAMAPY_EXCEPTION, "");
}

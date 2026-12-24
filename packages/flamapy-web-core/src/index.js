// The execution core shared by the flamapy IDE and future hosts (VS Code webview).
// The worker (../pyodide: webworker.js, flamapy.js and the Python bridge flamapy_ide.py)
// is made of plain files the host serves as they are. The Pyodide distribution and the
// wheels stay with the host, which gives their addresses (see createWorkerClient).
export { createWorkerClient } from "./workerClient";
export * from "./computeBackend";
export { readablePythonError } from "./pythonError";
export * from "./operationCatalog";

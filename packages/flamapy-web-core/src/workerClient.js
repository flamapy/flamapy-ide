// Framework-free Pyodide worker client. `useWorkerClient` wraps this for React
// components; the flamapy-engine plugin uses it directly (plugins activate outside
// React). One instance owns one Worker plus the msgId-keyed pending-promise map.

import { readablePythonError } from "./pythonError";

// Pyodide can interrupt running Python via a SharedArrayBuffer, but SAB needs
// the page to be cross-origin isolated (COOP/COEP headers — set by the vite dev
// server and the Docker nginx; NOT available on GitHub Pages). When the buffer
// is unavailable, interrupt() returns false and callers fall back to a full
// worker restart.
function createInterruptBuffer() {
  if (typeof SharedArrayBuffer === "undefined" || !globalThis.crossOriginIsolated) {
    return null;
  }
  return new Uint8Array(new SharedArrayBuffer(1));
}

// A compiled solver only sees the interrupt when it returns to Python, which may be never:
// after this time, stopping restarts the worker instead.
const STOP_GRACE_MS = 2000;

const RESTARTING = "The analysis engine is restarting; your model is kept.";
const STOPPED = `Operation interrupted. ${RESTARTING}`;
const OUT_OF_MEMORY = `The browser ran out of memory. ${RESTARTING}`;
const FAILED = `The analysis engine failed. ${RESTARTING}`;

// Errors after which the Python runtime cannot be trusted: every later call would fail too.
function fatalReason(error) {
  if (/^MemoryError\b/m.test(error)) return OUT_OF_MEMORY;
  // flamapy's own errors are answers, whatever words they use.
  if (/^flamapy\.core\.exceptions\./m.test(error)) return null;
  if (/out of memory|bad_alloc/i.test(error)) return OUT_OF_MEMORY;
  if (/error return without exception set|fatally failed|memory access out of bounds/.test(error)) return FAILED;
  return null;
}

// The rejection of a call lost in a restart: its message is for the user as it is.
function restartError(reason) {
  const error = new Error(reason);
  error.name = "EngineRestartError";
  return error;
}

/**
 * @param {{
 *   createWorker: () => Worker,
 *   assets: () => { loader: string, bridge: string, pyodide: string, wheels: string },
 *   pluginChoices?: () => Record<string, boolean>,
 * }} options
 *   `createWorker` starts ../pyodide/webworker.js, a classic worker. `assets` are the
 *   absolute addresses it loads the rest from: ../pyodide/flamapy.js (`loader`),
 *   ../pyodide/flamapy_ide.py (`bridge`), and the folders of the Pyodide distribution and
 *   of the wheels with their plugins.conf.json (both ending in "/"). `pluginChoices` is
 *   read on every (re)start: the user's flamapy plugin decisions ({ key: installed }), so
 *   the worker boots exactly those plugins (see flamapy.js bootPlugins).
 */
export function createWorkerClient(options) {

  // Calls run one at a time: the first of the queue is the one in the worker. The others
  // wait here and not in the worker, where they could not be taken back.
  let queue = [];
  let runningId = null;
  const runningListeners = new Set();
  const loadListeners = new Set();
  let worker = null;
  let nextId = 0;
  // `loadError` is why flamapy could not start, until a restart.
  let state = { isLoaded: false, loadError: null, pluginsConfig: null, pluginCatalog: null };
  const interruptBuffer = createInterruptBuffer();

  function notify() {
    for (const listener of loadListeners) listener(state);
  }

  function failLoad(exception) {
    console.error("Flamapy worker failed to load:", exception);
    state = { ...state, loadError: readablePythonError(exception) };
    rejectAll(new Error(state.loadError));
    notify();
  }

  function attachHandler(target) {
    // The worker's own script could not be loaded: it cannot send a message about it.
    target.onerror = (event) => {
      if (!state.isLoaded && !state.loadError) {
        failLoad(event.message || "Its files could not be loaded.");
      }
    };
    target.onmessage = (event) => {
      const { status, exception, msgId, results, error } = event.data;

      if (status === "loaded") {
        state = {
          isLoaded: true,
          loadError: null,
          pluginsConfig: event.data.pluginsConfig ?? null,
          pluginCatalog: event.data.pluginCatalog ?? null,
        };
        notify();
        return;
      }

      if (status === "error") {
        failLoad(exception);
        return;
      }

      const entry = queue[0];
      if (entry?.msgId !== msgId) return;
      const fatal = error && fatalReason(error);
      if (fatal) {
        restart(fatal);
        return;
      }
      queue.shift();
      error ? entry.reject(new Error(readablePythonError(error))) : entry.resolve(results);
      runNext();
    };
  }

  function setRunning(msgId) {
    if (msgId === runningId) return;
    runningId = msgId;
    for (const listener of [...runningListeners]) listener();
  }

  function runNext() {
    const entry = queue[0];
    if (entry && entry.msgId !== runningId) {
      // An interrupt that came too late for the previous call must not stop this one.
      if (interruptBuffer) interruptBuffer[0] = 0;
      worker.postMessage({ action: entry.action, data: entry.data, msgId: entry.msgId });
    }
    setRunning(entry?.msgId ?? null);
  }

  function rejectAll(error) {
    const lost = queue;
    queue = [];
    setRunning(null);
    for (const { reject } of lost) reject(error);
  }

  function restart(reason = RESTARTING) {
    worker?.terminate();
    if (interruptBuffer) interruptBuffer[0] = 0;
    state = { ...state, isLoaded: false, loadError: null };
    rejectAll(restartError(reason));
    notify();
    spawn();
  }

  // Raise KeyboardInterrupt in the running call. False when that is not possible.
  function interrupt() {
    if (!interruptBuffer) return false;
    if (queue.length === 0) return true;
    const { msgId } = queue[0];
    interruptBuffer[0] = 2; // SIGINT; Pyodide resets it to 0
    setTimeout(() => {
      if (queue[0]?.msgId === msgId) restart(STOPPED);
    }, STOP_GRACE_MS);
    return true;
  }

  function stop() {
    if (queue.length > 0 && !interrupt()) restart(STOPPED);
  }

  // Take back one call: out of the queue, or interrupted if it is the running one. Where
  // it cannot be interrupted it goes on: a restart costs more than most calls.
  function abort(msgId) {
    if (queue[0]?.msgId === msgId) {
      interrupt();
      return;
    }
    const entry = queue.find((waiting) => waiting.msgId === msgId);
    if (!entry) return;
    queue = queue.filter((waiting) => waiting !== entry);
    entry.reject(new Error("KeyboardInterrupt"));
  }

  function spawn() {
    worker = options.createWorker();
    attachHandler(worker);
    worker.postMessage({
      command: "boot",
      assets: options.assets(),
      pluginChoices: options.pluginChoices?.() ?? {},
    });
    if (interruptBuffer) {
      worker.postMessage({ command: "setInterruptBuffer", buffer: interruptBuffer });
    }
  }

  return {
    start() {
      if (!worker) spawn();
    },

    getState() {
      return state;
    },

    /** Listener fires with the new state on load/restart. Returns unsubscribe. */
    onStateChange(listener) {
      loadListeners.add(listener);
      return () => loadListeners.delete(listener);
    },

    /** Aborting `signal` (an AbortSignal) takes the call back, waiting or running. */
    call(action, data, { signal } = {}) {
      return new Promise((resolve, reject) => {
        const msgId = nextId++;
        queue.push({ msgId, action, data, resolve, reject });
        signal?.addEventListener("abort", () => abort(msgId), { once: true });
        if (queue.length === 1) runNext();
      });
    },

    /** The action running in the worker, or null. */
    getRunningAction() {
      return queue[0]?.action ?? null;
    },

    /** Listener fires when a call starts and when the worker becomes idle. */
    onRunningChange(listener) {
      runningListeners.add(listener);
      return () => runningListeners.delete(listener);
    },

    // Install a plugin at runtime (micropip in the worker), then adopt the refreshed
    // capability catalog the worker returns so solver tabs and operation menus update
    // live. `data` is { wheelRefs, pyodidePackages }.
    async installPlugin(data) {
      const catalog = await this.call("installPlugin", data);
      if (catalog) {
        state = { ...state, pluginCatalog: catalog };
        notify();
      }
      return catalog;
    },

    // Raise KeyboardInterrupt inside the running Python operation. Returns false
    // when the interrupt buffer is unavailable (caller should restart instead).
    interrupt,

    /** Stop the running call: interrupt it, or restart the worker if that is not enough. */
    stop,

    restart: () => restart(),

    terminate() {
      worker?.terminate();
      worker = null;
    },
  };
}

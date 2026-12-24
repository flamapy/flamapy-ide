import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createWorkerClient } from "./workerClient";

const ASSETS = { loader: "l", bridge: "b", pyodide: "p/", wheels: "w/" };

// A controllable stand-in for the Pyodide Worker.
class FakeWorker {
  constructor() {
    this.booted = null;
    this.posted = []; // after the boot message
    this.terminated = false;
    this.onmessage = null;
  }
  postMessage(message) {
    if (message.command === "boot") this.booted = message;
    else this.posted.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  emit(data) {
    this.onmessage?.({ data });
  }
}

function makeClient() {
  const workers = [];
  const client = createWorkerClient({
    assets: () => ASSETS,
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  client.start();
  return { client, workers };
}

describe("createWorkerClient", () => {
  it("sends the calls one at a time, in order", async () => {
    const { client, workers } = makeClient();
    const running = [];
    client.onRunningChange(() => running.push(client.getRunningAction()));
    const first = client.call("validateModel", { code: "a" });
    const second = client.call("getFeatures");
    expect(workers[0].posted.map((message) => message.action)).toEqual(["validateModel"]);
    workers[0].emit({ msgId: workers[0].posted[0].msgId, results: { valid: true } });
    await expect(first).resolves.toEqual({ valid: true });
    workers[0].emit({ msgId: workers[0].posted[1].msgId, results: ["f1"] });
    await expect(second).resolves.toEqual(["f1"]);
    expect(running).toEqual(["validateModel", "getFeatures", null]);
  });

  it("drops a waiting call when its signal aborts", async () => {
    const { client, workers } = makeClient();
    const controller = new AbortController();
    const first = client.call("getFeatures");
    const waiting = client.call("getConfigurationDistribution", undefined, { signal: controller.signal });
    controller.abort();
    await expect(waiting).rejects.toThrow("KeyboardInterrupt");
    workers[0].emit({ msgId: workers[0].posted[0].msgId, results: [] });
    await first;
    expect(workers[0].posted).toHaveLength(1);
  });

  it("restarts by itself when Python runs out of memory, and says why", async () => {
    const { client, workers } = makeClient();
    workers[0].emit({ status: "loaded" });
    const chart = client.call("getConfigurationDistribution");
    const waiting = client.call("getFeatures");
    workers[0].emit({ msgId: workers[0].posted[0].msgId, error: "Traceback (most recent call last):\n  File\nMemoryError\n" });
    for (const call of [chart, waiting]) {
      await expect(call).rejects.toMatchObject({
        name: "EngineRestartError",
        message: expect.stringMatching(/ran out of memory.*your model is kept/),
      });
    }
    expect(workers).toHaveLength(2);
    expect(workers[0].terminated).toBe(true);
  });

  it("rejects a call when the worker reports an error for it", async () => {
    const { client, workers } = makeClient();
    const pending = client.call("executeFacadeOperation", { name: "x" });
    const [message] = workers[0].posted;
    workers[0].emit({ msgId: message.msgId, action: message.action, error: "boom" });
    await expect(pending).rejects.toThrow("boom");
  });

  it("exposes the loaded state and notifies subscribers", () => {
    const { client, workers } = makeClient();
    const listener = vi.fn();
    client.onStateChange(listener);
    expect(client.getState().isLoaded).toBe(false);
    workers[0].emit({ status: "loaded", pluginsConfig: { core: {} }, pluginCatalog: { ops: 1 } });
    expect(client.getState()).toEqual({
      isLoaded: true,
      loadError: null,
      pluginsConfig: { core: {} },
      pluginCatalog: { ops: 1 },
    });
    expect(listener).toHaveBeenCalledOnce();
  });

  it("says why flamapy could not start, until a restart", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { client, workers } = makeClient();
    const listener = vi.fn();
    client.onStateChange(listener);
    const waiting = client.call("getFeatures");
    workers[0].emit({
      status: "error",
      exception: new Error("Traceback (most recent call last):\n  File\nImportError: no flamapy\n"),
    });
    await expect(waiting).rejects.toThrow("ImportError: no flamapy");
    expect(client.getState()).toMatchObject({ isLoaded: false, loadError: "ImportError: no flamapy" });
    expect(listener).toHaveBeenCalledOnce();
    client.restart();
    expect(client.getState().loadError).toBeNull();
    workers[1].onerror({});
    expect(client.getState().loadError).toMatch(/could not be loaded/);
    vi.restoreAllMocks();
  });

  it("restart terminates the worker, rejects pendings and spawns a fresh worker", async () => {
    const { client, workers } = makeClient();
    workers[0].emit({ status: "loaded" });
    const orphan = client.call("getFeatures");
    client.restart();
    await expect(orphan).rejects.toThrow(/is restarting/);
    expect(workers[0].terminated).toBe(true);
    expect(workers).toHaveLength(2);
    expect(client.getState().isLoaded).toBe(false);
  });

  it("installPlugin adopts the refreshed catalog", async () => {
    const { client, workers } = makeClient();
    const install = client.installPlugin({ wheelRefs: ["x.whl"] });
    const [message] = workers[0].posted;
    expect(message.action).toBe("installPlugin");
    workers[0].emit({ msgId: message.msgId, action: "installPlugin", results: { ops: 2 } });
    await install;
    expect(client.getState().pluginCatalog).toEqual({ ops: 2 });
  });

  it("interrupt returns false without a SharedArrayBuffer (fallback to restart)", () => {
    const { client } = makeClient();
    // vitest node env is not cross-origin isolated, so no interrupt buffer exists.
    expect(client.interrupt()).toBe(false);
  });

  it("does not restart for a refusal that mentions memory", async () => {
    const { client, workers } = makeClient();
    const call = client.call("executeFacadeOperation");
    const error =
      "Traceback (most recent call last):\n  File\nflamapy.core.exceptions.NoCompatibleBackendError: it may run out of memory.\n";
    workers[0].emit({ msgId: workers[0].posted[0].msgId, error });
    await expect(call).rejects.toThrow("it may run out of memory.");
    expect(workers).toHaveLength(1);
  });

  it("stop restarts the worker when the running call cannot be interrupted", async () => {
    const { client, workers } = makeClient();
    client.stop();
    expect(workers).toHaveLength(1); // nothing to stop
    const call = client.call("executeFacadeOperation");
    client.stop();
    await expect(call).rejects.toThrow(/^Operation interrupted/);
    expect(workers).toHaveLength(2);
  });

  describe("with an interrupt buffer", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.stubGlobal("crossOriginIsolated", true);
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it("stop interrupts, and restarts only a call that does not react", async () => {
      const { client, workers } = makeClient();
      const [{ buffer }] = workers[0].posted;
      const python = client.call("a");
      const compiled = client.call("b");
      client.stop();
      expect(buffer[0]).toBe(2);
      workers[0].emit({ msgId: workers[0].posted[1].msgId, error: "KeyboardInterrupt" });
      await expect(python).rejects.toThrow("KeyboardInterrupt");
      expect(buffer[0]).toBe(0); // not for the next call
      vi.advanceTimersByTime(5000);
      expect(workers).toHaveLength(1);

      client.stop();
      vi.advanceTimersByTime(5000);
      await expect(compiled).rejects.toThrow(/^Operation interrupted/);
      expect(workers).toHaveLength(2);
    });
  });

  it("boots the worker with the host's addresses and the user's plugin choices, re-read on restart", () => {
    const workers = [];
    let choices = {};
    const client = createWorkerClient({
      assets: () => ASSETS,
      pluginChoices: () => choices,
      createWorker: () => {
        workers.push(new FakeWorker());
        return workers.at(-1);
      },
    });
    client.start();
    choices = { z3: false, sdd: true };
    client.restart();
    expect(workers.map((worker) => worker.booted)).toEqual([
      { command: "boot", assets: ASSETS, pluginChoices: {} },
      { command: "boot", assets: ASSETS, pluginChoices: { z3: false, sdd: true } },
    ]);
  });
});

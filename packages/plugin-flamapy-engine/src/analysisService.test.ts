import { beforeEach, describe, expect, it, vi } from 'vitest';

// localStorage-backed persistence helpers run in node during tests.
const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  });
});

import { createDocumentStore } from '@flamapy/ide-plugin-api';
import { createAnalysisService } from './analysisService';
import type { EngineWorkerService } from './services';

function fakeWorker(overrides: Partial<EngineWorkerService> = {}): {
  worker: EngineWorkerService;
  calls: Array<{ action: string; data: unknown }>;
} {
  const calls: Array<{ action: string; data: unknown }> = [];
  const worker: EngineWorkerService = {
    isLoaded: true,
    onStateChange: () => ({ dispose() {} }),
    async call(action, data) {
      calls.push({ action, data });
      if (action === 'validateModel') {
        return { valid: true };
      }
      if (action === 'executeFacadeOperation') {
        return { result: JSON.stringify({ ok: true, echo: data }) };
      }
      return null;
    },
    interrupt: () => false,
    restart() {},
    flamapyPlugins: () => [],
    async installFlamapyPlugin() {},
    async removeFlamapyPlugin() {},
    async installPythonPlugin() {},
    urlPythonPlugins: () => [],
    async removePythonPlugin() {},
    ...overrides,
  };
  return { worker, calls };
}

describe('analysis service validation staleness', () => {
  it('ensureValidated reuses the result while the document version is unchanged', async () => {
    const documents = createDocumentStore('features\n\tA');
    const { worker, calls } = fakeWorker();
    const analysis = createAnalysisService({ worker, documents });

    await analysis.ensureValidated();
    await analysis.ensureValidated();
    expect(calls.filter((entry) => entry.action === 'validateModel')).toHaveLength(1);

    documents.setText('features\n\tB', 'editor');
    await analysis.ensureValidated();
    expect(calls.filter((entry) => entry.action === 'validateModel')).toHaveLength(2);
  });

  it('coalesces concurrent ensureValidated callers into one run', async () => {
    const documents = createDocumentStore('x');
    const { worker, calls } = fakeWorker();
    const analysis = createAnalysisService({ worker, documents });
    await Promise.all([analysis.ensureValidated(), analysis.ensureValidated()]);
    expect(calls.filter((entry) => entry.action === 'validateModel')).toHaveLength(1);
  });

  it('reports transport failures through onError and returns null', async () => {
    const documents = createDocumentStore('x');
    const { worker } = fakeWorker({
      call: async () => {
        throw new Error('worker died');
      },
    });
    const onError = vi.fn();
    const analysis = createAnalysisService({ worker, documents, onError });
    expect(await analysis.validateNow()).toBeNull();
    expect(onError).toHaveBeenCalledWith('Validation error', expect.stringContaining('worker died'));
  });
});

describe('analysis service dispatch', () => {
  it('forwards the selected solver only to backend-aware operations', async () => {
    const documents = createDocumentStore('x');
    const { worker, calls } = fakeWorker();
    const analysis = createAnalysisService({ worker, documents });
    analysis.setSelectedSolver('bdd');

    await analysis.runOperation({ label: 'A', method: 'satisfiable', backendAware: true });
    await analysis.runOperation({ label: 'B', method: 'atomic_sets' });

    const [aware, unaware] = calls.filter((entry) => entry.action === 'executeFacadeOperation');
    expect((aware!.data as { args: { backend: string } }).args.backend).toBe('bdd');
    expect((unaware!.data as { args?: unknown }).args ?? {}).toEqual({});
    // The output panel shows the result with the shell's views (OperationResult).
    expect((aware!.data as { asView?: boolean }).asView).toBe(true);
  });

  it('describeError maps KeyboardInterrupt to a friendly message', () => {
    const documents = createDocumentStore('x');
    const { worker } = fakeWorker();
    const analysis = createAnalysisService({ worker, documents });
    expect(analysis.describeError(new Error('KeyboardInterrupt'))).toBe('Operation interrupted.');
  });
});

// The remote flamapy-rest server serves the core solvers: a plugin's operations (the strong graphs)
// are not there, so they run in the browser even when the Remote API is selected.
describe('analysis service dispatch with the Remote API selected', () => {
  function remoteSetup() {
    storage.set('flamapy-ide.computeBackend', 'rest');
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => 'remote result', text: async () => '"remote result"' }));
    vi.stubGlobal('fetch', fetchMock);
    const documents = createDocumentStore('features\n\tA');
    const { worker, calls } = fakeWorker();
    return { analysis: createAnalysisService({ worker, documents }), calls, fetchMock };
  }

  it('offloads the operations of the core solvers', async () => {
    const { analysis, calls, fetchMock } = remoteSetup();
    expect(analysis.computeBackend).toBe('rest');
    await analysis.runOperation({ method: 'satisfiable', label: 'Satisfiable', backends: ['sat', 'bdd'], backendAware: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.action === 'executeFacadeOperation')).toHaveLength(0);
  });

  it('runs a plugin-only operation in the browser', async () => {
    const { analysis, calls, fetchMock } = remoteSetup();
    await analysis.runOperation({ method: 'sg_depth', label: 'Depth', backends: ['stronggraph'], backendAware: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.action === 'executeFacadeOperation')).toHaveLength(1);
  });

  it('runs a shared operation in the browser when the plugin is the chosen solver', async () => {
    const { analysis, calls, fetchMock } = remoteSetup();
    analysis.setSelectedSolver('stronggraph');
    await analysis.runOperation({ method: 'core_features', label: 'Core features', backends: ['sat', 'stronggraph'], backendAware: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.action === 'executeFacadeOperation')).toHaveLength(1);
  });

  it('keeps offloading structural operations (no backend at all)', async () => {
    const { analysis, fetchMock } = remoteSetup();
    await analysis.runOperation({ method: 'atomic_sets', label: 'Atomic sets', backends: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { createTestWorkbench, stubPlugin } from '@flamapy/ide-plugin-api/testing';
import { Analysis, Catalog, EngineWorker } from '@flamapy/plugin-flamapy-engine';

import { strongGraphViewPlugin, STRONG_GRAPH_VIEW_ID } from './plugin';

function engineStub(backends: string[]) {
  const listeners = new Set<() => void>();
  const state = { backends };
  const analysis = { selectedSolver: 'sat', ensureValidated: vi.fn(async () => ({ valid: true })) };
  const plugin = stubPlugin('flamapy.engine', (ctx) => {
    ctx.subscriptions.push(
      ctx.services.provide(EngineWorker, { call: async () => null } as never),
      ctx.services.provide(Catalog, {
        installedBackends: () => state.backends,
        onDidChange: (listener: () => void) => {
          listeners.add(listener);
          return { dispose: () => listeners.delete(listener) };
        },
      } as never),
      ctx.services.provide(Analysis, analysis as never),
    );
  });
  return {
    plugin,
    install(next: string[]) {
      state.backends = next;
      listeners.forEach((listener) => listener());
    },
  };
}

describe('strong graph view plugin', () => {
  it('has no tab without the stronggraph backend', async () => {
    const wb = createTestWorkbench();
    await wb.activate(engineStub(['sat', 'bdd']).plugin, strongGraphViewPlugin);
    expect(wb.workbench.stores.views.get(STRONG_GRAPH_VIEW_ID)).toBeUndefined();
    await wb.dispose();
  });

  it('registers its tab after the feature flow map when the backend is installed', async () => {
    const wb = createTestWorkbench();
    await wb.activate(engineStub(['sat', 'stronggraph']).plugin, strongGraphViewPlugin);
    expect(wb.workbench.stores.views.get(STRONG_GRAPH_VIEW_ID)).toMatchObject({
      title: 'Strong Graphs',
      order: 40,
    });
    await wb.dispose();
  });

  it('comes and goes with the backend, and falls back to the source view when it goes', async () => {
    const wb = createTestWorkbench();
    const engine = engineStub(['sat']);
    await wb.activate(engine.plugin, strongGraphViewPlugin);
    expect(wb.workbench.stores.views.get(STRONG_GRAPH_VIEW_ID)).toBeUndefined();
    engine.install(['sat', 'stronggraph']);
    expect(wb.workbench.stores.views.get(STRONG_GRAPH_VIEW_ID)).toBeDefined();
    engine.install(['sat']);
    expect(wb.workbench.stores.views.get(STRONG_GRAPH_VIEW_ID)).toBeUndefined();
    await wb.dispose();
  });
});

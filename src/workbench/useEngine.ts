import { useEffect, useState } from 'react';

import {
  Analysis,
  Catalog,
  Configurator,
  EngineWorker,
  type AnalysisService,
  type CatalogService,
  type ConfiguratorService,
  type EngineWorkerService,
  type ValidationResult,
} from '@flamapy/plugin-flamapy-engine';

import type { Workbench } from '@flamapy/ide-plugin-api';

export interface EngineServices {
  worker: EngineWorkerService;
  catalog: CatalogService;
  analysis: AnalysisService;
  configurator: ConfiguratorService;
}

export interface EngineSnapshot {
  services: EngineServices | null;
  isLoaded: boolean;
  /** Why flamapy could not start. */
  loadError: string | null;
  /** An operation has been running for a moment (validation, which follows typing, aside). */
  isBusy: boolean;
  pluginCatalog: unknown;
  validation: ValidationResult | null;
  computeBackend: string | null;
  restApiUrl: string;
  selectedSolver: string;
}

// Quick calls (feature tree, attributes, ...) should not make the Stop button flash.
const BUSY_DELAY_MS = 400;

/**
 * Reactive access to the engine plugin's services for the shell's React components.
 * `services` is null for the first frame (plugins activate in an effect); every other
 * field re-renders the consumer when the engine fires the matching change event.
 */
export function useEngine(workbench: Workbench): EngineSnapshot {
  const [services, setServices] = useState<EngineServices | null>(null);
  const [snapshot, setSnapshot] = useState({
    isLoaded: false,
    loadError: null as string | null,
    pluginCatalog: null as unknown,
    validation: null as ValidationResult | null,
    computeBackend: null as string | null,
    restApiUrl: '',
    selectedSolver: 'auto',
  });

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      workbench.services.whenAvailable(EngineWorker),
      workbench.services.whenAvailable(Catalog),
      workbench.services.whenAvailable(Analysis),
      workbench.services.whenAvailable(Configurator),
    ]).then(([worker, catalog, analysis, configurator]) => {
      if (!cancelled) {
        setServices({ worker, catalog, analysis, configurator });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [workbench]);

  useEffect(() => {
    if (!services) {
      return;
    }
    const { worker, catalog, analysis } = services;
    const read = () => ({
      isLoaded: worker.isLoaded,
      loadError: worker.loadError,
      pluginCatalog: catalog.catalog,
      validation: analysis.validation,
      computeBackend: analysis.computeBackend,
      restApiUrl: analysis.restApiUrl,
      selectedSolver: analysis.selectedSolver,
    });
    setSnapshot(read());
    const refresh = () => setSnapshot(read());
    const subscriptions = [
      worker.onStateChange(refresh),
      catalog.onDidChange(refresh),
      analysis.onValidationChange(refresh),
      analysis.onComputeBackendChange(refresh),
      analysis.onSelectedSolverChange(refresh),
    ];
    return () => {
      for (const subscription of subscriptions) {
        subscription.dispose();
      }
    };
  }, [services]);

  const [isBusy, setIsBusy] = useState(false);
  useEffect(() => {
    if (!services) {
      return;
    }
    const { worker } = services;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const subscription = worker.onRunningChange(() => {
      clearTimeout(timer);
      if (worker.runningAction === null || worker.runningAction === 'validateModel') {
        setIsBusy(false);
      } else {
        timer = setTimeout(() => setIsBusy(true), BUSY_DELAY_MS);
      }
    });
    return () => {
      clearTimeout(timer);
      subscription.dispose();
    };
  }, [services]);

  return { services, isBusy, ...snapshot };
}

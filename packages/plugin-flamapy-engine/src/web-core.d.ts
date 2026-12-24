// Minimal typings for the (JavaScript) @flamapy/web-core package — only the surface the
// engine plugin consumes.
declare module '@flamapy/web-core' {
  export interface WorkerClientState {
    isLoaded: boolean;
    loadError: string | null;
    pluginsConfig: unknown;
    pluginCatalog: unknown;
  }
  export interface WorkerClient {
    start(): void;
    getState(): WorkerClientState;
    onStateChange(listener: (state: WorkerClientState) => void): () => void;
    call(action: string, data?: unknown, options?: { signal?: AbortSignal }): Promise<unknown>;
    getRunningAction(): string | null;
    onRunningChange(listener: () => void): () => void;
    installPlugin(data: {
      wheelRefs?: string[];
      pyodidePackages?: string[];
    }): Promise<unknown>;
    interrupt(): boolean;
    stop(): void;
    restart(): void;
    terminate(): void;
  }
  /** Absolute addresses of what the worker loads; the last two are folders. */
  export interface EngineAssets {
    loader: string;
    bridge: string;
    pyodide: string;
    wheels: string;
  }
  export function createWorkerClient(options: {
    createWorker: () => Worker;
    assets: () => EngineAssets;
    pluginChoices?: () => Record<string, boolean>;
  }): WorkerClient;

  export const WASM: string;
  export const REST: string;
  export const DEFAULT_REST_URL: string;
  export function executeRestOperationWithProvenance(options: {
    baseUrl: string;
    method: string;
    modelText: string;
    args?: Record<string, unknown>;
  }): Promise<{ display: unknown; provenance?: import('@flamapy/ide-plugin-api').ResultProvenance }>;
  export function executeRestOperationWithConfig(options: {
    baseUrl: string;
    method: string;
    modelText: string;
    configMapping: Record<string, unknown>;
    args?: Record<string, unknown>;
  }): Promise<unknown>;

  export const AUTO_SOLVER: string;
  export function solverOptionsFromCatalog(catalog: unknown): Array<{ value: string; label: string }>;
  export function installedBackends(catalog: unknown): string[];
  export function structuralOperationsFromCatalog(catalog: unknown): unknown[];
  export function analysisOperationsForSolver(catalog: unknown, solver: string): unknown[];
}

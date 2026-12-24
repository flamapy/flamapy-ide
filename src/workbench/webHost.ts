import { saveAs } from 'file-saver';
import { createPluginSettings, type HostStorage } from '@flamapy/ide-plugin-api';
import type { FlamapyEngineHost } from '@flamapy/plugin-flamapy-engine';
import type { ConfiguratorHost } from '@flamapy/plugin-configurator';
// Served as they are: the worker script loads the other two itself.
import workerUrl from '@flamapy/web-core/pyodide/webworker.js?url';
import loaderUrl from '@flamapy/web-core/pyodide/flamapy.js?url';
import bridgeUrl from '@flamapy/web-core/pyodide/flamapy_ide.py?url';

// What the packages need from whatever runs them, here a web page. They never touch the
// browser's storage, downloads or this site's addresses themselves, so another host (the
// VS Code extension) only has to provide its own version of this file.

/** localStorage, or memory where the browser refuses it. */
export function createWebStorage(): HostStorage {
  const memory = new Map<string, string>();
  return {
    getItem(key) {
      try {
        return globalThis.localStorage?.getItem(key) ?? memory.get(key) ?? null;
      } catch {
        return memory.get(key) ?? null;
      }
    },
    setItem(key, value) {
      try {
        globalThis.localStorage.setItem(key, value);
      } catch {
        memory.set(key, value);
      }
    },
  };
}

const parsed = (raw: string): string => raw;
const quoted = (raw: string): string => JSON.stringify(raw);

// Where the engine's choices were kept before they became settings of its plugin.
const OLD_ENGINE_KEYS = [
  ['flamapy-ide.computeBackend', 'computeBackend', quoted],
  ['flamapy-ide.restApiUrl', 'restApiUrl', quoted],
  ['flamapy-ide-installed-plugins', 'installedPlugins', parsed],
  ['flamapy-ide-flamapy-plugins', 'flamapyPlugins', parsed],
] as const;

/** Copies the engine choices saved by earlier versions, once. */
export function migrateEngineSettings(storage: HostStorage): void {
  for (const [oldKey, key, encode] of OLD_ENGINE_KEYS) {
    const newKey = `flamapy-ide.flamapy.engine.${key}`;
    const raw = storage.getItem(oldKey);
    if (raw !== null && storage.getItem(newKey) === null) {
      storage.setItem(newKey, encode(raw));
    }
  }
}

export const storage = createWebStorage();
migrateEngineSettings(storage);

/** The shell's own settings (side panels, the Plugins view). */
export const shellSettings = createPluginSettings('shell', storage);

export function saveFile(name: string, data: Blob): void {
  saveAs(data, name);
}

const siteUrl = (path: string): string => new URL(path, globalThis.location.href).href;
const baseUrl = import.meta.env.BASE_URL;

export const engineHost: FlamapyEngineHost = {
  createWorker: () => new Worker(workerUrl),
  assets: () => ({
    loader: siteUrl(loaderUrl),
    bridge: siteUrl(bridgeUrl),
    pyodide: siteUrl(`${baseUrl}pyodide/`),
    wheels: siteUrl(`${baseUrl}flamapy/`),
  }),
  defaultRestUrl: import.meta.env.VITE_REST_API_URL || undefined,
};

export const configuratorHost: ConfiguratorHost = {
  async loadStandaloneZip() {
    const response = await fetch(`${baseUrl}assets/flamapy.conf.zip`);
    if (!response.ok) throw new Error('Failed to load base.zip');
    return response.arrayBuffer();
  },
  finishLabel: import.meta.env.VITE_APPLY_CONFIGURATION_URL ? 'Apply configuration' : undefined,
};

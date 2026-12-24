import type { HostStorage, PluginSettings } from './types';

/** Lasts as long as the page: for tests and hosts without a storage. */
export function createMemoryStorage(): HostStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
  };
}

/**
 * Settings kept in the host's storage, one namespace per plugin id
 * (key layout: `flamapy-ide.<pluginId>.<key>`, JSON-encoded values).
 */
export function createPluginSettings(
  namespace: string,
  storage: HostStorage = createMemoryStorage(),
): PluginSettings {
  const storageKey = (key: string): string => `flamapy-ide.${namespace}.${key}`;
  return {
    get<T>(key: string, fallback: T): T {
      const raw = storage.getItem(storageKey(key));
      if (raw === null) {
        return fallback;
      }
      try {
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    },
    set<T>(key: string, value: T): void {
      storage.setItem(storageKey(key), JSON.stringify(value));
    },
  };
}

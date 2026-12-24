import { describe, expect, it } from 'vitest';
import { createMemoryStorage, createPluginSettings } from '@flamapy/ide-plugin-api';
import loader from '@flamapy/web-core/pyodide/flamapy.js?raw';

import { migrateEngineSettings } from './webHost';

describe('web host', () => {
  it('keeps the engine choices saved by earlier versions', () => {
    const storage = createMemoryStorage();
    storage.setItem('flamapy-ide.computeBackend', 'rest');
    storage.setItem('flamapy-ide.restApiUrl', 'https://example.org');
    storage.setItem('flamapy-ide-installed-plugins', '[{"wheelRefs":["https://x/a.whl"]}]');
    storage.setItem('flamapy-ide-flamapy-plugins', '{"sdd":true}');
    migrateEngineSettings(storage);

    const settings = createPluginSettings('flamapy.engine', storage);
    expect(settings.get('computeBackend', '')).toBe('rest');
    expect(settings.get('restApiUrl', '')).toBe('https://example.org');
    expect(settings.get('installedPlugins', null)).toEqual([{ wheelRefs: ['https://x/a.whl'] }]);
    expect(settings.get('flamapyPlugins', null)).toEqual({ sdd: true });

    settings.set('computeBackend', 'wasm');
    migrateEngineSettings(storage); // the next visit
    expect(settings.get('computeBackend', '')).toBe('wasm');
  });

  it("finds the wheels in the host's folder, also as earlier versions named them", () => {
    const Flamapy = new Function(`${loader}; return Flamapy;`)();
    const engine = new Flamapy({ wheels: 'https://site.org/ide/flamapy/' });
    expect(engine.wheelUrl('a.whl')).toBe('https://site.org/ide/flamapy/a.whl');
    expect(engine.wheelUrl('flamapy/a.whl')).toBe('https://site.org/ide/flamapy/a.whl');
    expect(engine.wheelUrl('https://x.org/a.whl')).toBe('https://x.org/a.whl');
  });
});

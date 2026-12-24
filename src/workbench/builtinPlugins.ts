import type { FlamapyPlugin } from '@flamapy/ide-plugin-api';
import { createFlamapyEnginePlugin } from '@flamapy/plugin-flamapy-engine';
import { graphViewPlugin } from '@flamapy/plugin-view-graph';
import { chartsViewPlugin } from '@flamapy/plugin-view-charts';
import { flowMapViewPlugin } from '@flamapy/plugin-view-flowmap';
import { createConfiguratorPlugin } from '@flamapy/plugin-configurator';

import { configuratorHost, engineHost } from './webHost';

/**
 * First-party plugins compiled into the IDE, activated at workbench startup in
 * dependency order. The remaining view plugins register here as they are extracted
 * from the legacy EditorPage orchestration.
 */
export const builtinPlugins: FlamapyPlugin[] = [
  createFlamapyEnginePlugin(engineHost),
  graphViewPlugin,
  chartsViewPlugin,
  flowMapViewPlugin,
  createConfiguratorPlugin(configuratorHost),
];

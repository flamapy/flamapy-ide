import { createElement, useEffect, useState } from 'react';
import type { Disposable, FlamapyPlugin, PluginContext } from '@flamapy/ide-plugin-api';
import { Analysis, Catalog, EngineWorker, validModelGate } from '@flamapy/plugin-flamapy-engine';
// Direct file import (the web-ui barrel pulls monaco).
// @ts-expect-error untyped JSX
import StrongGraphView from '@flamapy/web-ui/src/StrongGraphView.jsx';

import { version } from '../package.json';

export const STRONG_GRAPH_VIEW_ID = 'flamapy.view.stronggraph';

/** The backend (see the plugin catalog) whose presence turns this view on. */
const BACKEND = 'stronggraph';

/**
 * The strong graphs of the model: requires, excludes and at-least-one among its variable features.
 *
 * It registers while the stronggraph backend is installed (catalog-driven, like the BDD charts), so a
 * deployment without that plugin shows no tab. The graphs are computed when the tab opens.
 */
export const strongGraphViewPlugin: FlamapyPlugin = {
  manifest: {
    id: 'flamapy.view.stronggraph.plugin',
    name: 'Strong Graphs',
    version,
    description:
      'Draws the graphs of strong dependencies and conflicts (requires, excludes, at least one) among the variable features of a model.',
    authors: [{ name: 'flamapy team', url: 'https://flamapy.github.io' }],
    repository: 'https://github.com/flamapy/flamapy-ide',
    homepage: 'https://flamapy.github.io',
    license: 'LGPL-3.0',
    dependencies: ['flamapy.engine'],
  },

  activate(ctx: PluginContext): void {
    const worker = ctx.services.get(EngineWorker);
    const catalog = ctx.services.get(Catalog);
    const analysis = ctx.services.get(Analysis);
    const label = 'Strong Graphs';

    function StrongGraphTab() {
      const [data, setData] = useState<unknown>(null);

      // Recomputed on every open (the view is not keepMounted): the model may have changed.
      useEffect(() => {
        let cancelled = false;
        ctx.shell.output.show(label, 'Computing...');
        worker
          .call('getStrongGraph')
          .then((result) => {
            if (cancelled) return;
            setData(result);
            ctx.shell.output.show(label, 'Done');
          })
          .catch((error) => {
            if (cancelled) return;
            setData({ error: (error as Error).message });
            ctx.shell.output.show(`${label} Error`, (error as Error).message);
          });
        return () => {
          cancelled = true;
        };
      }, []);

      if (data === null) {
        return createElement(
          'div',
          { className: 'flex-1 flex items-center justify-center text-sm text-gray-500 dark:text-gray-400' },
          'Computing…',
        );
      }
      return createElement(StrongGraphView, { data });
    }

    let registration: Disposable | null = null;
    const syncView = () => {
      const installed = catalog.installedBackends().includes(BACKEND);
      if (installed && !registration) {
        registration = ctx.shell.views.register({
          id: STRONG_GRAPH_VIEW_ID,
          title: label,
          order: 40, // after the Feature Flow Map (30)
          component: StrongGraphTab,
          onBeforeOpen: validModelGate(
            analysis,
            'The model is not valid. Fix syntax errors before computing the strong graphs.',
          ),
        });
      } else if (!installed && registration) {
        // Falls back to the source view if this one was active.
        ctx.shell.views.close(STRONG_GRAPH_VIEW_ID);
        registration.dispose();
        registration = null;
      }
    };
    syncView();
    ctx.subscriptions.push(catalog.onDidChange(syncView));
    ctx.subscriptions.push({ dispose: () => registration?.dispose() });
  },
};

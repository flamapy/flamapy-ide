import { createContributionStore, type ContributionStore } from '../contributions';
import { PluginHost, type PluginHostOptions } from '../pluginHost';
import { createServiceRegistry } from '../serviceRegistry';
import type {
  Contributed,
  Disposable,
  DocumentStore,
  FileHandlerDescriptor,
  Marker,
  OperationRun,
  MenuItemDescriptor,
  OperationContribution,
  SaveFile,
  ServiceRegistry,
  ShellApi,
  SidebarPanelDescriptor,
  StatusBarItemDescriptor,
  ToolbarMenuDescriptor,
  ViewDescriptor,
} from '../types';
import type { ReactNode } from 'react';

import { createDocumentStore } from './documentStore';

/**
 * Delegates the React shell fills in each render: plugin-facing shell calls land here so
 * they use the freshest component state. Assigned by EditorPage/Workbench; every field is
 * safe to call before assignment (no-ops).
 */
export interface ShellDelegates {
  showOutput(label: string, result: unknown): void;
  openModal(render: (close: () => void) => ReactNode): void;
  /** Switch the main view (after the descriptor's onBeforeOpen guard passed). */
  setActiveView(id: string): void;
  getActiveView(): string | null;
  /** Show this side panel on its side. */
  showSidebarPanel(id: string): void;
  /** Undo and redo in the text editor. */
  undoText(): void;
  redoText(): void;
}

export interface Workbench {
  host: PluginHost;
  services: ServiceRegistry;
  shell: ShellApi;
  documents: DocumentStore;
  delegates: ShellDelegates;
  stores: {
    views: ContributionStore<ViewDescriptor>;
    sidebarPanels: ContributionStore<SidebarPanelDescriptor>;
    toolbarMenus: ContributionStore<Contributed<ToolbarMenuDescriptor>>;
    /** Items plugins added to the built-in toolbar menus. */
    menuItems: ContributionStore<Contributed<MenuItemDescriptor>>;
    /** Operations plugins added to the built-in toolbar menus. */
    operations: ContributionStore<Contributed<OperationContribution>>;
    statusBarItems: ContributionStore<StatusBarItemDescriptor>;
  };
  problems: {
    /** Markers per source, replaced wholesale by ShellApi.problems.set. */
    get(): ReadonlyMap<string, readonly Marker[]>;
    subscribe(listener: () => void): () => void;
  };
  fileHandlers: {
    /** The handler claiming this extension, longest-extension match first. */
    forExtension(extension: string): FileHandlerDescriptor | undefined;
  };
  commands: {
    /** Ids of the currently registered commands. */
    ids(): string[];
  };
  notifyActiveViewChanged(id: string | null): void;
  /** The shell calls it after showing the result of an operation. */
  notifyOperationRun(run: OperationRun): void;
}

/**
 * The headless core of the IDE shell: the document, the contribution stores, the command
 * bus and the plugin host, with no React. The IDE's `Workbench.jsx` renders it and fills
 * in `delegates`; `@flamapy/ide-plugin-api/testing` drives the very same core in tests.
 */
export function createWorkbench(
  initialText = '',
  options: { host?: PluginHostOptions; saveFile?: SaveFile } = {},
): Workbench {
  const documents = createDocumentStore(initialText, {
    undo: () => delegates.undoText(),
    redo: () => delegates.redoText(),
  });
  const services = createServiceRegistry();

  const views = createContributionStore<ViewDescriptor>();
  const sidebarPanels = createContributionStore<SidebarPanelDescriptor>();
  const toolbarMenus = createContributionStore<Contributed<ToolbarMenuDescriptor>>();
  const menuItems = createContributionStore<Contributed<MenuItemDescriptor>>();
  const operations = createContributionStore<Contributed<OperationContribution>>();
  const statusBarItems = createContributionStore<StatusBarItemDescriptor>();

  const delegates: ShellDelegates = {
    showOutput: () => {},
    openModal: () => {},
    setActiveView: () => {},
    getActiveView: () => null,
    showSidebarPanel: () => {},
    undoText: () => {},
    redoText: () => {},
  };

  const commandHandlers = new Map<string, (args?: unknown) => unknown>();

  const activeViewListeners = new Set<(id: string | null) => void>();
  const runListeners = new Set<(run: OperationRun) => void>();

  const markersBySource = new Map<string, readonly Marker[]>();
  const problemListeners = new Set<() => void>();

  const handlers: FileHandlerDescriptor[] = [];

  const shell: ShellApi = {
    documents,
    views: {
      register: (view) => views.register(view),
      async open(id) {
        const view = views.get(id);
        if (!view) {
          return false;
        }
        if (view.onBeforeOpen) {
          const gate = await view.onBeforeOpen();
          if (!gate.ok) {
            if (gate.message) {
              delegates.showOutput(view.title, gate.message);
            }
            return false;
          }
        }
        delegates.setActiveView(id);
        return true;
      },
      close(id) {
        if (delegates.getActiveView() === id) {
          delegates.setActiveView('source');
        }
      },
      activeViewId: () => delegates.getActiveView(),
      onDidChangeActive(listener): Disposable {
        activeViewListeners.add(listener);
        return { dispose: () => void activeViewListeners.delete(listener) };
      },
    },
    sidebar: {
      register: (panel) => sidebarPanels.register(panel),
      show(id) {
        if (sidebarPanels.get(id)) {
          delegates.showSidebarPanel(id);
        }
      },
    },
    toolbar: {
      registerMenu: (menu) => toolbarMenus.register(menu),
    },
    menus: {
      registerItem: (item) => menuItems.register(item),
    },
    operations: {
      register: (operation) => operations.register(operation),
      onDidRun(listener): Disposable {
        runListeners.add(listener);
        return { dispose: () => void runListeners.delete(listener) };
      },
    },
    statusBar: {
      registerItem: (item) => statusBarItems.register(item),
    },
    commands: {
      register(id, handler): Disposable {
        if (commandHandlers.has(id)) {
          throw new Error(`Command '${id}' is already registered.`);
        }
        commandHandlers.set(id, handler);
        return { dispose: () => void commandHandlers.delete(id) };
      },
      async execute(id, args) {
        const handler = commandHandlers.get(id);
        if (!handler) {
          throw new Error(`Command '${id}' is not registered.`);
        }
        return await handler(args);
      },
    },
    output: {
      show: (label, result) => delegates.showOutput(label, result),
    },
    problems: {
      set(source, markers) {
        markersBySource.set(source, markers);
        for (const listener of problemListeners) {
          listener();
        }
      },
    },
    modals: {
      open: (render) => delegates.openModal(render),
    },
    fileHandlers: {
      register(handler): Disposable {
        handlers.push(handler);
        return {
          dispose() {
            const index = handlers.indexOf(handler);
            if (index >= 0) {
              handlers.splice(index, 1);
            }
          },
        };
      },
    },
    files: {
      async save(name, data) {
        if (!options.saveFile) {
          throw new Error('Files cannot be saved here.');
        }
        await options.saveFile(name, data);
      },
    },
  };

  // Each plugin gets the same shell, except that its menu contributions carry its id, so
  // the toolbar can show which plugin added them.
  const host = new PluginHost(
    (pluginId) => ({
      ...shell,
      toolbar: { registerMenu: (menu) => toolbarMenus.register({ ...menu, pluginId }) },
      menus: { registerItem: (item) => menuItems.register({ ...item, pluginId }) },
      operations: {
        ...shell.operations,
        register: (operation) => operations.register({ ...operation, pluginId }),
      },
    }),
    services,
    options.host,
  );

  return {
    host,
    services,
    shell,
    documents,
    delegates,
    stores: { views, sidebarPanels, toolbarMenus, menuItems, operations, statusBarItems },
    problems: {
      get: () => markersBySource,
      subscribe(listener) {
        problemListeners.add(listener);
        return () => problemListeners.delete(listener);
      },
    },
    fileHandlers: {
      forExtension(extension) {
        // Longest match wins so 'gfm.json' beats 'json'.
        return handlers
          .flatMap((handler) =>
            handler.extensions
              .filter((known) => extension === known || extension.endsWith(`.${known}`) || known === extension)
              .map((known) => ({ handler, length: known.length })),
          )
          .sort((a, b) => b.length - a.length)[0]?.handler;
      },
    },
    commands: {
      ids: () => [...commandHandlers.keys()],
    },
    notifyActiveViewChanged(id) {
      for (const listener of [...activeViewListeners]) {
        listener(id);
      }
    },
    notifyOperationRun(run) {
      for (const listener of [...runListeners]) {
        try {
          listener(run);
        } catch (error) {
          // The operation went well: a plugin that fails with its result must not hide it.
          console.error('A plugin failed with the result of an operation', error);
        }
      }
    },
  };
}

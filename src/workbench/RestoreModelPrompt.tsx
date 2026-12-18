// @ts-expect-error untyped JSX (web-ui); direct file import, the barrel pulls monaco
import Modal from '@flamapy/web-ui/src/ui/Modal.jsx';

/** localStorage key holding the last validated editor content (outside collab sessions). */
export const CACHED_MODEL_KEY = 'flamapy-ide-content';

/** Lines of the cached model shown in the prompt. */
export const PREVIEW_LINES = 8;

/** The model left in this browser by an earlier session, or null when there is none. */
export function readCachedModel(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): string | null {
  const saved = storage?.getItem(CACHED_MODEL_KEY) ?? null;
  return saved && saved.trim() ? saved : null;
}

/** The first lines of the model, with a marker when some are left out. */
export function modelPreview(text: string, maxLines: number = PREVIEW_LINES): string {
  const lines = text.replace(/\s+$/, '').split('\n');
  if (lines.length <= maxLines) return lines.join('\n');
  return [...lines.slice(0, maxLines), `… (${lines.length - maxLines} more lines)`].join('\n');
}

/**
 * Asked when the editor opens on a new model while an earlier one is still cached in this
 * browser: restore it, or start from an empty editor. Starting fresh keeps the cache until
 * the new model is saved over it, so dismissing the prompt by mistake loses nothing.
 */
export function RestoreModelPrompt({
  cachedModel,
  onRestore,
  onDiscard,
}: {
  cachedModel: string;
  onRestore(): void;
  onDiscard(): void;
}) {
  return (
    <Modal title="Restore your last model?" maxWidth="max-w-lg" onClose={onDiscard}>
      <p className="text-sm text-gray-700 dark:text-gray-300 mb-3">
        This browser still holds the model you were working on last time. Restore it, or start
        with an empty editor.
      </p>
      <pre
        aria-label="Cached model preview"
        className="text-xs font-mono bg-gray-100 dark:bg-gray-900 text-gray-800 dark:text-gray-200 rounded-md p-3 max-h-48 overflow-auto whitespace-pre"
      >
        {modelPreview(cachedModel)}
      </pre>
      <div className="pt-4 flex justify-end gap-2">
        <button
          type="button"
          className="px-4 py-1.5 bg-gray-200 dark:bg-gray-600 text-gray-800 dark:text-gray-100 text-sm font-medium rounded-md hover:bg-gray-300 dark:hover:bg-gray-500"
          onClick={onDiscard}
        >
          Start new model
        </button>
        <button
          type="button"
          autoFocus
          className="px-4 py-1.5 bg-accent text-white text-sm font-medium rounded-md hover:opacity-90"
          onClick={onRestore}
        >
          Restore
        </button>
      </div>
    </Modal>
  );
}

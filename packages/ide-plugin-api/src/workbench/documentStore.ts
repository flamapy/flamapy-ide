import type { Disposable, DocumentChange, DocumentStore, TextEdit } from '../types';

/**
 * The shell-owned UVL document: the single source of truth for the model text.
 *
 * Monaco (the source view) writes with origin 'editor'; imports, share-link restores and
 * plugins write with their own origins so consumers can tell their echo from foreign
 * edits. Persistence to localStorage stays a caller concern (the shell
 * already persists on validation and collab sessions must not persist locally).
 */
export function createDocumentStore(
  initialText = '',
  history: Pick<DocumentStore, 'undo' | 'redo'> = { undo() {}, redo() {} },
): DocumentStore {
  let text = initialText;
  let version = 0;
  let dirty = false;
  const listeners = new Set<(change: DocumentChange) => void>();

  function write(nextText: string, origin: string, edits?: readonly TextEdit[]): void {
    if (nextText === text) {
      return;
    }
    text = nextText;
    version += 1;
    dirty = true;
    const change: DocumentChange = { text, version, origin, ...(edits && { edits }) };
    for (const listener of [...listeners]) {
      listener(change);
    }
  }

  return {
    getText: () => text,
    get version() {
      return version;
    },
    get dirty() {
      return dirty;
    },
    setText(nextText: string, origin: string): void {
      write(nextText, origin);
    },
    applyEdits(edits, origin): void {
      const ordered = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
      let result = '';
      let at = 0;
      for (const { start, end, newText } of ordered) {
        if (start < at || end < start || end > text.length) {
          throw new RangeError('The edits overlap, or are outside of the text.');
        }
        result += text.slice(at, start) + newText;
        at = end;
      }
      write(result + text.slice(at), origin, ordered);
    },
    undo: () => history.undo(),
    redo: () => history.redo(),
    markSaved(): void {
      dirty = false;
    },
    onDidChange(listener: (change: DocumentChange) => void): Disposable {
      listeners.add(listener);
      return { dispose: () => void listeners.delete(listener) };
    },
  };
}

import { events } from './events';

/*
 * What is done with files: into Google Drive (`windland drive`), into a folder that Windows asks for
 * (`windland put`), or another format (`windland convert`). The bar says what, when files are dropped on it; the toast widget runs the
 * helper and shows a card (toast/FileCard.tsx), so that it is still there when the bar's panel is gone.
 */
const EVENT = 'windland:files';

/** As the helper describes a file (describe in helper/src/picked.rs). */
export interface FileAbout {
  name: string;
  size: number;
  kind: string;
}

/** An account of Google Drive. */
export interface Drive {
  id: string;
  name: string;
}

/** Which files, as the helper takes them (helper/src/picked.rs). */
export type Files = string[];
/** `account`: its id, or "any" to be asked when there are several. */
export type FileTask = { kind: 'drive'; files: Files; account: string } | { kind: 'put'; files: Files; how: 'copy' | 'move' } | { kind: 'convert'; files: Files };

export function startFileTask(task: FileTask) {
  void events()
    .then(api => api?.emit(EVENT, task))
    .catch(() => {});
}

/** In the toast widget. Returns a function that stops listening. */
export function onFileTask(callback: (task: FileTask) => void): () => void {
  let stop: (() => void) | undefined;
  let cancelled = false;
  void events()
    .then(api => api?.listen<FileTask>(EVENT, event => callback(event.payload)))
    .then(unlisten => (cancelled ? unlisten?.() : (stop = unlisten)))
    .catch(() => {});
  return () => {
    cancelled = true;
    stop?.();
  };
}

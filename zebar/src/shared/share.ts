import { events } from './events';

/*
 * Files to a phone and back, by QR code (`windland share`, helper/src/share.rs). The launcher
 * says what to share. The toast widget runs the helper and shows the code, so that it is still
 * there when the launcher has closed (toast/ShareCard.tsx).
 */
const EVENT = 'windland:share';

/** In the launcher: what comes after `windland share`, without the language ("receive", "send copied", ...). */
export function startShare(...args: string[]) {
  void events()
    .then(api => api?.emit(EVENT, args))
    .catch(() => {});
}

/** In the toast widget. Returns a function that stops listening. */
export function onShare(callback: (args: string[]) => void): () => void {
  let stop: (() => void) | undefined;
  let cancelled = false;
  void events()
    .then(api => api?.listen<string[]>(EVENT, event => callback(event.payload)))
    .then(unlisten => (cancelled ? unlisten?.() : (stop = unlisten)))
    .catch(() => {});
  return () => {
    cancelled = true;
    stop?.();
  };
}

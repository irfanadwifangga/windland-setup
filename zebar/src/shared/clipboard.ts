import { useEffect } from 'react';
import { watchScript } from './scripts';

/**
 * Keeps `windland clipboard watch` running while the bar runs, so the launcher's clipboard
 * history fills up. It prints nothing; the launcher asks the helper for the list itself.
 */
export function useClipboardWatch() {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    watchScript<unknown>('clipboard', () => {})
      .then(kill => (cancelled ? kill() : (stop = kill)))
      .catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
}

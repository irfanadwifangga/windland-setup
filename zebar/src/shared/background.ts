import { useEffect } from 'react';
import { watchScript } from './scripts';

/**
 * Keeps a helper running for as long as the bar does that needs nothing else from it:
 * - `windland clipboard watch` fills the launcher's clipboard history;
 * - `windland windows watch` opens apps full and keeps them behind the tiles in front of them.
 */
export function useBackground(script: 'clipboard' | 'windows') {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    watchScript<unknown>(script, () => {})
      .then(kill => (cancelled ? kill() : (stop = kill)))
      .catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [script]);
}

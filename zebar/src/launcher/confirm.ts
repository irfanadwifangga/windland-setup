import { useCallback, useRef } from 'react';

const WITHIN_MS = 4000;

/** For what cannot be undone: true the second time in a row that the same thing is asked for, soon after the first. */
export function useConfirm() {
  const asked = useRef<{ what: string; at: number } | null>(null);
  return useCallback((what: string) => {
    const last = asked.current;
    const isSecond = last?.what === what && Date.now() - last.at <= WITHIN_MS;
    asked.current = isSecond ? null : { what, at: Date.now() };
    return isSecond;
  }, []);
}

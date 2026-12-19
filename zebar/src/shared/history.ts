import { useEffect, useRef, useState } from 'react';

/** How much history to keep (and draw). */
export const HISTORY_WINDOW_MS = 5 * 60 * 1000;
/** One point every 3 s = 100 points per graph. */
export const SAMPLE_EVERY_MS = 3000;

export interface Sample {
  t: number;
  v: number;
}

const storageKey = (name: string) => `windland:history:${name}`;

function load(name: string): Sample[] {
  try {
    const raw = localStorage.getItem(storageKey(name));
    const samples = raw ? (JSON.parse(raw) as Sample[]) : [];
    const cutoff = Date.now() - HISTORY_WINDOW_MS;
    return samples.filter(s => s.t >= cutoff);
  } catch {
    return [];
  }
}

function save(name: string, samples: Sample[]) {
  try {
    localStorage.setItem(storageKey(name), JSON.stringify(samples));
  } catch {
    // Storage full or unavailable: history just lives in memory.
  }
}

/**
 * Rolling 5-minute history of a value.
 *
 * The bar is always running, so it records (`record: true`) and saves to localStorage.
 * The sidebar is created fresh on every open: it starts from the saved history when the
 * widgets share storage, follows the bar's writes through the `storage` event, and keeps
 * sampling on its own so the graph still fills if storage is not shared.
 */
export function useHistory(name: string, value: number | undefined, { record }: { record: boolean }) {
  const [samples, setSamples] = useState<Sample[]>(() => load(name));
  const latest = useRef(value);
  latest.current = value;

  // Sample on a fixed clock so a steady value still produces points.
  useEffect(() => {
    const id = window.setInterval(() => {
      const v = latest.current;
      if (v === undefined) return;
      setSamples(current => {
        const cutoff = Date.now() - HISTORY_WINDOW_MS;
        const next = [...current.filter(s => s.t >= cutoff), { t: Date.now(), v }];
        if (record) save(name, next);
        return next;
      });
    }, SAMPLE_EVERY_MS);
    return () => window.clearInterval(id);
  }, [name, record]);

  // Pick up the bar's writes (only fires in other windows of the same origin).
  useEffect(() => {
    if (record) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey(name)) return;
      const fromBar = load(name);
      setSamples(current => (fromBar.length > current.length ? fromBar : current));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [name, record]);

  return samples;
}

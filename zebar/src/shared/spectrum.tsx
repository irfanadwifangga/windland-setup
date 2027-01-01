import { useEffect, useState } from 'react';
import { watchScript } from './scripts';

/**
 * What one app plays (the media card's session id, e.g. "AIMP.exe"), as bands of 0..1 from low
 * to high (`windland audio watch <app>`, about 30 lines a second). Only that app's sound, so a
 * video in the browser does not move AIMP's bars. Null `app` (nothing playing) stops it.
 */
export function useSpectrum(app: string | null): number[] | null {
  const [bands, setBands] = useState<number[] | null>(null);
  useEffect(() => {
    // The bars of the app before are not this one's, and an app that Windows cannot hear (ASIO
    // output) would never replace them.
    setBands(null);
    if (!app) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    watchScript<{ ok: boolean; bands?: number[] }>('audio', result => {
      if (!result.ok || !result.bands) return;
      const fresh = result.bands;
      // Keep the silent state (null) stable, so the card does not flicker empty bars.
      setBands(current => (fresh.some(value => value > 0) ? fresh : current && current.some(value => value > 0) ? fresh : null));
    }, [app])
      .then(kill => (cancelled ? kill() : (stop = kill)))
      .catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [app]);
  return bands;
}

/** `count` values from `bands`: the loudest of each group, so a few bars still move. */
export function groupBands(bands: number[], count: number): number[] {
  if (bands.length <= count) return bands;
  const size = bands.length / count;
  return Array.from({ length: count }, (_, i) => Math.max(...bands.slice(Math.floor(i * size), Math.floor((i + 1) * size))));
}

/** True when there is something to draw (the app is heard). ASIO output, for one, is not. */
export function hasSound(bands: number[] | null): bands is number[] {
  return !!bands && bands.some(value => value > 0);
}

/** A row of bars, one per band, growing from the bottom. */
export function Spectrum({ bands, count, className = '' }: { bands: number[] | null; count: number; className?: string }) {
  const values = groupBands(bands ?? [], count);
  return (
    <span className={`spectrum ${className}`} aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="spectrum-bar" style={{ transform: `scaleY(${Math.max(0.08, values[i] ?? 0)})` }} />
      ))}
    </span>
  );
}

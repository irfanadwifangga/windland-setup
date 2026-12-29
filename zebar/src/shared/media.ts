import { useEffect, useState } from 'react';
import type { MediaSession } from 'zebar';
import { useMediaWatch } from './mediaWatch';
import { runScript } from './scripts';

interface ArtResult {
  ok: boolean;
  title?: string;
  dataUrl?: string;
}

/** Covers already fetched this session, keyed by track. Shared by every caller in this widget. */
const cache = new Map<string, string | null>();

/** A bare "data:image/jpeg;base64," means the player sent an empty image. */
const isPicture = (dataUrl: string | undefined): dataUrl is string => !!dataUrl && !dataUrl.endsWith('base64,');

/**
 * Album art (or video thumbnail) of the current track, as a data: URL.
 * `windland media watch` pushes the cover as soon as the player publishes it. Asking once on
 * a track change (and once more after 1.5 s) stays as a fallback for when the watch is not
 * running or the cover was already there before the watch started.
 * Returns null while loading or when the player has no art.
 */
export function useAlbumArt(session: MediaSession | null) {
  const key = session ? `${session.sessionId}|${session.title}|${session.artist}` : '';
  const [art, setArt] = useState<string | null>(() => cache.get(key) ?? null);
  const watch = useMediaWatch();

  // A cover from the watch counts when it belongs to the track this session shows.
  useEffect(() => {
    const pushed = watch.art;
    if (!session || !pushed?.ok || !isPicture(pushed.dataUrl)) return;
    if (pushed.title !== (session.title ?? '') || pushed.artist !== (session.artist ?? '')) return;
    cache.set(key, pushed.dataUrl);
    setArt(pushed.dataUrl);
  }, [watch.art, key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!key) {
      setArt(null);
      return;
    }
    if (cache.has(key)) {
      setArt(cache.get(key) ?? null);
      if (cache.get(key)) return;
    } else {
      setArt(null);
    }

    let cancelled = false;
    const timers: number[] = [];

    async function load(attempt: number) {
      try {
        const result = await runScript<ArtResult>('media', ['art']);
        if (cancelled) return;
        if (result.ok && isPicture(result.dataUrl)) {
          cache.set(key, result.dataUrl);
          setArt(result.dataUrl);
          return;
        }
      } catch {
        // Helper missing or failed: no art, nothing else breaks.
      }
      if (cancelled) return;
      if (attempt === 0) timers.push(window.setTimeout(() => void load(1), 1500));
      else if (!cache.get(key)) cache.set(key, null);
    }

    void load(0);
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, [key]);

  return art;
}

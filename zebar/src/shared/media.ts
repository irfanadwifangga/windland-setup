import { useEffect, useState } from 'react';
import type { MediaSession } from 'zebar';
import { runScript } from './scripts';

interface ArtResult {
  ok: boolean;
  title?: string;
  dataUrl?: string;
}

/** Covers already fetched this session, keyed by track. Shared by every caller in this widget. */
const cache = new Map<string, string | null>();

/**
 * Album art (or video thumbnail) of the current track, as a data: URL.
 * Players often publish the title before the thumbnail, so a miss is retried once.
 * Returns null while loading or when the player has no art.
 */
export function useAlbumArt(session: MediaSession | null) {
  const key = session ? `${session.sessionId}|${session.title}|${session.artist}` : '';
  const [art, setArt] = useState<string | null>(() => cache.get(key) ?? null);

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
        // A bare "data:image/jpeg;base64," means the player sent an empty image.
        if (result.ok && result.dataUrl && !result.dataUrl.endsWith('base64,')) {
          cache.set(key, result.dataUrl);
          setArt(result.dataUrl);
          return;
        }
      } catch {
        // Helper missing or failed: no art, nothing else breaks.
      }
      if (cancelled) return;
      if (attempt === 0) timers.push(window.setTimeout(() => void load(1), 1500));
      else cache.set(key, null);
    }

    void load(0);
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, [key]);

  return art;
}

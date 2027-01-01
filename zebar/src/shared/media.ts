import { useEffect, useRef, useState } from 'react';
import type { MediaOutput, MediaSession } from 'zebar';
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

const TRACK_CHANGE_MS = 4000;

/**
 * The session for a few seconds after its track changed, else null. Not on start-up, not for
 * pause/resume, and not while `hold` (quiet mode).
 */
export function useTrackChange(session: MediaSession | null, hold: boolean): MediaSession | null {
  const track = session?.title ? `${session.sessionId}|${session.title}|${session.artist}` : null;
  const playing = session?.isPlaying ?? false;
  const last = useRef<string | null>(null);
  const [changed, setChanged] = useState<string | null>(null);

  useEffect(() => {
    if (!track) return;
    const previous = last.current;
    last.current = track;
    if (previous !== null && previous !== track && playing && !hold) setChanged(track);
  }, [track, playing, hold]);

  useEffect(() => {
    if (!changed) return;
    const id = window.setTimeout(() => setChanged(null), TRACK_CHANGE_MS);
    return () => window.clearTimeout(id);
  }, [changed]);

  return changed !== null && changed === track ? session : null;
}

const FOLLOW_KEY = 'windland:media:follow';
const followListeners = new Set<(app: string | null) => void>();

function readFollowed() {
  try {
    return localStorage.getItem(FOLLOW_KEY);
  } catch {
    return null;
  }
}

/**
 * The app picked on the media card when several play (its sessionId, e.g. "AIMP.exe"), or null
 * for the automatic choice. Kept in localStorage; the helper gets a copy (`windland media follow`)
 * so the seek bar and the volume follow the same app.
 */
export function useFollowedApp() {
  const [app, setApp] = useState<string | null>(readFollowed);
  useEffect(() => {
    followListeners.add(setApp);
    const onStorage = (event: StorageEvent) => event.key === FOLLOW_KEY && setApp(event.newValue);
    window.addEventListener('storage', onStorage);
    return () => {
      followListeners.delete(setApp);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return app;
}

/** Picks the app to show (null = automatic) and tells the helper. */
export function followApp(app: string | null) {
  try {
    if (app) localStorage.setItem(FOLLOW_KEY, app);
    else localStorage.removeItem(FOLLOW_KEY);
  } catch {
    // no storage: only this session follows
  }
  followListeners.forEach(listener => listener(app));
  runScript('media', ['follow', app ?? 'auto']).catch(() => {});
}

/** Gives the helper the stored pick again (it may have been reset); call once at start. */
export function syncFollowedApp() {
  followApp(readFollowed());
}

/**
 * The session to show: the app picked on the card (`followed`) while it has a session; else
 * Windows' "current" one when it is playing, else the first one that is playing (Windows often
 * keeps a paused browser tab current while AIMP or Spotify plays), else the current one.
 * Same rule as `pick` in helper/src/media.rs, so the card, the seek bar and the volume all
 * follow the same app.
 */
export function shownSession(media: MediaOutput | null | undefined, followed: string | null = null): MediaSession | null {
  if (!media) return null;
  const picked = followed ? media.allSessions.find(session => session.sessionId === followed) : undefined;
  if (picked) return picked;
  const current = media.currentSession ?? null;
  if (current?.isPlaying) return current;
  return media.allSessions.find(session => session.isPlaying) ?? current;
}

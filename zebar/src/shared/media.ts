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

/** The watch has spoken about a new track by then. */
const COVER_MS = 3000;

/** A bare "data:image/jpeg;base64," means the player sent an empty image. */
const isPicture = (dataUrl: string | undefined): dataUrl is string => !!dataUrl && !dataUrl.endsWith('base64,');

/**
 * Album art (or video thumbnail) of the current track, as a data: URL, or null without one.
 * `windland media watch` pushes it as soon as the player has it, and again when it gets a better
 * one. Meanwhile the cover of the track before stays. When the watch does not run, `windland media
 * art` is asked. Not sooner: until then it may give the one of the track before.
 */
export function useAlbumArt(session: MediaSession | null) {
  const key = session ? `${session.sessionId}|${session.title}|${session.artist}` : '';
  const [art, setArt] = useState<string | null>(() => cache.get(key) ?? null);
  const watch = useMediaWatch();

  // What the watch says counts when it is about the track this session shows.
  useEffect(() => {
    const pushed = watch.art;
    if (!session || pushed?.title !== (session.title ?? '') || pushed.artist !== (session.artist ?? '')) return;
    if (isPicture(pushed.dataUrl) || !cache.has(key)) cache.set(key, isPicture(pushed.dataUrl) ? pushed.dataUrl : null);
    setArt(cache.get(key) ?? null);
  }, [watch.art, key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const known = cache.get(key);
    if (!key || known !== undefined) {
      setArt(known ?? null);
      return;
    }
    let cancelled = false;
    async function ask() {
      const answer = await runScript<ArtResult>('media', ['art']).catch(() => null);
      if (cancelled) return;
      // The watch, or the same question from elsewhere in the bar, may have been faster.
      if (!cache.has(key)) cache.set(key, isPicture(answer?.dataUrl) ? answer.dataUrl : null);
      setArt(cache.get(key) ?? null);
    }
    const id = window.setTimeout(() => void ask(), COVER_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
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

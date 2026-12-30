import { useCallback, useEffect, useRef, useState } from 'react';
import { runScript } from './scripts';

interface AppVolumeResult {
  ok: boolean;
  app?: string;
  volume?: number;
  muted?: boolean;
  error?: string;
}

export interface AppVolume {
  /** App id as Windows reports it ("AIMP.exe", "Spotify.exe", "Chrome", ...). */
  app: string;
  volume: number;
  muted: boolean;
}

/** Re-read now and then, in case the volume was changed in the app or in Windows' mixer. */
const REFRESH_MS = 4000;
/** Drag updates closer together than this are merged into one. */
const SEND_EVERY_MS = 80;

const args = (...rest: string[]) => ['app', 'current', ...rest];

/**
 * Volume of the app the media card shows (`windland volume app current`), not of the speakers.
 * `key` changes with the track, so a switch to another player is picked up at once.
 * null while unknown or when the app plays no sound Windows can see: then the card falls back
 * to the device volume.
 */
export function useAppVolume(key: string | null) {
  const [state, setState] = useState<AppVolume | null>(null);
  const pending = useRef<number | null>(null);
  const timer = useRef<number | null>(null);

  const apply = (result: AppVolumeResult) => {
    if (result.ok && result.app && typeof result.volume === 'number') {
      setState({ app: result.app, volume: result.volume, muted: !!result.muted });
    } else {
      setState(null);
    }
  };

  const refresh = useCallback(async () => {
    if (pending.current !== null) return; // a drag is in progress: its value wins
    try {
      apply(await runScript<AppVolumeResult>('volume', args()));
    } catch {
      setState(null);
    }
  }, []);

  useEffect(() => {
    if (!key) return setState(null);
    void refresh();
    const id = window.setInterval(() => void refresh(), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [key, refresh]);

  const send = useCallback((volume: number) => {
    pending.current = volume;
    setState(current => (current ? { ...current, volume, muted: current.muted && volume > 0 ? false : current.muted } : current));
    if (timer.current !== null) return;
    timer.current = window.setTimeout(async () => {
      timer.current = null;
      const value = pending.current;
      if (value === null) return;
      try {
        // Moving up from 0 unmutes, like Windows' own slider.
        await runScript('volume', args('mute', value === 0 ? 'on' : 'off'));
        apply(await runScript<AppVolumeResult>('volume', args('set', String(value))));
      } catch {
        // keep the last known state
      } finally {
        if (pending.current === value) pending.current = null;
      }
    }, SEND_EVERY_MS);
  }, []);

  const toggleMute = useCallback(async () => {
    const muted = state?.muted ?? false;
    try {
      apply(await runScript<AppVolumeResult>('volume', args('mute', muted ? 'off' : 'on')));
    } catch {
      // ignore
    }
  }, [state?.muted]);

  return { state, setVolume: send, toggleMute };
}

/** "AIMP.exe" -> "AIMP", "C:\...\Spotify.exe" -> "Spotify", "SpotifyAB...!Spotify" -> "Spotify". */
export function appLabel(app: string) {
  const name = app.split(/[\\/!]/).pop() ?? app;
  return name.replace(/\.exe$/i, '');
}

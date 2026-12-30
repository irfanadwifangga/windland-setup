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
/** Pause between two drag updates: values that come in meanwhile are merged into one. */
const SEND_EVERY_MS = 40;

const args = (...rest: string[]) => ['app', 'current', ...rest];

/**
 * Volume of the app the media card shows (`windland volume app current`), not of the speakers.
 * `key` changes with the track, so a switch to another player is picked up at once.
 * null while unknown or when the app plays no sound Windows can see: then the card falls back
 * to the device volume.
 */
export function useAppVolume(key: string | null) {
  const [state, setState] = useState<AppVolume | null>(null);
  // Newest dragged value not sent yet, and whether a request is on its way.
  const pending = useRef<number | null>(null);
  const sending = useRef(false);

  const apply = (result: AppVolumeResult) => {
    if (result.ok && result.app && typeof result.volume === 'number') {
      setState({ app: result.app, volume: result.volume, muted: !!result.muted });
    } else {
      setState(null);
    }
  };

  const refresh = useCallback(async () => {
    if (pending.current !== null || sending.current) return; // a drag is in progress: its value wins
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

  /**
   * While dragging: one request at a time, always with the newest value, so answers cannot
   * arrive out of order and pull the slider back. Only the answer to the last value is shown.
   * (`set` above 0 also unmutes, in the helper.)
   */
  const send = useCallback((volume: number) => {
    pending.current = volume;
    setState(current => (current ? { ...current, volume, muted: volume > 0 ? false : current.muted } : current));
    if (sending.current) return;
    sending.current = true;
    void (async () => {
      try {
        while (pending.current !== null) {
          const value = pending.current;
          pending.current = null;
          const result = await runScript<AppVolumeResult>('volume', args('set', String(value)));
          if (pending.current === null) apply(result);
          await new Promise(resolve => window.setTimeout(resolve, SEND_EVERY_MS));
        }
      } catch {
        pending.current = null; // keep the last known state; the next refresh corrects it
      } finally {
        sending.current = false;
      }
    })();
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
  const name = (app.split(/[\\/!]/).pop() ?? app).replace(/\.exe$/i, '');
  // Lower-case exe names ("brave", "steam") read better capitalised.
  return name === name.toLowerCase() ? name.charAt(0).toUpperCase() + name.slice(1) : name;
}

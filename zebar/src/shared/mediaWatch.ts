import { useEffect, useState } from 'react';
import { watchScript } from './scripts';

/*
 * `windland media watch`: one helper process per widget that prints a line whenever Windows
 * reports a change (play/pause/seek, new track, cover ready). Hooks subscribe here instead of
 * polling `windland media timeline` / `art`. If the watch cannot start, `failed` turns true
 * and the hooks fall back to polling.
 */

export interface WatchTimeline {
  type: 'timeline';
  ok: boolean;
  error?: string;
  position?: number;
  duration?: number;
  playing?: boolean;
  rate?: number;
  canSeek?: boolean;
}

export interface WatchArt {
  type: 'art';
  ok: boolean;
  title: string;
  artist: string;
  dataUrl?: string;
}

interface WatchState {
  timeline: (WatchTimeline & { at: number }) | null;
  art: WatchArt | null;
  failed: boolean;
}

let state: WatchState = { timeline: null, art: null, failed: false };
let started = false;
const listeners = new Set<(state: WatchState) => void>();

function publish(next: WatchState) {
  state = next;
  listeners.forEach(listener => listener(state));
}

function start() {
  if (started) return;
  started = true;
  watchScript<WatchTimeline | WatchArt>('media', line => {
    if (line.type === 'timeline') publish({ ...state, timeline: { ...line, at: Date.now() } });
    else if (line.type === 'art') publish({ ...state, art: line });
  }).catch(error => {
    console.warn('[windland] media watch unavailable, polling instead', error);
    publish({ ...state, failed: true });
  });
}

/** Latest timeline and cover from the watch; starts it on first use. */
export function useMediaWatch(): WatchState {
  const [current, setCurrent] = useState(state);
  useEffect(() => {
    start();
    listeners.add(setCurrent);
    setCurrent(state);
    return () => {
      listeners.delete(setCurrent);
    };
  }, []);
  return current;
}

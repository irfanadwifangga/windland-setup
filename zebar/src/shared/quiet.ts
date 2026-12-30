import { useEffect, useState } from 'react';
import type { GlazeWmOutput } from 'zebar';
import type { Timers } from './timer';

/**
 * Quiet mode: while a fullscreen app (a game, a video) has focus, or a Pomodoro focus period
 * is running, the toast widget holds notification, track and eye-break toasts, and shows one
 * summary afterwards. Calendar reminders still show.
 *
 * The bar knows both things (GlazeWM and the timers live there), so it works out the state and
 * tells the toast widget over Tauri's event bus, like the UI language (see i18n.tsx).
 */
export type QuietReason = 'fullscreen' | 'focus';

const EVENT = 'windland:quiet';
const REQUEST_EVENT = 'windland:quiet-request';

/** Tauri's event bus; absent in the browser preview. */
async function events() {
  try {
    return await import('@tauri-apps/api/event');
  } catch {
    return null;
  }
}

/** Bar side: the reason to be quiet now, or null. */
export function quietReason(glazewm: GlazeWmOutput | null | undefined, timers: Timers): QuietReason | null {
  const focused = glazewm?.focusedContainer;
  if (focused && 'state' in focused && String(focused.state?.type) === 'fullscreen') return 'fullscreen';
  if (timers.pomodoro.phase === 'focus' && timers.pomodoro.run?.runningSince) return 'focus';
  return null;
}

/** Bar side: tells the toast widget whenever the reason changes, and when it asks. */
export function useQuietBroadcast(reason: QuietReason | null) {
  useEffect(() => {
    void events().then(api => api?.emit(EVENT, reason).catch(() => {}));
  }, [reason]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void events().then(async api => {
      if (!api) return;
      try {
        const unlisten = await api.listen(REQUEST_EVENT, () => void api.emit(EVENT, reason).catch(() => {}));
        if (cancelled) unlisten();
        else stop = unlisten;
      } catch {
        // no event bus
      }
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [reason]);
}

/** Toast side: the bar's current reason (null = not quiet, also when the bar is not running). */
export function useQuietMode() {
  const [reason, setReason] = useState<QuietReason | null>(null);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void events().then(async api => {
      if (!api) return;
      try {
        const unlisten = await api.listen<QuietReason | null>(EVENT, event => {
          setReason(event.payload === 'fullscreen' || event.payload === 'focus' ? event.payload : null);
        });
        if (cancelled) return unlisten();
        stop = unlisten;
        await api.emit(REQUEST_EVENT); // for a bar that started first
      } catch {
        // no event bus (preview): never quiet
      }
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  return reason;
}

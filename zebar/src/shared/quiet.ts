import { useCallback, useEffect, useState } from 'react';
import type { GlazeWmOutput } from 'zebar';
import type { Timers } from './timer';
import { runScript, watchScript } from './scripts';

/**
 * Quiet mode: while a fullscreen app (a game, a video) has focus, a Pomodoro focus period is
 * running, or it is switched on by hand (alt+shift+q, `windland quiet`), the toast widget holds notification, track and eye-break toasts, and shows one
 * summary afterwards. Calendar reminders still show.
 *
 * The bar knows both things (GlazeWM and the timers live there), so it works out the state and
 * tells the toast widget over Tauri's event bus, like the UI language (see i18n.tsx).
 */
export type QuietReason = 'fullscreen' | 'focus' | 'manual' | 'game';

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
export function quietReason(
  glazewm: GlazeWmOutput | null | undefined,
  timers: Timers,
  manual: boolean,
  game: string | null = null,
): QuietReason | null {
  if (manual) return 'manual';
  if (game) return 'game';
  const focused = glazewm?.focusedContainer;
  if (focused && 'state' in focused && String(focused.state?.type) === 'fullscreen') return 'fullscreen';
  if (timers.pomodoro.phase === 'focus' && timers.pomodoro.run?.runningSince) return 'focus';
  return null;
}

/**
 * Bar side: quiet mode switched on by hand. The switch lives in the helper
 * (`windland quiet`), so the alt+shift+q shortcut and the bar's chip share it.
 */
export function useManualQuiet() {
  const [manual, setManual] = useState(false);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    watchScript<{ ok: boolean; manual?: boolean }>('quiet', result => {
      if (result.ok) setManual(!!result.manual);
    })
      .then(kill => (cancelled ? kill() : (stop = kill)))
      .catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  const toggle = useCallback(() => {
    runScript<{ ok: boolean; manual?: boolean }>('quiet', ['toggle'])
      .then(result => result.ok && setManual(!!result.manual))
      .catch(() => {});
  }, []);
  return { manual, toggle };
}

/**
 * Bar side: game mode. `windland game watch` notices a game in front, pauses GlazeWM while it
 * is in front, picks the fastest power plan and quiets sync apps until the game exits; the bar
 * only shows it and keeps toasts back. Returns the game's name, or null.
 */
export function useGame() {
  const [game, setGame] = useState<string | null>(null);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    watchScript<{ ok: boolean; game?: string | null }>('game', result => {
      if (result.ok) setGame(result.game ?? null);
    })
      .then(kill => (cancelled ? kill() : (stop = kill)))
      .catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  return game;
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
          const reason = event.payload;
          setReason(reason === 'fullscreen' || reason === 'focus' || reason === 'manual' || reason === 'game' ? reason : null);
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

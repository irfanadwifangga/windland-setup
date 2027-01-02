import { LogicalPosition, LogicalSize } from '@tauri-apps/api/dpi';
import * as zebar from 'zebar';
import { hideFromTaskSwitcher } from '../bar/panelWindow';

/** Around the card, for its shadow: one that reaches the edge of the window is cut off there. */
const LAUNCHER_ROOM = { top: 20, side: 40, bottom: 44 };
const LAUNCHER_WIDTH = 680 + LAUNCHER_ROOM.side * 2;
const LAUNCHER_HEIGHT = 560 + LAUNCHER_ROOM.top + LAUNCHER_ROOM.bottom;
/** Where the card starts, as a part of the screen's height. */
const FROM_TOP = 0.17;

function tauriWindow() {
  try {
    return zebar.currentWidget().tauriWindow;
  } catch {
    return null; // browser preview
  }
}

/**
 * Open: centred, the card a sixth of the way down the screen. Closed: just below the screen, like the
 * toast window with no toasts, so it never takes clicks. Moving is faster than creating the
 * window on every Alt+Space.
 */
export async function placeLauncher(open: boolean) {
  const win = tauriWindow();
  if (!win) return;
  const x = Math.round((window.screen.width - LAUNCHER_WIDTH) / 2);
  const y = open ? Math.round(window.screen.height * FROM_TOP) - LAUNCHER_ROOM.top : window.screen.height + 10;
  try {
    await win.setSize(new LogicalSize(LAUNCHER_WIDTH, LAUNCHER_HEIGHT));
    await win.setPosition(new LogicalPosition(x, y));
  } catch (error) {
    console.warn('[windland] could not place launcher window', error);
  }
  void hideFromTaskSwitcher();
}

/**
 * Keyboard focus for the launcher. Windows refuses it to a window that the user did not just
 * click (Alt+Space went to GlazeWM), so the helper hands it over (`windland launcher focus`).
 */
export async function takeFocus() {
  try {
    await zebar.shellExec('windland', ['launcher', 'focus']);
  } catch {
    // browser preview
  }
}

/** Calls back when the launcher loses the focus (the user clicked another window). */
export function onBlur(callback: () => void): () => void {
  const win = tauriWindow();
  if (!win) return () => {};
  let unlisten: (() => void) | undefined;
  let cancelled = false;
  win
    .onFocusChanged(({ payload: focused }) => {
      if (!focused) callback();
    })
    .then(fn => (cancelled ? fn() : (unlisten = fn)))
    .catch(() => {});
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

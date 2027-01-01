import { LogicalPosition, LogicalSize } from '@tauri-apps/api/dpi';
import * as zebar from 'zebar';
import { hideFromTaskSwitcher } from '../bar/panelWindow';

/** The launcher window: the card plus room for its shadow. */
export const LAUNCHER_WIDTH = 720;
export const LAUNCHER_HEIGHT = 600;

function tauriWindow() {
  try {
    return zebar.currentWidget().tauriWindow;
  } catch {
    return null; // browser preview
  }
}

/**
 * Open: centred, a sixth of the way down the screen. Closed: just below the screen, like the
 * toast window with no toasts, so it never takes clicks. Moving is faster than creating the
 * window on every Alt+Space.
 */
export async function placeLauncher(open: boolean) {
  const win = tauriWindow();
  if (!win) return;
  const x = Math.round((window.screen.width - LAUNCHER_WIDTH) / 2);
  const y = open ? Math.round(window.screen.height * 0.16) : window.screen.height + 10;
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

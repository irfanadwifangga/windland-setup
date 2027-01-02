import { invoke } from '@tauri-apps/api/core';
import { LogicalSize } from '@tauri-apps/api/dpi';
import * as zebar from 'zebar';

/** Height of the bar window at rest: 8px top margin + the 40px floating bar. */
export const BAR_HEIGHT = 48;

function tauriWindow() {
  try {
    return zebar.currentWidget().tauriWindow;
  } catch {
    return null; // browser preview
  }
}

/**
 * Resize the bar's own window. Widgets may do this (Zebar grants core:window:allow-set-size).
 * While a panel is open the window is also raised to top-most, otherwise app windows
 * would cover the part that hangs below the bar.
 */
export async function setWindowHeight(height: number) {
  const win = tauriWindow();
  if (!win) return;
  try {
    await win.setSize(new LogicalSize(window.innerWidth, Math.ceil(height)));
  } catch (error) {
    console.warn('[windland] could not resize bar window', error);
  }
  void hideFromTaskSwitcher();
}

export async function setRaised(raised: boolean) {
  try {
    await zebar.currentWidget().setZOrder(raised ? 'top_most' : 'normal');
  } catch {
    // browser preview
  }
  void hideFromTaskSwitcher();
}

/**
 * Keep the bar out of Alt+Tab and the taskbar. Zebar marks widgets as tool windows when
 * it creates them, but focusing / re-stacking the window (which panels do) can bring it
 * back into Alt+Tab, so re-apply Zebar's own set_skip_taskbar command (it also sets the
 * WS_EX_TOOLWINDOW style on Windows).
 */
export async function hideFromTaskSwitcher() {
  try {
    await invoke('set_skip_taskbar', { skip: true });
  } catch {
    // browser preview, or an older Zebar without this command
  }
}

export async function focusWindow() {
  try {
    await tauriWindow()?.setFocus();
  } catch {
    // ignore
  }
  void hideFromTaskSwitcher();
}

export type FileDrag = { type: 'enter'; paths: string[]; x: number; y: number } | { type: 'over'; x: number; y: number } | { type: 'drop'; paths: string[]; x: number; y: number } | { type: 'leave' };

/** Files that are dragged over the bar. The page gets no drag events of its own: Tauri takes them. */
export function onFileDrag(callback: (drag: FileDrag) => void): () => void {
  const win = tauriWindow();
  if (!win) return () => {};
  let unlisten: (() => void) | undefined;
  let cancelled = false;
  // After a drag with files, Tauri also tells of one with text or a tab, but not that it came in.
  let hasFiles = false;
  const at = (position: { x: number; y: number }) => ({ x: position.x / window.devicePixelRatio, y: position.y / window.devicePixelRatio });
  win
    .onDragDropEvent(({ payload }) => {
      if (payload.type === 'enter') {
        hasFiles = payload.paths.length > 0;
        if (hasFiles) callback({ type: 'enter', paths: payload.paths, ...at(payload.position) });
      } else if (hasFiles) {
        if (payload.type === 'over') return callback({ type: 'over', ...at(payload.position) });
        hasFiles = false;
        callback(payload.type === 'drop' ? { type: 'drop', paths: payload.paths, ...at(payload.position) } : { type: 'leave' });
      }
    })
    .then(fn => (cancelled ? fn() : (unlisten = fn)))
    .catch(() => {});
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

/** Calls back when the bar window loses focus (user clicked another app). */
export function onWindowBlur(callback: () => void): () => void {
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

import { LogicalPosition, LogicalSize } from '@tauri-apps/api/dpi';
import * as zebar from 'zebar';
import { BAR_HEIGHT, hideFromTaskSwitcher } from '../bar/panelWindow';
import { runScript } from '../shared/scripts';

/** Width of the toasts; left, right and below them is room for the curves and the shadow. */
export const TOAST_WIDTH = 400;
const SIDE = 28;
const BELOW = 32;

let hidden = true;
/** Where the window starts: 1px above the bar's bottom border, or above the screen (see `top`). */
let hangsAt = BAR_HEIGHT - 2;

/** A window that covers the bar (a game, a maximized app) would leave the toasts hanging in mid-air. */
async function top() {
  const bar = await runScript<{ ok: boolean; visible?: boolean }>('bar', ['visible']).catch(() => null);
  return bar?.visible === false ? -2 : BAR_HEIGHT - 2;
}

let last = Promise.resolve();

/**
 * The toast window is only as tall as its toasts (`height`, without the room around them), so it
 * blocks clicks on as little as possible. It starts on the bottom border of the bar, under the
 * clock, so the toasts hang from the bar, or from the top of the screen when something covers the
 * bar. With no toasts (0) it moves just below the screen. One change at a time, or a second toast
 * right after the first would be cut off by the first one's size.
 */
export function fitToastWindow(height: number) {
  last = last.then(() => place(height));
  return last;
}

async function place(height: number) {
  let widget;
  try {
    widget = zebar.currentWidget();
    if (!widget.tauriWindow.setSize) return; // browser preview
  } catch {
    return;
  }
  const win = widget.tauriWindow;
  const width = TOAST_WIDTH + SIDE * 2;
  const x = Math.round((window.screen.width - width) / 2);
  try {
    // The bar raises itself for an open panel and would stay above this window. Asking for
    // top-most again only counts after leaving it, and that is invisible while still hidden.
    if (hidden && height > 0) {
      hidden = false;
      hangsAt = await top();
      await widget.setZOrder('normal');
      await widget.setZOrder('top_most');
      void hideFromTaskSwitcher();
    }
    if (height === 0) hidden = true;
    await win.setSize(new LogicalSize(width, height === 0 ? 1 : Math.ceil(height) + BELOW));
    await win.setPosition(new LogicalPosition(x, height === 0 ? window.screen.height + 10 : hangsAt));
  } catch (error) {
    console.warn('[windland] could not place toast window', error);
  }
}

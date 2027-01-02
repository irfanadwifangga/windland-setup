import { LogicalPosition, LogicalSize } from '@tauri-apps/api/dpi';
import { animate } from 'motion/react';
import * as zebar from 'zebar';
import { BAR_HEIGHT, hideFromTaskSwitcher } from '../bar/panelWindow';
import { drawerOut } from '../shared/motion';
import { runScript } from '../shared/scripts';

/** Left, right and below the toasts is room for the curves and the shadow. */
const SIDE = 28;
const BELOW = 32;

let hidden = true;
/** Where the window starts: 1px above the bar's bottom border, or above the screen (see `top`). */
let hangsAt = BAR_HEIGHT - 2;
let now: ToastPlace = { width: 0, height: 0, center: 0 };

/** A window that covers the bar (a game, a maximized app) would leave the toasts hanging in mid-air. */
async function top() {
  const bar = await runScript<{ ok: boolean; visible?: boolean }>('bar', ['visible']).catch(() => null);
  return bar?.visible === false ? -2 : BAR_HEIGHT - 2;
}

let last = Promise.resolve();

export interface ToastPlace {
  /** Of the toasts, without the room around them. */
  width: number;
  height: number;
  /** Their middle, in px from the left of the screen. */
  center: number;
}

/**
 * The toast window is only as big as its toasts, so it blocks clicks on as little as possible. It
 * starts on the bottom border of the bar, so the toasts hang from the bar, or from the top of the
 * screen when something covers the bar. It slides along the bar when they have to make way for a
 * panel. With no toasts (null) it moves just below the screen. One change at a time, or a second
 * toast right after the first would be cut off by the first one's size.
 */
export function fitToastWindow(place: ToastPlace | null) {
  last = last.then(() => put(place));
  return last;
}

async function put(place: ToastPlace | null) {
  let widget;
  try {
    widget = zebar.currentWidget();
    if (!widget.tauriWindow.setSize) return; // browser preview
  } catch {
    return;
  }
  const win = widget.tauriWindow;
  try {
    if (!place) {
      hidden = true;
      await win.setPosition(new LogicalPosition(0, window.screen.height + 10));
      await win.setSize(new LogicalSize(window.innerWidth, 1));
      return;
    }
    const isShown = !hidden;
    if (isShown && place.width === now.width && place.height === now.height && place.center === now.center) return;
    // The bar raises itself for an open panel and would stay above this window. Asking for
    // top-most again only counts after leaving it, and that is invisible while still hidden.
    if (!isShown) {
      hidden = false;
      hangsAt = await top();
      await widget.setZOrder('normal');
      await widget.setZOrder('top_most');
      void hideFromTaskSwitcher();
    }
    const width = place.width + SIDE * 2;
    const moveTo = (middle: number) => win.setPosition(new LogicalPosition(Math.round(middle - width / 2), hangsAt));
    await win.setSize(new LogicalSize(width, Math.ceil(place.height) + BELOW));
    if (isShown && now.center !== place.center) {
      await animate(now.center, place.center, { ...drawerOut, onUpdate: middle => void moveTo(middle) });
    }
    await moveTo(place.center);
    now = place;
  } catch (error) {
    console.warn('[windland] could not place toast window', error);
  }
}

import { LogicalPosition, LogicalSize } from '@tauri-apps/api/dpi';
import * as zebar from 'zebar';

/** Toast column width, its gap from the screen's right and bottom edges. */
export const TOAST_WIDTH = 360;
const EDGE = 12;
const BOTTOM = 16;

/**
 * The toast window is only as tall as its toasts and sits in the bottom-right corner, so it
 * never blocks clicks on anything else. With no toasts it moves just below the screen.
 */
export async function fitToastWindow(height: number) {
  let win;
  try {
    win = zebar.currentWidget().tauriWindow;
  } catch {
    return; // browser preview
  }
  const width = TOAST_WIDTH + EDGE * 2;
  const h = Math.max(1, Math.ceil(height));
  const x = window.screen.width - width;
  const y = height > 0 ? window.screen.height - h - BOTTOM : window.screen.height + 10;
  try {
    await win.setSize(new LogicalSize(width, h));
    await win.setPosition(new LogicalPosition(x, y));
  } catch (error) {
    console.warn('[windland] could not place toast window', error);
  }
}

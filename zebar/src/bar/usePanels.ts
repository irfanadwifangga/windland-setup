import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { drawerIn, drawerInQuick } from '../shared/motion';
import { BAR_HEIGHT, focusWindow, onWindowBlur, setRaised, setWindowHeight } from './panelWindow';

export type PanelId = 'system' | 'dashboard' | 'cheatsheet' | 'drop' | 'shelf';

export interface OpenPanel {
  id: PanelId;
  /** New each time one opens: a panel never comes out again while it is still on its way in. */
  key: string;
  /** What it hangs from, in window px: the middle of the clock, or a chip's right edge. */
  from: { middle: number } | { chipRight: number };
}

/** In bar.css: padding left and right of a chip's text, and the gap between two chips. */
const CHIP_PADDING = 20;
const CHIP_GAP = 6;

/**
 * Right edge of a chip once the chips after it have their own width again: the one whose panel
 * is still open is wider (see PanelChip).
 */
function chipRight(chip: HTMLElement, group: HTMLElement) {
  let right = group.getBoundingClientRect().right;
  for (let next = group.lastElementChild; next && !next.contains(chip); next = next.previousElementSibling) {
    const info = next.querySelector('.chip-info');
    right -= (info ? info.getBoundingClientRect().width + CHIP_PADDING : next.getBoundingClientRect().width) + CHIP_GAP;
  }
  return right;
}

/** Space below the panel so its shadow is not cut off by the window edge. */
const BOTTOM_MARGIN = 32;

/** A panel starts this much before the last one is all the way in: it takes that long to show. */
const HEAD_START_MS = 35;

/**
 * One dropdown panel at a time, drawn inside the bar's own window.
 *
 * Opening: raise the window, focus it (so Esc and click-outside work), and grow it to fit
 * the panel (measured with a ResizeObserver); then the panel slides out (`out`). Closing:
 * wait for the exit animation, then shrink back to the bar and drop the z-order. Clicking the
 * same item again toggles. Clicking another one brings the first panel in before the next comes
 * out, because they can overlap; the next one is measured in the meantime.
 *
 * `onRaised`: the window is in front of everything else now, the toasts included.
 */
export function usePanels(onRaised: () => void) {
  const [open, setOpen] = useState<OpenPanel | null>(null);
  const [isRaised, setIsRaised] = useState(false);
  /** The `key` of the panel that came out last: the window was tall enough and nothing in the way. */
  const [outKey, setOutKey] = useState<string | null>(null);
  /** How tall the panels in the window are, by `key`: two while one makes way for the next. */
  const heights = useRef(new Map<string, number>());
  const fits = useRef(0);
  const opened = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;
  const raised = useRef(onRaised);
  raised.current = onRaised;

  const toggle = useCallback((id: PanelId, anchor: HTMLElement) => {
    const chips = anchor.closest<HTMLElement>('.bar-right');
    const rect = anchor.getBoundingClientRect();
    const from = chips ? { chipRight: chipRight(anchor, chips) } : { middle: rect.left + rect.width / 2 };
    const key = `${id}-${++opened.current}`;
    setOpen(current => (current?.id === id ? null : { id, key, from }));
  }, []);

  /** Opens one that hangs from no chip, but from this place. */
  const openAt = useCallback((id: PanelId, middle: number) => setOpen({ id, key: `${id}-${++opened.current}`, from: { middle } }), []);

  const close = useCallback(() => setOpen(null), []);

  // Raise + focus when something opens.
  useEffect(() => {
    if (!open) return;
    setIsRaised(true);
    void setRaised(true)
      // Files are still on their way to this one: taking the focus now could end the drag.
      .then(() => (open.id === 'drop' ? undefined : focusWindow()))
      .then(() => raised.current());
  }, [open?.id]);

  // Esc and focus loss close the panel.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    const stopBlur = onWindowBlur(close);
    return () => {
      window.removeEventListener('keydown', onKey);
      stopBlur();
    };
  }, [open, close]);

  /** When the panels on their way in are all in the bar. */
  const clearAt = useRef(0);
  useLayoutEffect(() => {
    const takes = (open ? drawerInQuick : drawerIn).duration * 1000;
    clearAt.current = Math.max(clearAt.current, performance.now() + takes);
  }, [open?.key]);

  /** Makes the window exactly as tall as the panels in it need; then the open one can come out. */
  const fit = useCallback(async () => {
    const turn = ++fits.current;
    const key = openRef.current?.key;
    const all = [...heights.current.values()];
    if (!key || !heights.current.has(key)) return;
    await setWindowHeight(BAR_HEIGHT + Math.max(...all) + BOTTOM_MARGIN);
    const wait = all.length > 1 ? clearAt.current - HEAD_START_MS - performance.now() : 0;
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    if (turn === fits.current) setOutKey(key);
  }, []);

  /** Attach to the panel element, with its `key` in `data-panel`. */
  const measureRef = useCallback(
    (element: HTMLElement | null) => {
      if (!element) return;
      const key = element.dataset.panel!;
      const observer = new ResizeObserver(() => {
        heights.current.set(key, element.offsetHeight);
        void fit();
      });
      observer.observe(element);
      return () => {
        observer.disconnect();
        heights.current.delete(key);
        void fit();
      };
    },
    [fit],
  );

  /** Call when the exit animation has finished. */
  const onClosed = useCallback(() => {
    if (openRef.current) return;
    void setWindowHeight(BAR_HEIGHT);
    void setRaised(false);
    setIsRaised(false);
  }, []);

  return { open, toggle, openAt, close, out: open !== null && open.key === outKey, isRaised, measureRef, onClosed };
}

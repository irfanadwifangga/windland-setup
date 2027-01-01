import { useCallback, useEffect, useRef, useState } from 'react';
import { BAR_HEIGHT, focusWindow, onWindowBlur, setRaised, setWindowHeight } from './panelWindow';

export type PanelId = 'system' | 'media' | 'dashboard' | 'cheatsheet';

export interface OpenPanel {
  id: PanelId;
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

/**
 * One dropdown panel at a time, drawn inside the bar's own window.
 *
 * Opening: raise the window, focus it (so Esc and click-outside work), and grow it to fit
 * the panel (measured with a ResizeObserver); then the panel slides out (`fitted`). Closing:
 * wait for the exit animation, then shrink back to the bar and drop the z-order. Clicking the
 * same item again toggles.
 */
export function usePanels() {
  const [open, setOpen] = useState<OpenPanel | null>(null);
  /** The window is tall enough for the open panel. */
  const [fitted, setFitted] = useState(false);
  const openRef = useRef(open);
  openRef.current = open;

  const toggle = useCallback((id: PanelId, anchor: HTMLElement) => {
    const chips = anchor.closest<HTMLElement>('.bar-right');
    const rect = anchor.getBoundingClientRect();
    const from = chips ? { chipRight: chipRight(anchor, chips) } : { middle: rect.left + rect.width / 2 };
    setOpen(current => (current?.id === id ? null : { id, from }));
  }, []);

  const close = useCallback(() => setOpen(null), []);

  // Raise + focus when something opens.
  useEffect(() => {
    if (!open) return;
    void setRaised(true);
    void focusWindow();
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

  /** Attach to the panel element: keeps the window exactly as tall as needed. */
  const measureRef = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (!openRef.current) return;
      void setWindowHeight(BAR_HEIGHT + element.offsetHeight + BOTTOM_MARGIN).then(() => setFitted(true));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /** Call when the exit animation has finished. */
  const onClosed = useCallback(() => {
    if (openRef.current) return;
    setFitted(false);
    void setWindowHeight(BAR_HEIGHT);
    void setRaised(false);
  }, []);

  return { open, toggle, close, fitted, measureRef, onClosed };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { BAR_HEIGHT, focusWindow, onWindowBlur, setRaised, setWindowHeight } from './panelWindow';

export type PanelId = 'system' | 'media' | 'dashboard' | 'cheatsheet';

export interface OpenPanel {
  id: PanelId;
  /** Horizontal centre of the item that opened it, in window px. */
  anchorX: number;
}

/** Space below the panel so its shadow is not cut off by the window edge. */
const BOTTOM_MARGIN = 24;

/**
 * One dropdown panel at a time, drawn inside the bar's own window.
 *
 * Opening: raise the window, focus it (so Esc and click-outside work), and grow it to fit
 * the panel (measured with a ResizeObserver). Closing: wait for the exit animation, then
 * shrink back to the bar and drop the z-order. Clicking the same item again toggles.
 */
export function usePanels() {
  const [open, setOpen] = useState<OpenPanel | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  const toggle = useCallback((id: PanelId, anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect();
    setOpen(current => (current?.id === id ? null : { id, anchorX: rect.left + rect.width / 2 }));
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
      void setWindowHeight(BAR_HEIGHT + element.offsetTop + element.offsetHeight + BOTTOM_MARGIN);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /** Call when the exit animation has finished. */
  const onClosed = useCallback(() => {
    if (openRef.current) return;
    void setWindowHeight(BAR_HEIGHT);
    void setRaised(false);
  }, []);

  return { open, toggle, close, measureRef, onClosed };
}

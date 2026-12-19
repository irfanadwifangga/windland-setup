import { useLayoutEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { snappy } from '../shared/motion';
import type { usePanels } from './usePanels';

const EDGE = 8;

/**
 * Area below the bar. Clicking its empty part closes the panel (the window is taller
 * than the bar while a panel is open, so these clicks land here, not on the app below).
 */
export function PanelLayer({ panels, width, children }: { panels: ReturnType<typeof usePanels>; width: number; children: ReactNode }) {
  const { open, close, measureRef, onClosed } = panels;
  const [left, setLeft] = useState(EDGE);

  useLayoutEffect(() => {
    if (!open) return;
    const max = window.innerWidth - width - EDGE;
    setLeft(Math.min(max, Math.max(EDGE, open.anchorX - width / 2)));
  }, [open, width]);

  return (
    <div className={`panel-layer ${open ? 'panel-layer-open' : ''}`} onPointerDown={event => event.target === event.currentTarget && close()}>
      <AnimatePresence onExitComplete={onClosed}>
        {open && (
          <motion.section
            key={open.id}
            ref={measureRef}
            className={`dropdown dropdown-${open.id}`}
            style={{ left, width }}
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98, transition: { duration: 0.14 } }}
            transition={snappy}
          >
            {children}
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}

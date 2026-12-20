import { useCallback, type ReactNode } from 'react';
import { setWindowHeight } from './panelWindow';
import { AnimatePresence, motion } from 'motion/react';
import { pageGlide, snappy } from '../shared/motion';
import type { usePanels } from './usePanels';

const EDGE = 8;
/** Panels shown as a centred pop-up over the whole screen instead of a dropdown. */
const MODALS = new Set(['cheatsheet']);
/**
 * Pop-up motion: fade + a short rise, no spring (so no bounce) and no scale: scaling a big
 * block of text makes WebView2 re-rasterise it every frame, which looks like it folds.
 */
const MODAL_IN = { duration: 0.16, ease: [0.2, 0, 0, 1] } as const;

/**
 * Area below the bar. Clicking its empty part closes the panel (the window is taller
 * than the bar while a panel is open, so these clicks land here, not on the app below).
 */
export function PanelLayer({ panels, width, children }: { panels: ReturnType<typeof usePanels>; width: number; children: ReactNode }) {
  const { open, close, measureRef, onClosed } = panels;
  // Centred under its anchor, kept inside the screen. Computed while rendering so the
  // first frame is already in place; later width changes (dashboard pages) animate.
  const left = open ? Math.min(window.innerWidth - width - EDGE, Math.max(EDGE, open.anchorX - width / 2)) : EDGE;
  const modal = open ? MODALS.has(open.id) : false;
  // A pop-up needs the window to cover the whole screen so it can sit in the middle.
  const modalRef = useCallback((element: HTMLElement | null) => {
    if (element) void setWindowHeight(window.screen.height);
  }, []);

  return (
    <div
      className={`panel-layer ${open ? 'panel-layer-open' : ''} ${modal ? 'panel-layer-modal' : ''}`}
      onPointerDown={event => event.target === event.currentTarget && close()}
    >
      <AnimatePresence onExitComplete={onClosed}>
        {open && modal && (
          <motion.div
            key={`${open.id}-backdrop`}
            className="modal-backdrop"
            onPointerDown={close}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14 } }}
            transition={MODAL_IN}
          />
        )}
        {open && modal && (
          // Centred by CSS on the wrapper; the motion only fades and rises 10px.
          <motion.div
            key={open.id}
            ref={modalRef}
            className="modal-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={MODAL_IN}
          >
            <motion.section
              className={`modal modal-${open.id}`}
              style={{ width }}
              initial={{ y: 10 }}
              animate={{ y: 0 }}
              exit={{ y: 0 }}
              transition={MODAL_IN}
            >
              {children}
            </motion.section>
          </motion.div>
        )}
        {open && !modal && (
          <motion.section
            key={open.id}
            ref={measureRef}
            className={`dropdown dropdown-${open.id}`}
            initial={{ opacity: 0, y: -10, scale: 0.98, left, width }}
            animate={{ opacity: 1, y: 0, scale: 1, left, width }}
            exit={{ opacity: 0, y: -8, scale: 0.98, transition: { duration: 0.14 } }}
            transition={{ ...snappy, left: pageGlide, width: pageGlide }}
          >
            {children}
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}

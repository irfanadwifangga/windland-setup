import { useCallback, type ReactNode } from 'react';
import { setWindowHeight } from './panelWindow';
import { AnimatePresence, motion } from 'motion/react';
import { AttachedBody, Curves } from '../shared/Attached';
import { pageGlide } from '../shared/motion';
import type { OpenPanel, usePanels } from './usePanels';

/** The bar's side margin; then its rounded corner (14px) and the curve next to a panel (16px). */
const BAR_MARGIN = 8;
const CORNER = 14 + 16;
/** A chip's place is this much wider than its panel on both sides: with the gap between chips,
 * the next chip stands clear of the curve. */
const CHIP_ROOM = 10;
/** Panels shown as a centred pop-up over the whole screen instead of a dropdown. */
const MODALS = new Set(['cheatsheet']);
/**
 * Pop-up motion: fade + a short rise, no spring (so no bounce) and no scale: scaling a big
 * block of text makes WebView2 re-rasterise it every frame, which looks like it folds.
 */
const MODAL_IN = { duration: 0.16, ease: [0.2, 0, 0, 1] } as const;

/**
 * Where a panel hangs: centred under the clock, or to the left of its chip's right edge, always
 * on the straight part of the bar's bottom edge. One that would reach the bar's right corner
 * lines up with the end of the bar (`flush`). `chipWidth`: how wide the chip's place in the bar
 * is meanwhile.
 */
export function placePanel(open: OpenPanel | null, width: number) {
  if (!open || MODALS.has(open.id)) return { left: 0, flush: false, chipWidth: 0 };
  const end = window.innerWidth - BAR_MARGIN;
  const right = 'chipRight' in open.from ? open.from.chipRight - CHIP_ROOM : open.from.middle + width / 2;
  const flush = right > end - CORNER;
  const left = flush ? end - width : Math.max(BAR_MARGIN + CORNER, right - width);
  return { left, flush, chipWidth: 'chipRight' in open.from ? open.from.chipRight - left + CHIP_ROOM : 0 };
}

/**
 * Area below the bar; the panels slide out of its top edge (see shared/Attached.tsx). Clicking
 * its empty part closes the panel (the window is taller than the bar while a panel is open, so
 * these clicks land here, not on the app below).
 */
export function PanelLayer({ panels, width, children }: { panels: ReturnType<typeof usePanels>; width: number; children: ReactNode }) {
  const { open, close, out, measureRef, onClosed } = panels;
  // Computed while rendering so the first frame is already in place; later width changes
  // (dashboard pages) animate.
  const { left, flush } = placePanel(open, width);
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
      {/* `custom`: another panel is waiting, so this one goes in quickly (shared/Attached.tsx). */}
      <AnimatePresence custom={open !== null} onExitComplete={onClosed}>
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
          <motion.div
            key={open.key}
            className="attached dropdown-slot"
            variants={{ in: { left, width }, out: { left, width } }}
            initial="in"
            animate={out ? 'out' : 'in'}
            exit="in"
            transition={pageGlide}
          >
            <Curves flush={flush} />
            <AttachedBody ref={measureRef} panel={open.key} className={`dropdown dropdown-${open.id}`}>
              {children}
            </AttachedBody>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

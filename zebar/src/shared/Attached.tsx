import type { ReactNode, Ref } from 'react';
import { motion, useReducedMotion, type Variants } from 'motion/react';
import { drawerIn, drawerInQuick, drawerOut } from './motion';
import './attached.css';

/*
 * Parts of everything that hangs from the bar (its panels, the toasts). Put them in a motion
 * element with the class `attached` and the labels "in" (inside the bar) and "out" (below it):
 *   <motion.div className="attached" initial="in" animate="out" exit="in">
 *     <Curves /> <AttachedBody>...</AttachedBody>
 * With `custom` on its AnimatePresence set to true it goes in quickly, to make way for the next.
 */

/**
 * As one `transform`, so the slide runs on the GPU and stays smooth while the content loads.
 * "in" is 34px further than all the way: the border and the shadow would show below the bar.
 */
const SLIDE: Variants = {
  in: (quick?: boolean) => ({ transform: 'translateY(-100%) translateY(-34px)', transition: quick ? drawerInQuick : drawerIn }),
  out: { transform: 'translateY(0%) translateY(0px)', transition: drawerOut },
};
/** With animations turned off in Windows. */
const FADE: Variants = { in: { opacity: 0 }, out: { opacity: 1 } };

/** The curves open right away and close last, so the shape never leaves the bar with a gap. */
const CURVE: Variants = {
  in: (quick?: boolean) => ({ scale: 0, transition: { duration: 0.08, delay: (quick ? drawerInQuick : drawerIn).duration - 0.08 } }),
  out: { scale: 1, transition: { duration: 0.16, ease: 'easeOut' } },
};

export function AttachedBody({ className, panel, children, ref }: { className: string; panel?: string; children: ReactNode; ref?: Ref<HTMLDivElement> }) {
  return (
    <motion.div ref={ref} data-panel={panel} className={`attached-body ${className}`} variants={useReducedMotion() ? FADE : SLIDE}>
      {children}
    </motion.div>
  );
}

/** `flush`: the right side lines up with the end of the bar, so there is nothing to curve into. */
export function Curves({ flush = false }: { flush?: boolean }) {
  return (
    <>
      <motion.span className="attached-curve attached-curve-left" variants={CURVE} aria-hidden />
      {!flush && <motion.span className="attached-curve attached-curve-right" variants={CURVE} aria-hidden />}
    </>
  );
}

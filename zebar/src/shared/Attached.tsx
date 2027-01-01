import type { ReactNode, Ref } from 'react';
import { motion, useReducedMotion, type Variants } from 'motion/react';
import { drawerIn, drawerOut } from './motion';
import './attached.css';

/*
 * Parts of everything that hangs from the bar (its panels, the toasts). Put them in a motion
 * element with the class `attached` and the labels "in" (inside the bar) and "out" (below it):
 *   <motion.div className="attached" initial="in" animate="out" exit="in">
 *     <Curves /> <AttachedBody>...</AttachedBody>
 */

/** As one `transform`, so the slide runs on the GPU and stays smooth while the content loads. */
const SLIDE: Variants = {
  in: { transform: 'translateY(-100%)', transition: drawerIn },
  out: { transform: 'translateY(0%)', transition: drawerOut },
};
/** With animations turned off in Windows. */
const FADE: Variants = { in: { opacity: 0 }, out: { opacity: 1 } };

/** The curves open right away and close last, so the shape never leaves the bar with a gap. */
const CURVE: Variants = {
  in: { scale: 0, transition: { duration: 0.08, delay: drawerIn.duration - 0.08 } },
  out: { scale: 1, transition: { duration: 0.16, ease: 'easeOut' } },
};

export function AttachedBody({ className, children, ref }: { className: string; children: ReactNode; ref?: Ref<HTMLDivElement> }) {
  return (
    <motion.div ref={ref} className={`attached-body ${className}`} variants={useReducedMotion() ? FADE : SLIDE}>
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

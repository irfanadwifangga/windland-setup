import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { pop, roll } from './motion';
import './swap.css';

const ROLL = { initial: { y: '100%', opacity: 0 }, animate: { y: 0, opacity: 1 }, exit: { y: '-100%', opacity: 0 }, transition: roll };
const TURN = { initial: { scale: 0.3, rotate: -50, opacity: 0 }, animate: { scale: 1, rotate: 0, opacity: 1 }, exit: { scale: 0.3, rotate: 50, opacity: 0 }, transition: pop };

interface SwapProps {
  /** Something else shows once this changes; what changes without it just does. */
  id: string;
  children: ReactNode;
  className?: string;
}

/** A word or two that roll away for what comes next. Its place glides to the new width, and what stands beside it follows. */
export function Swap({ id, children, className = '' }: SwapProps) {
  const item = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    const shown = item.current!;
    const measure = () => setWidth(Math.ceil(shown.getBoundingClientRect().width));
    measure();
    const observer = new ResizeObserver(measure); // the font may come later
    observer.observe(shown);
    return () => observer.disconnect();
  }, [id]);
  return (
    <motion.span className={`swap ${className}`} initial={false} animate={{ width }} transition={roll}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={id} ref={item} className="swap-item" {...ROLL}>
          {children}
        </motion.span>
      </AnimatePresence>
    </motion.span>
  );
}

/** The same for a line of text that takes the width there is. */
export function SwapLine({ id, children, className = '' }: SwapProps) {
  return (
    <span className={`swap-line ${className}`}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={id} className="swap-item" style={{ width: '100%' }} {...ROLL}>
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** An icon that turns into another one. `move`: how the new one moves then (moves.css). */
export function IconSwap({ id, move, children }: { id: string; move?: string; children: ReactNode }) {
  return (
    <span className="icon-swap">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={id} data-move={move} {...TURN}>
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

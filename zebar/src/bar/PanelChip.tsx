import { useEffect, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ChevronUp } from 'lucide-react';
import { Pressable } from '../shared/Pressable';
import { drawerIn, drawerOut } from '../shared/motion';

/** The chip is back a moment before its panel is all the way in the bar. */
const BACK_S = drawerIn.duration - 0.04;
const INFO = {
  bar: { opacity: 1, y: 0, transition: { duration: 0.18, delay: BACK_S } },
  panel: { opacity: 0, y: 16, transition: { duration: 0.14 } },
};

interface PanelChipProps {
  /** Its panel is open. */
  open: boolean;
  /** Width of its place in the bar meanwhile (see placePanel). */
  openWidth: number;
  label: string;
  title?: string;
  className?: string;
  onToggle: (chip: HTMLElement) => void;
  children: ReactNode;
}

/**
 * A chip that opens a panel. While the panel is open:
 *   - what the chip says has moved into the panel, and the panel's title stands in its place
 *     (PanelTitle); a click there closes the panel
 *   - its place is as wide as the panel, so the chips beside it make room and nothing but the
 *     title stands above the panel
 */
export function PanelChip({ open, openWidth, label, title, className = '', onToggle, children }: PanelChipProps) {
  const still = useReducedMotion();
  // No background without anything on it: it goes at once and comes back with the text.
  const [empty, setEmpty] = useState(open);
  useEffect(() => {
    if (open) return setEmpty(true);
    const id = window.setTimeout(() => setEmpty(false), BACK_S * 1000);
    return () => window.clearTimeout(id);
  }, [open]);

  return (
    <motion.div className="panel-chip" initial={false} animate={{ width: open ? openWidth : 'auto' }} transition={still ? { duration: 0 } : open ? drawerOut : drawerIn}>
      <Pressable
        className={`chip chip-button ${className} ${empty ? 'chip-empty' : ''}`}
        onClick={event => onToggle(event.currentTarget)}
        aria-expanded={open}
        aria-label={label}
        title={open ? undefined : title}
      >
        <motion.span className="chip-info" variants={INFO} initial={false} animate={open ? 'panel' : 'bar'}>
          {children}
        </motion.span>
      </Pressable>
    </motion.div>
  );
}

/**
 * The open panel's title, in the bar right above it. Clicks go through to the chip below, except
 * on `action`. On a narrow screen a panel can reach under the clock: the title starts after it.
 */
export function PanelTitle({ left, width, action, children }: { left: number; width: number; action?: ReactNode; children: ReactNode }) {
  const [clockEnd] = useState(() => (document.querySelector('.island')?.getBoundingClientRect().right ?? 0) + 4);
  const start = Math.max(left, clockEnd);
  return (
    <motion.div
      className="panel-title"
      style={{ left: start, width: left + width - start }}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.2, delay: 0.1 } }}
      exit={{ opacity: 0, y: 8, transition: { duration: 0.12 } }}
    >
      <h2 className="card-title">{children}</h2>
      {action}
      <ChevronUp size={16} className="panel-title-close" aria-hidden />
    </motion.div>
  );
}

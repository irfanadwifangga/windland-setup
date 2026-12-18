import { useState, type ReactNode, type PointerEvent } from 'react';
import { motion, useReducedMotion, type HTMLMotionProps } from 'motion/react';
import { bouncy, hoverScale, ringOpacity, ringScale, tapScale } from './motion';

interface Ring {
  id: number;
  x: number;
  y: number;
}

let nextRingId = 0;

type PressableProps = Omit<HTMLMotionProps<'button'>, 'children'> & {
  children?: ReactNode;
  /** Scale on hover. Set to 1 to disable. */
  hover?: number;
};

/**
 * Button with an osu!-style feel: springy hover/tap and an expanding ring on click.
 */
export function Pressable({ children, hover = hoverScale, onPointerDown, className, ...rest }: PressableProps) {
  const reduceMotion = useReducedMotion();
  const [rings, setRings] = useState<Ring[]>([]);

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!reduceMotion) {
      const rect = event.currentTarget.getBoundingClientRect();
      const ring = { id: nextRingId++, x: event.clientX - rect.left, y: event.clientY - rect.top };
      setRings(current => [...current, ring]);
    }
    onPointerDown?.(event);
  }

  return (
    <motion.button
      {...rest}
      className={`pressable ${className ?? ''}`}
      whileHover={{ scale: hover }}
      whileTap={{ scale: tapScale }}
      transition={bouncy}
      onPointerDown={handlePointerDown}
    >
      {children}
      {rings.map(ring => (
        <motion.span
          key={ring.id}
          className="hit-ring"
          style={{ left: ring.x, top: ring.y }}
          initial={{ scale: 0.3, opacity: ringOpacity }}
          animate={{ scale: ringScale, opacity: 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          onAnimationComplete={() => setRings(current => current.filter(r => r.id !== ring.id))}
        />
      ))}
    </motion.button>
  );
}

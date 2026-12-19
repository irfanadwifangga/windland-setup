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
  /**
   * Grow on hover / shrink on press. Off by default: scaling text with a transform makes
   * WebView2 render it blurry mid-animation and then snap sharp. Use it only for icon
   * buttons; text items get a background change instead (CSS).
   * `true` = the preset's hover scale, a number = that scale.
   */
  scale?: boolean | number;
};

/**
 * Button with an osu!-style feel: springy hover/tap and an expanding ring on click.
 */
export function Pressable({ children, scale = false, onPointerDown, className, ...rest }: PressableProps) {
  const hover = scale === false ? undefined : scale === true ? hoverScale : scale;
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
      whileHover={hover ? { scale: hover } : undefined}
      whileTap={hover ? { scale: tapScale } : undefined}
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

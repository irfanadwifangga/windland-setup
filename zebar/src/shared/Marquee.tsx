import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** Scroll speed in px per second, and how long the text rests at each end. */
const SPEED = 60;
const REST_MS = 1000;

/**
 * Text that doesn't fit slides to its end, rests, and slides back, over and over.
 * Text that fits just sits still. With `hoverOnly`, it only moves while its parent is
 * hovered and jumps back to the start after (for the bar, where constant motion distracts).
 */
export function Marquee({ children, className = '', hoverOnly = false }: { children: ReactNode; className?: string; hoverOnly?: boolean }) {
  const outer = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);

  useLayoutEffect(() => {
    const measure = () => {
      if (!outer.current || !inner.current) return;
      setShift(Math.max(0, Math.ceil(inner.current.scrollWidth - outer.current.clientWidth)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (outer.current) observer.observe(outer.current);
    if (inner.current) observer.observe(inner.current);
    return () => observer.disconnect();
  }, [children]);

  useLayoutEffect(() => {
    const element = inner.current;
    if (!element || !shift || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const slide = Math.max(800, (shift / SPEED) * 1000);
    const duration = 2 * (slide + REST_MS);
    const rest = REST_MS / duration;
    const ease = 'ease-in-out';
    let animation: Animation | null = null;

    const start = () => {
      animation?.cancel();
      animation = element.animate(
        [
          { transform: 'translateX(0)', offset: 0 },
          { transform: 'translateX(0)', offset: rest, easing: ease },
          { transform: `translateX(-${shift}px)`, offset: 0.5 },
          { transform: `translateX(-${shift}px)`, offset: 0.5 + rest, easing: ease },
          { transform: 'translateX(0)', offset: 1 },
        ],
        { duration, iterations: Infinity },
      );
    };
    const stop = () => {
      animation?.cancel();
      animation = null;
    };

    if (!hoverOnly) {
      start();
      return stop;
    }
    const host = outer.current?.parentElement;
    host?.addEventListener('pointerenter', start);
    host?.addEventListener('pointerleave', stop);
    return () => {
      host?.removeEventListener('pointerenter', start);
      host?.removeEventListener('pointerleave', stop);
      stop();
    };
  }, [shift, hoverOnly]);

  return (
    <span ref={outer} className={`marquee ${shift ? 'marquee-overflow' : ''} ${className}`}>
      <span ref={inner} className="marquee-inner">
        {children}
      </span>
    </span>
  );
}

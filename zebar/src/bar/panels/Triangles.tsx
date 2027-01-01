import { useEffect, useRef } from 'react';

interface Triangle {
  x: number;
  y: number;
  size: number;
  speed: number;
  alpha: number;
}

const COUNT = 22;
/** After a page swipe: wait for the strip to settle, then bring a fresh set in. */
const SWAP_DELAY_MS = 250;
const SWAP_MS = 1100;
/** How far (px) the fresh set rises while it fades in. */
const SWAP_RISE = 28;
/** They fade out over this many px below the bar, instead of being cut off at its edge. */
const TOP_FADE = 56;

const easeOut = (k: number) => 1 - (1 - k) ** 3;

function spawn(width: number, height: number, anywhere: boolean): Triangle {
  const size = 18 + Math.random() * 70;
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : height + size,
    size,
    speed: 6 + Math.random() * 14, // px per second, bigger ones feel closer
    alpha: 0.03 + Math.random() * 0.07,
  };
}

/**
 * Slowly rising outlined triangles behind the panel, in the spirit of osu!'s menu background.
 * Pauses when the window is hidden and draws a single still frame for reduced motion.
 * Opening fades the canvas in (CSS). A page change swaps in a new set of triangles that
 * fades and rises in, drawn on the same canvas so it doesn't depend on a remount.
 */
export function Triangles({ page = 0 }: { page?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const swapAt = useRef<number | null>(null);
  const firstPage = useRef(true);

  useEffect(() => {
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    swapAt.current = performance.now() + SWAP_DELAY_MS;
  }, [page]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dpr = window.devicePixelRatio || 1;
    let width = 0;
    let height = 0;
    let triangles: Triangle[] = [];
    let frame = 0;
    let last = performance.now();

    function resize() {
      const before = width;
      width = canvas!.clientWidth;
      height = canvas!.clientHeight;
      canvas!.width = width * dpr;
      canvas!.height = height * dpr;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (triangles.length === 0) triangles = Array.from({ length: COUNT }, () => spawn(width, height, true));
      // The panel widens or narrows per page: stretch the spread so it covers the new width.
      else if (before > 0) for (const t of triangles) t.x *= width / before;
    }

    /** 0..1 while a swapped-in set fades in, 1 otherwise. */
    function swapProgress(now: number) {
      const start = swapAt.current;
      if (start === null) return 1;
      if (now < start) return 0;
      const k = Math.min((now - start) / SWAP_MS, 1);
      if (k >= 1) swapAt.current = null;
      return easeOut(k);
    }

    let swapping = false;

    function draw(now = performance.now()) {
      const progress = swapProgress(now);
      // First frame of a swap: a fresh pattern, so the change reads as a new background.
      if (progress < 1 && !swapping) {
        swapping = true;
        triangles = Array.from({ length: COUNT }, () => spawn(width, height, true));
      }
      if (progress >= 1) swapping = false;
      const rise = (1 - progress) * SWAP_RISE;
      ctx!.clearRect(0, 0, width, height);
      ctx!.globalAlpha = progress;
      for (const t of triangles) {
        const h = (t.size * Math.sqrt(3)) / 2;
        const y = t.y + rise;
        const fade = Math.min(Math.max((y - h / 2) / TOP_FADE, 0), 1);
        if (fade === 0) continue;
        ctx!.beginPath();
        ctx!.moveTo(t.x, y - h / 2);
        ctx!.lineTo(t.x + t.size / 2, y + h / 2);
        ctx!.lineTo(t.x - t.size / 2, y + h / 2);
        ctx!.closePath();
        ctx!.strokeStyle = `rgba(208, 188, 255, ${t.alpha * 2 * fade})`;
        ctx!.fillStyle = `rgba(208, 188, 255, ${t.alpha * fade})`;
        ctx!.lineWidth = 1.5;
        ctx!.fill();
        ctx!.stroke();
      }
    }

    function tick(now: number) {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      for (let i = 0; i < triangles.length; i++) {
        const t = triangles[i];
        t.y -= t.speed * dt;
        if (t.y < -t.size) triangles[i] = spawn(width, height, false);
      }
      draw(now);
      frame = requestAnimationFrame(tick);
    }

    resize();
    // The panel grows when cards appear (e.g. media starts), so watch the canvas itself,
    // not just the window. Otherwise the old bitmap gets stretched to the new size.
    const observer = new ResizeObserver(() => {
      resize();
      if (reduceMotion) draw();
    });
    observer.observe(canvas);
    if (reduceMotion) draw();
    else frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="triangles" aria-hidden />;
}

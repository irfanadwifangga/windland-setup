import { useEffect, useRef } from 'react';

interface Triangle {
  x: number;
  y: number;
  size: number;
  speed: number;
  alpha: number;
}

const COUNT = 22;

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
 */
export function Triangles() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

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
      width = canvas!.clientWidth;
      height = canvas!.clientHeight;
      canvas!.width = width * dpr;
      canvas!.height = height * dpr;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (triangles.length === 0) triangles = Array.from({ length: COUNT }, () => spawn(width, height, true));
      else for (const t of triangles) if (t.x > width) t.x = Math.random() * width;
    }

    function draw() {
      ctx!.clearRect(0, 0, width, height);
      for (const t of triangles) {
        const h = (t.size * Math.sqrt(3)) / 2;
        ctx!.beginPath();
        ctx!.moveTo(t.x, t.y - h / 2);
        ctx!.lineTo(t.x + t.size / 2, t.y + h / 2);
        ctx!.lineTo(t.x - t.size / 2, t.y + h / 2);
        ctx!.closePath();
        ctx!.strokeStyle = `rgba(208, 188, 255, ${t.alpha * 2})`;
        ctx!.fillStyle = `rgba(208, 188, 255, ${t.alpha})`;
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
      draw();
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

import { useId } from 'react';
import { HISTORY_WINDOW_MS, type Sample } from './history';

interface SparklineProps {
  samples: Sample[];
  width: number;
  height: number;
  /** Values are percentages, so the scale is fixed 0..100 (graphs stay comparable). */
  max?: number;
  className?: string;
  /** Draw a soft gradient under the line. */
  area?: boolean;
}

/**
 * Line (and optional area) chart of the last 5 minutes, time on the x axis.
 * Colors come from CSS: `currentColor` for the line and fill.
 */
export function Sparkline({ samples, width, height, max = 100, className, area = false }: SparklineProps) {
  const gradientId = useId();
  if (samples.length < 2) return <svg width={width} height={height} className={className} aria-hidden />;

  const now = Date.now();
  const start = now - HISTORY_WINDOW_MS;
  const pad = 1.5; // keep the stroke inside the box
  const x = (t: number) => ((t - start) / HISTORY_WINDOW_MS) * width;
  const y = (v: number) => pad + (1 - Math.min(v, max) / max) * (height - pad * 2);

  const points = samples.map(s => `${x(s.t).toFixed(1)},${y(s.v).toFixed(1)}`);
  const line = `M${points.join('L')}`;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const fill = `${line}L${x(last.t).toFixed(1)},${height}L${x(first.t).toFixed(1)},${height}Z`;

  return (
    // preserveAspectRatio="none" lets CSS stretch the chart to its box; the stroke keeps its width.
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className={className} aria-hidden>
      {area && (
        <>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity="0.35" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={fill} fill={`url(#${gradientId})`} />
        </>
      )}
      <path d={line} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

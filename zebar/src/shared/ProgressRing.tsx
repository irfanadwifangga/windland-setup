import './progressRing.css';

/** Ring that fills clockwise from the top as `progress` goes 0 → 1. Colour = currentColor. */
export function ProgressRing({ progress, size = 14, stroke = 2 }: { progress: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="progress-ring" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} className="progress-ring-track" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        strokeWidth={stroke}
        className="progress-ring-fill"
        strokeDasharray={length}
        strokeDashoffset={length * (1 - progress)}
      />
    </svg>
  );
}

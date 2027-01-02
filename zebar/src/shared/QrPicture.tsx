import { useMemo } from 'react';
import { encode } from 'uqr';
import './qr.css';

/** Empty squares around the code: scanners need four. */
const BORDER = 4;
const MIN_SQUARE = 3;

/** `size`: about this wide, in pixels. */
export function QrPicture({ text, label, size: wanted = 232, className = '' }: { text: string; label: string; size?: number; className?: string }) {
  const { path, squares } = useMemo(() => {
    const { data, size } = encode(text, { border: 0, boostEcc: true });
    // One strip for each run of dark squares.
    const strips = data.flatMap((row, y) =>
      row.flatMap((dark, x) => {
        if (!dark || row[x - 1]) return [];
        const end = row.indexOf(false, x);
        return `M${x} ${y}h${(end === -1 ? size : end) - x}v1H${x}z`;
      }),
    );
    return { path: strips.join(''), squares: size + 2 * BORDER };
  }, [text]);
  // Whole pixels for each square, so they all come out even and sharp.
  const width = squares * Math.max(MIN_SQUARE, Math.floor(wanted / squares));
  return (
    <svg
      className={`qr ${className}`}
      width={width}
      height={width}
      viewBox={`${-BORDER} ${-BORDER} ${squares} ${squares}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label}
    >
      <path d={path} />
    </svg>
  );
}

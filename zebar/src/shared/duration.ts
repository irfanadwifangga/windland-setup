/** Units for "timer 10m": h/j/jam, m/min/mnt/menit, s/dtk/detik; a bare number is minutes. */
const UNIT_SECONDS: Record<string, number> = { h: 3600, j: 3600, jam: 3600, m: 60, min: 60, mnt: 60, menit: 60, s: 1, dtk: 1, detik: 1 };
const PART = /(\d+)\s*(jam|menit|detik|min|mnt|dtk|h|j|m|s)/gi;
const LEADING = /^\s*((?:\d+\s*(?:jam|menit|detik|min|mnt|dtk|h|j|m|s)(?![a-z])\s*)+|\d+(?=\s|$))\s*([\s\S]*)$/i;

/** "10m cek render" -> { seconds: 600, label: "cek render" }; "1h30m" -> 5400; "25" -> 1500. */
export function parseTimer(text: string): { seconds: number; label: string } | null {
  const match = text.match(LEADING);
  if (!match) return null;
  const [, time, label] = match;
  let seconds = 0;
  if (/^\d+$/.test(time.trim())) seconds = Number(time) * 60;
  else for (const [, n, unit] of time.matchAll(PART)) seconds += Number(n) * UNIT_SECONDS[unit.toLowerCase()];
  if (seconds <= 0 || seconds > 24 * 3600) return null;
  return { seconds, label: label.trim() };
}

/** 5400 -> "1h 30m", 600 -> "10m", 45 -> "45s", 90 -> "1m 30s". */
export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return [h && `${h}h`, m && `${m}m`, s && `${s}s`].filter(Boolean).join(' ') || '0s';
}

/** Time left on a clock face: 272 -> "4:32", 3725 -> "1:02:05". */
export function formatLeft(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

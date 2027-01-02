/** Units for "timer 10m": h/j/jam, m/min/mnt/menit, s/dtk/detik; a bare number is minutes. */
const UNIT_SECONDS: Record<string, number> = { h: 3600, j: 3600, jam: 3600, m: 60, min: 60, mnt: 60, menit: 60, s: 1, dtk: 1, detik: 1 };
const PART = /(\d+)\s*(jam|menit|detik|min|mnt|dtk|h|j|m|s)/gi;
const LEADING = /^\s*((?:\d+\s*(?:jam|menit|detik|min|mnt|dtk|h|j|m|s)(?![a-z])\s*)+|\d+(?=\s|$))\s*([\s\S]*)$/i;

const MAX_SECONDS = 24 * 3600;
/** A whole hour needs a word with it ("jam 16", "at 16", "4pm"): a bare "16" is minutes. */
const CLOCK = /^\s*(?:(at|jam|pukul)\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?(?=\s|$)\s*([\s\S]*)$/i;

export interface TimerInput {
  seconds: number;
  label: string;
  /** Only when a time was typed: "16:00". `seconds` then runs from `now` until that time. */
  clock?: string;
  tomorrow?: boolean;
}

/**
 * "10m cek render" -> 600 seconds, "cek render"; "1h30m" -> 5400; "25" -> 1500;
 * "16:00 rapat" -> until four o'clock, today or (when that has passed) tomorrow.
 */
export function parseTimer(text: string, now = new Date()): TimerInput | null {
  const clock = parseClock(text, now);
  if (clock) return clock;
  const match = text.match(LEADING);
  if (!match) return null;
  const [, time, label] = match;
  let seconds = 0;
  if (/^\d+$/.test(time.trim())) seconds = Number(time) * 60;
  else for (const [, n, unit] of time.matchAll(PART)) seconds += Number(n) * UNIT_SECONDS[unit.toLowerCase()];
  if (seconds <= 0 || seconds > MAX_SECONDS) return null;
  return { seconds, label: label.trim() };
}

function parseClock(text: string, now: Date): TimerInput | null {
  const match = text.match(CLOCK);
  if (!match) return null;
  const [, word, hourText, minuteText, half, label] = match;
  if (!word && !minuteText && !half) return null;
  const typed = Number(hourText);
  const minute = Number(minuteText ?? 0);
  if (minute > 59 || (half ? typed < 1 || typed > 12 : typed > 23)) return null;
  // 12am is midnight and 12pm is noon.
  const hour = half ? (typed % 12) + (half.toLowerCase() === 'pm' ? 12 : 0) : typed;

  const end = new Date(now);
  end.setHours(hour, minute, 0, 0);
  const tomorrow = end <= now;
  if (tomorrow) end.setDate(end.getDate() + 1);
  const seconds = Math.min(Math.ceil((end.getTime() - now.getTime()) / 1000), MAX_SECONDS);
  return { seconds, label: label.trim(), clock: `${two(hour)}:${two(minute)}`, tomorrow };
}

const two = (n: number) => String(n).padStart(2, '0');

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
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** How far a song is, or how long: 65 -> "1:05", 3700 -> "1:01:40". */
export function formatTime(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = two(seconds % 60);
  return h > 0 ? `${h}:${two(m)}:${s}` : `${m}:${s}`;
}

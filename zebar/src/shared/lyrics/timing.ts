/*
 * Which line is sung now. The times are the original's: a cover may start later, be slower or
 * have a longer solo. Each click on "this line is sung now" is an anchor: one moves the lyrics,
 * two that are far apart also tell the tempo, more follow a song with other parts.
 */

export interface Line {
  /** Seconds into the original. */
  at: number;
  /** Empty where nobody sings. */
  text: string;
  /** A Japanese or Korean line in Latin letters. */
  latin?: string;
}

/** At `song` seconds of what plays, the line at `line` seconds of the original is sung. */
export interface Anchor {
  song: number;
  line: number;
}

/** Anchors closer together than this say nothing about the tempo: the new one corrects the other. */
const APART_S = 20;
/** How far off two clicks can be and still mean the same tempo. */
const LATE_S = 0.6;
/** Half as fast to twice as fast; anything else is a wrong click. */
const SLOWEST = 0.5;
const FASTEST = 2;
const MAX_ANCHORS = 12;

/** A shorter start without singing does not need to be counted down. */
const INTRO_S = 4;

/** The lines, with the intro as a line without words. */
export function withIntro(lines: Line[]): Line[] {
  return lines[0]?.at > INTRO_S && lines[0].text ? [{ at: 0, text: '' }, ...lines] : lines;
}

/** Index of the last line that has started at `at` seconds of the original, or -1. */
export function lineAt(lines: Line[], at: number): number {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (lines[middle].at <= at) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** The anchors with a new one, without those it contradicts. Sorted by time. */
export function adjusted(anchors: Anchor[], added: Anchor): Anchor[] {
  const agrees = (anchor: Anchor) => {
    const song = added.song - anchor.song;
    const speed = (added.line - anchor.line) / song;
    return Math.abs(song) >= APART_S && speed >= SLOWEST && speed <= FASTEST;
  };
  return [...anchors.filter(agrees), added].slice(-MAX_ANCHORS).sort((a, b) => a.song - b.song);
}

/** How fast the original goes by between two anchors. */
function speed(from: Anchor, to: Anchor) {
  const song = to.song - from.song;
  const line = to.line - from.line;
  return Math.abs(line - song) <= LATE_S ? 1 : line / song;
}

/** The anchor to count from at `at` seconds (of `by`), and the speed there. */
function nearest(at: number, by: keyof Anchor, anchors: Anchor[]): { from: Anchor; speed: number } {
  if (anchors.length === 0) return { from: { song: 0, line: 0 }, speed: 1 };
  if (anchors.length === 1) return { from: anchors[0], speed: 1 };
  const next = anchors.findIndex(anchor => anchor[by] > at);
  // Before the first and after the last it goes on like next to them.
  if (next === 0) return { from: anchors[0], speed: speed(anchors[0], anchors[1]) };
  if (next === -1) return { from: anchors.at(-1)!, speed: speed(anchors.at(-2)!, anchors.at(-1)!) };
  const [from, to] = [anchors[next - 1], anchors[next]];
  return { from, speed: (to.line - from.line) / (to.song - from.song) };
}

/** Seconds into what plays -> seconds into the original. */
export function toLyrics(position: number, anchors: Anchor[]): number {
  const { from, speed } = nearest(position, 'song', anchors);
  return from.line + (position - from.song) * speed;
}

/** Seconds into the original -> seconds into what plays. */
export function toSong(at: number, anchors: Anchor[]): number {
  const { from, speed } = nearest(at, 'line', anchors);
  return from.song + (at - from.line) / speed;
}

/** How fast the original goes by at that point of what plays. */
export const speedNear = (position: number, anchors: Anchor[]) => nearest(position, 'song', anchors).speed;

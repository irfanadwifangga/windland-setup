import type { Song } from './useLyrics';

/** What a song is looked up with; the next one is worked out from the last. */
export interface SongLength {
  name: string;
  /** 0 when it is not known. */
  seconds: number;
  changes: number;
}

/** Longer than this is a stream or a whole album. */
const LONGEST_S = 60 * 60;
/** A player may tell it after the title. That of a live stream grows forever, and every length asks LRCLIB again. */
const MAX_CHANGES = 2;

export function songLength(last: SongLength | null, { title, artist, duration }: Song): SongLength {
  const name = `${title}\n${artist}`.toLowerCase();
  const seconds = duration <= LONGEST_S ? Math.round(duration) : 0;
  if (last?.name !== name) return { name, seconds, changes: 0 };
  if (last.seconds === seconds || last.changes === MAX_CHANGES) return last;
  return { name, seconds, changes: last.changes + 1 };
}

import { readNumber, type Decimal } from './numbers';

/** One note's length, for a delay or a reverb that follows the song. */
export interface NoteLength {
  note: string;
  kind: 'straight' | 'dotted' | 'triplet';
  /** Milliseconds. */
  ms: number;
  dotted: number;
  triplet: number;
}

/** 1/1 is a bar in 4/4. */
const NOTES = [1, 2, 4, 8, 16, 32, 64];
const MIN_BPM = 10;
const MAX_BPM = 999;
const TEMPO = /^\s*(?:(\d[\d.,]*)\s*bpm|bpm\s+(\d[\d.,]*))(?:\s+(\S*))?\s*$/i;

const round = (ms: number) => Math.round(ms * 100) / 100;

/** "120 bpm": every note. "120 bpm 1/8": that one straight, dotted and as a triplet. */
export function noteLengths(text: string, decimal: Decimal): NoteLength[] | null {
  const typed = text.match(TEMPO);
  const bpm = typed && readNumber(typed[1] ?? typed[2], decimal);
  if (!bpm || bpm < MIN_BPM || bpm > MAX_BPM) return null;
  const wanted = typed[3] ?? '';
  const picked = NOTES.find(note => `1/${note}` === wanted);
  if (wanted && !picked && !'1/'.startsWith(wanted)) return null;

  const length = (note: number, kind: NoteLength['kind']): NoteLength => {
    const straight = (4 * 60_000) / bpm / note;
    const ms = { straight, dotted: straight * 1.5, triplet: (straight * 2) / 3 };
    return { note: `1/${note}`, kind, ms: round(ms[kind]), dotted: round(ms.dotted), triplet: round(ms.triplet) };
  };
  return picked ? (['straight', 'dotted', 'triplet'] as const).map(kind => length(picked, kind)) : NOTES.map(note => length(note, 'straight'));
}

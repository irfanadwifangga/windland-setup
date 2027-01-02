import { useCallback, useEffect, useRef, useState } from 'react';
import { runScript } from '../scripts';
import { songLength, type SongLength } from './songLength';
import { adjusted, type Anchor, type Line } from './timing';

/** What `windland lyrics` found (helper/src/lyrics.rs). */
export interface Match {
  id: number;
  title: string;
  artist: string;
  duration: number;
  /** False when only the name fits: it may be another song. */
  sure: boolean;
  /** Whether the lines have times. */
  synced: boolean;
  lines: Line[];
}

interface Answer {
  ok: boolean;
  matches?: Match[];
  error?: string;
}

export interface Song {
  title: string;
  artist: string;
  /** Seconds. */
  duration: number;
}

/** What you picked and adjusted for a song, for the next time it plays. */
interface Choice {
  id?: number;
  /** The text it was found with, when the song's own title did not find it. */
  typed?: string;
  anchors: Anchor[];
}

const NO_CHOICE: Choice = { anchors: [] };
const CHOICES_KEY = 'windland:lyrics:songs';
const MAX_CHOICES = 200;
/** A new song's title is there a moment before its length. */
const SETTLES_MS = 400;
/** The most zpack.json lets through, as bytes. */
const MAX_TEXT = 300;

const encoder = new TextEncoder();
/** The start of the text as hex; never half a letter. */
function hex(text: string) {
  const bytes = encoder.encode(text.trim());
  let end = Math.min(bytes.length, MAX_TEXT);
  while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end -= 1;
  return Array.from(bytes.subarray(0, end), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function ask(what: 'find' | 'search', text: string, ...more: string[]): Promise<Answer> {
  const words = hex(text);
  if (!words) return { ok: true };
  return runScript<Answer>('lyrics', [what, words, ...more]).catch(error => ({ ok: false, error: String(error) }));
}

/** The newest last, as [song, choice]. */
function choices(): [string, Choice][] {
  try {
    return JSON.parse(localStorage.getItem(CHOICES_KEY) ?? '[]');
  } catch {
    return [];
  }
}

function remember(song: string, choice: Choice) {
  const others = choices().filter(([name]) => name !== song);
  const isPlain = choice.id === undefined && choice.anchors.length === 0;
  try {
    localStorage.setItem(CHOICES_KEY, JSON.stringify(isPlain ? others : [...others, [song, choice]].slice(-MAX_CHOICES)));
  } catch {
    // only for this time
  }
}

/**
 * The lyrics of a song, which ones of those that were found, and how they are adjusted to it.
 * `isOn`: only then the title goes to lrclib.net.
 */
export function useLyrics(song: Song, isOn: boolean) {
  const length = useRef<SongLength | null>(null);
  length.current = songLength(length.current, song);
  const { name, seconds } = length.current;
  const key = `${name}\n${seconds}`;
  const [found, setFound] = useState<{ key: string; answer: Answer } | null>(null);
  const [choice, setChoice] = useState<{ key: string; value: Choice } | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!isOn) return;
    let current = true;
    const kept = choices().find(([name]) => name === key)?.[1] ?? NO_CHOICE;
    setChoice({ key, value: kept });
    setFound(null);
    const id = window.setTimeout(async () => {
      const answer = await (kept.typed ? ask('search', kept.typed) : ask('find', song.title, hex(song.artist) || '-', String(seconds)));
      if (current) setFound({ key, answer });
    }, SETTLES_MS);
    return () => {
      current = false;
      window.clearTimeout(id);
    };
  }, [key, round, isOn]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = useCallback(
    (value: Choice) => {
      setChoice({ key, value });
      remember(key, value);
    },
    [key],
  );

  const answer = found?.key === key ? found.answer : null;
  const picked = choice?.key === key ? choice.value : NO_CHOICE;
  /** This line is sung at that moment of the song. */
  const adjust = useCallback((anchor: Anchor) => change({ ...picked, anchors: adjusted(picked.anchors, anchor) }), [change, picked]);
  const matches = answer?.matches ?? [];
  return {
    isLoading: answer === null,
    error: answer?.ok === false ? (answer.error ?? '') : null,
    matches,
    match: matches.find(({ id }) => id === picked.id) ?? matches[0] ?? null,
    anchors: picked.anchors,
    /** How long the song is, or 0. */
    seconds,
    retry: () => setRound(count => count + 1),
    adjust,
    reset: () => change({ ...picked, anchors: [] }),
    /** Other lyrics, from `matches` or found with `typed`. */
    pick: (match: Match, among: Match[], typed?: string) => {
      change({ id: match.id, typed: typed ?? picked.typed, anchors: [] });
      if (typed) setFound({ key, answer: { ok: true, matches: among } });
    },
    search: (text: string) => ask('search', text),
  };
}

export type Lyrics = ReturnType<typeof useLyrics>;

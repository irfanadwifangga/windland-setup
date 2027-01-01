/**
 * Matching and ranking for the launcher. Pure functions, no React: easy to reason about and to
 * try out in the browser console.
 *
 * A query matches a text when every word of the query is found in it, as a prefix (best), at
 * the start of a word, inside a word, or as letters in order ("vsc" in "Visual Studio Code").
 * Things picked often and lately (the helper's usage scores) rank higher.
 */

export interface Match {
  score: number;
  /** Indexes of the matched characters, for highlighting. */
  hits: number[];
}

const WORD_BREAK = /[\s\-_.()/\\:]/;

/** How well one query word matches `text` (both lower case), or null. */
function matchWord(text: string, word: string): Match | null {
  const at = text.indexOf(word);
  if (at !== -1) {
    const hits = Array.from({ length: word.length }, (_, i) => at + i);
    if (at === 0) return { score: 100, hits };
    // Prefer an occurrence at the start of a word over the first one.
    const wordStart = findWordStart(text, word);
    if (wordStart !== -1) return { score: 85, hits: Array.from({ length: word.length }, (_, i) => wordStart + i) };
    return { score: 60, hits };
  }
  // Letters in order; first letters of words count double.
  const hits: number[] = [];
  let from = 0;
  let bonus = 0;
  for (const char of word) {
    const index = text.indexOf(char, from);
    if (index === -1) return null;
    if (index === 0 || WORD_BREAK.test(text[index - 1])) bonus += 2;
    hits.push(index);
    from = index + 1;
  }
  const spread = hits[hits.length - 1] - hits[0] + 1 - word.length;
  return { score: Math.max(5, 30 + bonus * 3 - spread), hits };
}

function findWordStart(text: string, word: string): number {
  let at = text.indexOf(word, 1);
  while (at !== -1) {
    if (WORD_BREAK.test(text[at - 1])) return at;
    at = text.indexOf(word, at + 1);
  }
  return -1;
}

/** Every word of `query` must match `text`; the score is their average. */
export function match(text: string, query: string): Match | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { score: 0, hits: [] };
  const lower = text.toLowerCase();
  let total = 0;
  const hits = new Set<number>();
  for (const word of words) {
    const found = matchWord(lower, word);
    if (!found) return null;
    total += found.score;
    found.hits.forEach(hit => hits.add(hit));
  }
  return { score: total / words.length, hits: [...hits].sort((a, b) => a - b) };
}

export interface Rankable {
  key: string;
  title: string;
  /** Searched too, at half weight (a window's app name, a command's words). */
  keywords?: string;
  /** Throws something away: Enter must not land on it by accident, so it never wins a tie and gets no usage bonus. */
  deletes?: boolean;
}

export interface Ranked<T> {
  item: T;
  score: number;
  /** How well the words fit, without the usage bonus (see GOOD_FIT). */
  fit?: number;
  hits: number[];
}

/**
 * From here on a match is meant: words as typed score 42 or more, short forms like "vsc" or "ppt"
 * around 30. Letters that only happen to be there ("report" in "repo git project") stay under 20.
 */
export const GOOD_FIT = 25;

/** Bonus for usage: grows slowly, so a perfect name match still beats a much-used app. */
export function usageBonus(usage: number) {
  return 15 * Math.log1p(Math.max(0, usage));
}

/** Items that match `query`, best first. */
export function rank<T extends Rankable>(items: T[], query: string, usage: Record<string, number>, limit = 9): Ranked<T>[] {
  const ranked: Ranked<T>[] = [];
  for (const item of items) {
    const inTitle = match(item.title, query);
    const inKeywords = item.keywords ? match(item.keywords, query) : null;
    if (!inTitle && !inKeywords) continue;
    const base = Math.max(inTitle?.score ?? 0, (inKeywords?.score ?? 0) / 2);
    ranked.push({ item, score: base + usageBonus(item.deletes ? 0 : (usage[item.key] ?? 0)), fit: base, hits: inTitle?.hits ?? [] });
  }
  const deletes = ({ item }: Ranked<T>) => Number(item.deletes ?? false);
  return ranked.sort((a, b) => b.score - a.score || deletes(a) - deletes(b) || a.item.title.localeCompare(b.item.title)).slice(0, limit);
}

/** Splits `text` into plain and highlighted runs for the matched characters. */
export function highlight(text: string, hits: number[]): { text: string; hit: boolean }[] {
  const set = new Set(hits);
  const runs: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const hit = set.has(i);
    const last = runs[runs.length - 1];
    if (last && last.hit === hit) last.text += text[i];
    else runs.push({ text: text[i], hit });
  }
  return runs;
}

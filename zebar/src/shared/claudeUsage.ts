import { useCallback, useEffect, useRef, useState } from 'react';
import { runScript } from './scripts';

/** One line of Claude Code's /usage (`windland claude usage`, helper/src/claude/usage.rs). */
export interface Limit {
  kind: 'session' | 'week';
  /** The model it is for; null when it counts for all of them. */
  model: string | null;
  /** In percent. */
  used: number;
  /** When it starts over (Unix ms). */
  resets: number | null;
  /** How long it runs, in seconds. */
  length: number;
}

export interface ClaudeUsage {
  /** Empty until Claude Code has answered, and without a plan that has limits. */
  limits: Limit[];
  /** When it answered (Unix ms). */
  at: number | null;
  isAsking: boolean;
  /** Why there is no newer answer. */
  error: string | null;
}

type Answer = { ok: true; at: number; limits: Limit[] } | { ok: false; error: string };

/** How the bar tells the toasts about the limits. */
export const LIMITS_EVENT = 'windland:claude';

const ASK_EVERY_MS = 10 * 60 * 1000;
/** Not together with everything else that starts with the bar. */
const FIRST_MS = 8000;
const WARN_AT = [80, 95];
/** Running out this shortly before the limit starts over does not matter. */
const SPARE_MS = 10 * 60 * 1000;

/** The limit at this moment: with nothing used once it has started over. */
export function atMoment(limit: Limit, now: number): Limit {
  return limit.resets !== null && limit.resets <= now ? { ...limit, used: 0, resets: null } : limit;
}

/** How much of its time has gone, from 0 to 1. */
export function elapsed({ resets, length }: Limit, now: number): number | null {
  return resets === null ? null : Math.min(1, Math.max(0, 1 - (resets - now) / (length * 1000)));
}

/** The one you will run into first. */
export function tightest(limits: Limit[]): Limit | null {
  return limits.reduce<Limit | null>((most, limit) => (most && most.used >= limit.used ? most : limit), null);
}

/** When it is used up if you go on like this (Unix ms), or null when it lasts, or nobody can say yet. */
export function runsOut(limit: Limit, now: number): number | null {
  const gone = elapsed(limit, now);
  if (limit.resets === null || gone === null || gone < 0.1 || limit.used < 10 || limit.used >= 100) return null;
  const length = limit.length * 1000;
  const end = limit.resets - length + (gone * length * 100) / limit.used;
  return end < limit.resets - SPARE_MS ? end : null;
}

/** What was said about each limit: the highest of WARN_AT that it has passed. */
export type Said = Record<string, number>;

/** The limits to warn about now, and what has been said after that. */
export function warnings(limits: Limit[], said: Said): { now: Limit[]; said: Said } {
  const now: Limit[] = [];
  const next: Said = {};
  for (const limit of limits) {
    if (limit.resets === null) continue;
    const name = `${limit.kind} ${limit.model ?? ''} ${limit.resets}`;
    const passed = WARN_AT.findLast(percent => limit.used >= percent) ?? 0;
    if (passed > (said[name] ?? 0)) now.push(limit);
    if (Math.max(passed, said[name] ?? 0) > 0) next[name] = Math.max(passed, said[name] ?? 0);
  }
  return { now, said: next };
}

/**
 * How much of the Claude plan is used up. Asks every ten minutes, not while a game runs
 * (`isPaused`), and when `isOpen` turns true. Claude Code needs a few seconds to answer.
 */
export function useClaudeUsage({ isOpen, isPaused }: { isOpen: boolean; isPaused: boolean }) {
  const [usage, setUsage] = useState<ClaudeUsage>({ limits: [], at: null, isAsking: false, error: null });
  const busy = useRef(false);
  const paused = useRef(isPaused);
  paused.current = isPaused;

  /** `isFresh`: not an answer from a few minutes ago. */
  const ask = useCallback(async (isFresh: boolean) => {
    if (busy.current) return;
    busy.current = true;
    setUsage(last => ({ ...last, isAsking: true }));
    const answer = await runScript<Answer>('claude', isFresh ? ['usage', 'now'] : ['usage']).catch((error): Answer => ({ ok: false, error: String(error) }));
    busy.current = false;
    setUsage(last =>
      answer.ok ? { limits: answer.limits, at: answer.at, isAsking: false, error: null } : { ...last, isAsking: false, error: answer.error },
    );
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => void ask(false), FIRST_MS);
    const id = window.setInterval(() => !paused.current && void ask(false), ASK_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [ask]);

  useEffect(() => {
    if (isOpen) void ask(true);
  }, [isOpen, ask]);

  return { usage, refresh: useCallback(() => void ask(true), [ask]) };
}

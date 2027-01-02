import { useEffect, useState } from 'react';
import { formatDuration } from './duration';
import type { Key } from './i18n';
import { watchScript } from './scripts';

export type ClaudeState = 'waiting' | 'working' | 'done' | 'ready';

/** One that runs on this PC (helper/src/claude/sessions.rs). */
export interface ClaudeSession {
  pid: number;
  project: string;
  /** What it is about. */
  name: string | null;
  state: ClaudeState;
  /** What it waits for. */
  why: string | null;
  /** When it got into this state (ms), if anybody saw that. */
  since: number | null;
}

const ASKS: Record<string, Key> = { 'permission prompt': 'sessions.permission', 'sandbox request': 'sessions.permission', 'input needed': 'sessions.question' };

export const stateName = ({ state, why }: Pick<ClaudeSession, 'state' | 'why'>): Key => (state === 'waiting' && ASKS[why ?? '']) || `sessions.${state}`;

/** How long it has been like that: "12m". Not for the first minute, and not for one that nobody has asked anything. */
export function stateTime({ state, since }: Pick<ClaudeSession, 'state' | 'since'>, now: number) {
  const minutes = since === null || state === 'ready' ? 0 : Math.floor((now - since) / 60_000);
  return minutes < 1 ? '' : formatDuration(minutes * 60);
}

/** It neither works nor waits for you: nothing to do there, and nothing that will change by itself. */
const isIdle = ({ state }: ClaudeSession) => state === 'done' || state === 'ready';

/** With the time in it: when the same session is done again, that is something new. */
const mark = ({ pid, state, since }: ClaudeSession) => `${pid} ${state} ${since}`;

/** What to remember of a list that you have looked at. */
export const marks = (sessions: ClaudeSession[]) => sessions.filter(isIdle).map(mark);

export const isNews = (session: ClaudeSession, seen: string[]) => !isIdle(session) || !seen.includes(mark(session));

const SEEN_KEY = 'windland:claude:seen';

function loadSeen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
  } catch {
    return [];
  }
}

/**
 * For as long as the panel is open: the sessions without those that were done already the last time
 * you looked. Claude's app leaves those running, and they would only fill the panel.
 */
export function useNews(sessions: ClaudeSession[]) {
  const [seen] = useState(loadSeen);
  useEffect(() => {
    // Empty is also what the list is before the helper has said anything.
    if (sessions.length > 0) localStorage.setItem(SEEN_KEY, JSON.stringify(marks(sessions)));
  }, [sessions]);
  return sessions.filter(session => isNews(session, seen));
}

/** The Claude Code sessions on this PC, the ones that wait for you first. */
export function useClaudeSessions() {
  const [sessions, setSessions] = useState<ClaudeSession[]>([]);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    watchScript<{ ok: boolean; sessions?: ClaudeSession[] }>('claude', result => setSessions(result.sessions ?? []))
      .then(kill => (cancelled ? kill() : (stop = kill)))
      .catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  return sessions;
}

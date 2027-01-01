import type { Translate } from './i18n';
import { useCallback, useEffect, useState } from 'react';
import { runScript } from './scripts';

export interface WinNotification {
  id: string;
  app: string;
  /** Sender's AppUserModelID, used to open the app. */
  appId: string | null;
  /** URI the toast opens on click (protocol toasts only), e.g. a web link. */
  launch: string | null;
  title: string;
  body: string;
  /** ISO time it arrived, or null if Windows did not record it. */
  time: string | null;
  /** Only Windland's own about a Claude Code session (helper/src/claude.rs); `title` is its project. */
  claude?: 'waiting' | 'done';
}

/** The words to show. The helper does not know the UI language, so a Claude Code state is worded here. */
export function notificationText({ claude, title, body }: WinNotification, t: Translate) {
  if (!claude) return { title, body };
  return { title: t(claude === 'done' ? 'claude.done' : 'claude.waiting'), body: [title, body].filter(Boolean).join(' · ') };
}

export type NotificationsState =
  | { status: 'loading' }
  | { status: 'unavailable'; reason: string }
  | { status: 'ready'; items: WinNotification[] };

interface ScriptResult {
  ok: boolean;
  error?: string;
  notifications?: WinNotification[];
}

/**
 * Notifications currently in the Windows notification center, read by
 * scripts/notifications.js from the local notification database (experiment).
 * Polls every `intervalMs`; the bar uses a slow rate in the background and a fast one
 * while the dashboard is open.
 */
export function useNotifications(intervalMs: number) {
  const [state, setState] = useState<NotificationsState>({ status: 'loading' });

  const refresh = useCallback(async () => {
    try {
      const result = await runScript<ScriptResult>('notifications', ['list']);
      if (result.ok && result.notifications) setState({ status: 'ready', items: result.notifications });
      else setState({ status: 'unavailable', reason: result.error ?? 'unknown' });
    } catch (error) {
      setState({ status: 'unavailable', reason: error instanceof Error ? error.message : String(error) });
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), intervalMs);
    return () => window.clearInterval(id);
  }, [refresh, intervalMs]);

  return { state, refresh };
}

/** "just now", "5 min ago", "2 h ago", "yesterday", or a date (in the UI language). */
export function timeAgo(iso: string | null, t: Translate, locale: string, now = Date.now()) {
  if (!iso) return '';
  const minutes = Math.round((now - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return t('time.justNow');
  if (minutes < 60) return t('time.minutesAgo', { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t('time.hoursAgo', { n: hours });
  if (hours < 48) return t('time.yesterday');
  return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}

const HIDDEN_KEY = 'windland:notifications:hidden';

function loadHidden(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/**
 * Notifications the user hid in the dashboard. Windows' own notification center is not
 * touched (writing to its database while Windows uses it could corrupt it), so this is a
 * local "seen" list, trimmed to ids that still exist.
 */
export function useHiddenNotifications(state: NotificationsState) {
  const [hidden, setHidden] = useState(loadHidden);

  const save = (next: Set<string>) => {
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
    } catch {
      // ignore
    }
  };

  // Forget ids that Windows no longer has, so the list does not grow forever.
  useEffect(() => {
    if (state.status !== 'ready') return;
    const alive = new Set(state.items.map(item => item.id));
    const pruned = new Set([...hidden].filter(id => alive.has(id)));
    if (pruned.size !== hidden.size) save(pruned);
  }, [state]);

  const visible: NotificationsState =
    state.status === 'ready' ? { status: 'ready', items: state.items.filter(item => !hidden.has(item.id)) } : state;

  return {
    visible,
    hide: (id: string) => save(new Set([...hidden, id])),
    hideAll: () => state.status === 'ready' && save(new Set([...hidden, ...state.items.map(item => item.id)])),
  };
}

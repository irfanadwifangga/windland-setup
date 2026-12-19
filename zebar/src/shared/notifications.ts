import { useCallback, useEffect, useRef, useState } from 'react';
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

/** "baru saja", "5 mnt lalu", "2 jam lalu", "kemarin", or a date. */
export function timeAgo(iso: string | null, now = Date.now()) {
  if (!iso) return '';
  const minutes = Math.round((now - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'baru saja';
  if (minutes < 60) return `${minutes} mnt lalu`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  if (hours < 48) return 'kemarin';
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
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

/** Toasts only for notifications this recent (older ones are just catching up after a restart). */
const TOAST_MAX_AGE_MS = 3 * 60 * 1000;
const TOAST_MS = 6000;

/**
 * The newest notification that arrived since the previous poll, shown in the bar's island
 * for a few seconds. Nothing on the first poll, so starting Zebar doesn't replay old ones.
 */
export function useNotificationToast(state: NotificationsState) {
  const [toast, setToast] = useState<WinNotification | null>(null);
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (state.status !== 'ready') return;
    const ids = new Set(state.items.map(item => item.id));
    const previous = seen.current;
    seen.current = ids;
    if (!previous) return;
    const fresh = state.items.find(
      item => !previous.has(item.id) && (!item.time || Date.now() - new Date(item.time).getTime() < TOAST_MAX_AGE_MS),
    );
    if (fresh) setToast(fresh);
  }, [state]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(id);
  }, [toast]);

  return { toast, dismiss: () => setToast(null) };
}

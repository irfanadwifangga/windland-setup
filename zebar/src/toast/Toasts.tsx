import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Music2, X } from 'lucide-react';
import * as zebar from 'zebar';
import type { MediaSession } from 'zebar';
import { useAlbumArt } from '../shared/media';
import { Marquee } from '../shared/Marquee';
import { openNotificationTarget, playNotificationSound, watchScript } from '../shared/scripts';
import type { WinNotification } from '../shared/notifications';
import { snappy } from '../shared/motion';
import { fitToastWindow, TOAST_WIDTH } from './toastWindow';

type Toast =
  | { id: string; kind: 'notification'; notification: WinNotification }
  | { id: string; kind: 'media'; session: MediaSession };

interface WatchResult {
  ok: boolean;
  notifications?: WinNotification[];
}

const MAX_TOASTS = 3;
const SHOW_MS = { notification: 6000, media: 4000 } as const;
/** Older than this = Windows catching up after a restart, not a new message. */
const MAX_AGE_MS = 2 * 60 * 1000;
const PADDING = 12;

const providers = zebar.createProviderGroup({ media: { type: 'media' } });

/**
 * Bottom-right toasts, in place of Windows' own banners: new notifications (read live from
 * the notification database by `notifications.js watch`) and track changes.
 */
export function Toasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [hovered, setHovered] = useState(false);
  const stackRef = useRef<HTMLDivElement>(null);
  const isEmpty = useRef(true);
  isEmpty.current = toasts.length === 0;

  // Start out of sight until the first toast.
  useEffect(() => void fitToastWindow(0), []);

  const push = useCallback((toast: Toast) => {
    setToasts(current => [...current.filter(t => t.id !== toast.id), toast].slice(-MAX_TOASTS));
  }, []);
  const dismiss = useCallback((id: string) => setToasts(current => current.filter(t => t.id !== id)), []);

  useNotificationToasts(push);
  useTrackToasts(push, toasts, dismiss);

  // Keep the window exactly as tall as the stack.
  useEffect(() => {
    const element = stackRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (element.offsetHeight > 0) void fitToastWindow(element.offsetHeight + PADDING * 2);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="toast-root" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <div ref={stackRef} className="toast-stack" style={{ width: TOAST_WIDTH }}>
        <AnimatePresence initial={false} onExitComplete={() => isEmpty.current && void fitToastWindow(0)}>
          {toasts.map(toast => (
            <ToastCard key={toast.id} toast={toast} paused={hovered} dismiss={dismiss} />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function ToastCard({ toast, paused, dismiss }: { toast: Toast; paused: boolean; dismiss: (id: string) => void }) {
  const onDismiss = () => dismiss(toast.id);

  // Auto-dismiss; hovering the stack holds every toast (the countdown restarts after).
  useEffect(() => {
    if (paused) return;
    const id = window.setTimeout(() => dismiss(toast.id), SHOW_MS[toast.kind]);
    return () => window.clearTimeout(id);
  }, [paused, toast.id, toast.kind, dismiss]);

  const onOpen = () => {
    if (toast.kind === 'notification') openNotificationTarget(toast.notification);
    onDismiss();
  };

  return (
    <motion.div
      layout
      className={`toast toast-${toast.kind}`}
      initial={{ opacity: 0, x: 48 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 48, transition: { duration: 0.16 } }}
      transition={snappy}
    >
      <button className="toast-body" onClick={onOpen}>
        {toast.kind === 'notification' ? <NotificationContent notification={toast.notification} /> : <TrackContent session={toast.session} />}
      </button>
      <button className="toast-close" onClick={onDismiss} aria-label="Tutup">
        <X size={12} />
      </button>
    </motion.div>
  );
}

function NotificationContent({ notification }: { notification: WinNotification }) {
  return (
    <>
      <span className="toast-icon">
        <Bell size={16} />
      </span>
      <span className="toast-text">
        <span className="toast-app">{notification.app}</span>
        {notification.title && <Marquee className="toast-title">{notification.title}</Marquee>}
        {notification.body && <span className="toast-message">{notification.body}</span>}
      </span>
    </>
  );
}

function TrackContent({ session }: { session: MediaSession }) {
  const art = useAlbumArt(session);
  return (
    <>
      <span className="toast-art">{art ? <img src={art} alt="" /> : <Music2 size={18} />}</span>
      <span className="toast-text">
        <span className="toast-app">Sedang diputar</span>
        <Marquee className="toast-title">{session.title}</Marquee>
        {session.artist && <span className="toast-message">{session.artist}</span>}
      </span>
    </>
  );
}

/** New Windows notifications, live from `notifications.js watch`. */
function useNotificationToasts(push: (toast: Toast) => void) {
  useEffect(() => {
    let seen: Set<string> | null = null;
    let stop: (() => void) | undefined;
    let cancelled = false;

    void watchScript<WatchResult>('notifications', result => {
      if (!result.ok || !result.notifications) return;
      const ids = new Set(result.notifications.map(n => n.id));
      const previous = seen;
      seen = ids;
      if (!previous) return; // first list: what was already there, no toasts
      const fresh = result.notifications
        .filter(n => !previous.has(n.id) && (!n.time || Date.now() - new Date(n.time).getTime() < MAX_AGE_MS))
        .reverse(); // oldest first, so the newest ends up at the bottom
      for (const notification of fresh) push({ id: `n-${notification.id}`, kind: 'notification', notification });
      // One sound per batch, like Windows does for its own banners.
      if (fresh.length > 0) playNotificationSound();
    })
      .then(stopWatching => {
        if (cancelled) stopWatching();
        else stop = stopWatching;
      })
      .catch(error => console.warn('[windland] notification watcher failed', error));

    return () => {
      cancelled = true;
      stop?.();
    };
  }, [push]);
}

/** A toast when the playing track changes (not on start-up, not for pause/resume). */
function useTrackToasts(push: (toast: Toast) => void, toasts: Toast[], dismiss: (id: string) => void) {
  const [session, setSession] = useState<MediaSession | null>(providers.outputMap.media?.currentSession ?? null);
  const lastTrack = useRef<string | null>(null);
  const toastsNow = useRef(toasts);
  toastsNow.current = toasts;

  useEffect(() => {
    providers.onOutput(() => setSession(providers.outputMap.media?.currentSession ?? null));
  }, []);

  useEffect(() => {
    if (!session?.title) return;
    const track = `${session.sessionId}|${session.title}|${session.artist}`;
    const previous = lastTrack.current;
    lastTrack.current = track;
    if (previous === null || previous === track || !session.isPlaying) return;
    // One track toast at a time: a quick skip replaces the previous one.
    for (const t of toastsNow.current) if (t.kind === 'media') dismiss(t.id);
    push({ id: `m-${track}`, kind: 'media', session });
  }, [session, push, dismiss]);
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, CalendarClock, Eye, Music2, Timer, X } from 'lucide-react';
import * as zebar from 'zebar';
import type { MediaSession } from 'zebar';
import { timeLabel, useCalendarEvents, type CalendarEvent } from '../shared/calendar';
import { shownSession, useAlbumArt } from '../shared/media';
import { useLang } from '../shared/i18n';
import { Marquee } from '../shared/Marquee';
import { openNotificationTarget, playNotificationSound, runScript, watchScript } from '../shared/scripts';
import type { WinNotification } from '../shared/notifications';
import { snappy } from '../shared/motion';
import { useQuietMode } from '../shared/quiet';
import { eventsToRemind, reminderKey } from './meetingReminder';
import { fitToastWindow, TOAST_WIDTH } from './toastWindow';
import { formatDuration } from '../shared/duration';

type Toast =
  | { id: string; kind: 'notification'; notification: WinNotification }
  | { id: string; kind: 'media'; session: MediaSession }
  | { id: string; kind: 'break' }
  | { id: string; kind: 'meeting'; event: CalendarEvent }
  /** `windland pick color`: the hex code just copied. */
  | { id: string; kind: 'color'; hex: string; rgb: string }
  /** A launcher timer ("timer 10m cek render") ran out. */
  | { id: string; kind: 'timer'; label: string; seconds: number }
  /** Quiet mode ended: what came in meanwhile. */
  | { id: string; kind: 'held'; notifications: WinNotification[] };

interface WatchResult {
  ok: boolean;
  notifications?: WinNotification[];
}

const MAX_TOASTS = 3;
/** Eye break (20-20-20 rule): every 20 min of screen time, look ~6 m away for 20 s. */
const BREAK_EVERY_MS = 20 * 60 * 1000;
const BREAK_SECONDS = 20;
/** Away this long (no keyboard/mouse) counts as a break and restarts the 20 minutes. */
const AWAY_S = 5 * 60;
/** Idle under this counts as using the screen (reading without touching anything). */
const ACTIVE_S = 2 * 60;
const CHECK_MS = 60 * 1000;
const SNOOZE_MS = 60 * 60 * 1000;
const SHOW_MS = { notification: 6000, media: 4000, break: BREAK_SECONDS * 1000 + 5000, meeting: 60_000, held: 10_000, color: 4000, timer: 30_000 } as const;
/** App name of the color picker's notifications (helper/src/picker.rs). */
const COLOR_APP = 'Color picker';
const HEX = /^#[0-9A-F]{6}$/;
/** How often to look whether a calendar event starts within the next 5 minutes. */
const MEETING_CHECK_MS = 30 * 1000;
/** Older than this = Windows catching up after a restart, not a new message. */
const MAX_AGE_MS = 2 * 60 * 1000;
const PADDING = 12;

const providers = zebar.createProviderGroup({ media: { type: 'media' } });

/**
 * Bottom-right toasts, in place of Windows' own banners: new notifications (read live from
 * the notification database by `windland notifications watch`), track changes, eye breaks and
 * calendar events about to start. In quiet mode (fullscreen app or Pomodoro focus, see
 * shared/quiet.ts) only calendar reminders show; the notifications that came in meanwhile
 * show as one summary toast when it ends.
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

  // Quiet mode: hold everything but calendar reminders; notifications are kept for the summary.
  const quiet = useQuietMode();
  const quietNow = useRef(quiet);
  quietNow.current = quiet;
  const held = useRef<WinNotification[]>([]);
  const pushOrHold = useCallback(
    (toast: Toast) => {
      // A picked color is an answer to what you just did: never held.
      if (!quietNow.current || toast.kind === 'meeting' || toast.kind === 'color' || toast.kind === 'timer') return push(toast);
      if (toast.kind === 'notification') held.current.push(toast.notification);
    },
    [push],
  );
  useEffect(() => {
    if (quiet || held.current.length === 0) return;
    const notifications = held.current;
    held.current = [];
    push({ id: `held-${Date.now()}`, kind: 'held', notifications });
    playNotificationSound();
  }, [quiet, push]);

  useNotificationToasts(pushOrHold, quietNow);
  useTrackToasts(pushOrHold, toasts, dismiss);
  const snoozeBreaks = useEyeBreak(pushOrHold);
  useMeetingReminders(push);
  useTimers(pushOrHold);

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
            <ToastCard key={toast.id} toast={toast} paused={hovered} dismiss={dismiss} onSnooze={snoozeBreaks} />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function ToastCard({ toast, paused, dismiss, onSnooze }: { toast: Toast; paused: boolean; dismiss: (id: string) => void; onSnooze: () => void }) {
  const { t } = useLang();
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
      {toast.kind === 'break' ? (
        <BreakContent
          onDone={onDismiss}
          onSnooze={() => {
            onSnooze();
            onDismiss();
          }}
        />
      ) : (
        <button className="toast-body" onClick={onOpen}>
          {toast.kind === 'notification' ? (
            <NotificationContent notification={toast.notification} />
          ) : toast.kind === 'meeting' ? (
            <MeetingContent event={toast.event} />
          ) : toast.kind === 'held' ? (
            <HeldContent notifications={toast.notifications} />
          ) : toast.kind === 'timer' ? (
            <TimerContent label={toast.label} seconds={toast.seconds} />
          ) : toast.kind === 'color' ? (
            <ColorContent hex={toast.hex} rgb={toast.rgb} />
          ) : (
            <TrackContent session={toast.session} />
          )}
        </button>
      )}
      <button className="toast-close" onClick={onDismiss} aria-label={t('toast.close')}>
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

function TimerContent({ label, seconds }: { label: string; seconds: number }) {
  const { t } = useLang();
  return (
    <>
      <span className="toast-icon">
        <Timer size={16} />
      </span>
      <span className="toast-text">
        <span className="toast-app">{t('toast.timer')}</span>
        <Marquee className="toast-title">{label || t('toast.timerDone')}</Marquee>
        <span className="toast-message">{t('toast.timerAfter', { time: formatDuration(seconds) })}</span>
      </span>
    </>
  );
}

interface TimerEntry {
  id: string;
  label: string;
  ends: number;
  seconds: number;
}

/**
 * Launcher timers (`windland timer watch`): one clock per timer; when it runs out the toast
 * shows, with the sound, even in quiet mode, and the timer leaves the list. A cancelled timer
 * drops out of the list and its clock is stopped.
 */
function useTimers(push: (toast: Toast) => void) {
  useEffect(() => {
    const clocks = new Map<string, number>();
    let stop: (() => void) | undefined;
    let cancelled = false;

    void watchScript<{ ok: boolean; timers?: TimerEntry[] }>('timer', result => {
      if (!result.ok) return;
      const timers = result.timers ?? [];
      const ids = new Set(timers.map(timer => timer.id));
      for (const [id, clock] of clocks) {
        if (!ids.has(id)) {
          window.clearTimeout(clock);
          clocks.delete(id);
        }
      }
      for (const timer of timers) {
        if (clocks.has(timer.id)) continue;
        const clock = window.setTimeout(() => {
          clocks.delete(timer.id);
          push({ id: `timer-${timer.id}`, kind: 'timer', label: timer.label, seconds: timer.seconds });
          playNotificationSound();
          void runScript('timer', ['done', timer.id]).catch(() => {});
        }, Math.max(0, timer.ends - Date.now()));
        clocks.set(timer.id, clock);
      }
    })
      .then(stopWatching => {
        if (cancelled) stopWatching();
        else stop = stopWatching;
      })
      .catch(error => console.warn('[windland] timer watcher failed', error));

    return () => {
      cancelled = true;
      stop?.();
      for (const clock of clocks.values()) window.clearTimeout(clock);
    };
  }, [push]);
}

function ColorContent({ hex, rgb }: { hex: string; rgb: string }) {
  const { t } = useLang();
  return (
    <>
      <span className="toast-swatch" style={{ background: hex }} aria-hidden />
      <span className="toast-text">
        <span className="toast-app">{t('toast.colorCopied')}</span>
        <span className="toast-title toast-hex">{hex}</span>
        <span className="toast-message">{rgb}</span>
      </span>
    </>
  );
}

function HeldContent({ notifications }: { notifications: WinNotification[] }) {
  const { t } = useLang();
  const apps = [...new Set(notifications.map(n => n.app).filter(Boolean))];
  const newest = notifications[notifications.length - 1];
  return (
    <>
      <span className="toast-icon">
        <Bell size={16} />
      </span>
      <span className="toast-text">
        <span className="toast-app">{t('toast.heldTitle')}</span>
        <Marquee className="toast-title">{t('toast.heldCount', { count: notifications.length, apps: apps.join(', ') })}</Marquee>
        {newest?.title && <span className="toast-message">{t('toast.heldNewest', { title: newest.title })}</span>}
      </span>
    </>
  );
}

function TrackContent({ session }: { session: MediaSession }) {
  const { t } = useLang();
  const art = useAlbumArt(session);
  return (
    <>
      <span className="toast-art">{art ? <img src={art} alt="" /> : <Music2 size={18} />}</span>
      <span className="toast-text">
        <span className="toast-app">{t('toast.nowPlaying')}</span>
        <Marquee className="toast-title">{session.title}</Marquee>
        {session.artist && <span className="toast-message">{session.artist}</span>}
      </span>
    </>
  );
}

function MeetingContent({ event }: { event: CalendarEvent }) {
  const { t, locale } = useLang();
  const minutes = Math.max(1, Math.round((new Date(event.start).getTime() - Date.now()) / 60_000));
  return (
    <>
      <span className="toast-icon">
        <CalendarClock size={16} />
      </span>
      <span className="toast-text">
        <span className="toast-app">
          {t('toast.meeting')} · {t('calendar.inMinutes', { minutes })}
        </span>
        <Marquee className="toast-title">{event.title}</Marquee>
        <span className="toast-message">
          {timeLabel(event, t, locale)}
          {event.location ? ` · ${event.location}` : ''}
        </span>
      </span>
    </>
  );
}

function BreakContent({ onDone, onSnooze }: { onDone: () => void; onSnooze: () => void }) {
  const { t } = useLang();
  const [left, setLeft] = useState(BREAK_SECONDS);
  useEffect(() => {
    if (left <= 0) return;
    const id = window.setTimeout(() => setLeft(l => l - 1), 1000);
    return () => window.clearTimeout(id);
  }, [left]);

  return (
    <div className="toast-body toast-break-body">
      <span className="toast-icon">
        <Eye size={18} />
      </span>
      <span className="toast-text">
        <span className="toast-app">{t('toast.eyeBreak')}</span>
        <span className="toast-title">{left > 0 ? t('toast.lookAway', { n: left }) : t('toast.backToWork')}</span>
        <span className="toast-message">{t('toast.eyeHint')}</span>
        <span className="toast-actions">
          <button onClick={onDone}>{t('toast.ok')}</button>
          <button onClick={onSnooze}>{t('toast.snooze')}</button>
        </span>
      </span>
      <span className="toast-break-progress" style={{ width: `${(1 - left / BREAK_SECONDS) * 100}%` }} aria-hidden />
    </div>
  );
}

/**
 * Eye-break reminder. Counts screen time once a minute from the idle time (`windland idle seconds`):
 * being away for 5 minutes resets it. Returns a function that snoozes reminders for an hour.
 */
function useEyeBreak(push: (toast: Toast) => void) {
  const activeMs = useRef(0);
  const snoozedUntil = useRef(0);

  useEffect(() => {
    const id = window.setInterval(async () => {
      let idle = 0;
      try {
        const result = await runScript<{ ok: boolean; idleSeconds?: number }>('idle', ['seconds']);
        if (result.ok && typeof result.idleSeconds === 'number') idle = result.idleSeconds;
      } catch {
        // can't tell: count it as screen time
      }
      if (idle >= AWAY_S) activeMs.current = 0;
      else if (idle < ACTIVE_S) activeMs.current += CHECK_MS;

      if (activeMs.current < BREAK_EVERY_MS || Date.now() < snoozedUntil.current) return;
      activeMs.current = 0;
      push({ id: `break-${Date.now()}`, kind: 'break' });
    }, CHECK_MS);
    return () => window.clearInterval(id);
  }, [push]);

  return useCallback(() => {
    snoozedUntil.current = Date.now() + SNOOZE_MS;
  }, []);
}

/**
 * A toast (with the notification sound) 5 minutes before each timed calendar event, once per
 * occurrence. Uses the same `windland calendar events` as the bar; its 10-minute cache means
 * this window adds no extra downloads.
 */
function useMeetingReminders(push: (toast: Toast) => void) {
  const { state } = useCalendarEvents();
  const events = state.status === 'ready' ? state.events : null;
  const reminded = useRef(new Set<string>());

  useEffect(() => {
    if (!events) return;
    const check = () => {
      const due = eventsToRemind(events, reminded.current, Date.now());
      for (const event of due) {
        reminded.current.add(reminderKey(event));
        push({ id: `c-${reminderKey(event)}`, kind: 'meeting', event });
      }
      if (due.length > 0) playNotificationSound();
    };
    check();
    const id = window.setInterval(check, MEETING_CHECK_MS);
    return () => window.clearInterval(id);
  }, [events, push]);
}

/** New Windows notifications, live from `windland notifications watch`. */
function useNotificationToasts(push: (toast: Toast) => void, quiet: { current: unknown }) {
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
      let sound = false;
      for (const notification of fresh) {
        if (notification.app === COLOR_APP && HEX.test(notification.title)) {
          push({ id: `n-${notification.id}`, kind: 'color', hex: notification.title, rgb: notification.body });
        } else {
          push({ id: `n-${notification.id}`, kind: 'notification', notification });
          sound = true;
        }
      }
      // One sound per batch, like Windows does for its own banners; none for a picked color.
      // (no sound in quiet mode: the summary afterwards plays it once)
      if (sound && !quiet.current) playNotificationSound();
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
  }, [push, quiet]);
}

/** A toast when the playing track changes (not on start-up, not for pause/resume). */
function useTrackToasts(push: (toast: Toast) => void, toasts: Toast[], dismiss: (id: string) => void) {
  const [session, setSession] = useState<MediaSession | null>(shownSession(providers.outputMap.media));
  const lastTrack = useRef<string | null>(null);
  const toastsNow = useRef(toasts);
  toastsNow.current = toasts;

  useEffect(() => {
    providers.onOutput(() => setSession(shownSession(providers.outputMap.media)));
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

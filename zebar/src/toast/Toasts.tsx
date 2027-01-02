import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type TransitionEvent } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { Bell, CalendarClock, Check, Eye, Hourglass, Sparkles, Timer, X } from 'lucide-react';
import { timeLabel, useCalendarEvents, type CalendarEvent } from '../shared/calendar';
import { useLang } from '../shared/i18n';
import { Marquee } from '../shared/Marquee';
import { openNotificationTarget, openUrl, playNotificationSound, runScript, watchScript } from '../shared/scripts';
import { notificationText, type WinNotification } from '../shared/notifications';
import { AttachedBody, Curves } from '../shared/Attached';
import { drawerOut } from '../shared/motion';
import { limitName, resetText } from '../shared/ClaudeLimits';
import { LIMITS_EVENT, warnings, type Limit, type Said } from '../shared/claudeUsage';
import { useBroadcast, useShared } from '../shared/events';
import { useQuietMode, type QuietReason } from '../shared/quiet';
import { eventsToRemind, reminderKey } from './meetingReminder';
import { drawerPlace, PANEL_EVENT, TOASTS_EVENT, type Span } from './place';
import { DeviceContent, deviceKey, useDeviceNews, type DeviceNews } from './DeviceToast';
import { CardButton } from './CardButton';
import { FileCard } from './FileCard';
import type { Rain } from './rain';
import { RainContent, useRain } from './RainToast';
import { SHARE_WIDTH, ShareCard } from './ShareCard';
import { fitToastWindow } from './toastWindow';
import { useFileJobs } from './useFileJobs';
import { useShare } from './useShare';
import { formatDuration } from '../shared/duration';

type Toast =
  | { id: string; kind: 'notification'; notification: WinNotification }
  | { id: string; kind: 'break' }
  | { id: string; kind: 'meeting'; event: CalendarEvent }
  /** `windland pick color`: the hex code just copied. */
  | { id: string; kind: 'color'; hex: string; rgb: string }
  /** A launcher timer ("timer 10m cek render") ran out. */
  | { id: string; kind: 'timer'; label: string; seconds: number }
  /** A limit of your Claude plan is nearly used up, or was and has started over (`isBack`). */
  | { id: string; kind: 'limit'; limit: Limit; isBack: boolean }
  /** BMKG warns of heavy rain where you are. */
  | { id: string; kind: 'rain'; rain: Rain; place: string }
  /** The internet, the sound output, a drive or the charger. */
  | { id: string; kind: 'device'; news: DeviceNews }
  /** Quiet mode ended: what came in meanwhile. */
  | { id: string; kind: 'held'; notifications: WinNotification[] };

interface WatchResult {
  ok: boolean;
  notifications?: WinNotification[];
}

/** Width of the toasts, unless there is a card for files on top. */
const TOAST_WIDTH = 400;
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
const SHOW_MS = { notification: 6000, break: BREAK_SECONDS * 1000 + 5000, meeting: 60_000, held: 10_000, color: 4000, timer: 30_000, limit: 10_000, rain: 20_000, device: 5000 } as const;
/** Claude Code stands still until you answer, so that card stays longer than a message. */
const WAITING_MS = 15_000;
/** App name of the color picker's notifications (helper/src/picker.rs). */
const COLOR_APP = 'Color picker';
const HEX = /^#[0-9A-F]{6}$/;
/** How often to look whether a calendar event starts within the next 5 minutes. */
const MEETING_CHECK_MS = 30 * 1000;
/** Older than this = Windows catching up after a restart, not a new message. */
const MAX_AGE_MS = 2 * 60 * 1000;
/**
 * Toasts, in place of Windows' own banners: new notifications (read live from the notification
 * database by `windland notifications watch`), eye breaks, calendar events about to start, heavy
 * rain (RainToast.tsx) and what happens to this PC (DeviceToast.tsx).
 * They come out of the bar below the clock as one drawer, like the bar's panels (see
 * shared/Attached.tsx): a new one pushes the others down, a closed one goes back up. (A track
 * change shows in the bar's island instead: it comes every few minutes and would cover the window
 * below.) In quiet mode (fullscreen app or Pomodoro focus, see shared/quiet.ts) only calendar
 * reminders show; the notifications that came in meanwhile show as one summary toast when it ends.
 * Files that go somewhere have a card on top that stays (ShareCard.tsx, FileCard.tsx).
 * While a panel of the bar hangs in their place they move aside; where there is no room for such a
 * card, it waits until the panel is closed.
 */
export function Toasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [hovered, setHovered] = useState(false);
  /** The window is in place, so the drawer can slide out (see `fit`). */
  const [placed, setPlaced] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const { sharing, close: closeShare } = useShare();
  const files = useFileJobs();

  // Start out of sight until the first toast.
  useEffect(() => void fitToastWindow(null), []);

  const push = useCallback((toast: Toast) => {
    setToasts(current => [...current.filter(t => t.id !== toast.id), toast].slice(-MAX_TOASTS));
  }, []);
  const dismiss = useCallback((id: string) => setToasts(current => current.filter(t => t.id !== id)), []);

  // Quiet mode: hold everything but calendar reminders; notifications are kept for the summary.
  const quiet = useQuietMode();
  const quietNow = useRef(quiet);
  quietNow.current = quiet;
  const held = useRef<WinNotification[]>([]);
  /** False when the toast was held back. */
  const pushOrHold = useCallback(
    (toast: Toast) => {
      if (!quietNow.current || showsAnyway(toast, quietNow.current)) {
        push(toast);
        return true;
      }
      if (toast.kind === 'notification') held.current.push(toast.notification);
      return false;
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

  useNotificationToasts(pushOrHold);
  const snoozeBreaks = useEyeBreak(pushOrHold);
  useMeetingReminders(push);
  useTimers(pushOrHold);
  useLimits(pushOrHold);
  useRain(useCallback((rain, place) => pushOrHold({ id: 'rain', kind: 'rain', rain, place }), [pushOrHold]));
  useDeviceNews(useCallback(news => void pushOrHold({ id: deviceKey(news), kind: 'device', news }), [pushOrHold]));

  const panel = useShared<Span | null>(PANEL_EVENT, null);
  const placeOf = (width: number) => drawerPlace(width, panel, window.screen.width);
  const showsShare = sharing !== null && !placeOf(SHARE_WIDTH).isCovered;
  const [cardWidths, setCardWidths] = useState<Record<number, number>>({});
  const onCardWidth = useCallback((key: number, width: number) => setCardWidths(all => (all[key] === width ? all : { ...all, [key]: width })), []);
  const filesWidth = Math.max(TOAST_WIDTH, ...files.jobs.map(job => cardWidths[job.key] ?? 0));
  const jobs = placeOf(filesWidth).isCovered ? [] : files.jobs;
  const isEmpty = toasts.length === 0 && jobs.length === 0 && !showsShare;
  const needed = showsShare ? SHARE_WIDTH : jobs.length > 0 ? filesWidth : TOAST_WIDTH;
  // The window's: it stays until the widest one is all the way gone, or small.
  const [width, setWidth] = useState(TOAST_WIDTH);
  if (needed > width) setWidth(needed);
  // A card with less in it gets small, and then the window does.
  const shown = jobs.length > 0 ? needed : width;
  const { center, isCovered } = placeOf(width);
  useBroadcast<Span | null>(TOASTS_EVENT, placed && !isCovered ? { left: center - shown / 2, right: center + shown / 2 } : null);

  /** Makes the window fit the toasts in it, at the height they will have: one may still be growing, or shrinking. */
  const fit = useCallback(async () => {
    const slots = [...(drawerRef.current?.querySelectorAll<HTMLElement>('.toast') ?? [])];
    const height = slots.reduce((sum, slot) => sum + Math.max(slot.offsetHeight, (slot.firstElementChild as HTMLElement).offsetHeight), 0);
    if (height > 0) await fitToastWindow({ width, height, center });
  }, [width, center]);
  const refit = useCallback(() => void fit(), [fit]);

  // A toast on its way out still counts here; `fit` runs again when it is gone.
  useLayoutEffect(() => {
    if (!isEmpty) void fit().then(() => setPlaced(true));
  }, [toasts, jobs.length, showsShare, isEmpty, fit]);

  function onResized(event: TransitionEvent) {
    if (event.target === event.currentTarget && event.propertyName === 'width') setWidth(needed);
  }

  function onToastGone() {
    setWidth(needed);
    refit();
  }

  function onDrawerGone() {
    setPlaced(false);
    setHovered(false); // the window moves away from under the pointer
    setWidth(TOAST_WIDTH);
    void fitToastWindow(null);
  }

  return (
    <div className="toast-root" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <AnimatePresence onExitComplete={onDrawerGone}>
        {!isEmpty && (
          <motion.div key="drawer" className="attached toast-drawer" style={{ width: shown }} initial="in" animate={placed ? 'out' : 'in'} exit="in" onTransitionEnd={onResized}>
            <Curves />
            <AttachedBody ref={drawerRef} className="toast-list">
              <AnimatePresence initial={false} onExitComplete={onToastGone}>
                {showsShare && (
                  <ToastSlot key="share" onHeight={refit}>
                    <ShareCard sharing={sharing} onClose={closeShare} />
                  </ToastSlot>
                )}
                {jobs.map(job => (
                  <ToastSlot key={`file-${job.key}`} onHeight={refit}>
                    <FileCard job={job} jobs={files} isHovered={hovered} onWidth={onCardWidth} />
                  </ToastSlot>
                ))}
                {toasts.toReversed().map(toast => (
                  <ToastRow key={toast.id} toast={toast} paused={hovered} dismiss={dismiss} onSnooze={snoozeBreaks} onHeight={refit} />
                ))}
              </AnimatePresence>
            </AttachedBody>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Shown in quiet mode too: what you set yourself, and what stops Claude while you work on a focus period. */
function showsAnyway(toast: Toast, quiet: QuietReason) {
  if (toast.kind === 'notification') return quiet === 'focus' && toast.notification.claude === 'waiting';
  if (toast.kind === 'limit') return quiet === 'focus';
  // A picked color is an answer to what you just did.
  return toast.kind === 'meeting' || toast.kind === 'color' || toast.kind === 'timer';
}

interface ToastRowProps {
  toast: Toast;
  paused: boolean;
  dismiss: (id: string) => void;
  onSnooze: () => void;
  onHeight: () => void;
}

function ToastRow({ toast, paused, dismiss, onSnooze, onHeight }: ToastRowProps) {
  const { t } = useLang();
  const onDismiss = () => dismiss(toast.id);
  const showMs = toast.kind === 'notification' && toast.notification.claude === 'waiting' ? WAITING_MS : SHOW_MS[toast.kind];

  // Auto-dismiss; hovering the stack holds every toast (the countdown restarts after, and when
  // there is something else to say about the same thing).
  useEffect(() => {
    if (paused) return;
    const id = window.setTimeout(() => dismiss(toast.id), showMs);
    return () => window.clearTimeout(id);
  }, [paused, toast, showMs, dismiss]);

  const onOpen = () => {
    if (toast.kind === 'notification') openNotificationTarget(toast.notification);
    if (toast.kind === 'rain' && toast.rain.url) void openUrl(toast.rain.url).catch(() => {});
    onDismiss();
  };

  return (
    <ToastSlot onHeight={onHeight}>
      {toast.kind === 'break' ? (
        <BreakContent
          onDone={onDismiss}
          onSnooze={() => {
            onSnooze();
            onDismiss();
          }}
        />
      ) : toast.kind === 'device' ? (
        <DeviceContent news={toast.news} onDone={onDismiss} />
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
          ) : toast.kind === 'limit' ? (
            <LimitContent limit={toast.limit} isBack={toast.isBack} />
          ) : toast.kind === 'rain' ? (
            <RainContent rain={toast.rain} place={toast.place} />
          ) : (
            <ColorContent hex={toast.hex} rgb={toast.rgb} />
          )}
        </button>
      )}
      <button className="toast-close" onClick={onDismiss} aria-label={t('toast.close')}>
        <X size={12} />
      </button>
    </ToastSlot>
  );
}

/**
 * One toast's place in the drawer: it grows to make room for it, and glides along when what it
 * shows gets taller or shorter. `onHeight`: that starts now, or has ended.
 */
function ToastSlot({ children, onHeight }: { children: ReactNode; onHeight: () => void }) {
  const content = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  const [isIn, setIn] = useState(false);
  const isPresent = useIsPresent();
  useLayoutEffect(() => {
    const measure = () => setHeight(content.current?.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(onHeight, [height, onHeight]);

  return (
    <motion.div
      className={`toast ${isIn && isPresent ? 'toast-in' : ''}`}
      initial={{ height: 0 }}
      animate={{ height }}
      exit={{ height: 0 }}
      transition={drawerOut}
      onAnimationComplete={() => {
        setIn(true);
        onHeight();
      }}
    >
      <div ref={content} className="toast-content">
        {children}
      </div>
    </motion.div>
  );
}

function NotificationContent({ notification }: { notification: WinNotification }) {
  const { t } = useLang();
  const { title, body } = notificationText(notification, t);
  const [Icon, move] = notification.claude === 'waiting' ? [Hourglass, 'flip'] : notification.claude === 'done' ? [Check, 'draw'] : [Bell, 'swing'];
  return (
    <>
      <span className={`toast-icon ${notification.claude === 'waiting' ? 'toast-icon-waiting' : ''}`} data-move={move}>
        <Icon size={16} />
      </span>
      <span className="toast-text">
        <span className="toast-app">{notification.app}</span>
        {title && <Marquee className="toast-title">{title}</Marquee>}
        {body && <span className="toast-message">{body}</span>}
      </span>
    </>
  );
}

function TimerContent({ label, seconds }: { label: string; seconds: number }) {
  const { t } = useLang();
  return (
    <>
      <span className="toast-icon" data-move="shake">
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

function LimitContent({ limit, isBack }: { limit: Limit; isBack: boolean }) {
  const { t, locale } = useLang();
  const name = limitName(limit, t);
  return (
    <>
      <span className="toast-icon" data-move="twinkle">
        <Sparkles size={16} />
      </span>
      <span className="toast-text">
        <span className="toast-app">Claude</span>
        <Marquee className="toast-title">{isBack ? t('toast.limitBack', { name }) : t('toast.limitLeft', { name, left: 100 - limit.used })}</Marquee>
        {!isBack && <span className="toast-message">{resetText(limit, Date.now(), t, locale)}</span>}
      </span>
    </>
  );
}

const SAID_KEY = 'windland:claude:said';
/** From here on you may be waiting for it to start over. */
const USED_UP = 95;

function readSaid(): Said {
  try {
    return JSON.parse(localStorage.getItem(SAID_KEY) ?? '{}');
  } catch {
    return {};
  }
}

/** The limits of your Claude plan (the bar asks for them): when one is nearly used up, and when it is back. */
function useLimits(push: (toast: Toast) => boolean) {
  const limits = useShared<Limit[]>(LIMITS_EVENT, []);
  useEffect(() => {
    if (limits.length === 0) return;
    const { now, said } = warnings(limits, readSaid());
    const isShown = now.map(limit => push({ id: `limit-${limit.kind}-${limit.model}`, kind: 'limit', limit, isBack: false }));
    if (isShown.some(Boolean)) playNotificationSound();
    // Held back in quiet mode: said the next time.
    if (isShown.every(Boolean)) localStorage.setItem(SAID_KEY, JSON.stringify(said));

    const clocks = limits
      .filter(limit => limit.used >= USED_UP && limit.resets !== null && limit.resets > Date.now())
      .map(limit =>
        window.setTimeout(() => {
          if (push({ id: `limit-${limit.kind}-${limit.model}`, kind: 'limit', limit, isBack: true })) playNotificationSound();
        }, limit.resets! - Date.now()),
      );
    return () => clocks.forEach(clock => window.clearTimeout(clock));
  }, [limits, push]);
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
      <span className="toast-icon" data-move="swing">
        <Bell size={16} />
      </span>
      <span className="toast-text">
        <span className="toast-app">{t('toast.heldTitle')}</span>
        <Marquee className="toast-title">{t('toast.heldCount', { count: notifications.length, apps: apps.join(', ') })}</Marquee>
        {newest?.title && <span className="toast-message">{t('toast.heldNewest', { title: notificationText(newest, t).title })}</span>}
      </span>
    </>
  );
}

function MeetingContent({ event }: { event: CalendarEvent }) {
  const { t, locale } = useLang();
  const minutes = Math.max(1, Math.round((new Date(event.start).getTime() - Date.now()) / 60_000));
  return (
    <>
      <span className="toast-icon" data-move="pop">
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
    <div className="toast-body toast-still">
      <span className="toast-icon" data-move="blink">
        <Eye size={18} />
      </span>
      <span className="toast-text">
        <span className="toast-app">{t('toast.eyeBreak')}</span>
        <span className="toast-title">{left > 0 ? t('toast.lookAway', { n: left }) : t('toast.backToWork')}</span>
        <span className="toast-message">{t('toast.eyeHint')}</span>
        <span className="toast-actions">
          <CardButton look="main" onClick={onDone}>
            {t('toast.ok')}
          </CardButton>
          <CardButton onClick={onSnooze}>{t('toast.snooze')}</CardButton>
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

/** New Windows notifications, live from `windland notifications watch`. `push` says whether it showed. */
function useNotificationToasts(push: (toast: Toast) => boolean) {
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
        .reverse(); // oldest first, so the newest ends up on top
      let sound = false;
      for (const notification of fresh) {
        if (notification.app === COLOR_APP && HEX.test(notification.title)) {
          push({ id: `n-${notification.id}`, kind: 'color', hex: notification.title, rgb: notification.body });
        } else if (push({ id: `n-${notification.id}`, kind: 'notification', notification })) {
          sound = true;
        }
      }
      // One sound per batch, like Windows does for its own banners; none for a picked color.
      // (none for what quiet mode held back either: the summary afterwards plays it once)
      if (sound) playNotificationSound();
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

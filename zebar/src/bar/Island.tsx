import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, BellRing } from 'lucide-react';
import { Pressable } from '../shared/Pressable';
import type { TimerDone } from '../shared/timer';
import type { WinNotification } from '../shared/notifications';
import type { CalendarEvent } from '../shared/calendar';

interface IslandProps {
  clock: string | undefined;
  open: boolean;
  toast: WinNotification | null;
  /** Set for a moment when a focus/break period or the countdown ends. */
  timerDone: TimerDone | null;
  event: { event: CalendarEvent; label: string } | null;
  /** Clicked while showing a notification. */
  onToast: (notification: WinNotification) => void;
  /** Clicked otherwise: toggles the dashboard. */
  onToggle: (anchor: HTMLElement) => void;
}

/**
 * The clock in the middle of the bar, which briefly turns into something else:
 *   a new notification  >  "focus done"  >  clock (+ the event that is on now or soon)
 * The width animates between states, like a dynamic island.
 */
export function Island({ clock, open, toast, timerDone, event, onToast, onToggle }: IslandProps) {
  const done = timerDone;
  const view: { key: string; pill: boolean; content: ReactNode } = toast
      ? { key: `toast-${toast.id}`, pill: true, content: <ToastView notification={toast} /> }
      : done
        ? { key: 'done', pill: true, content: <DoneView done={done} /> }
        : { key: 'clock', pill: false, content: <ClockView clock={clock} event={event} /> };

  return (
    <Pressable
      layout
      className={`island ${view.pill ? 'island-pill' : ''} ${open ? 'island-open' : ''}`}
      onClick={e => (toast && view.key.startsWith('toast') ? onToast(toast) : onToggle(e.currentTarget))}
      aria-expanded={open}
      aria-label={toast ? `Notifikasi dari ${toast.app}: ${toast.title}` : 'Open dashboard'}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={view.key}
          layout="position"
          className="island-content"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.18 }}
        >
          {view.content}
        </motion.span>
      </AnimatePresence>
    </Pressable>
  );
}

function ClockView({ clock, event }: { clock: string | undefined; event: IslandProps['event'] }) {
  return (
    <>
      <span className="island-clock">{clock}</span>
      {event && (
        <span className="island-extra" title={event.event.title}>
          <span className="island-event-title">{event.event.title}</span>
          <span className="island-event-when">· {event.label}</span>
        </span>
      )}
    </>
  );
}

function ToastView({ notification }: { notification: WinNotification }) {
  return (
    <>
      <BellRing size={14} className="island-icon" />
      <span className="island-toast-app">{notification.app}</span>
      <span className="island-toast-text">
        <strong>{notification.title}</strong>
        {notification.body && ` ${notification.body}`}
      </span>
    </>
  );
}

function DoneView({ done }: { done: TimerDone }) {
  return (
    <>
      <Bell size={15} className="island-icon" />
      <span>{done.message}</span>
    </>
  );
}

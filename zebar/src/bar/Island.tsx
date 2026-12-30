import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Pin } from 'lucide-react';
import { Pressable } from '../shared/Pressable';
import type { TimerDone } from '../shared/timer';
import { useLang } from '../shared/i18n';
import type { CalendarEvent } from '../shared/calendar';

interface IslandProps {
  clock: string | undefined;
  open: boolean;
  /** Set for a moment when a focus/break period or the countdown ends. */
  timerDone: TimerDone | null;
  event: { event: CalendarEvent; label: string } | null;
  /** The event was picked in the dashboard (shows a pin). */
  pinned: boolean;
  /** Toggles the dashboard. */
  onToggle: (anchor: HTMLElement) => void;
}

/**
 * The clock in the middle of the bar, which briefly turns into something else:
 *   "timer done"  >  clock (+ the event picked in the dashboard, or else the one on now or soon)
 * (New notifications pop up bottom-right, from the toast widget.)
 * The width animates between states, like a dynamic island.
 */
export function Island({ clock, open, timerDone, event, pinned, onToggle }: IslandProps) {
  const { t } = useLang();
  const view: { key: string; pill: boolean; content: ReactNode } = timerDone
    ? { key: 'done', pill: true, content: <DoneView done={timerDone} /> }
    : { key: 'clock', pill: false, content: <ClockView clock={clock} event={event} pinned={pinned} /> };

  return (
    <Pressable
      layout
      className={`island ${view.pill ? 'island-pill' : ''} ${open ? 'island-open' : ''}`}
      onClick={e => onToggle(e.currentTarget)}
      aria-expanded={open}
      aria-label={t('bar.openDashboard')}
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

function ClockView({ clock, event, pinned }: { clock: string | undefined; event: IslandProps['event']; pinned: boolean }) {
  return (
    <>
      <span className="island-clock">{clock}</span>
      {event && (
        <span className="island-extra" title={event.event.title}>
          {pinned && <Pin size={11} className="island-pin" aria-hidden />}
          <span className="island-event-title">{event.event.title}</span>
          <span className="island-event-when">· {event.label}</span>
        </span>
      )}
    </>
  );
}

function DoneView({ done }: { done: TimerDone }) {
  const { t } = useLang();
  return (
    <>
      <Bell size={15} className="island-icon" />
      <span>{t(done.key, { n: done.minutes ?? '' })}</span>
    </>
  );
}

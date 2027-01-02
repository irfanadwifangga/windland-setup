import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, ChevronUp, Music2, Pin } from 'lucide-react';
import type { MediaSession } from 'zebar';
import { Pressable } from '../shared/Pressable';
import type { TimerDone } from '../shared/timer';
import { useLang } from '../shared/i18n';
import { useAlbumArt } from '../shared/media';
import type { CalendarEvent } from '../shared/calendar';

interface IslandProps {
  clock: string | undefined;
  open: boolean;
  /** The dashboard shows its big clock: a close icon here, or the time would be there twice. */
  clockInPanel: boolean;
  /** Set for a moment when a focus/break period or the countdown ends. */
  timerDone: TimerDone | null;
  /** Set for a moment when another track starts. */
  track: MediaSession | null;
  event: { event: CalendarEvent; label: string } | null;
  /** The event was picked in the dashboard (shows a pin). */
  pinned: boolean;
  /** Toggles the dashboard. */
  onToggle: (anchor: HTMLElement) => void;
}

/**
 * The clock in the middle of the bar, which briefly turns into something else:
 *   "timer done"  >  the track that just started  >  clock (+ the event picked in the dashboard),
 *   or a close icon while the dashboard shows the time itself
 * The width animates between states, like a dynamic island. (Notifications slide out of the bar
 * right below it, in a window of their own: toast/Toasts.tsx.)
 */
export function Island({ clock, open, clockInPanel, timerDone, track, event, pinned, onToggle }: IslandProps) {
  const { t } = useLang();
  const view: { key: string; pill: boolean; content: ReactNode } = timerDone
    ? { key: 'done', pill: true, content: <DoneView done={timerDone} /> }
    : track
      ? { key: `track-${track.title}`, pill: true, content: <TrackView session={track} /> }
      : clockInPanel
        ? { key: 'close', pill: false, content: <ChevronUp size={18} className="island-icon" /> }
        : { key: 'clock', pill: false, content: <ClockView clock={clock} event={event} pinned={pinned} /> };

  return (
    <Pressable
      layout
      className={`island ${view.pill ? 'island-pill' : ''} ${open ? 'island-open' : ''}`}
      onClick={e => onToggle(e.currentTarget)}
      aria-expanded={open}
      aria-label={t(open ? 'bar.closeDashboard' : 'bar.openDashboard')}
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

function TrackView({ session }: { session: MediaSession }) {
  const art = useAlbumArt(session);
  return (
    <>
      {art ? <img src={art} alt="" className="island-art" /> : <Music2 size={14} className="island-icon" />}
      <span className="island-track">
        <strong>{session.title}</strong>
        {session.artist && ` · ${session.artist}`}
      </span>
    </>
  );
}

function DoneView({ done }: { done: TimerDone }) {
  const { t } = useLang();
  return (
    <>
      <span className="island-bell" data-move="swing">
        <Bell size={15} className="island-icon" />
      </span>
      <span>{t(done.key, { n: done.minutes ?? '' })}</span>
    </>
  );
}

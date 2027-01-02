import { CalendarClock, MapPin, Pin, Video } from 'lucide-react';
import { calendarColor, eventsOn, isUpcoming, timeLabel, type CalendarState } from '../../shared/calendar';
import { useLang } from '../../shared/i18n';
import { openUrl } from '../../shared/scripts';

/** Shown instead of events when the calendar is not connected or failed. */
export function CalendarStatus({ state }: { state: CalendarState }) {
  const { t } = useLang();
  if (state.status === 'loading') return <p className="events-note">{t('calendar.loading')}</p>;
  if (state.status === 'not-configured')
    return (
      <p className="events-note">
        <CalendarClock size={14} /> {t('calendar.notConfigured')} <code>%APPDATA%\windland\ical-url.txt</code>.
      </p>
    );
  if (state.status === 'error') return <p className="events-note events-error">{t('calendar.failed', { message: state.message })}</p>;
  return null;
}

interface EventListProps {
  state: CalendarState;
  day: Date;
  upcomingOnly?: boolean;
  limit?: number;
  emptyText: string;
  /** Id of the event shown next to the clock, if one was picked. */
  pinned?: string | null;
  /** Clicking an event pins it to the clock (again: unpins). Without it, events are not clickable. */
  onPin?: (id: string) => void;
}

/**
 * Events of one day. With `upcomingOnly`, finished events are hidden.
 * `limit` caps the list and shows "+N more".
 */
export function EventList({ state, day, upcomingOnly = false, limit, emptyText, pinned, onPin }: EventListProps) {
  const { t, locale } = useLang();
  if (state.status !== 'ready') return <CalendarStatus state={state} />;

  const now = new Date();
  let events = eventsOn(state.events, day);
  if (upcomingOnly) events = events.filter(event => isUpcoming(event, now));
  if (events.length === 0) return <p className="events-note">{emptyText}</p>;

  const shown = limit ? events.slice(0, limit) : events;
  const hidden = events.length - shown.length;

  return (
    <ul className="events">
      {shown.map(event => {
        const ongoing = !event.allDay && new Date(event.start) <= now && new Date(event.end) > now;
        const isPinned = pinned === event.id;
        // A finished event cannot be shown next to the clock (the bar only shows what is still ahead).
        const canPin = onPin && isUpcoming(event, now);
        // A call link (Meet, Zoom, Teams) until the event is over.
        const join = event.meeting && isUpcoming(event, now) ? event.meeting : null;
        const classes = ['event', ongoing ? 'event-now' : '', canPin ? 'event-pinnable' : '', isPinned ? 'event-pinned' : ''].join(' ');
        const body = (
          <>
            <span className="event-bar" style={{ background: calendarColor(event.calendar) }} aria-hidden />
            <div className="event-body">
              <span className="event-title">{event.title}</span>
              <span className="event-meta">
                {timeLabel(event, t, locale)}
                {event.calendar && ` · ${event.calendar}`}
                {event.location && (
                  <>
                    {' · '}
                    <MapPin size={11} /> {event.location}
                  </>
                )}
              </span>
            </div>
            {isPinned && (
              <span className="event-pin" data-move="pop" aria-hidden>
                <Pin size={13} />
              </span>
            )}
          </>
        );
        return (
          <li key={event.id} className={join ? 'event-item' : undefined}>
            {canPin ? (
              <button
                className={classes}
                onClick={() => onPin?.(event.id)}
                aria-pressed={isPinned}
                title={isPinned ? t('calendar.unpin') : t('calendar.pin')}
              >
                {body}
              </button>
            ) : (
              <div className={classes}>{body}</div>
            )}
            {join && (
              <button className="event-join" onClick={() => void openUrl(join).catch(() => {})} title={t('calendar.joinTitle')}>
                <Video size={14} />
                {t('calendar.join')}
              </button>
            )}
          </li>
        );
      })}
      {hidden > 0 && <li className="events-more">{t('calendar.more', { count: hidden })}</li>}
    </ul>
  );
}

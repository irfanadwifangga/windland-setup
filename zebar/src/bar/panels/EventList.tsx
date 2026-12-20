import { CalendarClock, MapPin } from 'lucide-react';
import { calendarColor, eventsOn, isUpcoming, timeLabel, type CalendarState } from '../../shared/calendar';
import { useLang } from '../../shared/i18n';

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

/**
 * Events of one day. With `upcomingOnly`, finished events are hidden.
 * `limit` caps the list and shows "+N more".
 */
export function EventList({ state, day, upcomingOnly = false, limit, emptyText }: { state: CalendarState; day: Date; upcomingOnly?: boolean; limit?: number; emptyText: string }) {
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
        return (
          <li key={event.id} className={`event ${ongoing ? 'event-now' : ''}`}>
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
          </li>
        );
      })}
      {hidden > 0 && <li className="events-more">{t('calendar.more', { count: hidden })}</li>}
    </ul>
  );
}

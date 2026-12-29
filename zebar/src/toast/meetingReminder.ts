import type { CalendarEvent } from '../shared/calendar';

/** How long before a timed event starts its reminder toast shows. */
export const REMIND_BEFORE_MS = 5 * 60 * 1000;

/** One key per occurrence: a weekly meeting keeps its id, so the start time is part of it. */
export const reminderKey = (event: CalendarEvent) => `${event.id}|${event.start}`;

/**
 * Timed events that start within the next REMIND_BEFORE_MS and were not reminded yet.
 * All-day events (holidays, birthdays) never get one, and neither does an event that has
 * already started (e.g. the bar was restarted in the middle of it).
 */
export function eventsToRemind(events: CalendarEvent[], reminded: ReadonlySet<string>, now: number): CalendarEvent[] {
  return events
    .filter(event => !event.allDay && !reminded.has(reminderKey(event)))
    .filter(event => {
      const until = new Date(event.start).getTime() - now;
      return until > 0 && until <= REMIND_BEFORE_MS;
    })
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
}

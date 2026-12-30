import type { Translate } from './i18n';
import { useCallback, useEffect, useState } from 'react';
import { runScript } from './scripts';

export interface CalendarEvent {
  id: string;
  title: string;
  /** ISO instant, or YYYY-MM-DD for all-day events. */
  start: string;
  /** Exclusive end, same format as start. */
  end: string;
  allDay: boolean;
  location: string | null;
  calendar: string | null;
  /** Meet / Zoom / Teams link found in the event (https only), for the Join button. */
  meeting?: string | null;
}

export type CalendarState =
  | { status: 'loading' }
  | { status: 'not-configured' }
  | { status: 'error'; message: string }
  | { status: 'ready'; events: CalendarEvent[] };

interface ScriptResult {
  ok: boolean;
  error?: string;
  events?: CalendarEvent[];
}

/** The script caches for 10 minutes; asking every 15 keeps the bar fresh without extra fetches. */
const REFRESH_MS = 15 * 60 * 1000;

/**
 * Upcoming events (today + 31 days) from the secret iCal address(es) via `windland calendar events`.
 * Lives in the always-running bar, so the dashboard opens with events already loaded.
 */
export function useCalendarEvents() {
  const [state, setState] = useState<CalendarState>({ status: 'loading' });

  const refresh = useCallback(async () => {
    try {
      const result = await runScript<ScriptResult>('calendar', ['events']);
      if (result.ok && result.events) setState({ status: 'ready', events: result.events });
      else if (result.error === 'not-configured') setState({ status: 'not-configured' });
      else setState({ status: 'error', message: result.error ?? 'Unknown error' });
    } catch (error) {
      setState({ status: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refresh]);

  return { state, refresh };
}

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function startOf(event: CalendarEvent) {
  return event.allDay ? new Date(`${event.start}T00:00:00`) : new Date(event.start);
}

function endOf(event: CalendarEvent) {
  return event.allDay ? new Date(`${event.end}T00:00:00`) : new Date(event.end);
}

/** Events that overlap the given local day, all-day first, then by start time. */
export function eventsOn(events: CalendarEvent[], day: Date): CalendarEvent[] {
  const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
  return events
    .filter(event => startOf(event) < dayEnd && endOf(event) > dayStart)
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || startOf(a).getTime() - startOf(b).getTime());
}

/** Events per YYYY-MM-DD day (a multi-day event is listed on every day it covers), for the month grid's dots. */
export function eventsByDay(events: CalendarEvent[]): Map<string, CalendarEvent[]> {
  const days = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    const start = startOf(event);
    const end = endOf(event);
    let d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    do {
      const key = dayKey(d);
      days.set(key, [...(days.get(key) ?? []), event]);
      d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    } while (d < end);
  }
  return days;
}

/** "09:00 – 09:15", or "All day" / "Seharian". */
export function timeLabel(event: CalendarEvent, t: Translate, locale: string) {
  if (event.allDay) return t('calendar.allDay');
  const fmt = (d: Date) => d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return `${fmt(startOf(event))} – ${fmt(endOf(event))}`;
}

/** True when the event has not ended yet. */
export function isUpcoming(event: CalendarEvent, now = new Date()) {
  return endOf(event) > now;
}

/** One color per calendar (stable for a given name), so holidays look different from your own events. */
const CALENDAR_COLORS = ['var(--primary)', 'var(--tertiary)', '#a6e3a1', '#94e2d5', '#f9e2af', '#89b4fa'];

export function calendarColor(name: string | null) {
  if (!name) return CALENDAR_COLORS[0];
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return CALENDAR_COLORS[hash % CALENDAR_COLORS.length];
}

/** How long before it starts an event shows up in the bar. */
const SOON_MS = 60 * 60 * 1000;

/**
 * The timed event to show next to the clock: one that is on now, or else the next one
 * starting within the hour. All-day events (holidays) never show there.
 */
export function eventInBar(events: CalendarEvent[], t: Translate, now = new Date()): { event: CalendarEvent; label: string } | null {
  const timed = events
    .filter(event => !event.allDay)
    .map(event => ({ event, start: startOf(event).getTime(), end: endOf(event).getTime() }))
    .sort((a, b) => a.start - b.start);
  const at = now.getTime();
  const current = timed.find(t => t.start <= at && t.end > at);
  if (current) return { event: current.event, label: t('calendar.ongoing') };
  const next = timed.find(t => t.start > at && t.start - at <= SOON_MS);
  if (!next) return null;
  const minutes = Math.max(1, Math.round((next.start - at) / 60_000));
  return { event: next.event, label: t('calendar.inMinutes', { minutes }) };
}

const PINNED_KEY = 'windland:calendar:pinned';

/**
 * The event picked in the dashboard's agenda to show next to the clock instead of the
 * automatic "on now / within the hour" one. Saved by occurrence id, so it survives a bar
 * restart. Picking the same event again unpins it.
 */
export function usePinnedEvent() {
  const [pinned, setPinned] = useState<string | null>(() => {
    try {
      return localStorage.getItem(PINNED_KEY);
    } catch {
      return null;
    }
  });

  const pin = useCallback((id: string | null) => {
    setPinned(id);
    try {
      if (id) localStorage.setItem(PINNED_KEY, id);
      else localStorage.removeItem(PINNED_KEY);
    } catch {
      // ignore: the pin then only lasts until the bar restarts
    }
  }, []);

  const toggle = useCallback((id: string) => pin(pinned === id ? null : id), [pin, pinned]);
  return { pinned, pin, toggle };
}

/**
 * The pinned event with its label for the bar, or null when nothing is pinned or the event
 * is gone (ended, or no longer in the calendar).
 *   on now: "happening now", within the hour: "in 12 min", today: "14:30",
 *   another day: "Fri 2 Jan, 14:30" (all-day: "Fri 2 Jan").
 */
export function pinnedInBar(events: CalendarEvent[], id: string | null, t: Translate, locale: string, now = new Date()) {
  if (!id) return null;
  const event = events.find(e => e.id === id);
  if (!event || endOf(event) <= now) return null;
  const start = startOf(event);
  const at = now.getTime();
  let label: string;
  if (start.getTime() <= at) label = t('calendar.ongoing');
  else if (!event.allDay && start.getTime() - at <= SOON_MS) label = t('calendar.inMinutes', { minutes: Math.max(1, Math.round((start.getTime() - at) / 60_000)) });
  else {
    const time = start.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    const day = start.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
    const today = dayKey(start) === dayKey(now);
    label = event.allDay ? day : today ? time : `${day}, ${time}`;
  }
  return { event, label };
}

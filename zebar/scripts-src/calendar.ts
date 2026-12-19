/**
 * Google Calendar (or any iCal feed) -> upcoming events as JSON, for the windland bar.
 *
 * Reads one secret iCal address per line from %APPDATA%\windland\ical-url.txt (kept out of
 * the repo: whoever has that URL can read the calendar). Recurring events are expanded,
 * and only events overlapping [today 00:00, +31 days) are returned.
 *
 * Usage:  bun scripts/calendar.js events      (built from scripts-src/calendar.ts)
 * Output: { ok, events: [{ id, title, start, end, allDay, location, calendar }], cachedAt }
 *
 * Fetching is cached for 10 minutes in %LOCALAPPDATA%\windland\calendar-cache.json, so the
 * bar can ask often without hammering Google.
 */
import ICAL from 'ical.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const RANGE_DAYS = 31;
const CACHE_MS = 10 * 60 * 1000;
/** Safety cap per recurring event (daily events for 31 days need ~31). */
const MAX_OCCURRENCES = 500;

interface CalendarEvent {
  id: string;
  title: string;
  /** ISO instant, or YYYY-MM-DD for all-day events (a calendar date, not an instant). */
  start: string;
  /** Exclusive end, same format as start. */
  end: string;
  allDay: boolean;
  location: string | null;
  calendar: string | null;
}

const appData = process.env.APPDATA ?? join(process.env.HOME ?? '.', '.config');
const localAppData = process.env.LOCALAPPDATA ?? appData;
const urlFile = process.env.WINDLAND_ICAL_FILE ?? join(appData, 'windland', 'ical-url.txt');
const cacheFile = join(localAppData, 'windland', 'calendar-cache.json');

function print(value: unknown): never {
  process.stdout.write(JSON.stringify(value));
  process.exit(0);
}

function readSources(): string[] {
  if (!existsSync(urlFile)) return [];
  return readFileSync(urlFile, 'utf8')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
}

/** http(s) URLs are fetched; anything else is treated as a local .ics path (handy for testing). */
async function load(source: string): Promise<string> {
  if (/^https?:\/\//i.test(source)) {
    const response = await fetch(source, { headers: { 'User-Agent': 'windland-bar' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  }
  return readFileSync(source, 'utf8');
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function eventsFrom(ics: string, rangeStart: Date, rangeEnd: Date): CalendarEvent[] {
  const calendar = new ICAL.Component(ICAL.parse(ics));
  const calendarName = (calendar.getFirstPropertyValue('x-wr-calname') as string | null) ?? null;

  // Make the feed's own time zones known so TZID-based times convert correctly.
  for (const zone of calendar.getAllSubcomponents('vtimezone')) {
    ICAL.TimezoneService.register(zone);
  }

  const result: CalendarEvent[] = [];
  const vevents = calendar.getAllSubcomponents('vevent');
  // Single edited occurrences of a recurring event (RECURRENCE-ID) override the series.
  const exceptions = vevents.filter(v => v.hasProperty('recurrence-id'));

  for (const vevent of vevents) {
    if (vevent.hasProperty('recurrence-id')) continue;
    const event = new ICAL.Event(vevent);
    for (const ex of exceptions) {
      if (ex.getFirstPropertyValue('uid') === event.uid) event.relateException(ex);
    }
    if ((vevent.getFirstPropertyValue('status') as string | null)?.toUpperCase() === 'CANCELLED') continue;

    const push = (start: ICAL.Time, end: ICAL.Time, item: ICAL.Event) => {
      const startDate = start.toJSDate();
      const endDate = end.toJSDate();
      if (endDate <= rangeStart || startDate >= rangeEnd) return;
      result.push({
        id: `${item.uid}@${start.toString()}`,
        title: item.summary || '(Tanpa judul)',
        start: start.isDate ? start.toString() : startDate.toISOString(),
        end: start.isDate ? end.toString() : endDate.toISOString(),
        allDay: start.isDate,
        location: item.location || null,
        calendar: calendarName,
      });
    };

    if (event.isRecurring()) {
      const iterator = event.iterator();
      for (let i = 0; i < MAX_OCCURRENCES; i++) {
        const next = iterator.next();
        if (!next) break;
        if (next.toJSDate() >= rangeEnd) break;
        const details = event.getOccurrenceDetails(next);
        push(details.startDate, details.endDate, details.item);
      }
    } else {
      push(event.startDate, event.endDate ?? event.startDate, event);
    }
  }
  return result;
}

async function main() {
  const action = process.argv[2] ?? 'events';
  if (action !== 'events') print({ ok: false, error: `unknown action ${action}` });

  const sources = readSources();
  if (sources.length === 0) print({ ok: false, error: 'not-configured' });

  // Serve from cache when fresh (and when the same sources produced it).
  const sourceKey = Bun.hash(sources.join('\n')).toString();
  try {
    const cached = JSON.parse(readFileSync(cacheFile, 'utf8'));
    if (cached.sourceKey === sourceKey && Date.now() - cached.cachedAt < CACHE_MS) {
      print({ ok: true, events: cached.events, cachedAt: cached.cachedAt });
    }
  } catch {
    // No or unreadable cache: fetch below.
  }

  const rangeStart = startOfToday();
  const rangeEnd = new Date(rangeStart.getTime() + RANGE_DAYS * 24 * 60 * 60 * 1000);
  const events: CalendarEvent[] = [];
  const errors: string[] = [];

  for (const [index, source] of sources.entries()) {
    try {
      events.push(...eventsFrom(await load(source), rangeStart, rangeEnd));
    } catch (error) {
      // Never echo the URL itself: it is a secret.
      errors.push(`calendar ${index + 1}: ${(error as Error).message}`);
    }
  }

  if (events.length === 0 && errors.length === sources.length) print({ ok: false, error: errors.join('; ') });

  events.sort((a, b) => a.start.localeCompare(b.start));
  const cachedAt = Date.now();
  try {
    mkdirSync(dirname(cacheFile), { recursive: true });
    writeFileSync(cacheFile, JSON.stringify({ sourceKey, cachedAt, events }));
  } catch {
    // Cache is optional.
  }
  print({ ok: true, events, cachedAt, warnings: errors.length ? errors : undefined });
}

main().catch(error => print({ ok: false, error: (error as Error).message }));

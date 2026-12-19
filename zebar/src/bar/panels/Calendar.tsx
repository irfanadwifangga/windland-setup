import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Card } from '../../shared/Card';
import { Pressable } from '../../shared/Pressable';
import { snappy } from '../../shared/motion';
import { calendarColor, dayKey, eventsByDay, type CalendarEvent, type CalendarState } from '../../shared/calendar';
import { EventList } from './EventList';

const LOCALE = 'id-ID';

/** Monday-first weekday labels in the user's locale (Sen, Sel, ...). */
const WEEKDAYS = Array.from({ length: 7 }, (_, i) =>
  new Date(2024, 0, 1 + i).toLocaleDateString(LOCALE, { weekday: 'short' }).replace('.', ''),
);

/** More events than this on one day show as dots plus "+N". */
const MAX_DOTS = 4;

/**
 * Wide layout: month grid on the left, the selected day's events on the right.
 * Every day gets one dot per event, in its calendar's colour; today is a filled rounded square.
 * Arrows browse months; the title jumps back to today.
 */
export function Calendar({ state }: { state: CalendarState }) {
  const today = new Date();
  const [offset, setOffset] = useState(0); // months away from the current one
  const [selected, setSelected] = useState(today);

  const view = new Date(today.getFullYear(), today.getMonth() + offset, 1);
  const days = useMemo(() => monthGrid(view.getFullYear(), view.getMonth()), [view.getFullYear(), view.getMonth()]);
  const byDay = useMemo(() => (state.status === 'ready' ? eventsByDay(state.events) : new Map<string, CalendarEvent[]>()), [state]);
  const title = view.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' });
  const selectedWeekday = selected.toLocaleDateString(LOCALE, { weekday: 'long' });
  const selectedDate = selected.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
  const selectedCount = byDay.get(dayKey(selected))?.length ?? 0;

  function backToToday() {
    setOffset(0);
    setSelected(new Date());
  }

  return (
    <Card title="Calendar" className="calendar-card">
      <div className="calendar-layout">
        <div className="calendar-month">
          <div className="calendar-head">
            <Pressable className="calendar-title" onClick={backToToday} title="Kembali ke hari ini">
              {title}
            </Pressable>
            <div className="calendar-nav">
              <Pressable className="calendar-arrow" scale onClick={() => setOffset(o => o - 1)} aria-label="Bulan sebelumnya">
                <ChevronLeft size={16} />
              </Pressable>
              <Pressable className="calendar-arrow" scale onClick={() => setOffset(o => o + 1)} aria-label="Bulan berikutnya">
                <ChevronRight size={16} />
              </Pressable>
            </div>
          </div>

          <div className="calendar-grid calendar-weekdays">
            {WEEKDAYS.map(day => (
              <span key={day}>{day}</span>
            ))}
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={offset}
              className="calendar-grid calendar-days"
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={snappy}
            >
              {days.map(day => {
                const key = dayKey(day.date);
                const events = byDay.get(key) ?? [];
                const extra = events.length - MAX_DOTS;
                const classes = [
                  'calendar-day',
                  day.inMonth ? '' : 'calendar-day-outside',
                  sameDay(day.date, today) ? 'calendar-day-today' : '',
                  sameDay(day.date, selected) ? 'calendar-day-selected' : '',
                  day.date.getDay() === 0 ? 'calendar-day-sunday' : '',
                ].join(' ');
                return (
                  <button
                    key={key}
                    className={classes}
                    onClick={() => setSelected(day.date)}
                    aria-label={`${day.date.getDate()}${events.length ? `, ${events.length} acara` : ''}`}
                  >
                    <span className="calendar-day-number">{day.date.getDate()}</span>
                    <span className="calendar-dots" aria-hidden>
                      {events.slice(0, extra > 0 ? MAX_DOTS - 1 : MAX_DOTS).map(event => (
                        <span key={event.id} className="calendar-dot" style={{ background: calendarColor(event.calendar) }} />
                      ))}
                      {extra > 0 && <span className="calendar-dots-more">+{extra + 1}</span>}
                    </span>
                  </button>
                );
              })}
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="calendar-agenda">
          <div className="calendar-agenda-head">
            <div className="calendar-agenda-weekday">{selectedWeekday}</div>
            <div className="calendar-agenda-date">{selectedDate}</div>
            {state.status === 'ready' && (
              <div className="calendar-agenda-count">{selectedCount ? `${selectedCount} acara` : 'Kosong'}</div>
            )}
          </div>
          <EventList state={state} day={selected} emptyText="Tidak ada acara." />
        </div>
      </div>
    </Card>
  );
}

/** 6 weeks x 7 days, Monday first, including the overlap from the neighbouring months. */
function monthGrid(year: number, month: number) {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // days before the 1st, Monday-based
  return Array.from({ length: 42 }, (_, i) => {
    const date = new Date(year, month, 1 - lead + i);
    return { date, inMonth: date.getMonth() === month };
  });
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

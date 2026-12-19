import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { GlazeWmOutput, WeatherOutput } from 'zebar';
import { snappy } from '../../shared/motion';
import type { CalendarState } from '../../shared/calendar';
import { NotificationsCard } from './NotificationsCard';
import { useHiddenNotifications, type NotificationsState } from '../../shared/notifications';
import { Calendar } from './Calendar';
import { Triangles } from './Triangles';
import { WeatherChip } from './Weather';
import { WorkspaceOverview } from './WorkspaceOverview';

interface DashboardPanelProps {
  glazewm: GlazeWmOutput;
  weather: WeatherOutput | null | undefined;
  city: string | undefined;
  time: string | undefined;
  date: string | undefined;
  calendar: CalendarState;
  notifications: NotificationsState;
  /** Called after an action that should close the dashboard (e.g. focusing a window). */
  onDone: () => void;
}

const PAGES = ['Overview', 'Calendar'] as const;
/** How far (px, velocity included) a drag must go to switch pages. */
const SWIPE_PX = 70;

/**
 * Opened from the clock. Pages with dots so it stays compact:
 *   1. time, weather + city, workspaces (scrolls), notifications
 *   2. calendar with the selected day's events (opens on today)
 * Every page has the same fixed height, so switching never resizes the window.
 * Switch pages with the dots, by dragging the page sideways, or with the Left/Right keys.
 */
export function DashboardPanel({ glazewm, weather, city, time, date, calendar, notifications, onDone }: DashboardPanelProps) {
  const [[page, direction], setPage] = useState<[number, number]>([0, 0]);
  const hidden = useHiddenNotifications(notifications);
  const [dragging, setDragging] = useState(false);
  const draggedFar = useRef(false);

  function goTo(next: number) {
    if (next < 0 || next >= PAGES.length || next === page) return;
    setPage([next, next > page ? 1 : -1]);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') goTo(page + 1);
      if (event.key === 'ArrowLeft') goTo(page - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <>
      <Triangles />
      <div className="dashboard-pages">
        <AnimatePresence mode="popLayout" initial={false} custom={direction}>
          <motion.div
            key={page}
            custom={direction}
            variants={{
              enter: (d: number) => ({ x: d * 40, opacity: 0 }),
              center: { x: 0, opacity: 1 },
              exit: (d: number) => ({ x: d * -40, opacity: 0 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={snappy}
            // Swipe between pages: press anywhere on the page and drag sideways.
            drag="x"
            dragDirectionLock
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.25}
            dragSnapToOrigin
            onDragStart={() => {
              draggedFar.current = false;
              setDragging(true);
            }}
            onDrag={(_, info) => {
              if (Math.abs(info.offset.x) > 6) draggedFar.current = true;
            }}
            onDragEnd={(_, info) => {
              setDragging(false);
              const swipe = info.offset.x + info.velocity.x * 0.2;
              if (swipe < -SWIPE_PX) goTo(page + 1);
              else if (swipe > SWIPE_PX) goTo(page - 1);
            }}
            // A drag must not also count as a click on whatever was under the pointer.
            onClickCapture={event => {
              if (draggedFar.current) {
                event.stopPropagation();
                event.preventDefault();
                draggedFar.current = false;
              }
            }}
            className={`dashboard-page ${dragging ? 'dashboard-dragging' : ''}`}
          >
            {page === 0 ? (
              <>
                <header className="dashboard-header">
                  <div>
                    <div className="dashboard-time">{time}</div>
                    <div className="dashboard-date">{date}</div>
                  </div>
                  <WeatherChip weather={weather} city={city} />
                </header>
                <WorkspaceOverview glazewm={glazewm} onFocus={onDone} />
                <NotificationsCard state={hidden.visible} limit={3} onHide={hidden.hide} onHideAll={hidden.hideAll} onOpened={onDone} />
              </>
            ) : (
              <Calendar state={calendar} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      <nav className="dots" aria-label="Dashboard pages">
        {PAGES.map((name, index) => (
          <button
            key={name}
            className={`dot ${index === page ? 'dot-active' : ''}`}
            onClick={() => goTo(index)}
            aria-label={name}
            aria-current={index === page}
          />
        ))}
      </nav>
    </>
  );
}

import { useEffect, useRef, useState } from 'react';
import { animate, motion, useDragControls, useMotionValue } from 'motion/react';
import { CalendarDays, Inbox, LayoutDashboard, Music2, Timer } from 'lucide-react';
import type { AudioOutput, GlazeWmOutput, MediaOutput, WeatherOutput } from 'zebar';
import { pageGlide } from '../../shared/motion';
import type { CalendarState } from '../../shared/calendar';
import { NotificationsCard } from './NotificationsCard';
import { useHiddenNotifications, type NotificationsState } from '../../shared/notifications';
import { Calendar } from './Calendar';
import { FocusPage } from './FocusPage';
import { MusicPage, type MusicLook } from './MusicPage';
import { AppTimeCard } from './AppTimeCard';
import { useLang } from '../../shared/i18n';
import { shownSession, useAlbumArt, useFollowedApp } from '../../shared/media';
import { Backdrop } from '../../shared/player';
import { Segmented } from '../../shared/Segmented';
import { startShare } from '../../shared/share';
import type { Shelf } from '../../shared/shelf';
import type { Timers } from '../../shared/timer';
import type { AppTime } from '../../shared/appTime';
import { ShelfPage } from './ShelfPage';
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
  /** Event picked to show next to the clock (see usePinnedEvent). */
  pinnedEvent: string | null;
  onPinEvent: (id: string) => void;
  notifications: NotificationsState;
  timers: Timers;
  /** Time per app today, for the card on the overview page. */
  appTime: AppTime | null;
  shelf: Shelf;
  media: MediaOutput | null | undefined;
  audio: AudioOutput | null | undefined;
  /** What the PC plays (useSpectrum). */
  bands: number[] | null;
  /** Of the music page (useMusicLook). */
  musicLook: MusicLook;
  /** Current page; owned by the bar because the panel's width depends on it. */
  page: number;
  onPageChange: (page: number) => void;
  /** Called after an action that should close the dashboard (e.g. focusing a window). */
  onDone: () => void;
}

const PAGES = [
  { label: 'dashboard.pageOverview', icon: LayoutDashboard },
  { label: 'dashboard.pageCalendar', icon: CalendarDays },
  { label: 'dashboard.pageFocus', icon: Timer },
  { label: 'shelf.title', icon: Inbox },
  { label: 'dashboard.pageMusic', icon: Music2 },
] as const;
/** The chip on the left of the clock opens it. */
export const SHELF_PAGE = 3;
/** The music chip moves there, and its lyrics button goes there. It stays the last one: its width
 * depends on the song, and that would move every page after it. */
export const MUSIC_PAGE = 4;
/** Panel width per page (px): overview (windows and notifications beside today's app time),
 * calendar (month grid + agenda), shelf and music (player + lyrics) are wide. */
const PAGE_WIDTHS = [760, 760, 440, 760, 760];
/** The music page with only the player. */
const PLAIN_MUSIC_WIDTH = 440;
/** How long a page is still in sight after you have left it. */
const SLIDE_MS = 600;
/** Dropdown padding (16px) and border (1px) on both sides. */
const PANEL_CHROME = 34;
/** Space between pages on the strip, so the next page is fully out of view. */
const PAGE_GAP = 32;
/** How far (px, velocity included) a drag must go to switch pages. */
const SWIPE_PX = 70;

/** Width of the dashboard panel on a page, kept inside the screen. */
export function dashboardWidth(page: number, isPlainMusic: boolean) {
  const width = page === MUSIC_PAGE && isPlainMusic ? PLAIN_MUSIC_WIDTH : (PAGE_WIDTHS[page] ?? PAGE_WIDTHS[0]);
  return Math.min(width, window.innerWidth - 16);
}

/**
 * Opened from the clock. Pages, so it stays compact:
 *   1. time, weather + city, workspaces (scrolls), notifications
 *   2. calendar with the selected day's events (opens on today)
 *   3. focus tools: Pomodoro, timer, stopwatch
 *   4. the shelf: files to take with you
 *   5. what plays, with its lyrics if there are any
 * Every page has the same fixed height, so switching never resizes the window.
 * The pages sit side by side on one strip that slides while the panel widens or narrows
 * (same spring, no fade). Switch with the icons, by dragging sideways, or with Left/Right.
 */
export function DashboardPanel({ glazewm, weather, city, time, date, calendar, pinnedEvent, onPinEvent, notifications, timers, appTime, shelf, media, audio, bands, musicLook, page, onPageChange, onDone }: DashboardPanelProps) {
  const hidden = useHiddenNotifications(notifications);
  const { t } = useLang();
  const [dragging, setDragging] = useState(false);
  const draggedFar = useRef(false);

  const widths = PAGES.map((_, index) => dashboardWidth(index, musicLook.isPlain) - PANEL_CHROME);
  const offsets = widths.map((_, index) => widths.slice(0, index).reduce((sum, width) => sum + width + PAGE_GAP, 0));
  const x = useMotionValue(-offsets[page]);
  const swipe = useDragControls();

  // Slide the strip to the current page (also after a drag that didn't switch).
  function settle(target = page) {
    void animate(x, -offsets[target], pageGlide);
  }

  useEffect(() => settle(), [page]);

  // The player asks the helper for volumes all the time, so it is only there when you can see it.
  const isMusic = page === MUSIC_PAGE;
  const [wasMusic, setWasMusic] = useState(isMusic);
  useEffect(() => {
    if (isMusic) return setWasMusic(true);
    const id = window.setTimeout(() => setWasMusic(false), SLIDE_MS);
    return () => window.clearTimeout(id);
  }, [isMusic]);
  const showsMusic = isMusic || wasMusic || (dragging && page === MUSIC_PAGE - 1);
  const art = useAlbumArt(shownSession(media, useFollowedApp()));

  // Pressing the strip stops it where it is, so you can catch it on its way. Let go without a
  // drag (a click while it still slides) and it goes on; after a drag, onDragEnd decides.
  useEffect(() => {
    const onRelease = () => {
      if (!dragging) settle();
    };
    window.addEventListener('pointerup', onRelease);
    window.addEventListener('pointercancel', onRelease);
    return () => {
      window.removeEventListener('pointerup', onRelease);
      window.removeEventListener('pointercancel', onRelease);
    };
  });

  function goTo(next: number) {
    if (next < 0 || next >= PAGES.length || next === page) return settle();
    onPageChange(next);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return; // a slider, or a text
      if (event.key === 'ArrowRight') goTo(page + 1);
      if (event.key === 'ArrowLeft') goTo(page - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <>
      {/* The background swaps in a new set after each swipe (see Triangles). */}
      <Triangles page={page} />
      <div className="dashboard-backdrop">
        <Backdrop art={isMusic ? art : null} />
      </div>
      <div className="dashboard-pages">
        <motion.div
          className={`dashboard-strip ${dragging ? 'dashboard-dragging' : ''}`}
          style={{ x }}
          // Swipe between pages: press anywhere on the page and drag sideways. But not with a slider,
          // and a file on the shelf goes with you.
          drag="x"
          dragControls={swipe}
          dragListener={false}
          onPointerDown={event => {
            draggedFar.current = false;
            if (!(event.target as Element).closest('input, .shelf-tile, .shelf-all')) swipe.start(event);
          }}
          dragDirectionLock
          dragConstraints={{ left: -offsets[offsets.length - 1], right: 0 }}
          dragElastic={0.15}
          dragMomentum={false}
          onDragStart={() => setDragging(true)}
          onDrag={(_, info) => {
            if (Math.abs(info.offset.x) > 6) draggedFar.current = true;
          }}
          onDragEnd={(_, info) => {
            setDragging(false);
            const swipe = info.offset.x + info.velocity.x * 0.2;
            if (swipe < -SWIPE_PX) goTo(page + 1);
            else if (swipe > SWIPE_PX) goTo(page - 1);
            else settle();
          }}
          // A drag must not also count as a click on whatever was under the pointer.
          onClickCapture={event => {
            if (draggedFar.current) {
              event.stopPropagation();
              event.preventDefault();
              draggedFar.current = false;
            }
          }}
        >
          <div className="dashboard-page" style={{ width: widths[0] }} inert={page !== 0}>
            <header className="dashboard-header">
              <div>
                <div className="dashboard-time">{time}</div>
                <div className="dashboard-date">{date}</div>
              </div>
              <WeatherChip weather={weather} city={city} />
            </header>
            <div className="overview-columns">
              <div className="overview-column">
                <WorkspaceOverview glazewm={glazewm} onFocus={onDone} />
                <NotificationsCard state={hidden.visible} limit={3} onHide={hidden.hide} onHideAll={hidden.hideAll} onOpened={onDone} />
              </div>
              <div className="overview-column">
                <AppTimeCard appTime={appTime} />
              </div>
            </div>
          </div>
          <div className="dashboard-page" style={{ width: widths[1] }} inert={page !== 1}>
            <Calendar state={calendar} pinned={pinnedEvent} onPin={onPinEvent} />
          </div>
          <div className="dashboard-page" style={{ width: widths[2] }} inert={page !== 2}>
            <FocusPage timers={timers} />
          </div>
          <div className="dashboard-page" style={{ width: widths[SHELF_PAGE] }} inert={page !== SHELF_PAGE}>
            <ShelfPage
              shelf={shelf}
              isHere={page === SHELF_PAGE}
              onReceive={() => {
                startShare('receive');
                onDone(); // the code comes up in its place
              }}
            />
          </div>
          <div className="dashboard-page" style={{ width: widths[MUSIC_PAGE] }} inert={!isMusic}>
            {showsMusic && <MusicPage media={media} audio={audio} bands={bands} isHere={isMusic || wasMusic} look={musicLook} />}
          </div>
        </motion.div>
      </div>

      <div className="dashboard-nav">
        <Segmented small label={t('dashboard.pages')} options={PAGES.map(({ label, icon }, id) => ({ id, label: t(label), icon }))} picked={page} onPick={goTo} />
      </div>
    </>
  );
}

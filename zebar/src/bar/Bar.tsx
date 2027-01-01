import { useEffect, useState, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, Cpu, Gamepad2, MemoryStick, Moon, Music2, Pause } from 'lucide-react';
import * as zebar from 'zebar';
import { useProviders } from '../shared/useProviders';
import { Pressable } from '../shared/Pressable';
import { Marquee } from '../shared/Marquee';
import { NetSpeed } from '../shared/Metrics';
import { bouncy } from '../shared/motion';
import { windowsIn } from '../shared/apps';
import { AppIcon } from '../shared/exeIcons';
import { shownSession, syncFollowedApp, useAlbumArt, useFollowedApp, useTrackChange } from '../shared/media';
import { useHistory, type Sample } from '../shared/history';
import { Sparkline } from '../shared/Sparkline';
import { MediaCard, MediaSwitch, VolumeCard } from '../shared/player';
import { usePanels, type PanelId } from './usePanels';
import { PanelLayer, placePanel } from './PanelLayer';
import { PanelChip, PanelTitle } from './PanelChip';
import { setWindowHeight } from './panelWindow';
import { SystemPanel } from './panels/SystemPanel';
import { Cheatsheet, preloadCheatsheet } from './panels/Cheatsheet';
import { DashboardPanel, dashboardWidth } from './panels/DashboardPanel';
import { Island } from './Island';
import { activeTool, progress as runProgress, useTimers } from '../shared/timer';
import { ProgressRing } from '../shared/ProgressRing';
import { pinnedInBar, usePinnedEvent } from '../shared/calendar';
import { useCalendarEvents } from '../shared/calendar';
import { useNotifications } from '../shared/notifications';
import { useAppTime } from '../shared/appTime';
import { useClipboardWatch } from '../shared/clipboard';
import { quietReason, useGame, useManualQuiet, useQuietBroadcast, type QuietReason } from '../shared/quiet';
import { hasSound, Spectrum, useSpectrum } from '../shared/spectrum';
import { useLang } from '../shared/i18n';

const providers = zebar.createProviderGroup({
  glazewm: { type: 'glazewm' },
  media: { type: 'media' },
  audio: { type: 'audio' },
  cpu: { type: 'cpu', refreshInterval: 3000 },
  memory: { type: 'memory', refreshInterval: 3000 },
  battery: { type: 'battery' },
  weather: { type: 'weather' },
  ip: { type: 'ip' },
  clock: { type: 'date', formatting: 'HH:mm' },
  network: { type: 'network', refreshInterval: 2000 },
  disk: { type: 'disk', refreshInterval: 60_000 },
});

/** Panel widths in px; the dashboard's depends on its page (see dashboardWidth). */
const PANEL_WIDTH: Record<Exclude<PanelId, 'dashboard'>, number> = { system: 380, media: 380, cheatsheet: 1040 };
/** The dashboard page with the big clock. */
const OVERVIEW = 0;
/** GlazeWM binding mode that alt+/ turns on; while it is active the cheatsheet is open. */
const CHEATSHEET_MODE = 'cheatsheet';

export function Bar() {
  const output = useProviders(providers);
  const { t, locale } = useLang();
  // Long date for the dashboard; recomputed whenever the clock output changes.
  const dateLong = new Date().toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const cpuHistory = useHistory('cpu', output.cpu?.usage, { record: true });
  const memoryHistory = useHistory('memory', output.memory?.usage, { record: true });
  const panels = usePanels();
  const calendar = useCalendarEvents();
  const isOpen = (id: PanelId) => panels.open?.id === id;
  // Every 10 s while the dashboard is open, once a minute otherwise (new ones pop up as toasts
  // from the separate toast widget, which watches the database live).
  const notifications = useNotifications(isOpen('dashboard') ? 10_000 : 60_000);
  const timers = useTimers();
  const busyTimer = activeTool(timers);
  // Quiet mode for the toast widget: fullscreen app focused, a Pomodoro focus period running,
  // or switched on by hand (alt+shift+q / the moon chip).
  const manualQuiet = useManualQuiet();
  const game = useGame();
  const appTime = useAppTime();
  useClipboardWatch();
  const quiet = quietReason(output.glazewm, timers, manualQuiet.manual, game);
  useQuietBroadcast(quiet);
  // The music app picked on the media card (when several play).
  const followed = useFollowedApp();
  // The visualizer: one `windland audio watch <app>` while the shown music plays.
  const shownMedia = shownSession(output.media, followed);
  const bands = useSpectrum(shownMedia?.isPlaying ? shownMedia.sessionId : null);
  const newTrack = useTrackChange(shownMedia, quiet !== null);
  useEffect(syncFollowedApp, []);
  // Recomputed whenever the clock output changes (each minute).
  // Only an event picked in the dashboard shows next to the clock (none is picked for you);
  // once it has ended the clock stands alone again.
  const pinnedEvent = usePinnedEvent();
  const events = calendar.state.status === 'ready' ? calendar.state.events : null;
  const pinned = events ? pinnedInBar(events, pinnedEvent.pinned, t, locale) : null;
  const upcoming = pinned;
  // Forget a pin once its event is over (or gone), so a restart does not bring it back.
  useEffect(() => {
    if (events && pinnedEvent.pinned && !pinned) pinnedEvent.pin(null);
  }, [events, pinnedEvent.pinned, pinned]);

  /** Opens the dashboard on `page` (always anchored on the clock), or closes it. */
  function toggleDashboard(anchor: HTMLElement, page: number) {
    if (isOpen('dashboard') && page !== dashboardPage) return setDashboardPage(page);
    if (!isOpen('dashboard')) {
      setDashboardPage(page);
      void calendar.refresh(); // cheap: the script caches for 10 min
      void notifications.refresh();
    }
    panels.toggle('dashboard', anchor);
  }
  const [dashboardPage, setDashboardPage] = useState(0);
  const panelWidth = !panels.open
    ? 380
    : panels.open.id === 'dashboard'
      ? dashboardWidth(dashboardPage)
      : Math.min(PANEL_WIDTH[panels.open.id], window.innerWidth - 64);
  const place = placePanel(panels.open, panelWidth);
  const panelTitle = isOpen('system') ? t('system.title') : isOpen('media') ? t(shownMedia ? 'media.nowPlaying' : 'media.volume') : null;

  // Cheatsheet: GlazeWM's alt+/ turns on the "cheatsheet" binding mode (which also pauses the
  // other shortcuts); the bar follows it. Closing the panel any other way turns the mode off.
  const modes = output.glazewm?.bindingModes ?? [];
  const cheatsheetMode = modes.some(mode => mode.name === CHEATSHEET_MODE);
  const cheatsheetOpen = isOpen('cheatsheet');
  useEffect(() => {
    if (cheatsheetMode && !cheatsheetOpen) {
      // Cover the screen first, so the pop-up opens straight in the middle.
      void setWindowHeight(window.screen.height).then(() =>
        panels.toggle('cheatsheet', document.querySelector<HTMLElement>('.island') ?? document.body),
      );
    }
    if (!cheatsheetMode && cheatsheetOpen) panels.close();
  }, [cheatsheetMode]);
  useEffect(() => {
    if (!cheatsheetOpen && cheatsheetMode) void output.glazewm?.runCommand(`wm-disable-binding-mode --name ${CHEATSHEET_MODE}`);
  }, [cheatsheetOpen]);
  const otherModes = modes.filter(mode => mode.name !== CHEATSHEET_MODE);
  useEffect(preloadCheatsheet, []);

  return (
    <div className="bar-root">
      <div className={`bar ${place.flush ? 'bar-flush' : ''}`}>
        <div className="bar-side bar-left">
          {output.glazewm && <Workspaces glazewm={output.glazewm} />}
          {output.glazewm && <ActiveWindow glazewm={output.glazewm} />}
        </div>

        <div className="bar-center">
          <Island
            clock={output.clock?.formatted}
            open={isOpen('dashboard')}
            clockInPanel={isOpen('dashboard') && dashboardPage === OVERVIEW}
            timerDone={timers.done}
            track={newTrack}
            event={upcoming}
            pinned={pinned !== null}
            onToggle={anchor => toggleDashboard(anchor, isOpen('dashboard') ? dashboardPage : OVERVIEW)}
          />
        </div>

        <div className="bar-side bar-right">
          <MediaChip
            media={output.media}
            followed={followed}
            bands={bands}
            open={isOpen('media')}
            openWidth={place.chipWidth}
            onToggle={chip => panels.toggle('media', chip)}
          />
          {quiet && <QuietChip reason={quiet} game={game} onTurnOff={manualQuiet.toggle} />}
          {otherModes.length > 0 && (
            <Pressable
              className="chip chip-accent"
              onClick={() => output.glazewm?.runCommand(`wm-disable-binding-mode --name ${otherModes[0].name}`)}
            >
              {otherModes[0].displayName ?? otherModes[0].name}
            </Pressable>
          )}
          {output.glazewm?.isPaused && (
            <Pressable className="chip chip-accent" onClick={() => output.glazewm?.runCommand('wm-toggle-pause')}>
              <Pause size={14} /> {t('bar.paused')}
            </Pressable>
          )}

          {/* Only while a timer runs or is paused; opens the dashboard's focus page. */}
          {busyTimer && (
            <Pressable
              className={`chip chip-button timer-chip timer-chip-${busyTimer.tool} ${busyTimer.run.runningSince ? '' : 'timer-chip-paused'}`}
              onClick={() => toggleDashboard(document.querySelector<HTMLElement>('.island') ?? document.body, 2)}
              aria-label={t('bar.timer')}
              title={t('bar.openFocus')}
            >
              {busyTimer.run.runningSince ? <ProgressRing progress={busyTimer.tool === 'stopwatch' ? 1 : runProgress(busyTimer.run, timers.now)} /> : <Pause size={14} />}
              {busyTimer.label}
            </Pressable>
          )}

          <PanelChip open={isOpen('system')} openWidth={place.chipWidth} label={t('bar.systemDetails')} onToggle={chip => panels.toggle('system', chip)}>
            <StatWithGraph label="CPU" icon={<Cpu size={14} />} value={output.cpu?.usage} samples={cpuHistory} />
            <StatWithGraph label="RAM" icon={<MemoryStick size={14} />} value={output.memory?.usage} samples={memoryHistory} />
            {output.network?.traffic && <NetSpeed traffic={output.network.traffic} />}
            {output.battery && <BatteryStat percent={output.battery.chargePercent} charging={output.battery.isCharging} />}
          </PanelChip>
        </div>
      </div>

      <AnimatePresence>
        {panels.open && panelTitle && (
          <PanelTitle key={panels.open.id} left={place.left} width={panelWidth} action={isOpen('media') && <MediaSwitch media={output.media} />}>
            {panelTitle}
          </PanelTitle>
        )}
      </AnimatePresence>

      <PanelLayer panels={panels} width={panelWidth}>
        {isOpen('cheatsheet') && <Cheatsheet />}
        {isOpen('system') && (
          <SystemPanel
            cpu={output.cpu}
            memory={output.memory}
            battery={output.battery}
            network={output.network}
            disk={output.disk}
            cpuHistory={cpuHistory}
            memoryHistory={memoryHistory}
          />
        )}
        {isOpen('media') &&
          (shownMedia ? <MediaCard media={output.media} audio={output.audio} bands={bands} /> : <VolumeCard audio={output.audio} />)}
        {isOpen('dashboard') && output.glazewm && (
          <DashboardPanel
            glazewm={output.glazewm}
            weather={output.weather}
            city={output.ip?.approxCity}
            calendar={calendar.state}
            pinnedEvent={pinnedEvent.pinned}
            onPinEvent={pinnedEvent.toggle}
            notifications={notifications.state}
            time={output.clock?.formatted}
            date={dateLong}
            timers={timers}
            appTime={appTime}
            page={dashboardPage}
            onPageChange={setDashboardPage}
            onDone={panels.close}
          />
        )}
      </PanelLayer>
    </div>
  );
}

type Output = typeof providers.outputMap;
type GlazeWm = NonNullable<Output['glazewm']>;

function Workspaces({ glazewm }: { glazewm: GlazeWm }) {
  const { t } = useLang();
  return (
    <div className="workspaces">
      {glazewm.currentWorkspaces.map(workspace => {
        const active = workspace.hasFocus || workspace.isDisplayed;
        const apps = uniqueApps(windowsIn(workspace).map(w => w.processName)).slice(0, 3);
        return (
          <Pressable
            key={workspace.name}
            layout
            className={`workspace ${active ? 'workspace-active' : ''}`}
            onClick={() => glazewm.runCommand(`focus --workspace ${workspace.name}`)}
            aria-label={t('bar.workspace', { name: workspace.name })}
          >
            {active && <motion.span layoutId="workspace-pill" className="workspace-pill" transition={bouncy} />}
            <span className="workspace-label">{workspace.displayName ?? workspace.name}</span>
            {apps.map(process => (
              <AppIcon key={process} process={process} size={12} className="workspace-app" />
            ))}
          </Pressable>
        );
      })}
    </div>
  );
}

/** One icon per distinct app, keeping first-seen order. */
function uniqueApps(processNames: string[]) {
  return [...new Set(processNames.map(name => name.toLowerCase()))];
}

/** Icon + title of the focused window; empty when the desktop/workspace itself has focus. */
function ActiveWindow({ glazewm }: { glazewm: GlazeWm }) {
  const focused = glazewm.focusedContainer;
  const win = focused && "title" in focused ? focused : null;

  return (
    <AnimatePresence mode="wait" initial={false}>
      {win && (
        <motion.div
          key={win.id}
          className="active-window"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.15 }}
          title={win.title}
        >
          <ActiveWindowIcon processName={win.processName} />
          <span className="active-window-title">{win.title || win.processName}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function ActiveWindowIcon({ processName }: { processName: string }) {
  return <AppIcon process={processName} size={14} className="active-window-icon" />;
}

type Media = Output['media'];

/** Moon while quiet mode holds the toasts; only the by-hand kind can be turned off here. */
function QuietChip({ reason, game, onTurnOff }: { reason: QuietReason; game: string | null; onTurnOff: () => void }) {
  const { t } = useLang();
  const title =
    reason === 'game'
      ? t('bar.quietGame', { game: game ?? '' })
      : t(reason === 'manual' ? 'bar.quietManual' : reason === 'focus' ? 'bar.quietFocus' : 'bar.quietFullscreen');
  const Icon = reason === 'game' ? Gamepad2 : Moon;
  if (reason !== 'manual') {
    return (
      <span className="chip quiet-chip" title={title}>
        <Icon size={14} /> {reason === 'game' ? t('bar.game') : t('bar.quiet')}
      </span>
    );
  }
  return (
    <Pressable className="chip chip-button chip-accent quiet-chip" onClick={onTurnOff} title={title} aria-label={title}>
      <Icon size={14} /> {t('bar.quiet')}
    </Pressable>
  );
}

function MediaChip({
  media,
  followed,
  bands,
  open,
  openWidth,
  onToggle,
}: {
  media: Media;
  followed: string | null;
  bands: number[] | null;
  open: boolean;
  openWidth: number;
  onToggle: (chip: HTMLElement) => void;
}) {
  const session = shownSession(media, followed);
  const art = useAlbumArt(session);
  const { t } = useLang();

  return (
    <AnimatePresence>
      {session && (
        <motion.div
          key="media"
          className="media-slot"
          initial={{ opacity: 0, x: -16, scale: 0.96 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: -16, scale: 0.96 }}
          transition={bouncy}
        >
          <PanelChip open={open} openWidth={openWidth} label={t('bar.nowPlaying')} title={t('bar.nowPlaying')} className="media-chip" onToggle={onToggle}>
            {art ? <img src={art} alt="" className="media-chip-art" /> : <Music2 size={14} />}
            {session.isPlaying && hasSound(bands) && <Spectrum bands={bands} count={4} className="chip-spectrum" />}
            <Marquee className="media-text">
              {session.title ?? t('bar.unknownTrack')}
              {session.artist && <span className="media-artist"> · {session.artist}</span>}
            </Marquee>
          </PanelChip>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function BatteryStat({ percent, charging }: { percent: number; charging: boolean }) {
  const Icon = charging ? BatteryCharging : percent > 70 ? BatteryFull : percent > 30 ? BatteryMedium : BatteryLow;
  const { t } = useLang();
  return (
    <span className={`stat ${percent <= 20 && !charging ? 'stat-high' : ''}`} title={t('bar.battery')}>
      <Icon size={14} />
      {Math.round(percent)}%
    </span>
  );
}

/** Percentage with a 5-minute sparkline (history is recorded once, in Bar). */
function StatWithGraph({ label, icon, value, samples }: { label: string; icon: ReactNode; value: number | undefined; samples: Sample[] }) {
  const { t } = useLang();
  if (value === undefined) return null;
  return (
    <span className={`stat ${value > 85 ? 'stat-high' : ''}`} title={t('bar.last5min', { label })}>
      {icon}
      <Sparkline samples={samples} width={28} height={14} className="stat-graph" />
      {Math.round(value)}%
    </span>
  );
}

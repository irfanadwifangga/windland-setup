import { useState, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, Cpu, MemoryStick, Music2, Pause, type LucideIcon } from 'lucide-react';
import * as zebar from 'zebar';
import { useProviders } from '../shared/useProviders';
import { Pressable } from '../shared/Pressable';
import { bouncy } from '../shared/motion';
import { appIcon, windowsIn } from '../shared/apps';
import { useAlbumArt } from '../shared/media';
import { useHistory, type Sample } from '../shared/history';
import { Sparkline } from '../shared/Sparkline';
import { MediaCard, VolumeCard } from '../shared/player';
import { usePanels, type PanelId } from './usePanels';
import { PanelLayer } from './PanelLayer';
import { SystemPanel } from './panels/SystemPanel';
import { DashboardPanel, dashboardWidth } from './panels/DashboardPanel';
import { useCalendarEvents } from '../shared/calendar';
import { useNotifications } from '../shared/notifications';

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
  dateLong: { type: 'date', formatting: 'cccc, d LLLL', locale: 'id' },
});

/** Panel widths in px; the dashboard's depends on its page (see dashboardWidth). */
const PANEL_WIDTH: Record<Exclude<PanelId, 'dashboard'>, number> = { system: 380, media: 380 };

export function Bar() {
  const output = useProviders(providers);
  const cpuHistory = useHistory('cpu', output.cpu?.usage, { record: true });
  const memoryHistory = useHistory('memory', output.memory?.usage, { record: true });
  const panels = usePanels();
  const calendar = useCalendarEvents();
  const isOpen = (id: PanelId) => panels.open?.id === id;
  // Every 10 s while the dashboard is open, once a minute otherwise.
  const notifications = useNotifications(isOpen('dashboard') ? 10_000 : 60_000);
  const [dashboardPage, setDashboardPage] = useState(0);
  const panelWidth = !panels.open ? 380 : panels.open.id === 'dashboard' ? dashboardWidth(dashboardPage) : PANEL_WIDTH[panels.open.id];

  return (
    <div className="bar-root">
      <div className="bar">
        <div className="bar-side bar-left">
          {output.glazewm && <Workspaces glazewm={output.glazewm} />}
          {output.glazewm && <ActiveWindow glazewm={output.glazewm} />}
        </div>

        <div className="bar-center">
          <Pressable
            className={`clock-button ${isOpen('dashboard') ? 'clock-button-open' : ''}`}
            onClick={event => {
              if (!isOpen('dashboard')) {
                setDashboardPage(0); // always opens on the overview
                void calendar.refresh(); // cheap: the script caches for 10 min
                void notifications.refresh();
              }
              panels.toggle('dashboard', event.currentTarget);
            }}
            aria-expanded={isOpen('dashboard')}
            aria-label="Open dashboard"
          >
            {output.clock?.formatted}
          </Pressable>
        </div>

        <div className="bar-side bar-right">
          <MediaChip media={output.media} open={isOpen('media')} onOpen={anchor => panels.toggle('media', anchor)} />
          {output.glazewm && output.glazewm.bindingModes.length > 0 && (
            <Pressable
              className="chip chip-accent"
              onClick={() => output.glazewm?.runCommand(`wm-disable-binding-mode --name ${output.glazewm.bindingModes[0].name}`)}
            >
              {output.glazewm.bindingModes[0].displayName ?? output.glazewm.bindingModes[0].name}
            </Pressable>
          )}
          {output.glazewm?.isPaused && (
            <Pressable className="chip chip-accent" onClick={() => output.glazewm?.runCommand('wm-toggle-pause')}>
              <Pause size={14} /> paused
            </Pressable>
          )}

          <Pressable
            className={`chip chip-button ${isOpen('system') ? 'chip-open' : ''}`}
            onClick={event => panels.toggle('system', event.currentTarget)}
            aria-expanded={isOpen('system')}
            aria-label="System details"
          >
            <StatWithGraph label="CPU" icon={<Cpu size={14} />} value={output.cpu?.usage} samples={cpuHistory} />
            <StatWithGraph label="RAM" icon={<MemoryStick size={14} />} value={output.memory?.usage} samples={memoryHistory} />
            {output.battery && <BatteryStat percent={output.battery.chargePercent} charging={output.battery.isCharging} />}
          </Pressable>
        </div>
      </div>

      <PanelLayer panels={panels} width={panelWidth}>
        {isOpen('system') && (
          <SystemPanel
            cpu={output.cpu}
            memory={output.memory}
            battery={output.battery}
            cpuHistory={cpuHistory}
            memoryHistory={memoryHistory}
          />
        )}
        {isOpen('media') &&
          (output.media?.currentSession ? <MediaCard media={output.media} audio={output.audio} /> : <VolumeCard audio={output.audio} />)}
        {isOpen('dashboard') && output.glazewm && (
          <DashboardPanel
            glazewm={output.glazewm}
            weather={output.weather}
            city={output.ip?.approxCity}
            calendar={calendar.state}
            notifications={notifications.state}
            time={output.clock?.formatted}
            date={output.dateLong?.formatted}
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
  return (
    <div className="workspaces">
      {glazewm.currentWorkspaces.map(workspace => {
        const active = workspace.hasFocus || workspace.isDisplayed;
        const icons = uniqueIcons(windowsIn(workspace).map(w => w.processName)).slice(0, 3);
        return (
          <Pressable
            key={workspace.name}
            layout
            className={`workspace ${active ? 'workspace-active' : ''}`}
            onClick={() => glazewm.runCommand(`focus --workspace ${workspace.name}`)}
            aria-label={`Workspace ${workspace.name}`}
          >
            {active && <motion.span layoutId="workspace-pill" className="workspace-pill" transition={bouncy} />}
            <span className="workspace-label">{workspace.displayName ?? workspace.name}</span>
            {icons.map(({ key, Icon }) => (
              <Icon key={key} size={12} className="workspace-app" aria-hidden />
            ))}
          </Pressable>
        );
      })}
    </div>
  );
}

/** One icon per distinct app, keeping first-seen order. */
function uniqueIcons(processNames: string[]) {
  const seen = new Map<LucideIcon, string>();
  for (const name of processNames) {
    const Icon = appIcon(name);
    if (!seen.has(Icon)) seen.set(Icon, name);
  }
  return [...seen].map(([Icon, key]) => ({ Icon, key }));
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
  const Icon = appIcon(processName);
  return <Icon size={14} className="active-window-icon" aria-hidden />;
}

type Media = Output['media'];

function MediaChip({ media, open, onOpen }: { media: Media; open: boolean; onOpen: (anchor: HTMLElement) => void }) {
  const session = media?.currentSession ?? null;
  const art = useAlbumArt(session);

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
          <Pressable
            className={`chip chip-button media-chip ${open ? 'chip-open' : ''}`}
            onClick={event => onOpen(event.currentTarget)}
            aria-expanded={open}
            title="Now playing"
          >
            {art ? <img src={art} alt="" className="media-chip-art" /> : <Music2 size={14} />}
            {session.isPlaying && <Equalizer />}
            <span className="media-text">
              {session.title ?? 'Unknown'}
              {session.artist && <span className="media-artist"> · {session.artist}</span>}
            </span>
          </Pressable>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Three bars bouncing at a steady tempo while media plays. */
function Equalizer() {
  return (
    <span className="equalizer" aria-hidden>
      {[0, 1, 2].map(i => (
        <motion.span
          key={i}
          className="equalizer-bar"
          animate={{ scaleY: [0.35, 1, 0.5, 0.85, 0.35] }}
          transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15, ease: 'easeInOut' }}
        />
      ))}
    </span>
  );
}

function BatteryStat({ percent, charging }: { percent: number; charging: boolean }) {
  const Icon = charging ? BatteryCharging : percent > 70 ? BatteryFull : percent > 30 ? BatteryMedium : BatteryLow;
  return (
    <span className={`stat ${percent <= 20 && !charging ? 'stat-high' : ''}`} title="Battery">
      <Icon size={14} />
      {Math.round(percent)}%
    </span>
  );
}

/** Percentage with a 5-minute sparkline (history is recorded once, in Bar). */
function StatWithGraph({ label, icon, value, samples }: { label: string; icon: ReactNode; value: number | undefined; samples: Sample[] }) {
  if (value === undefined) return null;
  return (
    <span className={`stat ${value > 85 ? 'stat-high' : ''}`} title={`${label} (last 5 min)`}>
      {icon}
      <Sparkline samples={samples} width={28} height={14} className="stat-graph" />
      {Math.round(value)}%
    </span>
  );
}

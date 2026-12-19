import { motion, AnimatePresence } from 'motion/react';
import { BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, Cpu, MemoryStick, Music2, PanelRight, Pause, type LucideIcon } from 'lucide-react';
import * as zebar from 'zebar';
import { useProviders } from '../shared/useProviders';
import { Pressable } from '../shared/Pressable';
import { bouncy, emphasisScale } from '../shared/motion';
import { appIcon, windowsIn } from '../shared/apps';
import { useAlbumArt } from '../shared/media';

const providers = zebar.createProviderGroup({
  glazewm: { type: 'glazewm' },
  media: { type: 'media' },
  cpu: { type: 'cpu' },
  memory: { type: 'memory' },
  battery: { type: 'battery' },
  date: { type: 'date', formatting: 'HH:mm' },
});

function openSidebar() {
  void zebar.startWidgetPreset('sidebar', 'default');
}

export function Bar() {
  const output = useProviders(providers);

  return (
    <div className="bar">
      <div className="bar-side bar-left">{output.glazewm && <ActiveWindow glazewm={output.glazewm} />}</div>

      <div className="bar-center">{output.glazewm && <Workspaces glazewm={output.glazewm} />}</div>

      <div className="bar-side bar-right">
        <MediaChip media={output.media} />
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

        <div className="chip">
          {output.cpu && (
            <span className={`stat ${output.cpu.usage > 85 ? 'stat-high' : ''}`} title="CPU">
              <Cpu size={14} />
              {Math.round(output.cpu.usage)}%
            </span>
          )}
          {output.memory && (
            <span className={`stat ${output.memory.usage > 85 ? 'stat-high' : ''}`} title="RAM">
              <MemoryStick size={14} />
              {Math.round(output.memory.usage)}%
            </span>
          )}
          {output.battery && <BatteryStat percent={output.battery.chargePercent} charging={output.battery.isCharging} />}
        </div>

        <div className="chip clock">{output.date?.formatted}</div>

        <Pressable className="icon-button" onClick={openSidebar} aria-label="Open sidebar">
          <PanelRight size={16} />
        </Pressable>
      </div>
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
            hover={emphasisScale}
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

function MediaChip({ media }: { media: Media }) {
  const session = media?.currentSession ?? null;
  const art = useAlbumArt(session);

  return (
    <AnimatePresence>
      {session && (
        <motion.div
          key="media"
          initial={{ opacity: 0, x: -16, scale: 0.96 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: -16, scale: 0.96 }}
          transition={bouncy}
        >
          <Pressable
            className="chip media-chip"
            hover={1 + (emphasisScale - 1) / 3}
            onClick={() => media?.togglePlayPause()}
            title={session.isPlaying ? 'Pause' : 'Play'}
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

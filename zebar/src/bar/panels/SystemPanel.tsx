import { motion } from 'motion/react';
import { BatteryCharging, BatteryFull, Cpu, Globe, HardDrive, MemoryStick } from 'lucide-react';
import type { BatteryOutput, CpuOutput, DiskOutput, MemoryOutput, NetworkOutput } from 'zebar';
import { Graph, NetSpeed, Tile } from '../../shared/Metrics';
import { ClaudeLimits } from '../../shared/ClaudeLimits';
import { ClaudeSessions } from '../../shared/ClaudeSessions';
import type { ClaudeSession } from '../../shared/sessions';
import type { ClaudeUsage } from '../../shared/claudeUsage';
import { formatDuration } from '../../shared/duration';
import type { Sample } from '../../shared/history';
import { LANGS, useLang, type Translate } from '../../shared/i18n';
import { roll } from '../../shared/motion';

interface SystemPanelProps {
  cpu: CpuOutput | null | undefined;
  memory: MemoryOutput | null | undefined;
  battery: BatteryOutput | null | undefined;
  network: NetworkOutput | null | undefined;
  disk: DiskOutput | null | undefined;
  cpuHistory: Sample[];
  memoryHistory: Sample[];
  claude: ClaudeUsage;
  onRefreshClaude: () => void;
  claudeSessions: ClaudeSession[];
  /** Another window comes to the front, so the panel closes. */
  onDone: () => void;
}

/**
 * CPU/RAM over the last 5 minutes (history recorded by the bar itself), battery, internet speed,
 * Claude Code's sessions, the limits of your Claude plan, drives and the language. Everything the
 * system chip says is in here too: the chip is empty while this is open, and the title stands in its
 * place (PanelChip.tsx).
 */
export function SystemPanel({ cpu, memory, battery, network, disk, cpuHistory, memoryHistory, claude, onRefreshClaude, claudeSessions, onDone }: SystemPanelProps) {
  const { t } = useLang();
  return (
    <>
      <div className="tiles">
        {cpu && <Graph icon={<Cpu size={14} />} label="CPU" note={t('system.last5min')} value={cpu.usage} samples={cpuHistory} />}
        {memory && (
          <Graph
            icon={<MemoryStick size={14} />}
            label="RAM"
            note={`${gb(memory.usedMemory)} / ${gb(memory.totalMemory)} GB`}
            value={memory.usage}
            samples={memoryHistory}
          />
        )}
        {battery && (
          <Tile icon={battery.isCharging ? <BatteryCharging size={14} /> : <BatteryFull size={14} />} label={t('system.battery')}>
            <div className={`tile-line ${battery.state === 'discharging' && battery.chargePercent <= 20 ? 'tile-line-warn' : ''}`}>
              <strong>{Math.round(battery.chargePercent)}%</strong> {batteryState(battery, t)}
            </div>
          </Tile>
        )}
        {network?.traffic && (
          <Tile icon={<Globe size={14} />} label={t('system.network')}>
            <div className="tile-line">
              <NetSpeed traffic={network.traffic} units />
            </div>
          </Tile>
        )}
      </div>
      <ClaudeSessions sessions={claudeSessions} onShown={onDone} />
      <ClaudeLimits usage={claude} onRefresh={onRefreshClaude} />
      {disk && disk.disks.length > 0 && <Drives disks={disk.disks} />}
      <LanguageSwitch />
    </>
  );
}

/** "2h 10m left" on battery, "full in 40m" while it charges (when Windows can tell). */
function batteryState(battery: BatteryOutput, t: Translate) {
  const time = (ms: number) => formatDuration(Math.round(ms / 60_000) * 60);
  if (battery.isCharging) return battery.timeTillFull ? t('system.fullIn', { time: time(battery.timeTillFull) }) : t('system.charging');
  if (battery.state !== 'discharging') return t('system.pluggedIn');
  return battery.timeTillEmpty ? t('system.timeLeft', { time: time(battery.timeTillEmpty) }) : t('system.onBattery');
}

/** Space per drive: how much is free, and a full-width bar of the used share. Removable drives included. */
function Drives({ disks }: { disks: DiskOutput['disks'] }) {
  const { t } = useLang();
  const drives = [...disks].sort((a, b) => a.mountPoint.localeCompare(b.mountPoint));
  return (
    <div className="drives">
      <h3 className="drives-title">{t('system.storage')}</h3>
      {drives.map(drive => {
        const total = drive.totalSpace.bytes;
        const free = drive.availableSpace.bytes;
        const used = total > 0 ? ((total - free) / total) * 100 : 0;
        const letter = drive.mountPoint.replace(/[\\/]+$/, '');
        return (
          <div key={drive.mountPoint} className={`drive ${used >= 90 ? 'drive-full' : ''}`}>
            <div className="drive-head">
              <HardDrive size={14} />
              <span className="drive-name" title={drive.name ?? undefined}>
                {letter}
                {drive.name && <span className="drive-label"> {drive.name}</span>}
              </span>
              <span className="drive-free">
                <strong>{gb(free)} GB</strong> {t('system.freeOf', { total: gb(total) })}
              </span>
            </div>
            <span className="drive-meter" aria-hidden>
              <span className="drive-meter-fill" style={{ width: `${used}%` }} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Bytes as whole GB (one decimal under 10 GB), without the unit. */
function gb(bytes: number) {
  const value = bytes / 1024 ** 3;
  return value < 10 ? value.toFixed(1) : Math.round(value).toString();
}

/** UI language for the whole bar and the toasts (English or Indonesian). */
function LanguageSwitch() {
  const { t, lang, setLang } = useLang();
  return (
    <div className="language-row">
      <span className="drives-title">{t('system.language')}</span>
      <div className="language-switch" role="radiogroup" aria-label={t('system.language')}>
        {LANGS.map(option => (
          <button key={option} role="radio" aria-checked={lang === option} className={lang === option ? 'language-active' : ''} onClick={() => setLang(option)}>
            {lang === option && <motion.span layoutId="language" className="language-pill" transition={roll} />}
            <span>{option.toUpperCase()}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

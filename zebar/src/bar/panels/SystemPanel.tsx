import { BatteryCharging, BatteryFull, Cpu, HardDrive, MemoryStick } from 'lucide-react';
import type { BatteryOutput, CpuOutput, DiskOutput, MemoryOutput } from 'zebar';
import { Graph, Meter, formatBytes } from '../../shared/Metrics';
import type { Sample } from '../../shared/history';
import { LANGS, useLang, type Translate } from '../../shared/i18n';

interface SystemPanelProps {
  cpu: CpuOutput | null | undefined;
  memory: MemoryOutput | null | undefined;
  battery: BatteryOutput | null | undefined;
  disk: DiskOutput | null | undefined;
  cpuHistory: Sample[];
  memoryHistory: Sample[];
}

/** CPU/RAM over the last 5 minutes (history recorded by the bar itself), battery and drives. */
export function SystemPanel({ cpu, memory, battery, disk, cpuHistory, memoryHistory }: SystemPanelProps) {
  const { t } = useLang();
  return (
    <>
      <h2 className="card-title">{t('system.title')}</h2>
      <div className="graphs graphs-stacked">
        {cpu && (
          <Graph
            icon={<Cpu size={14} />}
            label="CPU"
            value={cpu.usage}
            samples={cpuHistory}
            height={56}
            detail={cpuDetail(cpu, t)}
          />
        )}
        {memory && (
          <Graph
            icon={<MemoryStick size={14} />}
            label="RAM"
            value={memory.usage}
            samples={memoryHistory}
            height={56}
            detail={`${formatBytes(memory.usedMemory)} / ${formatBytes(memory.totalMemory)}`}
          />
        )}
      </div>
      {battery && (
        <Meter
          icon={battery.isCharging ? <BatteryCharging size={16} /> : <BatteryFull size={16} />}
          label={t('system.battery')}
          value={battery.chargePercent}
          invert
        />
      )}
      {disk && disk.disks.length > 0 && <Drives disks={disk.disks} />}
      <LanguageSwitch />
    </>
  );
}

function cpuDetail(cpu: CpuOutput, t: Translate) {
  const parts: string[] = [];
  if (cpu.physicalCoreCount && cpu.logicalCoreCount) parts.push(t('system.cores', { cores: cpu.physicalCoreCount, threads: cpu.logicalCoreCount }));
  if (cpu.frequency) parts.push(`${(cpu.frequency / 1000).toFixed(2)} GHz`); // frequency is MHz
  return parts.join(' · ') || undefined;
}

/** Space per drive: "free / total GB" and a full-width bar of the used share. Removable drives included. */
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
              <span className="drive-free" title={t('system.freeOfTotal')}>
                {gb(free)} / {gb(total)} GB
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
            {option.toUpperCase()}
          </button>
        ))}
      </div>
    </div>
  );
}

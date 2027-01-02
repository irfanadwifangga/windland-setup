import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { NetworkOutput } from 'zebar';
import { useLang } from './i18n';
import { Sparkline } from './Sparkline';
import type { Sample } from './history';

/** A small card: what it is about on top (`note` at the right), what it says below. */
export function Tile({ icon, label, note, className = '', children }: { icon: ReactNode; label: string; note?: string; className?: string; children: ReactNode }) {
  return (
    <div className={`tile ${className}`}>
      <div className="tile-head">
        {icon}
        {label}
        {note && <span className="tile-note">{note}</span>}
      </div>
      {children}
    </div>
  );
}

/** A percentage, with its last 5 minutes drawn as an area chart. */
export function Graph({ icon, label, note, value, samples }: { icon: ReactNode; label: string; note?: string; value: number; samples: Sample[] }) {
  return (
    <Tile icon={icon} label={label} note={note} className={value > 85 ? 'tile-warn' : ''}>
      <div className="tile-value">
        {Math.round(value)}
        <small>%</small>
      </div>
      <Sparkline samples={samples} width={150} height={36} area className="tile-graph" />
    </Tile>
  );
}

/**
 * A number with the room of the widest one (`widest`), so that what is beside it stays where it is
 * when it gets another digit.
 */
export function Steady({ widest, children }: { widest: string; children: ReactNode }) {
  return (
    <span className="steady" data-widest={widest}>
      {children}
    </span>
  );
}

/** Download/upload speed per second: compact in the bar ("1.2M"), or with its unit ("1.2 MB/s"). */
export function NetSpeed({ traffic, units = false }: { traffic: NonNullable<NetworkOutput['traffic']>; units?: boolean }) {
  const { t } = useLang();
  const widest = units ? '999 MB/s' : '999M';
  return (
    <span className="net-speed" title={t('bar.netSpeed')}>
      <ArrowDown size={12} />
      <Steady widest={widest}>{formatRate(traffic.received.bytes, units)}</Steady>
      <ArrowUp size={12} />
      <Steady widest={widest}>{formatRate(traffic.transmitted.bytes, units)}</Steady>
    </span>
  );
}

/** Three digits at most: 999,600 bytes is 1.0M, not 1000K. */
function formatRate(bytes: number, units: boolean) {
  const [value, unit] = bytes < 999.5 ? [bytes, ''] : bytes < 999_500 ? [bytes / 1e3, 'K'] : [bytes / 1e6, 'M'];
  const digits = unit && value < 9.95 ? value.toFixed(1) : Math.round(value);
  return units ? `${digits} ${unit}B/s` : `${digits}${unit || 'B'}`;
}

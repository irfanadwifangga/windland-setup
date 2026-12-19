import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { bouncy } from './motion';
import { Sparkline } from './Sparkline';
import type { Sample } from './history';

/** Metric with its last 5 minutes drawn as an area chart. */
export function Graph({ icon, label, value, samples, detail, height = 40 }: { icon: ReactNode; label: string; value: number; samples: Sample[]; detail?: string; height?: number }) {
  return (
    <div className={`graph ${value > 85 ? 'graph-warn' : ''}`}>
      <div className="graph-head">
        <span className="graph-label">
          {icon}
          {label}
        </span>
        <span className="graph-value">{Math.round(value)}%</span>
      </div>
      <Sparkline samples={samples} width={150} height={height} area className="graph-chart" />
      {detail && <div className="graph-detail">{detail}</div>}
    </div>
  );
}

export function formatBytes(bytes: number) {
  const gb = bytes / 1024 ** 3;
  return `${gb >= 10 ? gb.toFixed(0) : gb.toFixed(1)} GB`;
}

/** A bar that springs to its value. `invert` marks low values (battery) as the warning state. */
export function Meter({ icon, label, value, invert = false }: { icon: ReactNode; label: string; value: number; invert?: boolean }) {
  const warn = invert ? value <= 20 : value > 85;
  return (
    <div className="meter">
      <span className="meter-icon">{icon}</span>
      <span className="meter-label">{label}</span>
      <div className="meter-track">
        <motion.div className={`meter-fill ${warn ? 'meter-fill-warn' : ''}`} animate={{ width: `${value}%` }} transition={bouncy} />
      </div>
      <span className="meter-value">{Math.round(value)}%</span>
    </div>
  );
}

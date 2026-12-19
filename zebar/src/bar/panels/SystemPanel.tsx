import { BatteryCharging, BatteryFull, Cpu, MemoryStick } from 'lucide-react';
import type { BatteryOutput, CpuOutput, MemoryOutput } from 'zebar';
import { Graph, Meter, formatBytes } from '../../shared/Metrics';
import type { Sample } from '../../shared/history';

interface SystemPanelProps {
  cpu: CpuOutput | null | undefined;
  memory: MemoryOutput | null | undefined;
  battery: BatteryOutput | null | undefined;
  cpuHistory: Sample[];
  memoryHistory: Sample[];
}

/** CPU/RAM over the last 5 minutes (history recorded by the bar itself) plus battery. */
export function SystemPanel({ cpu, memory, battery, cpuHistory, memoryHistory }: SystemPanelProps) {
  return (
    <>
      <h2 className="card-title">System</h2>
      <div className="graphs graphs-stacked">
        {cpu && (
          <Graph
            icon={<Cpu size={14} />}
            label="CPU"
            value={cpu.usage}
            samples={cpuHistory}
            height={56}
            detail={cpuDetail(cpu)}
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
          label="Battery"
          value={battery.chargePercent}
          invert
        />
      )}
    </>
  );
}

function cpuDetail(cpu: CpuOutput) {
  const parts: string[] = [];
  if (cpu.physicalCoreCount && cpu.logicalCoreCount) parts.push(`${cpu.physicalCoreCount} core / ${cpu.logicalCoreCount} thread`);
  if (cpu.frequency) parts.push(`${(cpu.frequency / 1000).toFixed(2)} GHz`); // frequency is MHz
  return parts.join(' · ') || undefined;
}

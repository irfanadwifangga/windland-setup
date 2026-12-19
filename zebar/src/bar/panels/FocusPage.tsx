import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Coffee, Flag, Minus, Pause, Play, Plus, RotateCcw, SkipForward, Timer } from 'lucide-react';
import { Card } from '../../shared/Card';
import { Pressable } from '../../shared/Pressable';
import { ProgressRing } from '../../shared/ProgressRing';
import {
  BREAK_MINUTES,
  CYCLE_LENGTH,
  activeTool,
  elapsed,
  formatClock,
  formatStopwatch,
  phaseMinutes,
  progress,
  remaining,
  type Run,
  type Tool,
  type Timers,
} from '../../shared/timer';

const TABS: { id: Tool; label: string }[] = [
  { id: 'pomodoro', label: 'Pomodoro' },
  { id: 'countdown', label: 'Timer' },
  { id: 'stopwatch', label: 'Stopwatch' },
];
const FOCUS_PRESETS = [15, 25, 50];
const TIMER_PRESETS = [1, 5, 10, 15, 30, 60];

/** Dashboard page 3: Pomodoro, a countdown timer and a stopwatch, each pausable. */
export function FocusPage({ timers }: { timers: Timers }) {
  // Open on the tool the bar chip shows, Pomodoro otherwise.
  const [tab, setTab] = useState<Tool>(() => activeTool(timers)?.tool ?? 'pomodoro');

  return (
    <Card title="Fokus" className="focus-card">
      <div className="segmented" role="tablist">
        {TABS.map(({ id, label }) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`segment ${tab === id ? 'segment-active' : ''}`} onClick={() => setTab(id)}>
            {tab === id && <motion.span layoutId="segment-pill" className="segment-pill" />}
            <span className="segment-label">
              {label}
              {timers[id].run && <span className={`segment-dot ${timers[id].run?.runningSince ? '' : 'segment-dot-paused'}`} />}
            </span>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          className="focus-body"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          {tab === 'pomodoro' && <PomodoroTab timers={timers} />}
          {tab === 'countdown' && <CountdownTab timers={timers} />}
          {tab === 'stopwatch' && <StopwatchTab timers={timers} />}
        </motion.div>
      </AnimatePresence>
    </Card>
  );
}

function PomodoroTab({ timers }: { timers: Timers }) {
  const { pomodoro: p, now, sessions } = timers;
  const isBreak = p.phase !== 'focus';
  const shown = p.run ? remaining(p.run, now) : phaseMinutes(p) * 60_000;

  return (
    <>
      <Dial
        progress={progress(p.run, now)}
        tone={isBreak ? 'break' : 'focus'}
        time={formatClock(shown)}
        caption={
          isBreak ? (
            <>
              <Coffee size={12} /> {p.phase === 'longBreak' ? 'Istirahat panjang' : 'Istirahat'}
            </>
          ) : (
            <>
              <Timer size={12} /> Fokus
            </>
          )
        }
        paused={Boolean(p.run && !p.run.runningSince)}
      />

      <div className="cycle-dots" aria-label={`${p.cycle} dari ${CYCLE_LENGTH} sesi sebelum istirahat panjang`}>
        {Array.from({ length: CYCLE_LENGTH }, (_, i) => (
          <span key={i} className={`cycle-dot ${i < p.cycle ? 'cycle-dot-done' : ''}`} />
        ))}
      </div>

      <Controls run={p.run} onStart={p.start} onPause={p.pause} onResume={p.resume} onReset={p.reset} resetLabel="Ulang">
        <Pressable className="focus-icon-button" onClick={p.skip} title={isBreak ? 'Lewati istirahat' : 'Lewati ke istirahat'} aria-label="Lewati">
          <SkipForward size={15} />
        </Pressable>
      </Controls>

      <div className="focus-options">
        <span className="focus-options-label">Lama fokus</span>
        {FOCUS_PRESETS.map(minutes => (
          <button
            key={minutes}
            className={`focus-chip ${p.focusMinutes === minutes ? 'focus-chip-active' : ''}`}
            onClick={() => p.setFocusMinutes(minutes)}
            disabled={Boolean(p.run) && p.phase === 'focus'}
          >
            {minutes}
          </button>
        ))}
      </div>

      <p className="focus-note">
        {sessions > 0 && `${sessions} sesi selesai hari ini · `}Istirahat {BREAK_MINUTES.break} mnt, tiap {CYCLE_LENGTH} sesi {BREAK_MINUTES.longBreak} mnt.
      </p>
    </>
  );
}

function CountdownTab({ timers }: { timers: Timers }) {
  const { countdown: c, now } = timers;
  const shown = c.run ? remaining(c.run, now) : c.minutes * 60_000;
  const idle = !c.run;

  return (
    <>
      <Dial
        progress={progress(c.run, now)}
        tone="timer"
        time={formatClock(shown)}
        caption={
          idle ? (
            <span className="dial-adjust">
              <Pressable className="dial-adjust-button" onClick={() => c.setMinutes(c.minutes - 1)} aria-label="Kurangi 1 menit">
                <Minus size={12} />
              </Pressable>
              {c.minutes} mnt
              <Pressable className="dial-adjust-button" onClick={() => c.setMinutes(c.minutes + 1)} aria-label="Tambah 1 menit">
                <Plus size={12} />
              </Pressable>
            </span>
          ) : (
            <>Timer {c.minutes} mnt</>
          )
        }
        paused={Boolean(c.run && !c.run.runningSince)}
      />

      <Controls run={c.run} onStart={c.start} onPause={c.pause} onResume={c.resume} onReset={c.reset} resetLabel="Batal" />

      <div className="focus-options">
        {TIMER_PRESETS.map(minutes => (
          <button
            key={minutes}
            className={`focus-chip ${c.minutes === minutes ? 'focus-chip-active' : ''}`}
            onClick={() => c.setMinutes(minutes)}
            disabled={!idle}
          >
            {minutes < 60 ? `${minutes}m` : '1j'}
          </button>
        ))}
      </div>
    </>
  );
}

function StopwatchTab({ timers }: { timers: Timers }) {
  const { stopwatch: w, now } = timers;
  const total = elapsed(w.run, now);
  // Lap times: each lap minus the one before it (laps are stored newest first).
  const laps = w.laps.map((at, i) => ({ at, split: at - (w.laps[i + 1] ?? 0), n: w.laps.length - i }));

  return (
    <>
      <Dial progress={(total % 60_000) / 60_000} tone="timer" time={formatStopwatch(total)} caption="Stopwatch" paused={Boolean(w.run && !w.run.runningSince)} />

      <Controls run={w.run} onStart={w.start} onPause={w.pause} onResume={w.resume} onReset={w.reset} resetLabel="Reset">
        <Pressable className="focus-icon-button" onClick={w.lap} disabled={!w.run?.runningSince} title="Catat lap" aria-label="Lap">
          <Flag size={15} />
        </Pressable>
      </Controls>

      {laps.length > 0 && (
        <ol className="laps">
          {laps.map(lap => (
            <li key={lap.n}>
              <span>Lap {lap.n}</span>
              <span>+{formatStopwatch(lap.split)}</span>
              <span>{formatStopwatch(lap.at)}</span>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

function Dial({ progress, tone, time, caption, paused }: { progress: number; tone: 'focus' | 'break' | 'timer'; time: string; caption: ReactNode; paused: boolean }) {
  return (
    <div className={`focus-dial focus-dial-${tone} ${paused ? 'focus-dial-paused' : ''}`}>
      <ProgressRing progress={progress} size={168} stroke={6} />
      <div className="focus-dial-text">
        <span className="focus-dial-time">{time}</span>
        <span className="focus-dial-mode">{paused ? 'Dijeda' : caption}</span>
      </div>
    </div>
  );
}

/** Start, or Pause/Resume + reset once something runs. `children` are extra buttons (skip, lap). */
function Controls({
  run,
  onStart,
  onPause,
  onResume,
  onReset,
  resetLabel,
  children,
}: {
  run: Run | null;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onReset: () => void;
  resetLabel: string;
  children?: ReactNode;
}) {
  const running = Boolean(run?.runningSince);
  return (
    <div className="focus-actions">
      <Pressable className="focus-icon-button" onClick={onReset} disabled={!run} title={resetLabel} aria-label={resetLabel}>
        <RotateCcw size={15} />
      </Pressable>
      <Pressable
        className="focus-main-button"
        onClick={!run ? onStart : running ? onPause : onResume}
        aria-label={!run ? 'Mulai' : running ? 'Jeda' : 'Lanjut'}
      >
        {running ? <Pause size={20} /> : <Play size={20} />}
      </Pressable>
      {children ?? <span className="focus-icon-spacer" />}
    </div>
  );
}

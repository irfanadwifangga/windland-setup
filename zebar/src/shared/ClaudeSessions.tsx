import { AnimatePresence, motion } from 'motion/react';
import { Check, Circle, Hourglass, LoaderCircle, type LucideIcon } from 'lucide-react';
import { stateName, stateTime, useNews, type ClaudeSession, type ClaudeState } from './sessions';
import { useLang } from './i18n';
import { bouncy, roll } from './motion';
import { Pressable } from './Pressable';
import { runScript } from './scripts';
import { IconSwap, Swap } from './Swap';
import './claudeSessions.css';

/** How each one looks, and moves (moves.css). Waiting looks like its toast. */
const ICONS: Record<ClaudeState, [Icon: LucideIcon, move?: string]> = {
  waiting: [Hourglass, 'flip'],
  working: [LoaderCircle, 'load'],
  done: [Check, 'draw'],
  ready: [Circle],
};

function StateIcon({ state }: { state: ClaudeState }) {
  const [Icon, move] = ICONS[state];
  return (
    <IconSwap id={state} move={move}>
      <Icon size={14} />
    </IconSwap>
  );
}

/** The gap between two things in a chip (bar.css), which goes along with a count. */
const GAP = 10;
const AWAY = { width: 0, marginRight: -GAP, opacity: 0 };

/** In the bar: how many wait for you, and how many work. */
export function ClaudeCounts({ sessions }: { sessions: ClaudeSession[] }) {
  const { t } = useLang();
  return (
    <AnimatePresence initial={false}>
      {(['waiting', 'working'] as const).map(state => {
        const those = sessions.filter(session => session.state === state);
        if (those.length === 0) return null;
        return (
          <motion.span
            key={state}
            className={`stat claude-count claude-${state}`}
            title={those.map(session => `${session.project}: ${t(stateName(session))}`).join('\n')}
            initial={AWAY}
            animate={{ width: 'auto', marginRight: 0, opacity: 1 }}
            exit={AWAY}
            transition={roll}
          >
            <StateIcon state={state} />
            <Swap id={String(those.length)}>{those.length}</Swap>
          </motion.span>
        );
      })}
    </AnimatePresence>
  );
}

const FOLDED = { height: 0, opacity: 0 };
const UNFOLDED = { height: 'auto', opacity: 1 };

/**
 * In the system panel: every session that works or waits for you, and one that is done until you
 * have seen it here. A click brings the window that it runs in to the front.
 */
export function ClaudeSessions({ sessions: all, onShown }: { sessions: ClaudeSession[]; onShown: () => void }) {
  const { t } = useLang();
  const sessions = useNews(all);
  const now = Date.now();

  function show({ pid }: ClaudeSession) {
    void runScript('claude', ['show', String(pid)]).catch(() => {});
    onShown();
  }

  return (
    <AnimatePresence initial={false}>
      {sessions.length > 0 && (
        <motion.div key="sessions" className="claude-sessions" initial={FOLDED} animate={UNFOLDED} exit={FOLDED} transition={bouncy}>
          <h3 className="drives-title">{t('sessions.title')}</h3>
          <AnimatePresence initial={false}>
            {sessions.map(session => {
              const label = t(stateName(session));
              return (
                <motion.div key={session.pid} layout="position" initial={FOLDED} animate={UNFOLDED} exit={FOLDED} transition={bouncy}>
                  <Pressable className={`claude-session claude-${session.state}`} onClick={() => show(session)} title={`${[session.project, session.name].filter(Boolean).join(' · ')}\n${t('sessions.show')}`}>
                    <StateIcon state={session.state} />
                    <span className="drive-name">
                      {session.project}
                      {session.name && <span className="drive-label"> {session.name}</span>}
                    </span>
                    <span className="drive-free">
                      <Swap id={label}>
                        <strong>{label}</strong>
                      </Swap>{' '}
                      {stateTime(session, now)}
                    </span>
                  </Pressable>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

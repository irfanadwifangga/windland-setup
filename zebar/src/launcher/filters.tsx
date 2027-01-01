import { motion } from 'motion/react';
import { useLang, type Key } from '../shared/i18n';
import { snappy } from '../shared/motion';
import '../shared/segmented.css';

/** What the launcher looks in. */
export type Filter = 'all' | 'apps' | 'files' | 'windows' | 'clips' | 'tools';

const FILTERS: { id: Filter; label: Key }[] = [
  { id: 'all', label: 'launcher.filter.all' },
  { id: 'apps', label: 'launcher.filter.apps' },
  { id: 'files', label: 'launcher.filter.files' },
  { id: 'windows', label: 'launcher.filter.windows' },
  { id: 'clips', label: 'launcher.filter.clips' },
  { id: 'tools', label: 'launcher.filter.tools' },
];

/** Tab goes to the next one, shift+tab to the one before, around and around. */
export function nextFilter(filter: Filter, by: 1 | -1): Filter {
  const index = FILTERS.findIndex(item => item.id === filter);
  return FILTERS[(index + by + FILTERS.length) % FILTERS.length].id;
}

export function Filters({ filter, onPick }: { filter: Filter; onPick: (filter: Filter) => void }) {
  const { t } = useLang();
  return (
    <div className="launcher-filters">
      <div className="segmented" role="tablist">
        {FILTERS.map(({ id, label }) => (
          <button
            key={id}
            role="tab"
            aria-selected={filter === id}
            tabIndex={-1}
            className={`segment ${filter === id ? 'segment-active' : ''}`}
            // The search box keeps the focus.
            onMouseDown={event => event.preventDefault()}
            onClick={() => onPick(id)}
          >
            {filter === id && <motion.span layoutId="launcher-filter" className="segment-pill" transition={snappy} />}
            <span className="segment-label">{t(label)}</span>
          </button>
        ))}
      </div>
      <span className="launcher-filters-hint">
        <kbd>tab</kbd> {t('launcher.switchFilter')}
      </span>
    </div>
  );
}

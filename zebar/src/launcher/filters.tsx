import { useLang, type Key } from '../shared/i18n';
import { Segmented } from '../shared/Segmented';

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
      <Segmented small skipsTab label={t('launcher.switchFilter')} options={FILTERS.map(({ id, label }) => ({ id, label: t(label) }))} picked={filter} onPick={onPick} />
      <span className="launcher-filters-hint">
        <kbd>tab</kbd> {t('launcher.switchFilter')}
      </span>
    </div>
  );
}

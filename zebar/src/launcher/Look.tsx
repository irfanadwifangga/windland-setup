import { fileIcon } from '../shared/fileKinds';
import type { ExtraRow } from './extras';
import type { Pictures } from './pictures';

/** More files than this: the last place says how many more there are. */
const MAX_SHOWN = 4;

/** Beside a list of files: what the selected one looks like, with its whole name. */
export function Look({ row, pictures }: { row: ExtraRow | undefined; pictures: Pictures }) {
  const files = row?.files ?? [];
  const isOne = files.length === 1;
  const more = files.length - MAX_SHOWN;
  return (
    <aside className="launcher-look" aria-hidden>
      <div className={`launcher-look-files ${isOne ? '' : 'launcher-look-grid'}`}>
        {files.slice(0, MAX_SHOWN).map(({ id, kind }, i) => {
          const Icon = fileIcon(kind);
          return (
            <span key={id} className="launcher-look-file">
              {pictures[id] ? <img src={pictures[id]} alt="" /> : <Icon size={isOne ? 44 : 26} strokeWidth={1.5} />}
              {more > 0 && i === MAX_SHOWN - 1 && <b>+{more + 1}</b>}
            </span>
          );
        })}
      </div>
      <strong>{row?.title}</strong>
      <small>{row?.subtitle}</small>
    </aside>
  );
}

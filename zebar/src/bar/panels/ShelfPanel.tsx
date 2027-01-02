import { useRef, type PointerEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, GripVertical, X } from 'lucide-react';
import { usePictures } from '../../launcher/pictures';
import { fileIcon } from '../../shared/fileKinds';
import { fileSize } from '../../shared/fileSize';
import { useLang } from '../../shared/i18n';
import { bouncy } from '../../shared/motion';
import type { Shelf, ShelfFile } from '../../shared/shelf';
import './shelf.css';

/** One file, and the room between two (shelf.css). */
const TILE = 104;
const GAP = 10;
/** Padding and border of the panel on both sides. */
const CHROME = 34;
const MIN_COLUMNS = 3;
const MAX_COLUMNS = 5;

export function shelfWidth(count: number) {
  const columns = Math.min(MAX_COLUMNS, Math.max(MIN_COLUMNS, count));
  return columns * TILE + (columns - 1) * GAP + CHROME;
}

/** As long as two lines hold. The end stays: there it says which version it is, and what kind of file. */
function shortName(name: string) {
  const letters = [...name];
  return letters.length > 34 ? `${letters.slice(0, 19).join('').trimEnd()}…${letters.slice(-13).join('')}` : name;
}

/** The mouse went this far with the button down: you want to take it with you. */
const FAR_PX = 5;

/** Calls back once, when you start to drag from the element that gets these. */
function useGrab(onGrab: () => void) {
  const from = useRef<{ x: number; y: number } | null>(null);
  const end = () => void (from.current = null);
  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
      from.current = { x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture(event.pointerId); // also when the mouse is off it before it has gone far enough
    },
    onPointerMove({ clientX, clientY }: PointerEvent<HTMLElement>) {
      if (!from.current || Math.hypot(clientX - from.current.x, clientY - from.current.y) < FAR_PX) return;
      end();
      onGrab();
    },
    onPointerUp: end,
    onPointerCancel: end,
  };
}

/** The files that you put down on the bar. Drag one out of here, or all of them: into a folder, a chat, FL Studio. */
export function ShelfPanel({ shelf }: { shelf: Shelf }) {
  const { t } = useLang();
  const { files, taken, carry, remove } = shelf;
  const pictures = usePictures(['shelf'], true);
  const all = files.map(file => file.id);
  const grabAll = useGrab(() => carry(all));
  return (
    <div className="shelf">
      <header className="shelf-head">
        <h2 className="card-title">{t('shelf.title')}</h2>
        {files.length > 1 ? (
          <span className="shelf-all" title={t('shelf.allHint')} {...grabAll}>
            <GripVertical size={14} /> {t('shelf.all', { n: files.length })}
          </span>
        ) : (
          <small>{t('shelf.hint')}</small>
        )}
        <button className="card-action" onClick={() => remove(all)}>
          {t('shelf.clear')}
        </button>
      </header>
      <div className="shelf-board" style={{ gridTemplateColumns: `repeat(${Math.min(MAX_COLUMNS, files.length)}, ${TILE}px)` }}>
        <AnimatePresence initial={false} mode="popLayout">
          {files.map(file => (
            <Tile key={file.id} file={file} picture={pictures[file.id]} isTaken={taken.includes(file.id)} onGrab={() => carry([file.id])} onRemove={() => remove([file.id])} />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

interface TileProps {
  file: ShelfFile;
  picture: string | undefined;
  isTaken: boolean;
  onGrab: () => void;
  onRemove: () => void;
}

function Tile({ file, picture, isTaken, onGrab, onRemove }: TileProps) {
  const { t } = useLang();
  const Icon = fileIcon(file.kind);
  const about = [file.name, file.size > 0 && fileSize(file.size), isTaken && t('shelf.taken')].filter(Boolean).join('\n');
  return (
    <motion.div
      layout
      className={`shelf-tile ${isTaken ? 'shelf-tile-taken' : ''}`}
      title={about}
      initial={{ opacity: 0, y: -14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.7 }}
      transition={bouncy}
      {...useGrab(onGrab)}
    >
      <span className="shelf-thing">
        {picture ? (
          <img src={picture} alt="" draggable={false} />
        ) : (
          <span className="shelf-file">
            <Icon size={26} strokeWidth={1.6} />
          </span>
        )}
        {isTaken && (
          <span className="shelf-check" data-move="draw">
            <Check size={12} strokeWidth={3} />
          </span>
        )}
      </span>
      <span className="shelf-name">{shortName(file.name)}</span>
      <button className="shelf-remove" onClick={onRemove} aria-label={t('shelf.remove', { name: file.name })}>
        <X size={12} strokeWidth={2.5} />
      </button>
    </motion.div>
  );
}

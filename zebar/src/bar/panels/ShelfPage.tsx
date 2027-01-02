import { memo, useRef, type PointerEvent, type Ref } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, GripVertical, Inbox, Smartphone, X } from 'lucide-react';
import { mayHavePicture, usePictures } from '../../launcher/pictures';
import { Card } from '../../shared/Card';
import { fileIcon } from '../../shared/fileKinds';
import { fileSize } from '../../shared/fileSize';
import { useLang } from '../../shared/i18n';
import { bouncy } from '../../shared/motion';
import type { Shelf, ShelfFile } from '../../shared/shelf';
import './shelf.css';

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

interface ShelfPageProps {
  shelf: Shelf;
  /** You look at it; it is not only beside the page that you look at. */
  isHere: boolean;
  /** Files from the phone. */
  onReceive: () => void;
}

/**
 * Dashboard page 4: the files that you put down on the bar, and what your phone sent. Drag one out of
 * here, or all of them: into a folder, a chat, FL Studio.
 */
export function ShelfPage({ shelf, isHere, onReceive }: ShelfPageProps) {
  const { t } = useLang();
  const { files, taken, carry, remove } = shelf;
  const all = files.map(file => file.id);
  const pictures = usePictures(isHere && files.some(mayHavePicture) ? ['shelf'] : [], true, all.join());
  const grabAll = useGrab(() => carry(all));
  return (
    <Card
      title={t('shelf.title')}
      className="shelf-card"
      action={
        <span className="shelf-actions">
          <button className="shelf-chip" onClick={onReceive}>
            <Smartphone size={14} /> {t('share.receive')}
          </button>
          {files.length > 1 && (
            <span className="shelf-chip shelf-all" title={t('shelf.allHint')} {...grabAll}>
              <GripVertical size={14} /> {t('shelf.all', { n: files.length })}
            </span>
          )}
          {files.length > 0 && (
            <button className="card-action" onClick={() => remove(all)}>
              {t('shelf.clear')}
            </button>
          )}
        </span>
      }
    >
      <div className="shelf-board">
        <AnimatePresence initial={false} mode="popLayout">
          {files.map((file, place) => (
            <Tile key={file.id} file={file} place={place} picture={pictures[file.id]} isTaken={taken.includes(file.id)} carry={carry} remove={remove} />
          ))}
        </AnimatePresence>
        {files.length === 0 && (
          <div className="shelf-empty">
            <span className="shelf-thing">
              <span className="shelf-file">
                <Inbox size={30} strokeWidth={1.6} />
              </span>
            </span>
            <p>{t('shelf.empty')}</p>
          </div>
        )}
      </div>
    </Card>
  );
}

interface TileProps extends Pick<Shelf, 'carry' | 'remove'> {
  file: ShelfFile;
  /** Which one it is, from the front. */
  place: number;
  picture: string | undefined;
  isTaken: boolean;
  /** AnimatePresence takes it out of the row with this, so that the others close the gap at once. */
  ref?: Ref<HTMLDivElement>;
}

/** The bar draws the whole dashboard again for every beat of the music, so this one only when it changes. */
const Tile = memo(function Tile({ file, place, picture, isTaken, carry, remove, ref }: TileProps) {
  const { t } = useLang();
  const Icon = fileIcon(file.kind);
  const about = [file.name, file.size > 0 && fileSize(file.size), t(isTaken ? 'shelf.taken' : 'shelf.hint')].filter(Boolean).join('\n');
  return (
    <motion.div
      ref={ref}
      layout
      layoutDependency={place}
      className={`shelf-tile ${isTaken ? 'shelf-tile-taken' : ''}`}
      title={about}
      initial={{ opacity: 0, y: -14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.7 }}
      transition={bouncy}
      {...useGrab(() => carry([file.id]))}
    >
      <span className="shelf-thing">
        <span className="shelf-look">
          {picture ? (
            <img src={picture} alt="" draggable={false} />
          ) : (
            <span className="shelf-file">
              <Icon size={30} strokeWidth={1.6} />
            </span>
          )}
          {isTaken && (
            <span className="shelf-check" data-move="draw">
              <Check size={12} strokeWidth={3} />
            </span>
          )}
          <button className="shelf-remove" onClick={() => remove([file.id])} aria-label={t('shelf.remove', { name: file.name })}>
            <X size={12} strokeWidth={2.5} />
          </button>
        </span>
      </span>
      <span className="shelf-name">{shortName(file.name)}</span>
    </motion.div>
  );
});

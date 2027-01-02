import { AnimatePresence, motion } from 'motion/react';
import { Check, Inbox } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { bouncy } from '../shared/motion';
import { Pressable } from '../shared/Pressable';
import type { Shelf } from '../shared/shelf';
import { IconSwap, Swap } from '../shared/Swap';

interface ShelfPillProps {
  shelf: Shelf;
  isOpen: boolean;
  onToggle: () => void;
}

/** How many files lie on the shelf, on the other side of the clock from the music. Only there while there are any. */
export function ShelfPill({ shelf: { files, taken, carried }, isOpen, onToggle }: ShelfPillProps) {
  const { t } = useLang();
  const left = files.filter(file => !taken.includes(file.id)).length;
  const isDone = left === 0;
  return (
    <AnimatePresence>
      {files.length > 0 && (
        <motion.div key="shelf" className="shelf-pill-slot" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }} transition={bouncy}>
          <Pressable
            className={`shelf-pill ${isOpen ? 'shelf-pill-open' : ''} ${carried.length > 0 ? 'shelf-pill-away' : ''}`}
            onClick={onToggle}
            aria-expanded={isOpen}
            aria-label={t('shelf.open', { n: files.length })}
            title={isOpen ? undefined : t('shelf.open', { n: files.length })}
          >
            <IconSwap id={isDone ? 'done' : String(left)} move={isDone ? 'draw' : 'land'}>
              {isDone ? <Check size={14} /> : <Inbox size={14} />}
            </IconSwap>
            {!isDone && <Swap id={String(left)}>{left}</Swap>}
          </Pressable>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

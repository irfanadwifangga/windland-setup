import { useId, type ReactNode } from 'react';
import { motion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import { roll } from './motion';
import './segmented.css';

export interface Option<T> {
  id: T;
  label: string;
  /** Instead of the label, which is its tooltip then. */
  icon?: LucideIcon;
  /** Beside the label. */
  mark?: ReactNode;
  title?: string;
}

interface SegmentedProps<T> {
  /** What you choose, for a screen reader. */
  label: string;
  options: Option<T>[];
  picked: T;
  onPick: (id: T) => void;
  /** As wide as its words, in a line with something else. Otherwise it takes the width there is. */
  small?: boolean;
  /** Tab does something else here. */
  skipsTab?: boolean;
}

/** One out of a few, everywhere in Windland: a pill slides to the one that you pick. */
export function Segmented<T extends string | number>({ label, options, picked, onPick, small = false, skipsTab = false }: SegmentedProps<T>) {
  const pill = useId();
  return (
    <div className={`segmented ${small ? 'segmented-small' : ''}`} role="radiogroup" aria-label={label}>
      {options.map(({ id, label: name, icon: Icon, mark, title = Icon && name }) => (
        <button
          key={id}
          role="radio"
          aria-checked={id === picked}
          aria-label={Icon && name}
          title={title}
          tabIndex={skipsTab ? -1 : undefined}
          className={`segment ${id === picked ? 'segment-active' : ''}`}
          onClick={() => onPick(id)}
        >
          {id === picked && <motion.span layoutId={pill} className="segment-pill" transition={roll} />}
          <span className="segment-label">
            {Icon ? <Icon size={14} /> : name}
            {mark}
          </span>
        </button>
      ))}
    </div>
  );
}

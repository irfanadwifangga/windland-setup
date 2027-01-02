import type { ComponentProps } from 'react';
import { X } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { Pressable } from '../shared/Pressable';
import './cardButton.css';

type CardButtonProps = ComponentProps<typeof Pressable> & {
  /** `main`: what you most likely want. `plain`: what you rarely do. */
  look?: 'main' | 'plain';
};

/** A button on a card, or on a toast: it gives way when you press it. */
export function CardButton({ look, className = '', ...rest }: CardButtonProps) {
  return <Pressable className={`card-button ${look ? `card-button-${look}` : ''} ${className}`} {...rest} />;
}

/** The cross in the top right corner of every card, and every toast. */
export function CardClose({ onClick, title }: { onClick: () => void; title?: string }) {
  const { t } = useLang();
  return (
    <button className="card-close" onClick={onClick} aria-label={t('toast.close')} title={title}>
      <X size={16} />
    </button>
  );
}

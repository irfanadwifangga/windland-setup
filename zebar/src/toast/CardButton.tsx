import type { ComponentProps } from 'react';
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

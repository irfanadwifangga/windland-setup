import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { bouncy, enterOffset } from '../shared/motion';

/** Children of the panel slide in one after another (the panel staggers them). */
export const cardVariants = {
  hidden: { x: enterOffset, opacity: 0 },
  shown: { x: 0, opacity: 1, transition: bouncy },
};

export function Card({ title, children, className = '', background }: { title: string; children: ReactNode; className?: string; background?: ReactNode }) {
  return (
    <motion.section className={`card ${className}`} variants={cardVariants}>
      {background}
      <h2 className="card-title">{title}</h2>
      {children}
    </motion.section>
  );
}

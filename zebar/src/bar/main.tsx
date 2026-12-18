import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import '../shared/theme.css';
import '../shared/pressable.css';
import './bar.css';
import { Bar } from './Bar';

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <Bar />
  </MotionConfig>,
);

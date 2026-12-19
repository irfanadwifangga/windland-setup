import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import '@fontsource-variable/inter/opsz.css';
import '../shared/theme.css';
import '../shared/pressable.css';
import './toast.css';
import { Toasts } from './Toasts';
import { hideFromTaskSwitcher } from '../bar/panelWindow';

void hideFromTaskSwitcher();

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <Toasts />
  </MotionConfig>,
);

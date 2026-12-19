import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import '../shared/theme.css';
import '../shared/pressable.css';
import '../shared/panel.css';
import './bar.css';
import './panels/panels.css';
import { Bar } from './Bar';
import { hideFromTaskSwitcher } from './panelWindow';

void hideFromTaskSwitcher();

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <Bar />
  </MotionConfig>,
);

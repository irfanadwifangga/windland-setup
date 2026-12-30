import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import { LangProvider } from '../shared/i18n';
import '@fontsource-variable/inter/opsz.css';
import '../shared/theme.css';
import './launcher.css';
import { Launcher } from './Launcher';
import { hideFromTaskSwitcher } from '../bar/panelWindow';

void hideFromTaskSwitcher();

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <LangProvider>
      <Launcher />
    </LangProvider>
  </MotionConfig>,
);

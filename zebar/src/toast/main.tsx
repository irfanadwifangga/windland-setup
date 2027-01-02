import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import { LangProvider } from '../shared/i18n';
import { keepFocusOnClicks } from '../shared/clickFocus';
import '@fontsource-variable/inter/opsz.css';
import '../shared/theme.css';
import '../shared/pressable.css';
import '../shared/moves.css';
import './toast.css';
import { Toasts } from './Toasts';
import { hideFromTaskSwitcher } from '../bar/panelWindow';

void hideFromTaskSwitcher();
keepFocusOnClicks();

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <LangProvider>
      <Toasts />
    </LangProvider>
  </MotionConfig>,
);

import { createRoot } from 'react-dom/client';
import * as zebar from 'zebar';
import { MotionConfig } from 'motion/react';
import { LangProvider } from '../shared/i18n';
import { keepFocusOnClicks } from '../shared/clickFocus';
import '@fontsource-variable/inter/opsz.css';
import '../shared/theme.css';
import '../shared/pressable.css';
import '../shared/moves.css';
import '../shared/panel.css';
import '../shared/segmented.css';
import './bar.css';
import './panels/panels.css';
import { Bar } from './Bar';
import { hideFromTaskSwitcher } from './panelWindow';

void hideFromTaskSwitcher();
keepFocusOnClicks();
// The toasts are their own widget, so that only a window of their size takes clicks. Starting an
// already open preset is a no-op.
void zebar.startWidgetPreset('toast', 'default').catch(error => console.warn('[windland] toast widget', error));
// The Alt+Space launcher waits below the screen until GlazeWM's "launcher" mode turns on.
void zebar.startWidgetPreset('launcher', 'default').catch(error => console.warn('[windland] launcher widget', error));

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <LangProvider owner>
      <Bar />
    </LangProvider>
  </MotionConfig>,
);

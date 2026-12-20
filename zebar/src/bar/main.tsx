import { createRoot } from 'react-dom/client';
import * as zebar from 'zebar';
import { MotionConfig } from 'motion/react';
import { LangProvider } from '../shared/i18n';
import '@fontsource-variable/inter/opsz.css';
import '../shared/theme.css';
import '../shared/pressable.css';
import '../shared/panel.css';
import './bar.css';
import './panels/panels.css';
import { Bar } from './Bar';
import { hideFromTaskSwitcher } from './panelWindow';

void hideFromTaskSwitcher();
// The bottom-right toasts are their own widget; starting an already open preset is a no-op.
void zebar.startWidgetPreset('toast', 'default').catch(error => console.warn('[windland] toast widget', error));

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <LangProvider owner>
      <Bar />
    </LangProvider>
  </MotionConfig>,
);

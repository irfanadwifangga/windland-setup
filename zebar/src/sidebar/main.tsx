import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import '../shared/theme.css';
import '../shared/pressable.css';
import './sidebar.css';
import { Sidebar } from './Sidebar';

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <Sidebar />
  </MotionConfig>,
);

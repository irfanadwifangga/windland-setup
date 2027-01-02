import { resolve } from 'node:path';
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config';

// Browser preview with fake provider data: `bun run preview`.
export default mergeConfig(
  base,
  defineConfig({
    resolve: {
      alias: {
        zebar: resolve(import.meta.dirname, 'preview/zebar-mock.ts'),
        '@tauri-apps/api/event': resolve(import.meta.dirname, 'preview/events-mock.ts'),
      },
    },
  }),
);

import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// One widget: dist/bar.html (panels live inside the bar's own window).
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    target: 'esnext',
    // Loaded from disk by Zebar, so one ~500 kB bundle is fine.
    chunkSizeWarningLimit: 1000,
    emptyOutDir: true,
    rollupOptions: {
      input: {
        bar: resolve(import.meta.dirname, 'bar.html'),
      },
    },
  },
});

import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Three widgets: dist/bar.html (panels live inside the bar's own window), dist/toast.html and
// dist/launcher.html (Alt+Space).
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
        toast: resolve(import.meta.dirname, 'toast.html'),
        launcher: resolve(import.meta.dirname, 'launcher.html'),
      },
    },
  },
});

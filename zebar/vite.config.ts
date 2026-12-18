import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Two widgets, one build: dist/bar.html and dist/sidebar.html.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    target: 'esnext',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        bar: resolve(import.meta.dirname, 'bar.html'),
        sidebar: resolve(import.meta.dirname, 'sidebar.html'),
      },
    },
  },
});

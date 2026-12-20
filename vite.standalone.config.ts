import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Build config for the shareable single-file version.
 *
 * Produces ONE .js and ONE .css with no code splitting, which
 * scripts/make-standalone.js then inlines into a single .html that opens by
 * double-clicking — no Node, no terminal, no install.
 *
 * `format: 'iife'` matters: a plain script runs from a file:// URL, whereas an
 * ES module would be blocked by the browser's cross-origin rules.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  build: {
    outDir: 'dist-standalone',
    // The whole app is one file, so a warning about chunk size is noise.
    chunkSizeWarningLimit: 10_000,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'app.js',
        assetFileNames: 'app.[ext]',
      },
    },
  },
});

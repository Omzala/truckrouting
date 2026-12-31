/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Lists the built files, so that the app can keep them for places without a signal. */
const listFiles = (): Plugin => ({
  name: 'list-files',
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).map((name) => `/${name}`);
    this.emitFile({ type: 'asset', fileName: 'files.json', source: JSON.stringify(files) });
  },
});

export default defineConfig({
  plugins: [react(), listFiles()],
  server: {
    // In development the browser sees one origin, exactly as it does in production.
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
  build: {
    target: 'es2022',
    // Never inline fonts or images as data: URLs, which the content security policy refuses.
    assetsInlineLimit: 0,
    // The map library is most of the bundle. It loads on its own, after the form is usable.
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
});

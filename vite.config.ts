import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Tauri expects a fixed port and must not have the terminal cleared under it.
// See https://v2.tauri.app/start/frontend/vite/
const host = process.env.TAURI_DEV_HOST;
const testing = Boolean(process.env.VITEST);

export default defineConfig({
  plugins: [react()],
  resolve: {
    // Loro's browser build loads its WebAssembly itself. Production builds pick it by
    // default; the dev server would pick the "bundler" build, which needs native .wasm
    // imports that Vite doesn't support. Tests run in Node and keep Loro's Node build.
    alias: testing ? [] : [{ find: /^loro-crdt$/, replacement: 'loro-crdt/browser' }],
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host ?? false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    // Produce source maps for debug builds of the app only.
    sourcemap: Boolean(process.env.TAURI_ENV_DEBUG),
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
  },
});

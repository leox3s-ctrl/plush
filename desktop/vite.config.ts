import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// The desktop app's own pages. They use CSS and components from ../web/src so everything looks like Plush.
// react, fonts and the Vite plugin come from ../node_modules (one folder up).
const teamwerk = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig({
  root: 'ui',
  plugins: [react()],
  clearScreen: false,
  build: { outDir: '../dist', emptyOutDir: true },
  server: { port: 5181, strictPort: true, fs: { allow: [teamwerk] } },
});

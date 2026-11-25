import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// Eigene Seiten der Desktop-App. Sie benutzen CSS und Bausteine aus ../web/src, damit alles aussieht wie Teamwerk.
// react, Schriften und das Vite-Plugin kommen aus ../node_modules (ein Ordner höher).
const teamwerk = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig({
  root: 'ui',
  plugins: [react()],
  clearScreen: false,
  build: { outDir: '../dist', emptyOutDir: true },
  server: { port: 5181, strictPort: true, fs: { allow: [teamwerk] } },
});

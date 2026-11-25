import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const page = (f: string) => fileURLToPath(new URL(f, import.meta.url));

export default defineConfig({
  root: 'web',
  envDir: '..',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Zwei Seiten: die App (index.html) und die öffentliche Startseite (landing.html).
    rollupOptions: { input: { app: page('web/index.html'), landing: page('web/landing.html') } },
  },
  // ws: the live view of an agent's computer is a WebSocket under /api.
  server: { proxy: { '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? 4321}`, ws: true } } },
});

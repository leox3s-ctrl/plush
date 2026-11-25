import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  envDir: '..',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  // ws: the live view of an agent's computer is a WebSocket under /api.
  server: { proxy: { '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? 4321}`, ws: true } } },
});

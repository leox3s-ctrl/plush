import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { fileURLToPath } from 'node:url';

const page = (f: string) => fileURLToPath(new URL(f, import.meta.url));

/** In the Vite dev server the app sits under /app, just like in production. */
const appRoute = (): Plugin => ({
  name: 'teamwerk-app-route',
  configureServer(s) { s.middlewares.use((req, _res, next) => { if (req.url && /^\/app(\/|\?|#|$)/.test(req.url)) req.url = '/app.html' + req.url.replace(/^\/app\/?/, '').replace(/^(?=[^?#])/, '?'); next(); }); },
});

export default defineConfig({
  root: 'web',
  envDir: '..',
  plugins: [react(), appRoute()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Two pages: the public landing page (index.html, under /) and the app (app.html, under /app).
    rollupOptions: { input: { index: page('web/index.html'), app: page('web/app.html') } },
  },
  // ws: the live view of an agent's computer is a WebSocket under /api.
  server: { proxy: { '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? 4321}`, ws: true } } },
});

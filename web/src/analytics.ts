import { inject } from '@vercel/analytics';

/* Vercel Web Analytics (ohne Cookies): nur dort, wo Vercel ausliefert (useplush.com, *.vercel.app).
   Auf dem eigenen Server und im Mac-/iPhone-Client gibt es /_vercel/insights nicht. */
const h = location.hostname;
if (h === 'useplush.com' || h.endsWith('.useplush.com') || h.endsWith('.vercel.app')) inject({ framework: 'vite' });

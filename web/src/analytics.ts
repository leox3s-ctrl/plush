import { inject } from '@vercel/analytics';

/* Vercel Web Analytics (no cookies): only where Vercel serves the site (useplush.com, *.vercel.app).
   On your own server and in the Mac/iPhone client there is no /_vercel/insights. */
const h = location.hostname;
if (h === 'useplush.com' || h.endsWith('.useplush.com') || h.endsWith('.vercel.app')) inject({ framework: 'vite' });

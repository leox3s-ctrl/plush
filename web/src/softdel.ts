import { useSyncExternalStore } from 'react';
import { call } from './api';
import { act, toast } from './bus';
import { tokenNow } from './auth';
import { t, lang } from './i18n';

/* Delete with undo: the entry disappears right away, the request only goes out after a few seconds. */
const pending = new Map<string, { timer: number; url: string }>();
const pendSubs = new Set<() => void>();
let pendVer = 0;
const bump = () => { pendVer++; pendSubs.forEach((f) => f()); };
export const usePending = () => { useSyncExternalStore((f) => { pendSubs.add(f); return () => pendSubs.delete(f); }, () => pendVer); return (id: string) => pending.has(id); };
export function softDelete(id: string, url: string, what: string) {
  const fire = () => act(call('DELETE', url)).finally(() => { pending.delete(id); bump(); });
  pending.set(id, { timer: window.setTimeout(fire, 6000), url });
  bump();
  // Callers pass the name in German quotation marks („…“); in English “…”.
  const label = lang === 'en' ? what.replace(/^„(.*)“$/s, '“$1”') : what;
  toast(t('{what} gelöscht.', { what: label }), () => { const p = pending.get(id); if (p) { clearTimeout(p.timer); pending.delete(id); bump(); } });
}
addEventListener('pagehide', () => { const t = tokenNow(); for (const p of pending.values()) { clearTimeout(p.timer); fetch('/api' + p.url, { method: 'DELETE', keepalive: true, headers: t ? { authorization: `Bearer ${t}` } : undefined }); } });

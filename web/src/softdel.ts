import { useSyncExternalStore } from 'react';
import { call } from './api';
import { act, toast } from './bus';
import { tokenNow } from './auth';

/* Löschen mit Rückgängig: der Eintrag verschwindet sofort, die Anfrage geht erst nach ein paar Sekunden raus. */
const pending = new Map<string, { timer: number; url: string }>();
const pendSubs = new Set<() => void>();
let pendVer = 0;
const bump = () => { pendVer++; pendSubs.forEach((f) => f()); };
export const usePending = () => { useSyncExternalStore((f) => { pendSubs.add(f); return () => pendSubs.delete(f); }, () => pendVer); return (id: string) => pending.has(id); };
export function softDelete(id: string, url: string, what: string) {
  const fire = () => act(call('DELETE', url)).finally(() => { pending.delete(id); bump(); });
  pending.set(id, { timer: window.setTimeout(fire, 6000), url });
  bump();
  toast(`${what} gelöscht.`, () => { const p = pending.get(id); if (p) { clearTimeout(p.timer); pending.delete(id); bump(); } });
}
addEventListener('pagehide', () => { const t = tokenNow(); for (const p of pending.values()) { clearTimeout(p.timer); fetch('/api' + p.url, { method: 'DELETE', keepalive: true, headers: t ? { authorization: `Bearer ${t}` } : undefined }); } });

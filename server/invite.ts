/**
 * Einladungslinks: Pro offener Einladung ein zufälliges Token, abgelegt in secrets.json (nicht in db.json,
 * denn Mitglieder gehen per Live-Ereignis an alle im Team). Der Link /app?einladung=<code> füllt bei der
 * Registrierung die Adresse aus. Selbst gehostet gibt es keine Bestätigungsmail, dort ist das Token der
 * Nachweis, dass die Person die Einladung wirklich bekommen hat.
 * Der Code trägt vorn die Team-Kennung (scoped), damit das Gateway /api/invite/<code> zuordnen kann.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { db, secrets, saveSecrets, type Member } from './store.ts';
import { scoped, TENANT } from './tenant.ts';

const RAW = /^[A-Za-z0-9_-]{20,64}$/;

/** Code für den Einladungslink; legt das Token beim ersten Mal an. */
export function inviteCode(m: Member): string {
  const s = secrets();
  const all = (s.invites ??= {});
  if (!all[m.id]) { all[m.id] = randomBytes(18).toString('base64url'); saveSecrets(s); }
  return scoped(all[m.id]);
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Offene Einladung zu einem Code, sonst undefined (falsch, schon angenommen oder entfernt). */
export function memberForInvite(code: string | null | undefined): Member | undefined {
  const c = String(code ?? '').trim();
  const raw = TENANT && c.startsWith(TENANT + '.') ? c.slice(TENANT.length + 1) : c;
  if (!RAW.test(raw)) return undefined;
  const id = Object.entries(secrets().invites ?? {}).find(([, t]) => same(t, raw))?.[0];
  const m = id ? db.members.find((x) => x.id === id) : undefined;
  return m && !m.joinedAt ? m : undefined;
}

/** Token wegwerfen, wenn die Einladung angenommen oder die Person entfernt wurde. */
export function dropInvite(memberId: string) {
  const s = secrets();
  if (!s.invites?.[memberId]) return;
  delete s.invites[memberId];
  saveSecrets(s);
}

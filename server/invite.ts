/**
 * Invite links: one random token per open invitation, stored in secrets.json (not in db.json,
 * because members go to everyone in the team as a live event). The link /app?einladung=<code> fills in the
 * address at registration. Self-hosted there is no confirmation mail, so there the token is the
 * proof that the person really received the invitation.
 * The code carries the team ID at the front (scoped), so the gateway can route /api/invite/<code>.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { db, secrets, saveSecrets, type Member } from './store.ts';
import { scoped, TENANT } from './tenant.ts';

const RAW = /^[A-Za-z0-9_-]{20,64}$/;

/** Code for the invite link; creates the token the first time. */
export function inviteCode(m: Member): string {
  const s = secrets();
  const all = (s.invites ??= {});
  if (!all[m.id]) { all[m.id] = randomBytes(18).toString('base64url'); saveSecrets(s); }
  return scoped(all[m.id]);
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Open invitation for a code, otherwise undefined (wrong, already accepted or removed). */
export function memberForInvite(code: string | null | undefined): Member | undefined {
  const c = String(code ?? '').trim();
  const raw = TENANT && c.startsWith(TENANT + '.') ? c.slice(TENANT.length + 1) : c;
  if (!RAW.test(raw)) return undefined;
  const id = Object.entries(secrets().invites ?? {}).find(([, t]) => same(t, raw))?.[0];
  const m = id ? db.members.find((x) => x.id === id) : undefined;
  return m && !m.joinedAt ? m : undefined;
}

/** Throw the token away when the invitation was accepted or the person was removed. */
export function dropInvite(memberId: string) {
  const s = secrets();
  if (!s.invites?.[memberId]) return;
  delete s.invites[memberId];
  saveSecrets(s);
}

import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { MiddlewareHandler } from 'hono';
import { db, upsert, uid, actorStore, authMode, type Member } from './store.ts';
import { dropInvite } from './invite.ts';
import { t } from './i18n/index.ts';
import { SELFHOST, verifyLocalToken, deleteAccount } from './selfhost.ts';

/**
 * Login via Supabase Auth. The UI signs in with Supabase and sends the
 * access token along; it is verified here (JWKS, for legacy projects optionally an HS256 secret).
 * Without SUPABASE_URL sign-in is off, and then the server may only bind to localhost.
 */
const BASE = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
const SECRET = process.env.SUPABASE_JWT_SECRET?.trim();
/** Optional: service role key, so "Konto löschen" also removes the login at Supabase (QR sign-in: pair.ts). Never sent to the UI. */
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const ALLOWED = (process.env.TEAMWERK_ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
/** Self-hosted: own accounts in the data folder (selfhost.ts) instead of Supabase. */
export const localAuth = SELFHOST && !BASE;
export const authOn = !!BASE || localAuth;
// Without sign-in there is only you (admin); with sign-in, no member = no admin rights (store.ts isAdmin).
authMode.on = authOn;
/** Admins fixed in the environment. They always get in, even if the member list is empty. */
export const fixedEmails = ALLOWED;
export const isFixed = (email: string) => ALLOWED.includes(email.toLowerCase());
export const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
export const nameFrom = (email: string) => { const n = email.split('@')[0].split(/[._-]+/)[0] ?? ''; return n ? n[0].toUpperCase() + n.slice(1) : email; };

/** Member for a sign-in. Fixed admins are created the first time. Records the first and last sign-in. */
function memberFor(email: string, meta: Record<string, unknown>): Member | undefined {
  let m = db.members.find((x) => x.email === email);
  const fixed = isFixed(email);
  if (!m && !fixed) return undefined;
  const now = Date.now();
  const metaName = String(meta.name ?? meta.full_name ?? '').trim().slice(0, 40);
  if (!m) { m = { id: uid('m_'), email, name: metaName || nameFrom(email), role: 'admin', invitedAt: now, joinedAt: now, lastSeenAt: now }; upsert('members', m); return m; }
  let dirty = false;
  if (fixed && m.role !== 'admin') { m.role = 'admin'; dirty = true; }
  if (!m.joinedAt) { m.joinedAt = now; dirty = true; dropInvite(m.id); }
  if (!m.lastSeenAt || now - m.lastSeenAt > 5 * 60_000) { m.lastSeenAt = now; dirty = true; }
  if (dirty) upsert('members', m);
  return m;
}

const jwks = BASE ? createRemoteJWKSet(new URL(`${BASE}/auth/v1/.well-known/jwks.json`)) : null;
const keyFor: JWTVerifyGetKey = async (header, token) => {
  if (header.alg === 'HS256') {
    if (!SECRET) throw new Error('HS256-Token, aber SUPABASE_JWT_SECRET fehlt.');
    return new TextEncoder().encode(SECRET);
  }
  return jwks!(header, token);
};

/** Requests from outside that bring their own secret (webhook token, OAuth state). */
const PUBLIC = [/^\/api\/auth\/(state|login|signup|reset)$/, /^\/api\/hooks\/[^/]+$/, /^\/api\/pair\/[^/]+$/, /^\/api\/invite\/[^/]+(\/card\.png)?$/, /^\/api\/calls\/[^/]+\/[a-z]+$/, /^\/api\/mail\/inbound$/, /^\/api\/oauth\/callback$/, /^\/api\/oauth\/client-metadata$/, /^\/api\/mcp(\/token|\/register)?$/];

/** Only these can't set a header: the live stream (EventSource) and the backup download link. The live view's
    WebSocket checks ?access_token= itself (vnc.ts). Everywhere else a token in the address would end up in logs and history. */
const QUERY_TOKEN = /^\/api\/(events|export)$/;

export const requireAuth: MiddlewareHandler = async (c, next) => {
  if (!authOn || PUBLIC.some((r) => r.test(c.req.path))) return next();
  const h = c.req.header('authorization');
  const token = h?.startsWith('Bearer ') ? h.slice(7) : c.req.method === 'GET' && QUERY_TOKEN.test(c.req.path) ? c.req.query('access_token') : undefined;
  if (!token) return c.json({ error: t('Bitte melde dich an.') }, 401);
  let email = '';
  let meta: Record<string, unknown> = {};
  if (localAuth) email = (await verifyLocalToken(token)) ?? '';
  if (localAuth && !email) return c.json({ error: t('Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.') }, 401);
  if (!localAuth) try {
    const { payload } = await jwtVerify(token, keyFor, { issuer: `${BASE}/auth/v1`, audience: 'authenticated' });
    if (payload.role !== 'authenticated') throw new Error('role');
    email = String(payload.email ?? '').toLowerCase();
    if (payload.user_metadata && typeof payload.user_metadata === 'object') meta = payload.user_metadata as Record<string, unknown>;
  } catch {
    return c.json({ error: t('Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.') }, 401);
  }
  const m = email ? memberFor(email, meta) : undefined;
  if (!m) return c.json({ error: t('Für {who} ist Plush nicht freigeschaltet. Bitte jemanden mit Admin-Rechten in deinem Team, dich unter „Mitglieder“ einzuladen.', { who: email || t('dieses Konto') }), code: 'not_allowed' }, 403);
  return actorStore.run(m, () => next());
};

/** For connections outside Hono (WebSocket of the live view): the member behind an access token. */
export async function memberForToken(token: string | null | undefined): Promise<Member | undefined> {
  if (!authOn || !token) return undefined;
  if (localAuth) { const email = await verifyLocalToken(token); return email ? memberFor(email, {}) : undefined; }
  try {
    const { payload } = await jwtVerify(token, keyFor, { issuer: `${BASE}/auth/v1`, audience: 'authenticated' });
    if (payload.role !== 'authenticated') return undefined;
    const email = String(payload.email ?? '').toLowerCase();
    const meta = payload.user_metadata && typeof payload.user_metadata === 'object' ? payload.user_metadata as Record<string, unknown> : {};
    return email ? memberFor(email, meta) : undefined;
  } catch { return undefined; }
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);
/** Never open to the network without sign-in. */
export function assertSafeBind(hostname: string) {
  if (authOn) {
    if (localAuth) return;
    if (!ALLOWED.length && !db.members.some((m) => m.role === 'admin')) console.warn('Anmeldung ist an, aber TEAMWERK_ALLOWED_EMAILS ist leer und es gibt keine Admins: niemand kommt rein.');
    return;
  }
  if (!LOOPBACK.has(hostname)) {
    console.error(`HOST=${hostname} ohne Anmeldung ist gesperrt. Setze TEAMWERK_SELFHOST=1 (eigene Konten) oder SUPABASE_URL und TEAMWERK_ALLOWED_EMAILS (siehe .env.example).`);
    process.exit(1);
  }
}

/** Deletes the login at Supabase for the request's (already verified) token. false: no service role key or Supabase refuses. */
export async function deleteAuthUser(authorization: string | undefined, email?: string): Promise<boolean> {
  if (localAuth) return !!email && deleteAccount(email);
  if (!BASE || !SERVICE_KEY || !authorization?.startsWith('Bearer ')) return false;
  const sub = decodeJwt(authorization.slice(7)).sub;
  if (!sub) return false;
  try {
    const r = await fetch(`${BASE}/auth/v1/admin/users/${encodeURIComponent(sub)}`, { method: 'DELETE', headers: { apikey: SERVICE_KEY, authorization: `Bearer ${SERVICE_KEY}` } });
    if (!r.ok) console.warn(`Supabase-Login nicht gelöscht (${r.status}).`);
    return r.ok;
  } catch (e) { console.warn('Supabase-Login nicht gelöscht:', (e as Error).message); return false; }
}

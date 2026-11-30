import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { MiddlewareHandler } from 'hono';
import { db, upsert, uid, actorStore, type Member } from './store.ts';
import { dropInvite } from './invite.ts';
import { t } from './i18n/index.ts';
import { SELFHOST, verifyLocalToken, deleteAccount } from './selfhost.ts';

/**
 * Login über Supabase Auth. Die Oberfläche meldet sich bei Supabase an und schickt das
 * Access-Token mit; hier wird es geprüft (JWKS, bei Altprojekten optional HS256-Secret).
 * Ohne SUPABASE_URL ist die Anmeldung aus, dann darf der Server nur an localhost binden.
 */
const BASE = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
const SECRET = process.env.SUPABASE_JWT_SECRET?.trim();
/** Optional: Service-Role-Key, damit „Konto löschen“ auch das Login bei Supabase entfernt (QR-Anmeldung: pair.ts). Nie an die Oberfläche. */
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const ALLOWED = (process.env.TEAMWERK_ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
/** Selbst gehostet: eigene Konten im Datenordner (selfhost.ts) statt Supabase. */
export const localAuth = SELFHOST && !BASE;
export const authOn = !!BASE || localAuth;
/** Fest eingetragene Admins aus der Umgebung. Sie kommen immer rein, auch wenn die Mitgliederliste leer ist. */
export const fixedEmails = ALLOWED;
export const isFixed = (email: string) => ALLOWED.includes(email.toLowerCase());
export const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
export const nameFrom = (email: string) => { const n = email.split('@')[0].split(/[._-]+/)[0] ?? ''; return n ? n[0].toUpperCase() + n.slice(1) : email; };

/** Mitglied zur Anmeldung. Feste Admins werden beim ersten Mal angelegt. Merkt sich erste und letzte Anmeldung. */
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

/** Aufrufe von außen, die ihr eigenes Geheimnis mitbringen (Webhook-Token, OAuth-state). */
const PUBLIC = [/^\/api\/auth\/(state|login|signup|reset)$/, /^\/api\/hooks\/[^/]+$/, /^\/api\/pair\/[^/]+$/, /^\/api\/invite\/[^/]+(\/card\.png)?$/, /^\/api\/calls\/[^/]+\/[a-z]+$/, /^\/api\/mail\/inbound$/, /^\/api\/oauth\/callback$/, /^\/api\/oauth\/client-metadata$/, /^\/api\/mcp(\/token|\/register)?$/];

export const requireAuth: MiddlewareHandler = async (c, next) => {
  if (!authOn || PUBLIC.some((r) => r.test(c.req.path))) return next();
  const h = c.req.header('authorization');
  // EventSource und Download-Links können keinen Header setzen, deshalb bei GET auch ?access_token=.
  const token = h?.startsWith('Bearer ') ? h.slice(7) : c.req.method === 'GET' ? c.req.query('access_token') : undefined;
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

/** Für Verbindungen außerhalb von Hono (WebSocket der Live-Ansicht): das Mitglied hinter einem Access-Token. */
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
/** Ohne Anmeldung nie offen ins Netz. */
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

/** Löscht das Login bei Supabase zum (schon geprüften) Token der Anfrage. false: kein Service-Role-Key oder Supabase lehnt ab. */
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

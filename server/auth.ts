import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { MiddlewareHandler } from 'hono';

/**
 * Login über Supabase Auth. Die Oberfläche meldet sich bei Supabase an und schickt das
 * Access-Token mit; hier wird es geprüft (JWKS, bei Altprojekten optional HS256-Secret).
 * Ohne SUPABASE_URL ist die Anmeldung aus, dann darf der Server nur an localhost binden.
 */
const BASE = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
const SECRET = process.env.SUPABASE_JWT_SECRET?.trim();
const ALLOWED = (process.env.TEAMWERK_ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
export const authOn = !!BASE;

const jwks = BASE ? createRemoteJWKSet(new URL(`${BASE}/auth/v1/.well-known/jwks.json`)) : null;
const keyFor: JWTVerifyGetKey = async (header, token) => {
  if (header.alg === 'HS256') {
    if (!SECRET) throw new Error('HS256-Token, aber SUPABASE_JWT_SECRET fehlt.');
    return new TextEncoder().encode(SECRET);
  }
  return jwks!(header, token);
};

/** Aufrufe von außen, die ihr eigenes Geheimnis mitbringen (Webhook-Token, OAuth-state). */
const PUBLIC = [/^\/api\/hooks\/[^/]+$/, /^\/api\/oauth\/callback$/];

export const requireAuth: MiddlewareHandler = async (c, next) => {
  if (!authOn || PUBLIC.some((r) => r.test(c.req.path))) return next();
  const h = c.req.header('authorization');
  // EventSource und Download-Links können keinen Header setzen, deshalb bei GET auch ?access_token=.
  const token = h?.startsWith('Bearer ') ? h.slice(7) : c.req.method === 'GET' ? c.req.query('access_token') : undefined;
  if (!token) return c.json({ error: 'Bitte melde dich an.' }, 401);
  let email = '';
  try {
    const { payload } = await jwtVerify(token, keyFor, { issuer: `${BASE}/auth/v1`, audience: 'authenticated' });
    if (payload.role !== 'authenticated') throw new Error('role');
    email = String(payload.email ?? '').toLowerCase();
  } catch {
    return c.json({ error: 'Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.' }, 401);
  }
  if (!email || !ALLOWED.includes(email))
    return c.json({ error: `Für ${email || 'dieses Konto'} ist Teamwerk nicht freigeschaltet.`, code: 'not_allowed' }, 403);
  return next();
};

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);
/** Ohne Anmeldung nie offen ins Netz. */
export function assertSafeBind(hostname: string) {
  if (authOn) {
    if (!ALLOWED.length) console.warn('Anmeldung ist an, aber TEAMWERK_ALLOWED_EMAILS ist leer: niemand kommt rein.');
    return;
  }
  if (!LOOPBACK.has(hostname)) {
    console.error(`HOST=${hostname} ohne Anmeldung ist gesperrt. Setze SUPABASE_URL und TEAMWERK_ALLOWED_EMAILS (siehe .env.example).`);
    process.exit(1);
  }
}

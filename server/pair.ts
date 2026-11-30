/**
 * Connect a phone by QR code.
 *
 * On the PC (signed in) the UI fetches a one-time code: POST /api/pair. The QR code contains
 * teamwerk://connect?server=<address>&code=<code>. The iPhone app stores the address and opens
 * <address>/app?pair=<code>; the page redeems the code: POST /api/pair/<code> (without sign-in, the code is the secret).
 *
 * With sign-in (Supabase) and a service role key the phone gets its own login for the same account:
 * the server has Supabase issue a magic link token (without mail), and the page exchanges it for
 * a session. Without a service role key the code only transfers the address, and you sign in on the phone yourself.
 *
 * The code is 32 random bytes, valid for 5 minutes, redeemable only once and tied to the member who fetched it.
 * Only the newest code per member is valid. The team ID is at the front (tenant.ts) so the gateway can route it.
 */
import { randomBytes } from 'node:crypto';
import { scoped, TENANT } from './tenant.ts';
import { db, save } from './store.ts';
import { t } from './i18n/index.ts';
import { localAuth } from './auth.ts';
import { issueToken, accountExists } from './selfhost.ts';

const BASE = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const TTL = 5 * 60_000;

type Pair = { email: string; memberId: string; expires: number };
const codes = new Map<string, Pair>();

/** Can the code carry the sign-in too? */
export const pairLogin = !!(BASE && SERVICE_KEY) || localAuth;

const sweep = () => { const now = Date.now(); for (const [k, v] of codes) if (v.expires < now) codes.delete(k); };

/** New code for a member; older codes of the same member expire immediately. */
export function issuePair(memberId: string, email: string) {
  sweep();
  for (const [k, v] of codes) if (v.memberId === memberId) codes.delete(k);
  const secret = randomBytes(32).toString('base64url');
  const expires = Date.now() + TTL;
  codes.set(secret, { email, memberId, expires });
  return { code: scoped(secret), expiresAt: expires, login: pairLogin };
}

/** Device name from the User-Agent of the redeeming page. */
const deviceName = (ua = '') => (/iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? t('Android-Handy') : /Macintosh/.test(ua) ? 'Mac' : t('Gerät'));

/** A member's connected devices, newest first (for the "Handy verbinden" page). */
export const devicesOf = (memberId: string) => (db.devices ?? []).filter((d) => d.memberId === memberId).sort((a, b) => b.at - a.at).slice(0, 10).map(({ name, at }) => ({ name, at }));

/** Redeems a code. Result: error text, or with sign-in the token for supabase.auth.verifyOtp. */
export async function redeemPair(code: string, ua?: string): Promise<{ error: string } | { tokenHash?: string; email?: string; session?: Awaited<ReturnType<typeof issueToken>> }> {
  sweep();
  const secret = TENANT && code.startsWith(TENANT + '.') ? code.slice(TENANT.length + 1) : code;
  const p = codes.get(secret);
  if (!p) return { error: t('Der QR-Code ist abgelaufen oder wurde schon benutzt. Lass dir am PC einen neuen zeigen.') };
  codes.delete(secret);
  // Remember it so the PC shows "connected" right away; one device per name and member, the newest counts.
  const name = deviceName(ua);
  db.devices = [...(db.devices ?? []).filter((d) => !(d.memberId === p.memberId && d.name === name)), { memberId: p.memberId, name, at: Date.now() }].slice(-50);
  save();
  if (!pairLogin || !p.email) return {};
  // Own accounts (self-hosted): a session for the phone right away.
  if (localAuth) return accountExists(p.email) ? { session: await issueToken(p.email), email: p.email } : {};
  try {
    const r = await fetch(`${BASE}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: { apikey: SERVICE_KEY!, authorization: `Bearer ${SERVICE_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'magiclink', email: p.email }),
    });
    const j = (await r.json().catch(() => ({}))) as { hashed_token?: string; properties?: { hashed_token?: string } };
    const tokenHash = j.hashed_token ?? j.properties?.hashed_token;
    if (!r.ok || !tokenHash) { console.warn(`QR-Anmeldung: Supabase hat keinen Token ausgestellt (${r.status}).`); return { error: t('Die Anmeldung fürs Handy hat nicht geklappt. Melde dich auf dem Handy mit deinem Passwort an.') }; }
    return { tokenHash, email: p.email };
  } catch (e) {
    console.warn('QR-Anmeldung:', (e as Error).message);
    return { error: t('Die Anmeldung ist gerade nicht erreichbar. Melde dich auf dem Handy mit deinem Passwort an.') };
  }
}

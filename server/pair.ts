/**
 * Handy per QR-Code verbinden.
 *
 * Am PC (angemeldet) holt die Oberfläche einen Einmal-Code: POST /api/pair. Der QR-Code enthält
 * teamwerk://connect?server=<Adresse>&code=<Code>. Die iPhone-App speichert die Adresse und öffnet
 * <Adresse>/app?pair=<Code>; die Seite löst den Code ein: POST /api/pair/<Code> (ohne Anmeldung, der Code ist das Geheimnis).
 *
 * Mit Anmeldung (Supabase) und Service-Role-Key bekommt das Handy dafür ein eigenes Login für dasselbe Konto:
 * Der Server lässt sich von Supabase einen Magic-Link-Token ausstellen (ohne Mail), die Seite tauscht ihn gegen
 * eine Sitzung. Ohne Service-Role-Key überträgt der Code nur die Adresse, dann meldet man sich auf dem Handy selbst an.
 *
 * Der Code ist 32 Byte zufällig, 5 Minuten gültig, nur einmal einlösbar und hängt am Mitglied, das ihn geholt hat.
 * Pro Mitglied gilt nur der neueste Code. Die Team-Kennung steht vorn (tenant.ts), damit das Gateway ihn zuordnet.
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

/** Kann der Code auch die Anmeldung mitgeben? */
export const pairLogin = !!(BASE && SERVICE_KEY) || localAuth;

const sweep = () => { const now = Date.now(); for (const [k, v] of codes) if (v.expires < now) codes.delete(k); };

/** Neuer Code für ein Mitglied; ältere Codes desselben Mitglieds verfallen sofort. */
export function issuePair(memberId: string, email: string) {
  sweep();
  for (const [k, v] of codes) if (v.memberId === memberId) codes.delete(k);
  const secret = randomBytes(32).toString('base64url');
  const expires = Date.now() + TTL;
  codes.set(secret, { email, memberId, expires });
  return { code: scoped(secret), expiresAt: expires, login: pairLogin };
}

/** Gerätename aus dem User-Agent der einlösenden Seite. */
const deviceName = (ua = '') => (/iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? t('Android-Handy') : /Macintosh/.test(ua) ? 'Mac' : t('Gerät'));

/** Verbundene Geräte eines Mitglieds, neueste zuerst (für die Seite „Handy verbinden“). */
export const devicesOf = (memberId: string) => (db.devices ?? []).filter((d) => d.memberId === memberId).sort((a, b) => b.at - a.at).slice(0, 10).map(({ name, at }) => ({ name, at }));

/** Löst einen Code ein. Ergebnis: Fehlertext, oder bei Anmeldung der Token für supabase.auth.verifyOtp. */
export async function redeemPair(code: string, ua?: string): Promise<{ error: string } | { tokenHash?: string; email?: string; session?: Awaited<ReturnType<typeof issueToken>> }> {
  sweep();
  const secret = TENANT && code.startsWith(TENANT + '.') ? code.slice(TENANT.length + 1) : code;
  const p = codes.get(secret);
  if (!p) return { error: t('Der QR-Code ist abgelaufen oder wurde schon benutzt. Lass dir am PC einen neuen zeigen.') };
  codes.delete(secret);
  // Merken, damit der PC sofort „verbunden“ zeigt; ein Gerät pro Name und Mitglied, das neueste zählt.
  const name = deviceName(ua);
  db.devices = [...(db.devices ?? []).filter((d) => !(d.memberId === p.memberId && d.name === name)), { memberId: p.memberId, name, at: Date.now() }].slice(-50);
  save();
  if (!pairLogin || !p.email) return {};
  // Eigene Konten (selbst gehostet): gleich eine Sitzung fürs Handy.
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

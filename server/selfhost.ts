/**
 * Selbst gehostetes Plush (TEAMWERK_SELFHOST=1, so startet das Docker-Image).
 *
 * - Anmeldung ohne Supabase: Konten liegen im Datenordner (accounts.json, Passwort per scrypt), die Sitzung ist ein
 *   eigenes JWT (HS256, Schlüssel in auth-secret). Das erste Konto wird Admin, danach kommt nur rein, wen ein Admin
 *   unter „Mitglieder“ eingeladen hat. Es gibt keinen Mailversand: Passwort vergessen löst der Betreiber mit
 *   `npm run passwort -- <email>` (bzw. `docker compose exec plush npm run passwort -- <email>`).
 * - Lizenz: einmal 10 € auf useplush.com, dafür ein Schlüssel „PLUSH1.<daten>.<signatur>“ (Ed25519). Geprüft wird hier
 *   offline mit dem öffentlichen Schlüssel, es geht nichts nach Hause. Ohne gültigen Schlüssel antwortet die API mit 402.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createPublicKey, randomBytes, scryptSync, timingSafeEqual, verify } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
/** Wie DATA in store.ts, hier ohne dessen Laden (das Passwort-Skript läuft neben dem Server). */
const DATA = path.resolve(process.env.TEAMWERK_DATA ?? 'data');

export const SELFHOST = process.env.TEAMWERK_SELFHOST === '1';

// ---------- Lizenz ----------

/** Öffentlicher Schlüssel zu PLUSH_LICENSE_PRIVATE_KEY (liegt nur bei Vercel, ausgestellt von api/license/key.ts). */
const LICENSE_PUB = createPublicKey({ key: Buffer.from('MCowBQYDK2VwAyEAkLA/qI+QtSAqS+GT95Y4p6qyfIK94a+FApGoauC0KQI=', 'base64'), format: 'der', type: 'spki' });
const KEY_FILE = path.join(DATA, 'license.key');

export type LicenseKeyInfo = { email?: string; id: string; issuedAt: number };

/** Prüft einen Lizenzschlüssel. undefined: ungültig. */
export function checkLicenseKey(raw: string): LicenseKeyInfo | undefined {
  const m = /^PLUSH1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(raw.replace(/\s+/g, ''));
  if (!m) return undefined;
  try {
    if (!verify(null, Buffer.from(`PLUSH1.${m[1]}`), LICENSE_PUB, Buffer.from(m[2], 'base64url'))) return undefined;
    const p = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')) as { id?: string; email?: string; iat?: number };
    if (typeof p.id !== 'string' || !p.id) return undefined;
    return { id: p.id, email: typeof p.email === 'string' ? p.email : undefined, issuedAt: typeof p.iat === 'number' ? p.iat * 1000 : 0 };
  } catch { return undefined; }
}

let cached: { key: string; info: LicenseKeyInfo } | null | undefined;
/** Eingetragener Schlüssel (Datei im Datenordner, sonst PLUSH_LICENSE_KEY), nur wenn gültig. */
export function currentLicense(): { key: string; info: LicenseKeyInfo } | null {
  if (cached !== undefined) return cached;
  const raw = (fs.existsSync(KEY_FILE) ? fs.readFileSync(KEY_FILE, 'utf8') : process.env.PLUSH_LICENSE_KEY ?? '').trim();
  const info = raw ? checkLicenseKey(raw) : undefined;
  cached = info ? { key: raw.replace(/\s+/g, ''), info } : null;
  return cached;
}

/** Schlüssel eintragen. false: ungültig. */
export function setLicenseKey(raw: string): LicenseKeyInfo | undefined {
  const info = checkLicenseKey(raw);
  if (!info) return undefined;
  fs.writeFileSync(KEY_FILE, raw.replace(/\s+/g, '') + '\n', { mode: 0o600 });
  cached = undefined;
  return info;
}

// ---------- Update-Jahr ----------
/*
 * Im Kauf steckt ein Jahr Updates. Danach läuft Plush unbefristet weiter, aber nur in Versionen, die innerhalb dieses
 * Jahres erschienen sind (wie bei JetBrains). Das Erscheinungsdatum trägt das Image als PLUSH_BUILT (Commit-Zeit in
 * Sekunden, gesetzt von .github/workflows/images.yml), das Kaufdatum steht im Schlüssel (iat). Ohne Erscheinungsdatum
 * (lokal, ältere Images) gibt es keine Grenze. Wer neu kauft, bekommt einen neuen Schlüssel und damit ein neues Jahr.
 */
export const UPDATE_DAYS = 365;
const BUILT = (Number(process.env.PLUSH_BUILT) || 0) * 1000;
const COVER_FILE = path.join(DATA, 'update-cover.json');

/** Bis wann erscheinende Versionen mit diesem Schlüssel laufen. undefined: ohne Grenze (Schlüssel ohne Kaufdatum). */
export const updatesUntil = (info: LicenseKeyInfo) => (info.issuedAt ? info.issuedAt + UPDATE_DAYS * 86400_000 : undefined);
/** Deckt der Schlüssel eine Version, die zu diesem Zeitpunkt erschienen ist? */
export const covers = (info: LicenseKeyInfo, builtAt = BUILT) => { const u = updatesUntil(info); return !builtAt || u === undefined || builtAt <= u; };

/**
 * Für `plush update` (install.sh) und den Rückweg: Bis wann der Schlüssel Updates deckt und welche Version zuletzt
 * gedeckt lief. Liegt im Datenordner, den das Skript auf dem Server lesen kann.
 */
function writeCover(info: LicenseKeyInfo) {
  const until = updatesUntil(info);
  let prev: { version?: string } = {};
  try { prev = JSON.parse(fs.readFileSync(COVER_FILE, 'utf8')); } catch { /* neu */ }
  const version = (process.env.PLUSH_VERSION ?? '').trim();
  const ok = covers(info);
  const next = { until: until ? Math.floor(until / 1000) : 0, version: ok && version && version !== 'dev' ? version : prev.version };
  try { fs.writeFileSync(COVER_FILE, JSON.stringify(next) + '\n'); } catch { /* Datenordner schreibgeschützt: egal */ }
}
/** Zuletzt gedeckt gelaufene Version (für den Rückweg auf der Sperrseite). */
export const lastCoveredVersion = (): string | undefined => { try { return (JSON.parse(fs.readFileSync(COVER_FILE, 'utf8')) as { version?: string }).version; } catch { return undefined; } };
export const builtAt = () => BUILT || undefined;

let wrote = '';
/** Gültiger Schlüssel, aber diese Version ist nach dem Update-Jahr erschienen? */
export function outdated(): boolean {
  const l = currentLicense();
  if (!l) return false;
  if (wrote !== l.key) { wrote = l.key; writeCover(l.info); }
  return !covers(l.info);
}

/** Braucht diese Installation noch einen (neueren) Schlüssel? */
export const needsLicense = () => SELFHOST && (!currentLicense() || outdated());

// ---------- Konten ----------

type Account = { email: string; salt: string; hash: string; ver: number; createdAt: number };
const ACC_FILE = path.join(DATA, 'accounts.json');
const SECRET_FILE = path.join(DATA, 'auth-secret');
const ISSUER = 'plush-local';
const TTL_DAYS = 30;
export const MIN_PASSWORD = 8;

const readAccounts = (): Account[] => { try { return (JSON.parse(fs.readFileSync(ACC_FILE, 'utf8')) as { accounts?: Account[] }).accounts ?? []; } catch { return []; } };
const writeAccounts = (a: Account[]) => { const tmp = ACC_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ accounts: a }, null, 2), { mode: 0o600 }); fs.renameSync(tmp, ACC_FILE); };

let secret: Uint8Array | undefined;
function jwtSecret() {
  if (secret) return secret;
  if (!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, randomBytes(32).toString('base64'), { mode: 0o600 });
  secret = Buffer.from(fs.readFileSync(SECRET_FILE, 'utf8').trim(), 'base64');
  return secret;
}

const hashOf = (pw: string, salt: string) => scryptSync(pw, Buffer.from(salt, 'base64'), 64).toString('base64');
const norm = (e: string) => e.trim().toLowerCase();

export const hasAccounts = () => readAccounts().length > 0;
export const accountExists = (email: string) => readAccounts().some((a) => a.email === norm(email));

export async function issueToken(email: string) {
  const a = readAccounts().find((x) => x.email === norm(email));
  if (!a) throw new Error('Konto fehlt');
  const exp = Math.floor(Date.now() / 1000) + TTL_DAYS * 86400;
  const access_token = await new SignJWT({ email: a.email, ver: a.ver }).setProtectedHeader({ alg: 'HS256' }).setIssuer(ISSUER).setSubject(a.email).setIssuedAt().setExpirationTime(exp).sign(jwtSecret());
  return { access_token, expires_at: exp, user: { id: a.email, email: a.email } };
}

/** E-Mail hinter einem gültigen Token (Version passt, Konto gibt es noch). */
export async function verifyLocalToken(token: string): Promise<string | undefined> {
  try {
    const { payload } = await jwtVerify(token, jwtSecret(), { issuer: ISSUER, algorithms: ['HS256'] });
    const a = readAccounts().find((x) => x.email === payload.sub);
    return a && a.ver === payload.ver ? a.email : undefined;
  } catch { return undefined; }
}

export function createAccount(email: string, password: string) {
  const all = readAccounts();
  const e = norm(email);
  if (all.some((a) => a.email === e)) throw new Error('exists');
  const salt = randomBytes(16).toString('base64');
  all.push({ email: e, salt, hash: hashOf(password, salt), ver: 1, createdAt: Date.now() });
  writeAccounts(all);
}

export function checkPassword(email: string, password: string) {
  const a = readAccounts().find((x) => x.email === norm(email));
  // Auch ohne Konto rechnen, damit die Antwortzeit nicht verrät, ob es die Adresse gibt.
  const h = Buffer.from(hashOf(password, a?.salt ?? 'AAAAAAAAAAAAAAAAAAAAAA=='), 'base64');
  return !!a && timingSafeEqual(h, Buffer.from(a.hash, 'base64'));
}

/** Neues Passwort; alle anderen Sitzungen dieses Kontos werden ungültig. */
export function setPassword(email: string, password: string) {
  const all = readAccounts();
  const a = all.find((x) => x.email === norm(email));
  if (!a) return false;
  a.salt = randomBytes(16).toString('base64');
  a.hash = hashOf(password, a.salt);
  a.ver += 1;
  writeAccounts(all);
  return true;
}

export function deleteAccount(email: string) {
  const all = readAccounts();
  const rest = all.filter((x) => x.email !== norm(email));
  if (rest.length === all.length) return false;
  writeAccounts(rest);
  return true;
}

// Einfache Bremse gegen Passwort-Raten: 10 Fehlversuche je Adresse oder IP in 15 Minuten.
const tries = new Map<string, number[]>();
export function tooMany(keys: string[]) {
  const now = Date.now();
  return keys.some((k) => (tries.get(k) ?? []).filter((t) => now - t < 15 * 60_000).length >= 10);
}
export function noteFail(keys: string[]) {
  const now = Date.now();
  for (const k of keys) tries.set(k, [...(tries.get(k) ?? []).filter((t) => now - t < 15 * 60_000), now]);
}

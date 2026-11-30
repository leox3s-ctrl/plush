/**
 * Self-hosted Plush (TEAMWERK_SELFHOST=1, which is how the Docker image starts).
 *
 * - Sign-in without Supabase: accounts live in the data folder (accounts.json, password via scrypt), the session is
 *   our own JWT (HS256, key in auth-secret). The first account becomes admin (only with the setup code, see below), after that only people an admin
 *   invited under "Mitglieder" get in. There is no mail sending: the operator handles forgotten passwords with
 *   `npm run passwort -- <email>` (or `docker compose exec plush npm run passwort -- <email>`).
 * - Plush is open source (AGPL-3.0). Self-hosted, everything runs without a key and gets every update.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
/** Like DATA in store.ts, here without loading that module (the password script runs next to the server). */
const DATA = path.resolve(process.env.TEAMWERK_DATA ?? 'data');

export const SELFHOST = process.env.TEAMWERK_SELFHOST === '1';

// ---------- Accounts ----------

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

/** E-mail behind a valid token (version matches, account still exists). */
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
  // Compute even without an account, so the response time doesn't reveal whether the address exists.
  const h = Buffer.from(hashOf(password, a?.salt ?? 'AAAAAAAAAAAAAAAAAAAAAA=='), 'base64');
  return !!a && timingSafeEqual(h, Buffer.from(a.hash, 'base64'));
}

/** New password; all other sessions of this account become invalid. */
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

// ---------- Setup code for the first account ----------
/* Right after install.sh the instance is public (<ip>.sslip.io shows up in certificate logs). So the first account
   (becomes admin) needs a one-time code: install.sh writes it to DATA/setup-code (or TEAMWERK_SETUP_CODE is set),
   prints it and the ready link /app?setup=<code>. Older installations without a code get one on the first start
   without accounts, written to the container log (docker logs), so nobody is locked out. */
const SETUP_FILE = path.join(DATA, 'setup-code');
const SETUP_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** 24 easily readable characters in groups of four (no 0/O, 1/I/L). */
export function newSetupCode() {
  let out = '';
  while (out.length < 24) for (const b of randomBytes(32)) if (b < 248 && out.length < 24) out += SETUP_ABC[b % SETUP_ABC.length];
  return out.match(/.{4}/g)!.join('-');
}
/** Comparison ignores case, spaces and dashes (typed by hand). */
const normCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
let setupCache: string | undefined;
/** The current setup code; created (and logged) if accounts are missing and there is none yet. */
export function setupCode(): string {
  if (setupCache) return setupCache;
  const env = process.env.TEAMWERK_SETUP_CODE?.trim();
  let code = env && normCode(env).length >= 16 ? env : '';
  if (!code) try { code = fs.readFileSync(SETUP_FILE, 'utf8').trim(); } catch { /* not there yet */ }
  if (!code || normCode(code).length < 16) {
    code = newSetupCode();
    fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
    fs.writeFileSync(SETUP_FILE, code + '\n', { mode: 0o600 });
  }
  return (setupCache = code);
}
export function checkSetupCode(given: unknown) {
  const a = Buffer.from(normCode(String(given ?? '')));
  const b = Buffer.from(normCode(setupCode()));
  return a.length === b.length && timingSafeEqual(a, b);
}
/** After the first account the code is used up. */
export function dropSetupCode() {
  setupCache = undefined;
  try { fs.unlinkSync(SETUP_FILE); } catch { /* already gone */ }
}
/** On start, while there is no account: code and link into the log, for whoever has access to the server. */
export function announceSetup(origin?: string) {
  if (hasAccounts()) { if (fs.existsSync(SETUP_FILE)) dropSetupCode(); return; }
  const code = setupCode();
  const link = origin ? `${origin.replace(/\/+$/, '')}/app?setup=${code}` : `/app?setup=${code}`;
  console.log(`\n  Einrichtungs-Code für das erste Konto (wird Admin): ${code}\n  Link: ${link}\n`);
}

// ---------- Brake against password guessing ----------
/* Per (IP, address) 10 failed attempts in 15 minutes, per IP 50. Not per address alone: otherwise anyone could lock
   the admin out by typing wrong passwords. The map is capped so it can't grow without limit. */
const WINDOW = 15 * 60_000;
const MAX_KEYS = 20_000;
const tries = new Map<string, number[]>();
export type Brake = { key: string; max: number };
export const brakeKeys = (ip: string, email: string): Brake[] => [{ key: `ie:${ip}|${email}`, max: 10 }, { key: `ip:${ip}`, max: 50 }];
const recent = (k: string, now: number) => (tries.get(k) ?? []).filter((t) => now - t < WINDOW);
export function tooMany(keys: Brake[]) {
  const now = Date.now();
  return keys.some((k) => recent(k.key, now).length >= k.max);
}
export function noteFail(keys: Brake[]) {
  const now = Date.now();
  for (const k of keys) { const list = recent(k.key, now); list.push(now); tries.delete(k.key); tries.set(k.key, list.slice(-k.max)); }
  if (tries.size > MAX_KEYS) {
    for (const [k, v] of tries) if (!v.some((t) => now - t < WINDOW)) tries.delete(k);
    // Still too many: drop the oldest entries (a Map keeps insertion order, updated keys move to the end).
    for (const k of tries.keys()) { if (tries.size <= MAX_KEYS) break; tries.delete(k); }
  }
}

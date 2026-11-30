/**
 * Self-hosted Plush (TEAMWERK_SELFHOST=1, which is how the Docker image starts).
 *
 * - Sign-in without Supabase: accounts live in the data folder (accounts.json, password via scrypt), the session is
 *   our own JWT (HS256, key in auth-secret). The first account becomes admin, after that only people an admin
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

// Simple brake against password guessing: 10 failed attempts per address or IP in 15 minutes.
const tries = new Map<string, number[]>();
export function tooMany(keys: string[]) {
  const now = Date.now();
  return keys.some((k) => (tries.get(k) ?? []).filter((t) => now - t < 15 * 60_000).length >= 10);
}
export function noteFail(keys: string[]) {
  const now = Date.now();
  for (const k of keys) tries.set(k, [...(tries.get(k) ?? []).filter((t) => now - t < 15 * 60_000), now]);
}

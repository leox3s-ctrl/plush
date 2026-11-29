/**
 * LinkedIn-Konto: Anmeldung mit E-Mail und Passwort wie auf linkedin.com/login, danach der Code, den LinkedIn
 * per E-Mail (oder SMS / Authenticator-App) schickt, oder die Bestätigung in der LinkedIn-App.
 *
 * - Das Passwort geht nur an linkedin.com (dort im Browser-Verfahren mit LinkedIns Schlüssel verschlüsselt) und wird
 *   nirgends gespeichert. Übrig bleibt nur das Sitzungs-Cookie, das dann wie ein eingefügtes behandelt wird.
 * - Zwischen Passwort und Code liegt der Zwischenstand nur im Speicher (10 Minuten), nie auf der Platte.
 * - Captchas oder unbekannte Sicherheitsseiten löst Teamwerk nicht: Dann bricht die Anmeldung ab und der Weg über
 *   das Cookie aus dem eigenen Browser bleibt.
 *
 * Ablauf (LinkedIns Web-Anmeldung, Stand Nov 2026; nachvollzogen anhand der Beschreibung im Projekt mautrix-linkedin):
 * GET /login → Anmelde-Aktion und Schlüssel aus den Seitendaten (window.__como_rehydration__) → POST an
 * /flagship-web/rsc-action/actions/server-request → Weiterleitung auf /feed (fertig) oder /checkpoint/… (Code-Seite)
 * → Formular mit dem Code absenden → /feed.
 */
import { constants, publicEncrypt, randomUUID } from 'node:crypto';
import { t } from './i18n/index.ts';

const BASE = 'https://www.linkedin.com';
const TIMEOUT = 45000;
const TTL = 10 * 60_000;
const CHROME = '143';
const UA = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME}.0.0.0 Safari/537.36`;
const AUTH_REQ = 'com.linkedin.sdui.requests.login.authenticate';
const ROUTE_REQ = 'com.linkedin.sdui.requests.challenges.routeToChallengeRequest';

export type LoginStep =
  | { done: true; liAt: string; jsession: string }
  | { done: false; need: 'code'; via: 'email' | 'sms' | 'totp' }
  | { done: false; need: 'app' };

export class LoginError extends Error {
  constructor(msg: string, public retry = false) { super(msg); }
}
// Erst beim Werfen übersetzen (Sprache hängt an der Anfrage).
const ERR_DE = {
  net: 'LinkedIn ist gerade nicht erreichbar. Versuch es gleich noch einmal.',
  wrong: 'E-Mail oder Passwort stimmt nicht.',
  code: 'Der Code stimmt nicht oder ist abgelaufen. Prüf die E-Mail von LinkedIn und gib den neuesten Code ein.',
  rate: 'LinkedIn meldet zu viele Anmeldeversuche. Warte eine Weile, bevor du es noch einmal versuchst.',
  blocked: 'LinkedIn lässt die Anmeldung von diesem Server aus nicht zu. Melde dich im Browser an und füg stattdessen das Cookie ein.',
  captcha: 'LinkedIn verlangt eine Sicherheitsprüfung (z. B. ein Captcha), die Teamwerk nicht selbst löst. Melde dich im Browser bei LinkedIn an und füg stattdessen das li_at-Cookie ein.',
  changed: 'Die Anmeldeseite von LinkedIn sieht anders aus als erwartet. Nimm vorerst den Weg über das Cookie.',
  expired: 'Die Anmeldung hat zu lange gedauert. Fang noch einmal mit E-Mail und Passwort an.',
  app: 'Die Bestätigung in der LinkedIn-App ist noch nicht angekommen. Tipp in der App auf „Ja, ich bin es“ und versuch es dann noch einmal.',
};
const ERR = Object.fromEntries(Object.keys(ERR_DE).map((k) => [k, ''])) as Record<keyof typeof ERR_DE, string>;
for (const k of Object.keys(ERR_DE) as (keyof typeof ERR_DE)[]) Object.defineProperty(ERR, k, { get: () => t(ERR_DE[k]) });

// ---------------- Cookies ----------------
class Jar {
  private m = new Map<string, string>();
  get = (n: string) => this.m.get(n) ?? '';
  header = () => [...this.m].map(([k, v]) => `${k}=${v}`).join('; ');
  absorb(h: Headers) {
    const list: string[] = typeof (h as any).getSetCookie === 'function' ? (h as any).getSetCookie() : [];
    for (const c of list) {
      const first = c.split(';')[0], i = first.indexOf('=');
      if (i <= 0) continue;
      const name = first.slice(0, i).trim(), val = first.slice(i + 1).trim();
      const gone = !val || val === '""' || val === 'delete me' || /max-age=0\b|expires=thu, 01 jan 1970/i.test(c);
      if (gone) this.m.delete(name); else this.m.set(name, val);
    }
  }
}

type Res = { status: number; headers: Headers; body: string; location: string };
async function send(jar: Jar, method: 'GET' | 'POST', path: string, o: { body?: string | FormData; headers?: Record<string, string> } = {}): Promise<Res> {
  let r: Response;
  try {
    r = await fetch(path.startsWith('http') ? path : BASE + path, {
      method, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT), body: o.body,
      headers: {
        'user-agent': UA, 'accept-language': 'de-DE,de;q=0.9,en;q=0.8',
        'sec-ch-ua': `"Chromium";v="${CHROME}", "Google Chrome";v="${CHROME}", "Not-A.Brand";v="99"`, 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"macOS"',
        ...(jar.header() ? { cookie: jar.header() } : {}), ...o.headers,
      },
    });
  } catch { throw new LoginError(ERR.net, true); }
  jar.absorb(r.headers);
  const body = r.status >= 300 && r.status < 400 ? '' : await r.text();
  if (r.status === 429) throw new LoginError(ERR.rate);
  if (r.status === 999 || r.status === 403) throw new LoginError(ERR.blocked);
  if (r.status >= 500) throw new LoginError(ERR.net, true);
  return { status: r.status, headers: r.headers, body, location: r.headers.get('location') ?? '' };
}
/** Same-origin path of a redirect target, or null (foreign host). */
function local(loc: string): string | null {
  try { const u = new URL(loc, BASE); return u.origin === BASE && !u.username ? u.pathname + u.search : null; } catch { return null; }
}
const isFeed = (p: string) => /^\/feed\/?(\?|$)/.test(p);

// ---------------- Seitendaten ----------------
/** Every JSON value in the page's hydration data (React flight rows "id:json"). */
export function hydration(html: string): any[] {
  const m = html.match(/<script[^>]*\bid="rehydrate-data"[^>]*>\s*window\.__como_rehydration__\s*=\s*([\s\S]*?)<\/script>/);
  if (!m) return [];
  let chunks: unknown;
  try { chunks = JSON.parse(m[1].trim().replace(/;\s*$/, '')); } catch { return []; }
  const out: any[] = [];
  for (const chunk of Array.isArray(chunks) ? chunks : []) for (const row of String(chunk).split('\n')) {
    const i = row.indexOf(':');
    if (i <= 0) continue;
    try { out.push(JSON.parse(row.slice(i + 1))); } catch {}
  }
  return out;
}
function find(x: any, test: (o: any) => boolean, depth = 0): any {
  if (!x || typeof x !== 'object' || depth > 100) return null;
  if (!Array.isArray(x) && test(x)) return x;
  for (const v of Object.values(x)) { const r = find(v, test, depth + 1); if (r) return r; }
  return null;
}
const findIn = (rows: any[], test: (o: any) => boolean) => { for (const r of rows) { const f = find(r, test); if (f) return f; } return null; };

type Binding = { key: string; namespace: string; encrypted: boolean };
type Enc = { key: string; salt: string; ttl: number; seen: number };
type Page = { action: any; screen: string; enc: Enc | null };

function binding(action: any, name: string): Binding | null {
  const args = action?.requestedArguments ?? {}, b = args.payload?.[name];
  if (!b || typeof b.key !== 'string' || !b.key || b.key.length > 128 || b.namespace !== 'MemoryNamespace') return null;
  const asked = (args.requestedStateKeys ?? []).some((s: any) => s?.isEncrypted === true && s?.key?.value?.$case === 'id' && s.key.value.id === b.key);
  return { key: b.key, namespace: b.namespace, encrypted: b.isEncrypted === true || asked };
}

export function loginPage(html: string): Page | null {
  const rows = hydration(html);
  const action = findIn(rows, (o) => o.requestId === AUTH_REQ && o.requestedArguments?.payload?.authenticationType === 'AuthenticationType_PASSWORD' && o.requestedArguments.payload.isLoginWithProfile === false
    && !!binding(o, 'identifier') && !!binding(o, 'password'));
  if (!action) return null;
  const e = findIn(rows, (o) => typeof o.rsaPublicKey === 'string' && typeof o.encryptionSalt === 'string');
  return { action, screen: 'com.linkedin.sdui.flagshipnav.login.Login', enc: e ? { key: e.rsaPublicKey, salt: e.encryptionSalt, ttl: Number(e.tokenTtlMs) || 0, seen: Date.now() } : null };
}

/** LinkedIn's field encryption: RSA-OAEP (SHA-1) over 8 bytes server time + value, prefixed with 0x01 0x01, base64url. */
export function encryptField(enc: Enc, value: string): string {
  const salt = Buffer.from(enc.salt, 'base64');
  if (salt.length !== 8) throw new LoginError(ERR.changed);
  if (enc.ttl > 0) { const t = salt.readBigUInt64BE(0); if (t > 0n) salt.writeBigUInt64BE(t + BigInt(Math.max(0, Date.now() - enc.seen)), 0); }
  let ct: Buffer;
  try {
    ct = publicEncrypt({ key: Buffer.from(enc.key, 'base64'), format: 'der', type: 'spki', padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' }, Buffer.concat([salt, Buffer.from(value, 'utf8')]));
  } catch { throw new LoginError(ERR.changed); }
  if (ct.length !== 256) throw new LoginError(ERR.changed);
  return Buffer.concat([Buffer.from([1, 1]), ct]).toString('base64url');
}

function actionBody(action: any, states: any[], screen: string) {
  return JSON.stringify({ requestId: action.requestId, serverRequest: action, states, requestedArguments: { ...action.requestedArguments, states, screenId: screen, knownTemplateIds: [] } });
}
function passwordBody(p: Page, email: string, password: string) {
  const fields: [string, string][] = [['rememberMeOptInCheckboxState', 'Checked'], ['apfc', ''], ['identifier', email], ['password', password]];
  const states = fields.map(([name, value]) => {
    const b = binding(p.action, name);
    if (!b) throw new LoginError(ERR.changed);
    if (b.encrypted) { if (!p.enc) throw new LoginError(ERR.changed); value = encryptField(p.enc, value); }
    return { key: b.key, namespace: b.namespace, value, ...(name === 'apfc' ? {} : { originalProtoCase: 'stringValue' }), protoKey: { $type: 'proto.sdui.Key', value: { $case: 'id', id: b.key } } };
  });
  return actionBody(p.action, states, p.screen);
}

// ---------------- Code-Seite ----------------
type Form = { via: 'email' | 'sms' | 'totp' | 'app'; action: string; fields: [string, string][] };
const attr = (tag: string, n: string) => tag.match(new RegExp(`\\s${n}\\s*=\\s*"([^"]*)"`, 'i'))?.[1] ?? tag.match(new RegExp(`\\s${n}\\s*=\\s*'([^']*)'`, 'i'))?.[1];
const unesc = (s = '') => s.replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** The challenge form LinkedIn shows (code by e-mail, SMS, authenticator, or approval in the app). null = something else, e.g. a captcha. */
export function challengeForm(html: string): Form | null {
  const ids: Record<string, Form['via']> = { 'email-pin-challenge': 'email', 'two-step-challenge': 'sms', 'in-app-challenge': 'app' };
  for (const m of html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)) {
    const open = m[0].match(/^<form\b[^>]*>/i)![0];
    let via = ids[attr(open, 'id') ?? ''];
    if (!via || (attr(open, 'method') ?? '').toLowerCase() !== 'post') continue;
    const action = unesc(attr(open, 'action'));
    if (via === 'sms' && /id="two-step-challenge-recovery-code"/.test(html)) via = 'totp';
    if (via === 'app' ? action !== '/checkpoint/challenge/verifyV2' : action !== '/checkpoint/challenge/verify') return null;
    const fields: [string, string][] = [];
    let pin = false;
    for (const inp of m[0].matchAll(/<input\b[^>]*>/gi)) {
      const t = inp[0], name = attr(t, 'name') ?? '', type = (attr(t, 'type') ?? '').toLowerCase();
      if (name === 'pin') pin = true;
      else if (name && type === 'hidden') fields.push([name, unesc(attr(t, 'value'))]);
      else if (name === 'recognizedDevice' && type === 'checkbox' && /\schecked\b/i.test(t)) fields.push([name, unesc(attr(t, 'value')) || 'on']);
    }
    const has = (k: string) => fields.some(([n, v]) => n === k && v);
    if (!has('csrfToken') || !has('challengeId') || (via !== 'app' && !pin)) return null;
    return { via, action, fields };
  }
  return null;
}

/** After the code: LinkedIn sometimes ends on a page that finishes the login with one more server request. */
function completion(html: string): Page | null {
  const action = findIn(hydration(html), (o) => o.requestId === AUTH_REQ && o.requestedArguments?.payload?.authenticationType === 'AuthenticationType_UNKNOWN' && typeof o.requestedArguments.payload.chpToken === 'string' && !!o.requestedArguments.payload.chpToken);
  return action ? { action, screen: 'com.linkedin.sdui.flagshipnav.login.Login', enc: null } : null;
}

// ---------------- Ablauf ----------------
type Flow = { jar: Jar; headers: Headers; path: string; form?: Form; at: number };
const flows = new Map<string, Flow>();
setInterval(() => { const now = Date.now(); for (const [k, f] of flows) if (now - f.at > TTL) flows.delete(k); }, 60_000).unref();

function finish(jar: Jar): LoginStep {
  const liAt = jar.get('li_at'), js = jar.get('JSESSIONID').replace(/^"|"$/g, '');
  if (!liAt || !js) throw new LoginError(ERR.changed);
  return { done: true, liAt, jsession: js };
}

/** Opens a challenge page (following same-origin redirects) and turns it into the next step. */
async function checkpoint(key: string, f: Flow, path: string): Promise<LoginStep> {
  for (let i = 0; i < 5; i++) {
    if (isFeed(path)) { flows.delete(key); return finish(f.jar); }
    const r = await send(f.jar, 'GET', path, { headers: { accept: 'text/html,application/xhtml+xml', referer: `${BASE}/login` } });
    if (r.status >= 300 && r.status < 400) { const p = local(r.location); if (!p) throw new LoginError(ERR.blocked); path = p; continue; }
    if (r.status !== 200) throw new LoginError(ERR.changed);
    return fromPage(key, f, path, r);
  }
  throw new LoginError(ERR.blocked);
}
async function fromPage(key: string, f: Flow, path: string, r: Res): Promise<LoginStep> {
  const form = challengeForm(r.body);
  if (form) {
    Object.assign(f, { form, path, headers: r.headers, at: Date.now() });
    flows.set(key, f);
    return form.via === 'app' ? { done: false, need: 'app' } : { done: false, need: 'code', via: form.via };
  }
  const done = completion(r.body);
  if (done) return authenticate(key, f, actionBody(done.action, [], done.screen), AUTH_REQ, path, r.headers);
  flows.delete(key);
  throw new LoginError(ERR.captcha);
}

/** POST of a login action; answers with the next step. */
async function authenticate(key: string, f: Flow, body: string, requestId: string, referer: string, boot: Headers, depth = 0): Promise<LoginStep> {
  const version = boot.get('x-li-application-version') ?? f.headers.get('x-li-application-version');
  if (!version) throw new LoginError(ERR.changed);
  const track = boot.get('x-li-page-instance-tracking-id') ?? Buffer.from(randomUUID().replace(/-/g, ''), 'hex').toString('base64');
  const r = await send(f.jar, 'POST', `/flagship-web/rsc-action/actions/server-request?sduiid=${requestId}`, {
    body,
    headers: {
      accept: '*/*', 'content-type': 'application/json', origin: BASE, referer: BASE + referer,
      'csrf-token': f.jar.get('JSESSIONID').replace(/^"|"$/g, ''), 'x-li-rsc-stream': 'true',
      'x-li-application-version': version, 'x-li-application-instance': boot.get('x-li-application-instance') ?? '',
      'x-li-page-instance-tracking-id': track, 'x-li-anchor-page-key': 'd_flagship3_login', 'x-li-page-instance': `urn:li:page:d_flagship3_login;${track}`,
      'x-li-track': JSON.stringify({ clientVersion: version, mpVersion: version, mpName: 'web', osName: 'web', deviceFormFactor: 'DESKTOP', displayDensity: 1, displayWidth: 1920, displayHeight: 1080 }),
      'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'same-origin',
    },
  });
  if (r.status >= 300 && r.status < 400) {
    const p = local(r.location);
    if (p?.startsWith('/checkpoint/')) return checkpoint(key, f, p);
    throw new LoginError(ERR.captcha);
  }
  if (r.status === 401 || r.status === 400) throw new LoginError(ERR.wrong);
  if (r.status !== 200) throw new LoginError(ERR.changed);
  const row = r.body.split('\n').find((l) => l.startsWith('0:'));
  let res: any;
  try { res = JSON.parse(row!.slice(2)).response; } catch { throw new LoginError(ERR.changed); }
  if (!res) throw new LoginError(ERR.changed);
  const actions: any[] = res.completionAction?.actions ?? [];
  const wrongText = actions.some((a) => a?.$type === 'proto.sdui.actions.core.ReplaceComponent' && find(a, (o) => o?.viewTrackingSpecs?.viewName === 'identifier-password-inline-feedback'));
  if ((res.errors?.length ?? 0) > 0 || wrongText) throw new LoginError(ERR.wrong);
  for (const a of actions) {
    const url = a?.value?.content?.url?.urlValue?.url;
    const p = typeof url === 'string' ? local(url) : null;
    if (!p) continue;
    if (p.startsWith('/checkpoint/') || p.startsWith('/authwall')) return checkpoint(key, f, p);
    if (isFeed(p) && f.jar.get('li_at')) { flows.delete(key); return finish(f.jar); }
  }
  const route = actions.find((a) => a?.$type === 'proto.sdui.actions.core.ServerRequest' && a.value?.requestId === ROUTE_REQ && a.value?.requestedArguments?.payload?.flowData?.challengeId)?.value;
  if (route && depth < 2) {
    const screen = boot.get('x-li-leaf-screen-id')?.startsWith('com.linkedin.sdui.') ? boot.get('x-li-leaf-screen-id')! : 'com.linkedin.sdui.flagshipnav.login.Login';
    return authenticate(key, f, actionBody(route, [], screen), ROUTE_REQ, referer, boot, depth + 1);
  }
  throw new LoginError(ERR.changed);
}

/** Step 1: e-mail and password. key = connector id. The password is used for this one request and then dropped. */
export async function startPasswordLogin(key: string, email: string, password: string): Promise<LoginStep> {
  if (!email.trim() || !password) throw new LoginError(t('E-Mail und Passwort fehlen.'));
  flows.delete(key);
  const f: Flow = { jar: new Jar(), headers: new Headers(), path: '/login', at: Date.now() };
  let path = '/login', r: Res | null = null;
  for (let i = 0; i < 5; i++) {
    r = await send(f.jar, 'GET', path, { headers: { accept: 'text/html,application/xhtml+xml' } });
    if (r.status >= 300 && r.status < 400) {
      const p = local(r.location);
      if (!p) throw new LoginError(ERR.blocked);
      if (p.startsWith('/checkpoint/') || p.startsWith('/authwall')) throw new LoginError(ERR.captcha);
      path = p; r = null; continue;
    }
    break;
  }
  if (!r || r.status !== 200) throw new LoginError(ERR.changed);
  const page = loginPage(r.body);
  if (!page || !f.jar.get('JSESSIONID')) throw new LoginError(ERR.changed);
  f.headers = r.headers;
  const screen = r.headers.get('x-li-leaf-screen-id');
  if (screen?.startsWith('com.linkedin.sdui.')) page.screen = screen;
  return authenticate(key, f, passwordBody(page, email.trim(), password), AUTH_REQ, '/login', r.headers);
}

/** Step 2a: the six-digit code from the e-mail (or SMS / authenticator). */
export async function submitLoginCode(key: string, code: string): Promise<LoginStep> {
  const f = flows.get(key);
  if (!f?.form || Date.now() - f.at > TTL) { flows.delete(key); throw new LoginError(ERR.expired); }
  const pin = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(pin)) throw new LoginError(t('Der Code hat sechs Ziffern.'));
  if (f.form.via === 'app') throw new LoginError(t('Hier wartet LinkedIn auf die Bestätigung in der App, nicht auf einen Code.'));
  return submitForm(key, f, [...f.form.fields, ['pin', pin]]);
}

/** Step 2b: you approved the login in the LinkedIn app. Checks once and finishes if LinkedIn says solved. */
export async function confirmAppLogin(key: string): Promise<LoginStep> {
  const f = flows.get(key);
  if (!f?.form || Date.now() - f.at > TTL) { flows.delete(key); throw new LoginError(ERR.expired); }
  if (f.form.via !== 'app') throw new LoginError(t('Hier wartet LinkedIn auf einen Code.'));
  const fields: [string, string][] = [...f.form.fields.filter(([n]) => n !== 'recognizedDevice' && n !== 'userResponse'), ['recognizedDevice', 'true'], ['userResponse', '']];
  const fd = new FormData();
  for (const [n, v] of fields) fd.append(n, v);
  const id = fields.find(([n]) => n === 'challengeId')![1];
  const r = await send(f.jar, 'POST', `/checkpoint/challengesV2/poll/${encodeURIComponent(id)}`, { body: fd, headers: { accept: '*/*', origin: BASE, referer: BASE + f.path, 'x-requested-with': 'XMLHttpRequest' } });
  let state = '';
  try { state = JSON.parse(r.body).pollingResponseChallengeStateV2 ?? ''; } catch {}
  if (state === 'SOLVED') return submitForm(key, f, fields);
  if (state === 'CREATED' || state === 'SHOWN') throw new LoginError(ERR.app, true);
  flows.delete(key);
  throw new LoginError(ERR.captcha);
}

async function submitForm(key: string, f: Flow, fields: [string, string][]): Promise<LoginStep> {
  const before = f.form!;
  const r = await send(f.jar, 'POST', before.action, {
    body: new URLSearchParams(fields).toString(),
    headers: { accept: 'text/html,application/xhtml+xml', 'content-type': 'application/x-www-form-urlencoded', origin: BASE, referer: BASE + f.path },
  });
  if ([301, 302, 303].includes(r.status)) { const p = local(r.location); if (!p) throw new LoginError(ERR.blocked); return checkpoint(key, f, p); }
  if (r.status === 200 || r.status === 400) {
    const again = challengeForm(r.body);
    if (again && again.via === before.via) { Object.assign(f, { form: again, at: Date.now() }); throw new LoginError(ERR.code, true); }
    return fromPage(key, f, before.action, r);
  }
  // 307/308 würden den Code noch einmal schicken: nie.
  flows.delete(key);
  throw new LoginError(ERR.captcha);
}

export const cancelLogin = (key: string) => { flows.delete(key); };
export const pendingLogin = (key: string) => { const f = flows.get(key); return f?.form && Date.now() - f.at <= TTL ? f.form.via : null; };

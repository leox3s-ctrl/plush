/**
 * Gateway für mehrere Teams auf einem Server.
 *
 * Jedes Team ist ein eigener Plush-Prozess (server/index.ts) mit eigenem Datenordner und eigenem Port auf
 * 127.0.0.1. Das Gateway nimmt alle Anfragen an (Caddy → PORT), erkennt das Team und reicht sie unverändert
 * durch, auch Server-Sent Events und WebSockets. Die Teams selbst prüfen die Anmeldung weiterhin vollständig.
 *
 * Welches Team?
 * - Mit Anmeldung (Bearer-Token oder ?access_token=): die E-Mail aus dem geprüften Supabase-Token.
 *   Betreiber (TEAMWERK_ALLOWED_EMAILS) → Haupt-Team. Sonst das Team, dem die Adresse gehört oder in das sie
 *   eingeladen wurde. Gibt es keins, bekommt das neue Konto ein eigenes, leeres Team.
 * - Claude (server/mcp.ts): Zugangs-Tokens (kein JWT) und Codes/Refresh-Tokens beim Token-Tausch tragen die Team-Kennung vorn.
 * - Ohne Anmeldung: Webhooks (/api/hooks/<team>.<token>), QR-Codes fürs Handy (/api/pair/<team>.<code>), Einladungslinks (/api/invite/<team>.<code>), Anrufe (/api/calls/<team>.<kennung>/…) und OAuth-Rückwege (state=<team>.<…>) tragen die
 *   Team-Kennung vorn (server/tenant.ts). Eingehende Agenten-Mails (/api/mail/inbound) gehen an das Team, dem die
 *   Empfängeradresse gehört (aus den Datenbanken der Teams gelesen, server/agentmail.ts). Alles andere
 *   (Startseite, Oberfläche) geht an das Haupt-Team.
 *
 * Lizenz (server/license.ts): Mit POLAR_ACCESS_TOKEN und POLAR_PRODUCT_ID braucht jedes weitere Team nach der Testzeit eine gekaufte Lizenz.
 * Ohne sie beantwortet das Gateway alles für dieses Team mit 402 und hält den Prozess an. /api/license* beantwortet es selbst.
 *
 * Das Haupt-Team ist die bisherige Installation: gleicher Datenordner (TEAMWERK_DATA), nichts zieht um.
 */
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { mailOwners, mailTargets } from './mailroute.ts';
import { startHelpNotify } from './helpnotify.ts';
import { t, withLang, langFromHeader, type Lang } from './i18n/index.ts';
import { licenseOn, isLicensed, infoOf, createCheckout, checkSession, validSession, PRICE_CENTS, TRIAL_DAYS, type License } from './license.ts';

const SUPA = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
const SECRET = process.env.SUPABASE_JWT_SECRET?.trim();
const OWNERS = (process.env.TEAMWERK_ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const PORT = Number(process.env.PORT ?? 4321);
const HOST = process.env.HOST ?? '127.0.0.1';
const MAIN_DATA = path.resolve(process.env.TEAMWERK_DATA ?? 'data');
const TEAMS_DIR = path.resolve(process.env.TEAMWERK_TEAMS_DIR ?? `${MAIN_DATA}-teams`);
const REGISTRY = path.join(TEAMS_DIR, 'teams.json');
/** Höchstens so viele weitere Teams: jedes ist ein eigener Prozess (rund 200 MB) und kann Agenten-Rechner starten. */
const MAX = Math.max(0, Number(process.env.TEAMWERK_MAX_TEAMS ?? 10));
/** Neue Konten bekommen ein eigenes Team. 0 = aus, dann kommt nur rein, wer eingeladen ist (wie früher). */
const OPEN = process.env.TEAMWERK_OPEN_SIGNUP === '1'; // Fremde hosten selbst (server/selfhost.ts); hier nur noch auf Wunsch
const FIRST_PORT = Number(process.env.TEAMWERK_TEAM_PORT ?? PORT + 100);
const TSX = path.resolve('node_modules/.bin/tsx');

type Team = { id: string; owner: string; port: number; createdAt: number; license?: License; pending?: string };
type Proc = { id: string; port: number; data: string; child?: ChildProcess; ready?: Promise<void>; fails: number };

const log = (...a: unknown[]) => console.log('[gateway]', ...a);
const fail = (...a: unknown[]) => console.error('[gateway]', ...a);

// ---------- Verzeichnis der Teams ----------
fs.mkdirSync(TEAMS_DIR, { recursive: true, mode: 0o700 });
const teams: Team[] = (() => {
  try { const d = JSON.parse(fs.readFileSync(REGISTRY, 'utf8')); return Array.isArray(d.teams) ? d.teams : []; } catch { return []; }
})();
const saveRegistry = () => {
  const tmp = REGISTRY + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ teams }, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, REGISTRY);
};
const validId = (id: string) => /^[a-z0-9]{4,32}$/.test(id);
const teamOf = (id: string) => (id ? teams.find((x) => x.id === id) : undefined);
/** Haupt-Team immer; weitere Teams in der Testzeit oder mit gekaufter Lizenz (server/license.ts). */
const licensed = (id: string) => isLicensed(teamOf(id));
class Locked extends Error {}

// ---------- Prozesse ----------
const main: Proc = { id: '', port: FIRST_PORT, data: MAIN_DATA, fails: 0 };
const procs = new Map<string, Proc>([['', main]]);
for (const t of teams) procs.set(t.id, { id: t.id, port: t.port, data: path.join(TEAMS_DIR, t.id), fails: 0 });
let stopping = false;

/** Umgebung eines Team-Prozesses. Weitere Teams erben keine Schlüssel und kein Abo des Betreibers. */
function envFor(p: Proc): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(p.port), HOST: '127.0.0.1', TEAMWERK_DATA: p.data };
  for (const k of Object.keys(env)) if (k.startsWith('POLAR_') || k.startsWith('STRIPE_') || k.startsWith('TEAMWERK_LICENSE_')) delete env[k];
  delete env.TEAMWERK_TEAMS_DIR; delete env.TEAMWERK_MAX_TEAMS; delete env.TEAMWERK_OPEN_SIGNUP; delete env.TEAMWERK_TEAM_PORT;
  // Agenten-Mail: alle Teams teilen sich die Resend-Domain; Kürzel und Doppel prüfen sie über die anderen Datenbanken.
  env.TEAMWERK_MAIN_DATA = MAIN_DATA; env.AGENT_MAIL_TEAMS_DIR = TEAMS_DIR;
  if (!p.id) { delete env.TEAMWERK_TENANT; return env; }
  const t = teams.find((x) => x.id === p.id)!;
  for (const k of Object.keys(env)) if (/^(ANTHROPIC_|CLAUDE_)/.test(k) || k === 'SUPABASE_SERVICE_ROLE_KEY') delete env[k];
  return { ...env, TEAMWERK_TENANT: p.id, TEAMWERK_ALLOWED_EMAILS: t.owner, TEAMWERK_AUTOBUILD: '0' };
}

/** Wartet, bis der Prozess auf seinem Port antwortet. */
function waitForPort(port: number, ms = 60_000): Promise<void> {
  const until = Date.now() + ms;
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const s = net.connect(port, '127.0.0.1');
      s.once('connect', () => { s.destroy(); resolve(); });
      s.once('error', () => { s.destroy(); if (Date.now() > until) reject(new Error('timeout')); else setTimeout(tryOnce, 250); });
    };
    tryOnce();
  });
}

function start(p: Proc): Promise<void> {
  if (!licensed(p.id)) return Promise.reject(new Locked());
  if (p.ready) return p.ready;
  if (p.id) fs.mkdirSync(p.data, { recursive: true, mode: 0o700 });
  const tag = p.id ? `[team ${p.id}]` : '[haupt]';
  const child = spawn(TSX, ['server/index.ts'], { env: envFor(p), stdio: ['ignore', 'pipe', 'pipe'] });
  p.child = child;
  const pipe = (src: NodeJS.ReadableStream, out: NodeJS.WriteStream) => {
    let rest = '';
    src.on('data', (b: Buffer) => { const lines = (rest + b.toString()).split('\n'); rest = lines.pop() ?? ''; for (const l of lines) out.write(`${tag} ${l}\n`); });
  };
  pipe(child.stdout!, process.stdout); pipe(child.stderr!, process.stderr);
  const started = Date.now();
  child.on('exit', (code, sig) => {
    p.child = undefined; p.ready = undefined;
    if (stopping) return;
    if (!licensed(p.id)) return log(`${tag} angehalten: Testzeit vorbei, keine Lizenz`);
    // Läuft er länger als eine Minute, war es kein Startfehler: Zähler zurück.
    p.fails = Date.now() - started > 60_000 ? 1 : p.fails + 1;
    const wait = Math.min(60_000, 1000 * 2 ** Math.min(p.fails, 6));
    fail(`${tag} beendet (${sig ?? code}), Neustart in ${Math.round(wait / 1000)} s`);
    setTimeout(() => { if (!stopping) void start(p).catch(() => {}); }, wait);
  });
  p.ready = waitForPort(p.port).catch((e) => { p.ready = undefined; throw e; });
  return p.ready;
}

// ---------- Anmeldung → Team ----------
const jwks = SUPA ? createRemoteJWKSet(new URL(`${SUPA}/auth/v1/.well-known/jwks.json`)) : null;
const keyFor: JWTVerifyGetKey = async (header, token) => {
  if (header.alg === 'HS256') {
    if (!SECRET) throw new Error('HS256 ohne SUPABASE_JWT_SECRET');
    return new TextEncoder().encode(SECRET);
  }
  return jwks!(header, token);
};
async function emailOf(token: string): Promise<string | null> {
  if (!SUPA) return null;
  try {
    const { payload } = await jwtVerify(token, keyFor, { issuer: `${SUPA}/auth/v1`, audience: 'authenticated' });
    return payload.role === 'authenticated' && payload.email ? String(payload.email).toLowerCase() : null;
  } catch { return null; }
}

/** Mitglieder eines Teams (auch Einladungen), direkt aus seiner Datenbank. */
function membersOf(p: Proc): string[] {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(p.data, 'db.json'), 'utf8'));
    return Array.isArray(d.members) ? d.members.map((m: any) => String(m?.email ?? '').toLowerCase()).filter(Boolean) : [];
  } catch { return []; }
}

const known = new Map<string, string>(); // E-Mail → Team-Kennung ('' = Haupt-Team)
const creating = new Map<string, Promise<string>>();
class Full extends Error {}

async function teamFor(email: string): Promise<string> {
  if (OWNERS.includes(email)) return '';
  const hit = known.get(email);
  if (hit !== undefined && procs.has(hit)) return hit;
  // Eigenes Team zuerst, dann Einladungen (Haupt-Team, dann die anderen).
  const own = teams.find((t) => t.owner === email);
  const found = own?.id ?? [...procs.values()].find((p) => membersOf(p).includes(email))?.id;
  if (found !== undefined) { known.set(email, found); return found; }
  if (!OPEN) return ''; // Das Haupt-Team antwortet dann mit „nicht freigeschaltet“.
  let job = creating.get(email);
  if (!job) {
    job = (async () => {
      // Eine Einladung von gerade eben steht vielleicht noch nicht in db.json (Teams speichern leicht verzögert).
      await new Promise((r) => setTimeout(r, 400));
      const invited = [...procs.values()].find((p) => membersOf(p).includes(email))?.id;
      if (invited !== undefined) { known.set(email, invited); return invited; }
      if (teams.length >= MAX) throw new Full();
      let id = '';
      do id = 't' + randomBytes(5).toString('hex'); while (procs.has(id));
      const port = Math.max(FIRST_PORT, ...[...procs.values()].map((p) => p.port)) + 1;
      teams.push({ id, owner: email, port, createdAt: Date.now() });
      saveRegistry();
      const p: Proc = { id, port, data: path.join(TEAMS_DIR, id), fails: 0 };
      procs.set(id, p);
      log(`neues Team ${id} für ein neues Konto (Port ${port})`);
      known.set(email, id);
      return id;
    })().finally(() => creating.delete(email));
    creating.set(email, job);
  }
  return job;
}

/** Ohne Anmeldung: Team-Kennung vorn in Webhook-Token oder OAuth-state. Unbekannt → Haupt-Team. */
const byPrefix = (secret: string | null | undefined) => {
  const id = secret?.includes('.') ? secret.split('.')[0] : '';
  return id && validId(id) && procs.has(id) ? id : '';
};

// ---------- Eingehende Agenten-Mails ----------
const MAX_MAIL_BODY = 1_000_000;
async function inboundMail(req: http.IncomingMessage, res: http.ServerResponse) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > MAX_MAIL_BODY) return sendJson(res, 413, tr(req, 'Zu groß.')); chunks.push(c as Buffer); }
  const body = Buffer.concat(chunks);
  const targets = mailTargets(body.toString('utf8'), mailOwners([...procs.values()])).filter(licensed);
  if (!targets.length) { res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); return void res.end('{}'); }
  // Jedes Team prüft die Signatur selbst. Schlägt eins fehl, antwortet das Gateway mit dessen Status, dann schickt Resend es
  // noch einmal; Teams, die es schon haben, erkennen die Wiederholung an der email_id.
  const results = await Promise.all(targets.map(async (id) => {
    const p = procs.get(id)!;
    try { await start(p); } catch { return { status: 503, text: '{"error":"Team startet gerade."}' }; }
    return new Promise<{ status: number; text: string }>((resolve) => {
      const up = http.request({ host: '127.0.0.1', port: p.port, method: 'POST', path: req.url, headers: { ...req.headers, 'content-length': String(body.length) } }, (r) => {
        let text = ''; r.on('data', (b) => { if (text.length < 2000) text += b; }); r.on('end', () => resolve({ status: r.statusCode ?? 502, text }));
      });
      up.on('error', () => resolve({ status: 502, text: '{"error":"Team nicht erreichbar."}' }));
      up.end(body);
    });
  }));
  const bad = results.find((r) => r.status >= 300);
  const out = bad ?? results[0];
  if (res.headersSent) return;
  res.writeHead(out.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(out.text || '{}');
}

type Target = { proc: Proc; email?: string } | { error: string; status: number };
async function route(req: http.IncomingMessage): Promise<Target> {
  const url = new URL(req.url ?? '/', 'http://gateway');
  const p = url.pathname;
  if (p.startsWith('/api/hooks/')) return { proc: procs.get(byPrefix(decodeURIComponent(p.slice('/api/hooks/'.length))))! };
  if (p.startsWith('/api/calls/')) return { proc: procs.get(byPrefix(decodeURIComponent(p.slice('/api/calls/'.length).split('/')[0])))! };
  if (p.startsWith('/api/pair/')) return { proc: procs.get(byPrefix(decodeURIComponent(p.slice('/api/pair/'.length))))! };
  if (p.startsWith('/api/invite/')) return { proc: procs.get(byPrefix(decodeURIComponent(p.slice('/api/invite/'.length))))! };
  if (p === '/api/oauth/callback') return { proc: procs.get(byPrefix(url.searchParams.get('state')))! };
  // Einladungslink /app?einladung=<team>.<code>: Das Team liefert die Seite mit seinen Vorschau-Tags (Messenger).
  if (url.searchParams.has('einladung') && !p.startsWith('/api/')) return { proc: procs.get(byPrefix(url.searchParams.get('einladung')))! };
  const isApi = p.startsWith('/api/') || req.headers.upgrade?.toLowerCase() === 'websocket';
  if (!isApi) return { proc: main };
  const h = req.headers.authorization;
  const token = h?.startsWith('Bearer ') ? h.slice(7) : url.searchParams.get('access_token');
  // Kein Supabase-JWT (die beginnen immer mit eyJ): Token von Claude (server/mcp.ts) mit Team-Kennung vorn.
  if (token && !token.startsWith('eyJ')) return { proc: procs.get(byPrefix(token.trim()))! };
  const email = token ? await emailOf(token) : null;
  if (!email) return { proc: main }; // Das Haupt-Team antwortet mit „Bitte melde dich an“.
  try {
    return { proc: procs.get(await teamFor(email))!, email };
  } catch (e) {
    if (e instanceof Full) return { status: 503, error: tr(req, 'Gerade sind alle Plätze für neue Teams belegt. Versuch es später noch einmal.') };
    fail('Team nicht gefunden:', (e as Error).message);
    return { status: 502, error: tr(req, 'Dein Team konnte nicht geöffnet werden. Versuch es in ein paar Sekunden noch einmal.') };
  }
}

/** Sprache ohne Anfrage-Kontext eines Team-Prozesses: Kopf x-tw-lang (setzt die Oberfläche), sonst Accept-Language, sonst Deutsch. */
function langOf(req: http.IncomingMessage): Lang {
  const h = langFromHeader(String(req.headers['x-tw-lang'] ?? '').trim().toLowerCase());
  if (h) return h;
  const first = String(req.headers['accept-language'] ?? '').split(',')[0].trim().toLowerCase();
  return !first || first === '*' || first.startsWith('de') ? 'de' : 'en';
}
const tr = (req: http.IncomingMessage, de: string) => withLang(langOf(req), () => t(de));

const sendJson = (res: http.ServerResponse, status: number, error: string) => {
  if (res.headersSent) return res.destroy();
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ error }));
};

// ---------- Claude: Token-Tausch (server/mcp.ts) ----------
/** Code oder Refresh-Token stehen im Body und tragen die Team-Kennung vorn. Der Body ist klein, also puffern. */
async function mcpToken(req: http.IncomingMessage, res: http.ServerResponse) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 64_000) return sendJson(res, 413, tr(req, 'Zu groß.')); chunks.push(c as Buffer); }
  const body = Buffer.concat(chunks);
  const text = body.toString('utf8');
  let f: Record<string, unknown> = {};
  try { f = String(req.headers['content-type'] ?? '').includes('json') ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text)); } catch {}
  const p = procs.get(byPrefix(String(f.code ?? f.refresh_token ?? '')))!;
  if (!licensed(p.id)) return sendLocked(req, res, p.id);
  try { await start(p); } catch { return sendJson(res, 503, tr(req, 'Team startet gerade.')); }
  const up = http.request({ host: '127.0.0.1', port: p.port, method: 'POST', path: req.url, headers: { ...req.headers, 'content-length': String(body.length) } }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => sendJson(res, 502, tr(req, 'Team nicht erreichbar.')));
  up.end(body);
}

// ---------- Lizenz ----------
const LOCKED_TEXT = 'Plush ist noch nicht freigeschaltet. Mit der Lizenz geht es sofort los.';
function sendLocked(req: http.IncomingMessage, res: http.ServerResponse, id: string) {
  procs.get(id)?.child?.kill('SIGTERM'); // läuft er noch (Testzeit eben abgelaufen): anhalten
  if (res.headersSent) return res.destroy();
  res.writeHead(402, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ error: tr(req, LOCKED_TEXT), code: 'license', license: infoOf(teamOf(id)) }));
}
const sendData = (res: http.ServerResponse, status: number, data: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
};
/** Lizenz eintragen und das Team (wieder) starten. Mehrfach aufrufen schadet nicht. */
function activate(id: string, lic: License) {
  const team = teamOf(id);
  if (!team) return false;
  if (!team.license) { team.license = lic; log(`Lizenz für Team ${id} gekauft`); }
  delete team.pending;
  saveRegistry();
  const p = procs.get(id);
  if (p) { p.fails = 0; void start(p).catch(() => {}); }
  return true;
}
const lastCheck = new Map<string, number>();
/** Offener Kauf: bei Polar nachsehen (höchstens alle 4 s je Team), falls die Rückleitung nie ankam. */
async function settlePending(team: Team) {
  if (team.license || !team.pending || Date.now() - (lastCheck.get(team.id) ?? 0) < 4000) return;
  lastCheck.set(team.id, Date.now());
  try {
    const r = await checkSession(team.pending);
    if (r.state === 'paid' && r.team === team.id) activate(team.id, r.license);
    else if (r.state === 'expired') { delete team.pending; saveRegistry(); }
  } catch (e) { fail('Polar:', (e as Error).message); }
}
const originOf = (req: http.IncomingMessage) => {
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() || 'http';
  return `${proto === 'https' ? 'https' : 'http'}://${String(req.headers['x-forwarded-host'] ?? req.headers.host ?? `${HOST}:${PORT}`).split(',')[0].trim()}`;
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
function donePage(req: http.IncomingMessage, res: http.ServerResponse, ok: boolean) {
  const [title, text, back] = withLang(langOf(req), () => ok
    ? [t('Danke, deine Lizenz ist aktiv.'), t('Du kannst dieses Fenster schließen und in Plush weitermachen.'), t('Zu Plush')]
    : [t('Die Zahlung ist noch nicht bestätigt.'), t('Sobald Polar sie bestätigt, wird deine Lizenz von selbst aktiv. Du kannst dieses Fenster schließen.'), t('Zu Plush')]);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<!doctype html><html lang="${langOf(req)}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>html{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f0f10;color:#ededee;font:16px/1.5 system-ui,-apple-system,sans-serif}main{max-width:380px;padding:32px 24px;text-align:center}h1{font-size:22px;margin:0 0 8px;letter-spacing:-.02em}p{margin:0 0 24px;color:#a3a3a8}a{display:inline-block;padding:10px 18px;border-radius:10px;background:#ededee;color:#0f0f10;text-decoration:none;font-weight:600}</style>
<main><h1>${esc(title)}</h1><p>${esc(text)}</p><a href="/app">${esc(back)}</a></main></html>`);
}

/** /api/license (Stand), /api/license/checkout (Kauf starten), /api/license/done (Rückweg von Polar, ohne Anmeldung). */
async function licenseApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  req.resume();
  const p = url.pathname;
  if (p === '/api/license/done' && req.method === 'GET') {
    const sid = url.searchParams.get('checkout_id') ?? '';
    let ok = false;
    // Welches Team bezahlt hat, sagt Polar selbst (Metadaten des Kaufs), nicht der Aufrufer.
    if (licenseOn && validSession(sid)) try { const r = await checkSession(sid); ok = r.state === 'paid' && activate(r.team, r.license); } catch (e) { fail('Polar:', (e as Error).message); }
    return donePage(req, res, ok);
  }
  const h = req.headers.authorization;
  const email = h?.startsWith('Bearer ') ? await emailOf(h.slice(7)) : null;
  if (!email) return sendJson(res, 401, tr(req, 'Bitte melde dich an.'));
  let id = '';
  try { id = await teamFor(email); } catch { return sendJson(res, 503, tr(req, 'Dein Team konnte nicht geöffnet werden. Versuch es in ein paar Sekunden noch einmal.')); }
  const team = teamOf(id);
  if (p === '/api/license' && req.method === 'GET') {
    if (team && licenseOn) await settlePending(team);
    return sendData(res, 200, infoOf(team));
  }
  if (p === '/api/license/checkout' && req.method === 'POST') {
    if (!licenseOn || !team) return sendJson(res, 400, tr(req, 'Dieses Team braucht keine Lizenz.'));
    if (team.license) return sendData(res, 200, { ...infoOf(team), url: null });
    try {
      const s = await createCheckout({ team: team.id, email, origin: originOf(req) });
      team.pending = s.id; saveRegistry();
      return sendData(res, 200, { url: s.url });
    } catch (e) {
      fail('Polar:', (e as Error).message);
      return sendJson(res, 502, tr(req, 'Die Bezahlseite ließ sich gerade nicht öffnen. Versuch es gleich noch einmal.'));
    }
  }
  return sendJson(res, 404, tr(req, 'Nicht gefunden.'));
}

/** Teams anhalten, deren Testzeit abgelaufen ist: keine Automationen, keine Agenten-Rechner. */
function sweepLicenses() {
  for (const p of procs.values()) if (p.id && p.child && !licensed(p.id)) p.child.kill('SIGTERM');
}
if (licenseOn) setInterval(sweepLicenses, 5 * 60_000).unref();

// ---------- Weiterleitung ----------
const server = http.createServer(async (req, res) => {
  const lp = (req.url ?? '').split('?')[0];
  if (lp === '/api/license' || lp.startsWith('/api/license/')) return void licenseApi(req, res, new URL(req.url ?? '/', 'http://gateway')).catch(() => sendJson(res, 502, tr(req, 'Fehler beim Weiterreichen.')));
  if (req.method === 'POST' && (req.url ?? '').split('?')[0] === '/api/mail/inbound') return void inboundMail(req, res).catch(() => sendJson(res, 502, tr(req, 'Fehler beim Weiterreichen.')));
  if (req.method === 'POST' && (req.url ?? '').split('?')[0] === '/api/mcp/token') return void mcpToken(req, res).catch(() => sendJson(res, 502, tr(req, 'Fehler beim Weiterreichen.')));
  const tg = await route(req);
  if ('error' in tg) { req.resume(); return sendJson(res, tg.status, tg.error); }
  if (!licensed(tg.proc.id)) { req.resume(); return sendLocked(req, res, tg.proc.id); }
  try { await start(tg.proc); } catch { req.resume(); return sendJson(res, 503, tr(req, 'Dein Team startet gerade. Versuch es in ein paar Sekunden noch einmal.')); }
  const up = http.request({ host: '127.0.0.1', port: tg.proc.port, method: req.method, path: req.url, headers: req.headers }, (r) => {
    // Abgewiesen (z. B. aus einem Team entfernt): beim nächsten Mal neu nachsehen.
    if (r.statusCode === 403 && tg.email) known.delete(tg.email);
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => sendJson(res, 502, tr(req, 'Dein Team startet gerade neu. Versuch es in ein paar Sekunden noch einmal.')));
  res.on('close', () => up.destroy());
  req.pipe(up);
});

server.on('upgrade', async (req, socket, head) => {
  socket.on('error', () => socket.destroy());
  const tg = await route(req);
  if ('error' in tg) return socket.destroy();
  try { await start(tg.proc); } catch { return socket.destroy(); }
  const up = net.connect(tg.proc.port, '127.0.0.1', () => {
    let raw = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) raw += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
    up.write(raw + '\r\n');
    if (head.length) up.write(head);
    socket.pipe(up).pipe(socket);
  });
  up.on('error', () => socket.destroy());
  socket.on('close', () => up.destroy());
});

// Alle Teams laufen dauerhaft: Automationen, Telegram und LinkedIn-Abfragen brauchen den Prozess auch ohne offenen Browser.
for (const p of procs.values()) void start(p).catch((e) => { if (!(e instanceof Locked)) fail(`${p.id || 'Haupt-Team'} startet nicht:`, e.message); });
log(licenseOn ? `Lizenz an: ${(PRICE_CENTS / 100).toFixed(2)} € einmalig je Team, ${TRIAL_DAYS} Tage Testzeit` : 'Lizenz aus (POLAR_ACCESS_TOKEN oder POLAR_PRODUCT_ID fehlt): alle Teams laufen ohne Kauf.');
startHelpNotify(log);
if (!SUPA) log('Ohne SUPABASE_URL gibt es keine Anmeldung, alles geht an das Haupt-Team.');
server.listen(PORT, HOST, () => log(`läuft auf http://${HOST}:${PORT} · Haupt-Team auf ${FIRST_PORT} · ${teams.length} weitere Teams · neue Konten ${OPEN ? `bekommen ein eigenes Team (höchstens ${MAX})` : 'brauchen eine Einladung'}`));

const shutdown = () => {
  if (stopping) return;
  stopping = true;
  server.close();
  const kids = [...procs.values()].map((p) => p.child).filter((c): c is ChildProcess => !!c);
  for (const c of kids) c.kill('SIGTERM');
  const done = () => process.exit(0);
  let left = kids.length;
  if (!left) done();
  for (const c of kids) c.on('exit', () => { if (--left <= 0) done(); });
  setTimeout(() => { for (const c of kids) c.kill('SIGKILL'); done(); }, 8000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

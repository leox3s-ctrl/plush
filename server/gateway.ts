/**
 * Gateway for several teams on one server.
 *
 * Each team is a separate Plush process (server/index.ts) with its own data folder and its own port on
 * 127.0.0.1. The gateway accepts all requests (Caddy → PORT), detects the team and passes them through unchanged,
 * including server-sent events and WebSockets. The teams themselves still check sign-in completely.
 *
 * Which team?
 * - With sign-in (Bearer token or ?access_token=): the e-mail from the verified Supabase token.
 *   Operators (TEAMWERK_ALLOWED_EMAILS) → main team. Otherwise the team the address belongs to or that it was
 *   invited to. If there is none, the new account gets its own empty team.
 * - Claude (server/mcp.ts): access tokens (not JWTs) and codes/refresh tokens in the token exchange carry the team ID at the front.
 * - Without sign-in: webhooks (/api/hooks/<team>.<token>), QR codes for the phone (/api/pair/<team>.<code>), invite links (/api/invite/<team>.<code>), calls (/api/calls/<team>.<id>/…) and OAuth returns (state=<team>.<…>) carry the
 *   team ID at the front (server/tenant.ts). Incoming agent mails (/api/mail/inbound) go to the team that owns the
 *   recipient address (read from the teams' databases, server/agentmail.ts). Everything else
 *   (landing page, UI) goes to the main team.
 *
 * The main team is the original installation: same data folder (TEAMWERK_DATA), nothing moves.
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

const SUPA = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
const SECRET = process.env.SUPABASE_JWT_SECRET?.trim();
const OWNERS = (process.env.TEAMWERK_ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const PORT = Number(process.env.PORT ?? 4321);
const HOST = process.env.HOST ?? '127.0.0.1';
const MAIN_DATA = path.resolve(process.env.TEAMWERK_DATA ?? 'data');
const TEAMS_DIR = path.resolve(process.env.TEAMWERK_TEAMS_DIR ?? `${MAIN_DATA}-teams`);
const REGISTRY = path.join(TEAMS_DIR, 'teams.json');
/** At most this many additional teams: each is a separate process (around 200 MB) and can start agent computers. */
const MAX = Math.max(0, Number(process.env.TEAMWERK_MAX_TEAMS ?? 10));
/** New accounts get their own team. 0 = off, then only invited people get in (as before). */
const OPEN = process.env.TEAMWERK_OPEN_SIGNUP === '1'; // Others host it themselves (server/selfhost.ts); here only on request
const FIRST_PORT = Number(process.env.TEAMWERK_TEAM_PORT ?? PORT + 100);
const TSX = path.resolve('node_modules/.bin/tsx');

/** Old entries may still carry license/pending from the time licenses were sold; those are no longer read. */
type Team = { id: string; owner: string; port: number; createdAt: number };
type Proc = { id: string; port: number; data: string; child?: ChildProcess; ready?: Promise<void>; fails: number };

const log = (...a: unknown[]) => console.log('[gateway]', ...a);
const fail = (...a: unknown[]) => console.error('[gateway]', ...a);

// ---------- Team directory ----------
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

// ---------- Processes ----------
const main: Proc = { id: '', port: FIRST_PORT, data: MAIN_DATA, fails: 0 };
const procs = new Map<string, Proc>([['', main]]);
for (const t of teams) procs.set(t.id, { id: t.id, port: t.port, data: path.join(TEAMS_DIR, t.id), fails: 0 });
let stopping = false;

/** Environment of a team process. Additional teams inherit no keys and no subscription from the operator. */
function envFor(p: Proc): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(p.port), HOST: '127.0.0.1', TEAMWERK_DATA: p.data };
  delete env.TEAMWERK_TEAMS_DIR; delete env.TEAMWERK_MAX_TEAMS; delete env.TEAMWERK_OPEN_SIGNUP; delete env.TEAMWERK_TEAM_PORT;
  // Agent mail: all teams share the Resend domain; they check codes and duplicates against the other databases.
  env.TEAMWERK_MAIN_DATA = MAIN_DATA; env.AGENT_MAIL_TEAMS_DIR = TEAMS_DIR;
  if (!p.id) { delete env.TEAMWERK_TENANT; return env; }
  const t = teams.find((x) => x.id === p.id)!;
  for (const k of Object.keys(env)) if (/^(ANTHROPIC_|CLAUDE_)/.test(k) || k === 'SUPABASE_SERVICE_ROLE_KEY') delete env[k];
  return { ...env, TEAMWERK_TENANT: p.id, TEAMWERK_ALLOWED_EMAILS: t.owner, TEAMWERK_AUTOBUILD: '0' };
}

/** Waits until the process answers on its port. */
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
    // If it ran for more than a minute, it was not a startup failure: reset the counter.
    p.fails = Date.now() - started > 60_000 ? 1 : p.fails + 1;
    const wait = Math.min(60_000, 1000 * 2 ** Math.min(p.fails, 6));
    fail(`${tag} beendet (${sig ?? code}), Neustart in ${Math.round(wait / 1000)} s`);
    setTimeout(() => { if (!stopping) void start(p).catch(() => {}); }, wait);
  });
  p.ready = waitForPort(p.port).catch((e) => { p.ready = undefined; throw e; });
  return p.ready;
}

// ---------- Sign-in → team ----------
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

/** Members of a team (including invitations), straight from its database. */
function membersOf(p: Proc): string[] {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(p.data, 'db.json'), 'utf8'));
    return Array.isArray(d.members) ? d.members.map((m: any) => String(m?.email ?? '').toLowerCase()).filter(Boolean) : [];
  } catch { return []; }
}

const known = new Map<string, string>(); // e-mail → team ID ('' = main team)
const creating = new Map<string, Promise<string>>();
class Full extends Error {}

async function teamFor(email: string): Promise<string> {
  if (OWNERS.includes(email)) return '';
  const hit = known.get(email);
  if (hit !== undefined && procs.has(hit)) return hit;
  // Own team first, then invitations (main team, then the others).
  const own = teams.find((t) => t.owner === email);
  const found = own?.id ?? [...procs.values()].find((p) => membersOf(p).includes(email))?.id;
  if (found !== undefined) { known.set(email, found); return found; }
  if (!OPEN) return ''; // The main team then answers with "nicht freigeschaltet".
  let job = creating.get(email);
  if (!job) {
    job = (async () => {
      // An invitation from just now may not be in db.json yet (teams save with a slight delay).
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

/** Without sign-in: team ID at the front of the webhook token or OAuth state. Unknown → main team. */
const byPrefix = (secret: string | null | undefined) => {
  const id = secret?.includes('.') ? secret.split('.')[0] : '';
  return id && validId(id) && procs.has(id) ? id : '';
};

// ---------- Incoming agent mails ----------
const MAX_MAIL_BODY = 1_000_000;
async function inboundMail(req: http.IncomingMessage, res: http.ServerResponse) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > MAX_MAIL_BODY) return sendJson(res, 413, tr(req, 'Zu groß.')); chunks.push(c as Buffer); }
  const body = Buffer.concat(chunks);
  const targets = mailTargets(body.toString('utf8'), mailOwners([...procs.values()]));
  if (!targets.length) { res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); return void res.end('{}'); }
  // Each team checks the signature itself. If one fails, the gateway answers with its status, then Resend sends it
  // again; teams that already have it recognize the repeat by the email_id.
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
class BadPath extends Error {}
/** decodeURIComponent throws on broken escapes (%E0): then 400 instead of an unhandled error. */
const decodeSeg = (s: string) => { try { return decodeURIComponent(s); } catch { throw new BadPath(); } };
async function route(req: http.IncomingMessage): Promise<Target> {
  const url = new URL(req.url ?? '/', 'http://gateway');
  const p = url.pathname;
  if (p.startsWith('/api/hooks/')) return { proc: procs.get(byPrefix(decodeSeg(p.slice('/api/hooks/'.length))))! };
  if (p.startsWith('/api/calls/')) return { proc: procs.get(byPrefix(decodeSeg(p.slice('/api/calls/'.length).split('/')[0])))! };
  if (p.startsWith('/api/pair/')) return { proc: procs.get(byPrefix(decodeSeg(p.slice('/api/pair/'.length))))! };
  if (p.startsWith('/api/invite/')) return { proc: procs.get(byPrefix(decodeSeg(p.slice('/api/invite/'.length))))! };
  if (p === '/api/oauth/callback') return { proc: procs.get(byPrefix(url.searchParams.get('state')))! };
  // Invite link /app?einladung=<team>.<code>: the team serves the page with its preview tags (messengers).
  if (url.searchParams.has('einladung') && !p.startsWith('/api/')) return { proc: procs.get(byPrefix(url.searchParams.get('einladung')))! };
  const isApi = p.startsWith('/api/') || req.headers.upgrade?.toLowerCase() === 'websocket';
  if (!isApi) return { proc: main };
  const h = req.headers.authorization;
  const token = h?.startsWith('Bearer ') ? h.slice(7) : url.searchParams.get('access_token');
  // Not a Supabase JWT (those always start with eyJ): a token from Claude (server/mcp.ts) with the team ID at the front.
  if (token && !token.startsWith('eyJ')) return { proc: procs.get(byPrefix(token.trim()))! };
  const email = token ? await emailOf(token) : null;
  if (!email) return { proc: main }; // The main team answers with "Bitte melde dich an".
  try {
    return { proc: procs.get(await teamFor(email))!, email };
  } catch (e) {
    if (e instanceof Full) return { status: 503, error: tr(req, 'Gerade sind alle Plätze für neue Teams belegt. Versuch es später noch einmal.') };
    fail('Team nicht gefunden:', (e as Error).message);
    return { status: 502, error: tr(req, 'Dein Team konnte nicht geöffnet werden. Versuch es in ein paar Sekunden noch einmal.') };
  }
}

/** route() without throwing: broken addresses get 400, anything else 502 (instead of taking the gateway down). */
async function safeRoute(req: http.IncomingMessage): Promise<Target> {
  try { return await route(req); } catch (e) {
    if (e instanceof BadPath || e instanceof TypeError) return { status: 400, error: tr(req, 'Die Adresse ist ungültig.') };
    fail('Weiterleiten fehlgeschlagen:', (e as Error).message);
    return { status: 502, error: tr(req, 'Fehler beim Weiterreichen.') };
  }
}

/** Language of a team process without request context: header x-tw-lang (set by the UI), otherwise Accept-Language, otherwise German. */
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

// ---------- Claude: token exchange (server/mcp.ts) ----------
/** Code or refresh token are in the body and carry the team ID at the front. The body is small, so buffer it. */
async function mcpToken(req: http.IncomingMessage, res: http.ServerResponse) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 64_000) return sendJson(res, 413, tr(req, 'Zu groß.')); chunks.push(c as Buffer); }
  const body = Buffer.concat(chunks);
  const text = body.toString('utf8');
  let f: Record<string, unknown> = {};
  try { f = String(req.headers['content-type'] ?? '').includes('json') ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text)); } catch {}
  const p = procs.get(byPrefix(String(f.code ?? f.refresh_token ?? '')))!;
  try { await start(p); } catch { return sendJson(res, 503, tr(req, 'Team startet gerade.')); }
  const up = http.request({ host: '127.0.0.1', port: p.port, method: 'POST', path: req.url, headers: { ...req.headers, 'content-length': String(body.length) } }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => sendJson(res, 502, tr(req, 'Team nicht erreichbar.')));
  up.end(body);
}

// ---------- Forwarding ----------
async function forward(req: http.IncomingMessage, res: http.ServerResponse) {
  if (req.method === 'POST' && (req.url ?? '').split('?')[0] === '/api/mail/inbound') return void inboundMail(req, res).catch(() => sendJson(res, 502, tr(req, 'Fehler beim Weiterreichen.')));
  if (req.method === 'POST' && (req.url ?? '').split('?')[0] === '/api/mcp/token') return void mcpToken(req, res).catch(() => sendJson(res, 502, tr(req, 'Fehler beim Weiterreichen.')));
  const tg = await safeRoute(req);
  if ('error' in tg) { req.resume(); return sendJson(res, tg.status, tg.error); }
  try { await start(tg.proc); } catch { req.resume(); return sendJson(res, 503, tr(req, 'Dein Team startet gerade. Versuch es in ein paar Sekunden noch einmal.')); }
  const up = http.request({ host: '127.0.0.1', port: tg.proc.port, method: req.method, path: req.url, headers: req.headers }, (r) => {
    // Rejected (e.g. removed from a team): look it up again next time.
    if (r.statusCode === 403 && tg.email) known.delete(tg.email);
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => sendJson(res, 502, tr(req, 'Dein Team startet gerade neu. Versuch es in ein paar Sekunden noch einmal.')));
  res.on('close', () => up.destroy());
  req.pipe(up);
}
const server = http.createServer((req, res) => {
  forward(req, res).catch((e) => { fail('Weiterleiten fehlgeschlagen:', (e as Error).message); sendJson(res, 502, tr(req, 'Fehler beim Weiterreichen.')); });
});

server.on('upgrade', (req, socket, head) => {
  upgrade(req, socket, head).catch((e) => { fail('WebSocket fehlgeschlagen:', (e as Error).message); socket.destroy(); });
});
async function upgrade(req: http.IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) {
  socket.on('error', () => socket.destroy());
  const tg = await safeRoute(req);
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
}

// All teams run permanently: automations, Telegram and LinkedIn polling need the process even without an open browser.
for (const p of procs.values()) void start(p).catch((e) => { fail(`${p.id || 'Haupt-Team'} startet nicht:`, e.message); });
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
// One bad request must never take all teams down with it: log and carry on.
process.on('unhandledRejection', (e) => fail('Unbehandelter Fehler:', e instanceof Error ? e.stack ?? e.message : e));
process.on('SIGINT', shutdown);

/**
 * Connect Claude to Plush: an MCP server at /api/mcp (Streamable HTTP, stateless, responses as JSON).
 *
 * Sign-in via OAuth 2.1 as the MCP specification requires, so claude.ai, the Claude app and Claude Code
 * can add it as a custom connector:
 * - /.well-known/oauth-protected-resource(/api/mcp) and /.well-known/oauth-authorization-server describe the way.
 * - POST /api/mcp/register: dynamic registration. Stores nothing; only redirects back to Claude's callback
 *   (https://claude.ai/api/mcp/auth_callback, same on claude.com) and to programs on your own machine (localhost)
 *   are allowed, see allowedRedirect().
 * - /oauth/authorize is a page of the UI (web/src/claude.tsx): you sign in as usual and
 *   allow access. The page then fetches a one-time code via POST /api/mcp/authorize (signed in).
 * - POST /api/mcp/token exchanges a code (with PKCE) or refresh token for an access token.
 *
 * Codes and tokens carry the team ID at the front (tenant.ts), so the gateway can route them to the right team
 * without a Supabase sign-in. Only SHA-256 hashes are stored (db.mcpGrants). Claude always acts as the
 * member who allowed access, with that member's rights. Disconnect under Einstellungen → Claude verbinden.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { db, save, upsert, uid, actor, actorStore, isAdmin, mainThread, threadOf, type Member, type McpGrant, type Page, type Run } from './store.ts';
import { startRun, stopRun, decide, isBusy, taskBrief } from './runtime.ts';
import { originOf } from './oauth.ts';
import { authOn } from './auth.ts';
import { scoped, TENANT } from './tenant.ts';
import { t as tr } from './i18n/index.ts';

const ACCESS_TTL = 8 * 3600_000;
/** Absolute lifetime of an access grant from the moment it was allowed. A refresh doesn't extend it; after that, connect again in Claude. */
const REFRESH_TTL = 90 * 86400_000;
const CODE_TTL = 5 * 60_000;
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SCOPE = 'teamwerk';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const fresh = (kind: string) => scoped(`${kind}_${randomBytes(32).toString('base64url')}`);
const origin = (c: Context) => originOf(c.req.url, (n) => c.req.header(n));
const grants = () => (db.mcpGrants ??= []);

/* ---------------- Redirects ---------------- */
const EXTRA_HOSTS = (process.env.TEAMWERK_MCP_REDIRECT_HOSTS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
/** Claude's OAuth callback for custom connectors (claude.ai, the apps, and the same path on claude.com). */
const CLAUDE_CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
/**
 * Only Claude's callback and programs on your own machine (Claude Code listens on http://localhost:<port>/…).
 * Any other path on claude.ai would be enough for a code to end up somewhere it doesn't belong.
 * TEAMWERK_MCP_REDIRECT_HOSTS: further hosts (https) for your own clients.
 */
export function allowedRedirect(uri: string): boolean {
  let u: URL;
  try { u = new URL(uri); } catch { return false; }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:') return false;
  if (EXTRA_HOSTS.includes(u.hostname)) return true;
  return !u.search && CLAUDE_CALLBACKS.includes(`${u.origin}${u.pathname}`);
}
/** Name for the consent page and the list of connections. */
export function clientLabel(redirectUri: string, name?: string): string {
  try {
    const h = new URL(redirectUri).hostname;
    if (h === 'claude.ai' || h === 'claude.com') return 'Claude';
    if (['localhost', '127.0.0.1', '[::1]'].includes(h)) return /claude/i.test(name ?? '') ? 'Claude Code' : (name?.trim().slice(0, 40) || tr('Programm auf deinem Rechner'));
    return name?.trim().slice(0, 40) || h;
  } catch { return tr('Unbekannt'); }
}

/* ---------------- Codes (memory only, 5 minutes, single use) ---------------- */
type Code = { memberId: string; clientId: string; redirectUri: string; challenge: string; client: string; exp: number };
const codes = new Map<string, Code>();
const sweep = () => { const now = Date.now(); for (const [k, v] of codes) if (v.exp < now) codes.delete(k); };
const unscope = (s: string) => (TENANT && s.startsWith(TENANT + '.') ? s.slice(TENANT.length + 1) : s);

/** Member behind an access token. undefined = invalid. Without sign-in (local) there is no member, then null. */
function grantFor(token: string): { g: McpGrant; m: Member | null } | undefined {
  const h = hash(token);
  const now = Date.now();
  const g = grants().find((x) => sameHash(x.access, h));
  if (!g || g.accessExp < now) return undefined;
  const m = db.members.find((x) => x.id === g.memberId) ?? null;
  if (authOn && !m) return undefined; // Removed from the team.
  if (!g.lastUsedAt || now - g.lastUsedAt > 5 * 60_000) { g.lastUsedAt = now; save(); }
  return { g, m };
}

/* ---------------- Tools ---------------- */
type Args = Record<string, unknown>;
type Tool = { name: string; title: string; description: string; inputSchema: object; readOnly?: boolean; destructive?: boolean; run: (a: Args) => Promise<string> | string };
class UserError extends Error {}

const str = (v: unknown, max = 8000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const when = (ts: number) => new Date(ts).toLocaleString('de-DE', { timeZone: process.env.TZ || 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const by = () => `${actor()?.name ?? 'Du'} über Claude`; // m.by stays German

function findAgent(ref: unknown) {
  const r = str(ref, 200).toLowerCase();
  if (!r) throw new UserError('Sag, welcher Agent: Name oder ID (siehe list_agents).');
  const a = db.agents.find((x) => x.id.toLowerCase() === r) ?? db.agents.find((x) => x.name.toLowerCase() === r) ?? db.agents.find((x) => x.name.toLowerCase().startsWith(r));
  if (!a) throw new UserError(`Keinen Agenten „${str(ref, 60)}“ gefunden. Vorhanden: ${db.agents.map((x) => x.name).join(', ') || 'keine'}.`);
  return a;
}
const agentName = (id: string) => db.agents.find((a) => a.id === id)?.name ?? 'Agent';

function thread(agentId: string, ref: unknown) {
  const id = str(ref, 80);
  if (!id) return mainThread(agentId);
  const t = db.threads.find((x) => x.id === id && x.agentId === agentId) ?? (id === 't_' + agentId ? mainThread(agentId) : undefined);
  if (!t) throw new UserError('Dieses Gespräch gibt es bei dem Agenten nicht (siehe list_conversations).');
  return t;
}

function runReport(r: Run): string {
  const replies = db.messages.filter((m) => m.runId === r.id && m.from === 'agent').map((m) => m.text).filter(Boolean);
  const open = db.approvals.filter((a) => a.runId === r.id && a.status === 'open');
  const status = { running: 'arbeitet noch', waiting: 'wartet auf dich', done: 'fertig', error: 'mit Fehler beendet', stopped: 'angehalten' }[r.status];
  const lines = [`Lauf ${r.id} von ${agentName(r.agentId)}: ${status}. Gespräch: ${r.threadId ?? 't_' + r.agentId}.`];
  if (r.error) lines.push(`Fehler: ${r.error}`);
  if (r.steps.length) lines.push(`Schritte (${r.steps.length}): ${r.steps.slice(-8).map((s) => s.label).join(' · ')}`);
  if (replies.length) lines.push('', 'Antwort:', replies.join('\n\n'));
  if (open.length) lines.push('', 'Offen im Postfach (beantworten mit answer_inbox):', ...open.map(inboxLine));
  if (r.status === 'running') lines.push('', 'Frag später mit get_run nach.');
  return lines.join('\n');
}

function inboxLine(a: (typeof db.approvals)[number]) {
  const kind = { tool: 'Freigabe', action: 'Freigabe', question: 'Frage', hire: 'Neuer Agent' }[a.kind];
  const parts = [`- [${a.id}] ${kind} von ${agentName(a.agentId)}: ${a.title}`];
  if (a.detail) parts.push(`  ${short(a.detail.replace(/\s+/g, ' '), 400)}`);
  if (a.draft) parts.push(`  Entwurf${a.channel ? ` (${a.channel})` : ''}: ${short(a.draft, 1500)}`);
  if (a.options?.length) parts.push(`  Antwortvorschläge: ${a.options.join(' | ')}`);
  return parts.join('\n');
}

/** Waits until the run is no longer working or the time is up. */
async function settle(find: () => Run | undefined, ms: number): Promise<Run | undefined> {
  const until = Date.now() + ms;
  let r = find();
  while (Date.now() < until && (!r || r.status === 'running')) { await new Promise((ok) => setTimeout(ok, 700)); r = find(); }
  return r;
}

const WAIT_MAX = 110;
const TOOLS: Tool[] = [
  {
    name: 'list_agents', title: 'Agenten auflisten', readOnly: true,
    description: 'Alle Agenten in Plush mit Name, Rolle, ID und ob sie gerade arbeiten.',
    inputSchema: { type: 'object', properties: {} },
    run: () => db.agents.length
      ? db.agents.map((a) => `- ${a.name} (${a.id})${a.isChief ? ' · Koordination' : ''}: ${a.role || 'ohne Rolle'} · ${isBusy(a.id) ? 'arbeitet gerade' : 'frei'}`).join('\n')
      : 'Es gibt noch keine Agenten.',
  },
  {
    name: 'send_message', title: 'Agenten etwas sagen',
    description: 'Schickt einem Agenten eine Nachricht oder einen Auftrag, wie im Chat von Plush. Er arbeitet damit selbstständig (mit seinen Verbindungen und Werkzeugen). Standardmäßig wartet das Werkzeug auf die Antwort. Arbeitet der Agent gerade, kommt die Nachricht danach dran. Was er nur mit Freigabe tun darf, landet im Postfach (list_inbox).',
    inputSchema: { type: 'object', properties: {
      agent: { type: 'string', description: 'Name oder ID des Agenten' },
      text: { type: 'string', description: 'Die Nachricht' },
      conversation_id: { type: 'string', description: 'Optional: Gespräch (aus list_conversations). Ohne: Hauptgespräch.' },
      wait_seconds: { type: 'number', description: `Wie lange auf die Antwort warten, 0 bis ${WAIT_MAX}. Standard 60.` },
    }, required: ['agent', 'text'] },
    run: async (a) => {
      const agent = findAgent(a.agent);
      const text = str(a.text);
      if (!text) throw new UserError('Die Nachricht ist leer.');
      const t = thread(agent.id, a.conversation_id);
      const since = Date.now();
      const run = startRun(agent.id, text, { trigger: 'chat', threadId: t.id, by: by(), queue: true });
      const find = () => run ? db.runs.find((r) => r.id === run.id)
        : db.runs.find((r) => r.agentId === agent.id && r.threadId === t.id && r.startedAt >= since && db.messages.some((m) => m.runId === r.id && m.from === 'user' && m.text === text));
      const wait = Math.max(0, Math.min(WAIT_MAX, Number(a.wait_seconds ?? 60) || 0)) * 1000;
      const r = await settle(find, wait);
      if (!r) return `${agent.name} arbeitet gerade an etwas anderem. Deine Nachricht ist eingereiht und kommt danach dran. Lies die Antwort später mit read_conversation (Gespräch ${t.id}).`;
      return runReport(r);
    },
  },
  {
    name: 'start_task', title: 'Aufgabe starten',
    description: 'Gibt Plush eine größere Aufgabe mit klarem Endergebnis. Sie bekommt ein eigenes Gespräch; der Agent plant selbst und kann an andere Agenten übergeben. Ohne Agent übernimmt die Koordination. Wartet nicht auf das Ergebnis: Stand mit get_run oder read_conversation.',
    inputSchema: { type: 'object', properties: {
      goal: { type: 'string', description: 'Was am Ende rauskommen soll' },
      agent: { type: 'string', description: 'Optional: Name oder ID des Agenten' },
    }, required: ['goal'] },
    run: async (a) => {
      const goal = str(a.goal, 4000);
      if (!goal) throw new UserError('Beschreib, was am Ende rauskommen soll.');
      const agent = a.agent ? findAgent(a.agent) : db.agents.find((x) => x.isChief) ?? db.agents[0];
      if (!agent) throw new UserError('Es gibt noch keinen Agenten.');
      mainThread(agent.id);
      const now = Date.now();
      const line = goal.split('\n').find((l) => l.trim())!.trim();
      const title = line.length > 60 ? line.slice(0, 59).replace(/\s+\S*$/, '') + ' …' : line;
      const t = { id: uid('t_'), agentId: agent.id, title, task: { goal, createdAt: now }, createdAt: now, updatedAt: now };
      upsert('threads', t);
      const busy = isBusy(agent.id);
      const run = startRun(agent.id, goal, { trigger: 'chat', threadId: t.id, by: by(), queue: true, context: taskBrief(agent) });
      return `Aufgabe „${title}“ an ${agent.name} gegeben${busy ? ' (startet, sobald die laufende Arbeit fertig ist)' : ''}. Gespräch: ${t.id}${run ? `, Lauf: ${run.id}` : ''}.`;
    },
  },
  {
    name: 'get_run', title: 'Stand eines Laufs', readOnly: true,
    description: 'Stand, Schritte und Antwort eines Laufs (ID aus send_message oder start_task). Optional kurz warten, bis er fertig ist.',
    inputSchema: { type: 'object', properties: {
      run_id: { type: 'string' },
      wait_seconds: { type: 'number', description: `0 bis ${WAIT_MAX}, Standard 0` },
    }, required: ['run_id'] },
    run: async (a) => {
      const id = str(a.run_id, 80);
      if (!db.runs.some((r) => r.id === id)) throw new UserError('Diesen Lauf gibt es nicht (mehr).');
      const r = await settle(() => db.runs.find((x) => x.id === id), Math.max(0, Math.min(WAIT_MAX, Number(a.wait_seconds ?? 0) || 0)) * 1000);
      return runReport(r!);
    },
  },
  {
    name: 'list_conversations', title: 'Gespräche auflisten', readOnly: true,
    description: 'Gespräche (Chats und Aufgaben) eines Agenten oder aller Agenten, neueste zuerst.',
    inputSchema: { type: 'object', properties: { agent: { type: 'string', description: 'Optional: Name oder ID' }, limit: { type: 'number', description: 'Standard 20' } } },
    run: (a) => {
      const agentId = a.agent ? findAgent(a.agent).id : undefined;
      const list = db.threads.filter((t) => !agentId || t.agentId === agentId).sort((x, y) => y.updatedAt - x.updatedAt).slice(0, Math.max(1, Math.min(100, Number(a.limit ?? 20) || 20)));
      if (!list.length) return 'Keine Gespräche.';
      return list.map((t) => `- [${t.id}] ${agentName(t.agentId)}: ${t.title}${t.main ? ' (Hauptgespräch)' : ''}${t.task ? ' · Aufgabe' : ''} · zuletzt ${when(t.updatedAt)}`).join('\n');
    },
  },
  {
    name: 'read_conversation', title: 'Gespräch lesen', readOnly: true,
    description: 'Die letzten Nachrichten eines Gesprächs mit einem Agenten. Ohne conversation_id: sein Hauptgespräch.',
    inputSchema: { type: 'object', properties: {
      agent: { type: 'string', description: 'Name oder ID' },
      conversation_id: { type: 'string' },
      limit: { type: 'number', description: 'Standard 20, höchstens 100' },
    }, required: ['agent'] },
    run: (a) => {
      const agent = findAgent(a.agent);
      const t = thread(agent.id, a.conversation_id);
      const n = Math.max(1, Math.min(100, Number(a.limit ?? 20) || 20));
      const msgs = db.messages.filter((m) => m.agentId === agent.id && !m.groupId && threadOf(m) === t.id).slice(-n);
      if (!msgs.length) return `Noch keine Nachrichten in „${t.title}“.`;
      const who = (m: (typeof msgs)[number]) => (m.from === 'agent' ? agent.name : m.from === 'user' ? (m.by ?? 'Mensch') : m.from === 'handoff' ? 'Übergabe' : 'Plush');
      return [`${agent.name} · ${t.title} (${t.id})`, ...msgs.map((m) => `\n[${when(m.ts)}] ${who(m)}${m.runId ? ` (Lauf ${m.runId})` : ''}:\n${short(m.text, 6000)}`)].join('\n');
    },
  },
  {
    name: 'list_inbox', title: 'Postfach ansehen', readOnly: true,
    description: 'Offene Freigaben und Fragen der Agenten (das Postfach in Plush).',
    inputSchema: { type: 'object', properties: {} },
    run: () => {
      const open = db.approvals.filter((a) => a.status === 'open');
      return open.length ? open.map(inboxLine).join('\n') : 'Das Postfach ist leer.';
    },
  },
  {
    name: 'answer_inbox', title: 'Postfach beantworten', destructive: true,
    description: 'Gibt eine Freigabe frei oder lehnt sie ab, oder beantwortet eine Frage eines Agenten. Freigeben lässt den Agenten die Aktion wirklich ausführen (z. B. eine Mail senden). Was etwas löscht oder überschreibt, kann nur in Plush freigegeben werden, hier nur abgelehnt. Frag den Menschen vorher, wenn du nicht sicher bist.',
    inputSchema: { type: 'object', properties: {
      id: { type: 'string', description: 'ID aus list_inbox' },
      decision: { type: 'string', enum: ['approve', 'deny'], description: 'approve = freigeben bzw. antworten, deny = ablehnen bzw. überspringen' },
      answer: { type: 'string', description: 'Bei Fragen: die Antwort. Bei Freigaben optional ein Hinweis.' },
    }, required: ['id', 'decision'] },
    run: (a) => {
      // Deleting or overwriting is approved only in Plush itself (same as Telegram and the phone); declining works here.
      const pending = db.approvals.find((x) => x.id === str(a.id, 80));
      if (a.decision === 'approve' && pending?.status === 'open' && pending.kind !== 'question' && pending.effect === 'destructive')
        throw new UserError('Dabei wird etwas gelöscht oder überschrieben. Das kann der Mensch nur in Plush freigeben, nicht über Claude. Ablehnen geht hier (decision: deny).');
      const ap = decide(str(a.id, 80), a.decision === 'approve' ? 'approve' : 'deny', { answer: str(a.answer, 4000) || undefined, by: by() });
      if (!ap) throw new UserError('Diese Anfrage ist nicht mehr offen.');
      return `Erledigt: ${ap.title} (${ap.status === 'approved' ? 'freigegeben' : ap.status === 'answered' ? 'beantwortet' : 'abgelehnt'}).`;
    },
  },
  {
    name: 'stop_agent', title: 'Agenten anhalten', destructive: true,
    description: 'Hält die laufende Arbeit eines Agenten an und verwirft, was bei ihm noch wartet.',
    inputSchema: { type: 'object', properties: { agent: { type: 'string' } }, required: ['agent'] },
    run: (a) => { const agent = findAgent(a.agent); const n = stopRun(agent.id); return `${agent.name} ist angehalten${n ? `, ${n} wartende Aufträge verworfen` : ''}.`; },
  },
  {
    name: 'list_knowledge', title: 'Wissen auflisten', readOnly: true,
    description: 'Seiten im Wissen von Plush (gemeinsames Gedächtnis der Agenten).',
    inputSchema: { type: 'object', properties: {} },
    run: () => db.pages.length ? db.pages.map((p) => `- [${p.id}] ${p.title} · ${p.body.length} Zeichen · geändert ${when(p.updatedAt)}`).join('\n') : 'Das Wissen ist leer.',
  },
  {
    name: 'read_knowledge', title: 'Wissensseite lesen', readOnly: true,
    description: 'Inhalt einer Wissensseite (Markdown). ID oder Titel.',
    inputSchema: { type: 'object', properties: { page: { type: 'string', description: 'ID oder Titel' } }, required: ['page'] },
    run: (a) => { const p = findPage(a.page); return `# ${p.title} (${p.id})\n\n${p.body || '(leer)'}`; },
  },
  {
    name: 'write_knowledge', title: 'Wissen schreiben',
    description: 'Legt eine Wissensseite an oder ersetzt den Inhalt einer bestehenden (Markdown). Alle Agenten lesen das Wissen. Zum Ergänzen erst read_knowledge, dann den ganzen Text schicken.',
    inputSchema: { type: 'object', properties: {
      page: { type: 'string', description: 'Optional: ID oder Titel einer bestehenden Seite. Ohne: neue Seite.' },
      title: { type: 'string', description: 'Titel (bei neuen Seiten nötig)' },
      body: { type: 'string', description: 'Der komplette Inhalt' },
    }, required: ['body'] },
    run: (a) => {
      const body = typeof a.body === 'string' ? a.body.slice(0, 200_000) : '';
      const title = str(a.title, 80);
      if (a.page) {
        const p = findPage(a.page);
        if (title) p.title = title;
        p.body = body; p.updatedBy = by(); p.updatedAt = Date.now();
        upsert('pages', p);
        return `Seite „${p.title}“ (${p.id}) gespeichert.`;
      }
      if (!title) throw new UserError('Eine neue Seite braucht einen Titel.');
      const p: Page = { id: uid('p_'), title, body, updatedAt: Date.now(), updatedBy: by(), notes: [] };
      upsert('pages', p);
      return `Neue Seite „${p.title}“ (${p.id}) angelegt.`;
    },
  },
];

function findPage(ref: unknown): Page {
  const r = str(ref, 200).toLowerCase();
  const p = db.pages.find((x) => x.id.toLowerCase() === r) ?? db.pages.find((x) => x.title.toLowerCase() === r) ?? db.pages.find((x) => x.title.toLowerCase().includes(r));
  if (!r || !p) throw new UserError('Diese Wissensseite gibt es nicht (siehe list_knowledge).');
  return p;
}

const INSTRUCTIONS = `Plush ist ein Team aus KI-Agenten, die für den Menschen arbeiten (mit eigenen Verbindungen wie Mail, Kalender, LinkedIn und einem eigenen Rechner).
Du handelst hier im Namen des angemeldeten Menschen. Typischer Ablauf: list_agents, dann send_message an den passenden Agenten (wartet auf die Antwort) oder start_task für größere Aufgaben.
Freigaben und Fragen der Agenten stehen im Postfach (list_inbox). Gib Aktionen mit Außenwirkung (Mails, Nachrichten, Käufe) nur frei, wenn der Mensch das ausdrücklich will.`;

/* ---------------- JSON-RPC ---------------- */
type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: any };
const ok = (id: Rpc['id'], result: unknown) => ({ jsonrpc: '2.0', id, result });
const err = (id: Rpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

async function handle(msg: Rpc): Promise<object | null> {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return err(msg?.id, -32600, 'Ungültige Anfrage');
  const isNote = msg.id === undefined || msg.id === null;
  if (isNote) return null; // notifications/initialized, cancelled …: nothing to do.
  switch (msg.method) {
    case 'initialize': {
      const want = String(msg.params?.protocolVersion ?? '');
      return ok(msg.id, {
        protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'teamwerk', title: 'Plush', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping': return ok(msg.id, {});
    case 'tools/list':
      return ok(msg.id, { tools: TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema,
        annotations: { title: t.title, readOnlyHint: !!t.readOnly, destructiveHint: !!t.destructive, openWorldHint: !t.readOnly } })) });
    case 'tools/call': {
      const t = TOOLS.find((x) => x.name === msg.params?.name);
      if (!t) return err(msg.id, -32602, `Unbekanntes Werkzeug: ${String(msg.params?.name)}`);
      const args = msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {};
      try {
        const text = await t.run(args);
        return ok(msg.id, { content: [{ type: 'text', text }] });
      } catch (e) {
        if (!(e instanceof UserError)) console.error(`[mcp] ${t.name}:`, e);
        return ok(msg.id, { content: [{ type: 'text', text: e instanceof UserError ? e.message : tr('Da ist in Plush etwas schiefgelaufen.') }], isError: true });
      }
    }
    case 'resources/list': return ok(msg.id, { resources: [] });
    case 'prompts/list': return ok(msg.id, { prompts: [] });
    default: return err(msg.id, -32601, `Unbekannte Methode: ${msg.method}`);
  }
}

/* ---------------- HTTP ---------------- */
const noStore = { 'cache-control': 'no-store' };
const metaUrl = (c: Context) => `${origin(c)}/.well-known/oauth-protected-resource/api/mcp`;
const oauthErr = (c: Context, error: string, description: string, status: 400 | 401 = 400) => c.json({ error, error_description: description }, status, noStore);

/** Routes on the app (outside /api: metadata) and on the API (/api/mcp…). */
export function mountMcp(app: Hono, api: Hono) {
  const resourceMeta = (c: Context) => c.json({
    resource: `${origin(c)}/api/mcp`, authorization_servers: [origin(c)], scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'], resource_name: 'Plush',
  }, 200, { 'cache-control': 'public, max-age=300', 'access-control-allow-origin': '*' });
  const serverMeta = (c: Context) => {
    const o = origin(c);
    return c.json({
      issuer: o, authorization_endpoint: `${o}/oauth/authorize`, token_endpoint: `${o}/api/mcp/token`, registration_endpoint: `${o}/api/mcp/register`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'], scopes_supported: [SCOPE],
    }, 200, { 'cache-control': 'public, max-age=300', 'access-control-allow-origin': '*' });
  };
  app.get('/.well-known/oauth-protected-resource', resourceMeta);
  app.get('/.well-known/oauth-protected-resource/api/mcp', resourceMeta);
  app.get('/.well-known/oauth-authorization-server', serverMeta);
  app.get('/.well-known/oauth-authorization-server/api/mcp', serverMeta);
  app.get('/.well-known/openid-configuration', serverMeta);

  // Dynamic registration: store nothing, only check the redirect.
  api.post('/mcp/register', async (c) => {
    const b = await c.req.json().catch(() => null);
    const uris = Array.isArray(b?.redirect_uris) ? b.redirect_uris.map(String) : [];
    if (!uris.length) return c.json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris fehlt.' }, 400, noStore);
    const bad = uris.find((u: string) => !allowedRedirect(u));
    if (bad) return c.json({ error: 'invalid_redirect_uri', error_description: `Rückweg nicht erlaubt: ${bad}. Plush verbindet sich nur mit Claude und Programmen auf dem eigenen Rechner.` }, 400, noStore);
    const name = String(b?.client_name ?? '').slice(0, 60);
    return c.json({
      client_id: 'tw-' + Buffer.from(JSON.stringify({ n: name })).toString('base64url'), client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name || undefined, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    }, 201, noStore);
  });

  // What the consent page shows: which account and which team access is given for.
  api.get('/mcp/consent', (c) => {
    const m = actor();
    return c.json({ team: db.settings.workspace || 'Plush', name: m?.name, email: m?.email, days: REFRESH_TTL / 86400_000 }, 200, noStore);
  });

  // The consent page (signed in) fetches the code here.
  api.post('/mcp/authorize', async (c) => {
    const b = await c.req.json().catch(() => ({}));
    const redirectUri = String(b.redirect_uri ?? '');
    const clientId = String(b.client_id ?? '');
    if (!clientId || !allowedRedirect(redirectUri)) return c.json({ error: tr('Dieser Zugriff kommt nicht von Claude. Plush verbindet sich nur mit Claude und Programmen auf deinem eigenen Rechner.') }, 400);
    if (b.response_type !== 'code') return c.json({ error: tr('Nicht unterstützt (response_type).') }, 400);
    if (b.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(String(b.code_challenge ?? ''))) return c.json({ error: tr('Die Anfrage von Claude ist unvollständig (PKCE fehlt). Versuch es dort noch einmal.') }, 400);
    let name = '';
    try { name = JSON.parse(Buffer.from(clientId.replace(/^tw-/, ''), 'base64url').toString()).n ?? ''; } catch {}
    const url = new URL(redirectUri);
    if (b.deny) {
      url.searchParams.set('error', 'access_denied');
    } else {
      sweep();
      const secret = randomBytes(32).toString('base64url');
      codes.set(secret, { memberId: actor()?.id ?? '', clientId, redirectUri, challenge: String(b.code_challenge), client: clientLabel(redirectUri, name), exp: Date.now() + CODE_TTL });
      url.searchParams.set('code', scoped(secret));
    }
    if (b.state) url.searchParams.set('state', String(b.state));
    return c.json({ redirect: url.toString() });
  });

  api.post('/mcp/token', async (c) => {
    const type = c.req.header('content-type') ?? '';
    const raw = type.includes('application/json') ? await c.req.json().catch(() => ({})) : Object.fromEntries(new URLSearchParams(await c.req.text().catch(() => '')));
    const f = (k: string) => String((raw as any)[k] ?? '');
    const issue = (g: McpGrant) => {
      const access = fresh('twa'), refresh = fresh('twr');
      const now = Date.now();
      // Fixed end from the moment access was allowed: refreshing rotates the tokens but never moves the end.
      const end = g.createdAt + REFRESH_TTL;
      g.access = hash(access); g.accessExp = Math.min(now + ACCESS_TTL, end);
      g.refresh = hash(refresh); g.refreshExp = end;
      save();
      return c.json({ access_token: access, token_type: 'Bearer', expires_in: Math.max(1, Math.floor((g.accessExp - now) / 1000)), refresh_token: refresh, scope: SCOPE }, 200, noStore);
    };
    if (f('grant_type') === 'authorization_code') {
      sweep();
      const key = unscope(f('code'));
      const code = codes.get(key);
      codes.delete(key);
      if (!code) return oauthErr(c, 'invalid_grant', 'Der Code ist abgelaufen oder wurde schon benutzt.');
      if (f('redirect_uri') && f('redirect_uri') !== code.redirectUri) return oauthErr(c, 'invalid_grant', 'redirect_uri passt nicht.');
      if (f('client_id') && f('client_id') !== code.clientId) return oauthErr(c, 'invalid_grant', 'client_id passt nicht.');
      const verifier = f('code_verifier');
      if (!verifier || createHash('sha256').update(verifier).digest('base64url') !== code.challenge) return oauthErr(c, 'invalid_grant', 'PKCE stimmt nicht.');
      if (authOn && !db.members.some((m) => m.id === code.memberId)) return oauthErr(c, 'invalid_grant', 'Das Konto gibt es in diesem Team nicht mehr.');
      const g: McpGrant = { id: uid('mcp_'), memberId: code.memberId, client: code.client, createdAt: Date.now(), access: '', accessExp: 0, refresh: '', refreshExp: 0 };
      grants().push(g);
      return issue(g);
    }
    if (f('grant_type') === 'refresh_token') {
      const h = hash(f('refresh_token'));
      const g = grants().find((x) => sameHash(x.refresh, h));
      if (!g || Math.min(g.refreshExp, g.createdAt + REFRESH_TTL) < Date.now()) return oauthErr(c, 'invalid_grant', 'Die Verbindung ist abgelaufen oder wurde getrennt. Verbinde Plush in Claude neu.');
      if (authOn && !db.members.some((m) => m.id === g.memberId)) return oauthErr(c, 'invalid_grant', 'Das Konto gibt es in diesem Team nicht mehr.');
      return issue(g);
    }
    return oauthErr(c, 'unsupported_grant_type', 'Nur authorization_code und refresh_token.');
  });

  // View and disconnect your own connections (Einstellungen → Claude verbinden). Admins see all in the team.
  api.get('/mcp/grants', (c) => {
    const me = actor()?.id ?? '';
    const list = grants().filter((g) => isAdmin() || g.memberId === me).filter((g) => g.refreshExp > Date.now());
    return c.json({ grants: list.map((g) => ({ id: g.id, client: g.client, createdAt: g.createdAt, lastUsedAt: g.lastUsedAt, mine: g.memberId === me, who: db.members.find((m) => m.id === g.memberId)?.name })) });
  });
  api.delete('/mcp/grants/:id', (c) => {
    const me = actor()?.id ?? '';
    const g = grants().find((x) => x.id === c.req.param('id'));
    if (!g || (!isAdmin() && g.memberId !== me)) return c.json({ error: tr('Diese Verbindung gibt es nicht mehr.') }, 404);
    db.mcpGrants = grants().filter((x) => x !== g);
    save();
    return c.json({ ok: true });
  });

  // The MCP endpoint itself.
  const challenge = (c: Context, why: string) => {
    c.header('WWW-Authenticate', `Bearer resource_metadata="${metaUrl(c)}"${why ? `, error="invalid_token", error_description="${why}"` : ''}`);
    return c.json({ error: why || 'Anmeldung nötig.' }, 401, noStore);
  };
  api.get('/mcp', (c) => c.text('', 405, { allow: 'POST' }));
  api.delete('/mcp', (c) => c.body(null, 204));
  api.post('/mcp', async (c) => {
    const h = c.req.header('authorization');
    if (!h?.startsWith('Bearer ')) return challenge(c, '');
    const who = grantFor(h.slice(7).trim());
    if (!who) return challenge(c, 'Token ungültig oder abgelaufen');
    let body: unknown;
    try { body = await c.req.json(); } catch { return c.json(err(null, -32700, 'Nicht lesbar'), 400); }
    const exec = async () => {
      if (Array.isArray(body)) {
        const out = (await Promise.all(body.map((m) => handle(m)))).filter(Boolean);
        return out.length ? c.json(out) : c.body(null, 202);
      }
      const out = await handle(body as Rpc);
      return out ? c.json(out) : c.body(null, 202);
    };
    return who.m ? actorStore.run(who.m, exec) : exec();
  });
}

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, randomBytes } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { scoped, apiKeyOnly } from './tenant.ts';
import type { LiSettings, LiSession } from './linkedin.ts';
import { t as tr, currentLang } from './i18n/index.ts';

export const DATA = path.resolve(process.env.TEAMWERK_DATA ?? 'data');
fs.mkdirSync(path.join(DATA, 'workspaces'), { recursive: true });
const FILE = path.join(DATA, 'db.json');
const SECRETS = path.join(DATA, 'secrets.json');

/** Widget data for a tool call (server/stepcard.ts). Optional: older steps have none and render as a line. */
export type StepCard =
  | { kind: 'mail'; op: 'send' | 'draft'; to?: string; subject?: string; preview?: string; via?: string; reply?: boolean }
  | { kind: 'search'; query: string; links?: { title: string; url: string }[] }
  | { kind: 'web'; url: string; title?: string }
  /** path relative to the agent's workspace when it lies inside, else the bare file name. */
  | { kind: 'file'; path: string; op: 'write' | 'edit'; add?: number; del?: number }
  /** Telegram, LinkedIn, WhatsApp. op names what it is when it isn't a plain message (Kontaktanfrage, Kommentar, Beitrag). */
  | { kind: 'message'; channel: string; op?: string; to?: string; preview: string; later?: number };
/** ok: false once the result says it failed or was not approved; missing while running and on older steps. */
export type Step = { tool: string; label: string; ts: number; card?: StepCard; ok?: boolean };
export type Attachment =
  | { kind: 'approval'; id: string; text: string }
  | { kind: 'handoff'; agentId: string; text: string }
  /** note: the noted text itself (newer messages only). */
  | { kind: 'memory'; pageId: string; text: string; note?: string }
  /** path is relative to the agent's workspace, posix separators. */
  | { kind: 'file'; name: string; path: string }
  /** Voice message (mp3 in the working folder); the message text is the transcription. */
  | { kind: 'voice'; path: string; ms: number }
  /** name, cadence and nextAt only on newer messages; text stays "name · cadence" for older clients. */
  | { kind: 'routine'; id: string; text: string; name?: string; cadence?: string; nextAt?: number; agentId?: string }
  /** A saved run that someone gave this agent as context (POST /runs/:id/share). agentId: who did the run. */
  | { kind: 'run'; runId: string; title: string; agentId: string }
  /** "Verbinden" card (offer_connection, server/offer.ts). Without catalogId: no ready-made service, custom MCP address. */
  | { kind: 'connect'; text: string; name: string; state: 'new' | 'grant' | 'missing'; catalogId?: string; why?: string };
export type Agent = {
  id: string; name: string; role: string; instructions: string; box: string; color: string;
  model: string; tools: string[]; connectors: string[]; alwaysAllow: string[]; starters: string[];
  isChief?: boolean; sessionId?: string; createdAt: number;
  /** Pinned at the top of the sidebar. */
  pinned?: boolean;
  /** Its own Freiraum; if missing, the team's applies (settings.mode). */
  mode?: Mode;
  /** Part before the @ of its own e-mail address (server/agentmail.ts). Missing while agent e-mail is off. */
  mailName?: string;
  /** Look of the plush figure (web/src/look.ts). Missing = default: oval eyes, no mouth. There are deliberately no ears. */
  look?: Look;
};
/** Selectable parts of the plush figure. The lists here and in web/src/look.ts belong together. */
export const LOOK_OPTS = {
  eyes: ['oval', 'button', 'big', 'happy', 'sleepy'],
  mouth: ['none', 'smile', 'cat', 'o'],
  extra: ['none', 'bow', 'beanie', 'crown', 'flower', 'glasses', 'phones'],
  fur: ['fluffy', 'smooth', 'shaggy'],
} as const;
export type Look = { [K in keyof typeof LOOK_OPTS]?: (typeof LOOK_OPTS)[K][number] } & { cheeks?: boolean };
/** Only accept known values; default values are dropped so the stored object stays small. */
export function cleanLook(v: unknown): Look | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, list] of Object.entries(LOOK_OPTS)) {
    const x = (v as any)[k];
    if (typeof x === 'string' && (list as readonly string[]).includes(x) && x !== list[0]) out[k] = x;
  }
  if ((v as any).cheeks === true) out.cheeks = true;
  return Object.keys(out).length ? (out as Look) : undefined;
}
/**
 * Freiraum: how much an agent may do without you. Each level may do everything the previous one does.
 * ask: only reading and research are free · edits: plus files in its own folder ·
 * auto: plus a Prüfer decides on commands and connections by your rules · full: everything, including outward.
 */
export type Mode = 'ask' | 'edits' | 'auto' | 'full';
export const MODES: Mode[] = ['ask', 'edits', 'auto', 'full'];
export const isMode = (v: unknown): v is Mode => MODES.includes(v as Mode);
export const MODE_LABEL: Record<Mode, string> = { ask: 'Fragen', edits: 'Dateien frei', auto: 'Auto', full: 'Freie Hand' };
/** A step in a task's plan. who: name of the colleague the step was handed to. */
export type PlanStep = { text: string; status: 'todo' | 'doing' | 'done' | 'skip'; who?: string };
/**
 * A task: the human only describes the end result, the agent clarifies what's missing and plans the way (set_plan).
 * rounds: how often results from colleagues have already come back (brake against endless hand-offs).
 */
export type Task = { goal: string; plan?: PlanStep[]; rounds?: number; createdAt: number };
/** A conversation with one agent. Each has its own model session, so contexts stay apart.
 *  The main thread (main: true) also receives hand-offs; messages without threadId belong to it. */
export type Thread = { id: string; agentId: string; title: string; main?: boolean; routineId?: string; sessionId?: string; createdAt: number; updatedAt: number;
  /** Tokens the model read as context on its last call in this thread (input + cache). Grows with every turn. */
  ctx?: number;
  /** Fixed base load of every message in this conversation (system prompt with knowledge, tools, connections), measured at the end of the last run.
   *  A new conversation doesn't change it; Claude Code summarizes the history itself (CTX_WINDOW in runtime.ts). */
  ctxBase?: { total: number; prompt: number; tools: number; top: { name: string; tokens: number }[] };
  /** Telegram chat this conversation belongs to (chat via Telegram). */
  tgChat?: string;
  /** Hidden thread of one member in a group chat: the agent's own session for that group. */
  groupId?: string;
  /** LinkedIn conversation (urn:li:msg_conversation:…) whose new messages arrive here (server/linkedin-watch.ts). */
  liConv?: string;
  /** Conversation that was created as a "Neue Aufgabe": goal and plan. */
  task?: Task;
  /** E-mail thread to the agent's own address (server/agentmail.ts); value = address of the other party. */
  mailConv?: string };
export type Message = {
  id: string; agentId: string; from: 'user' | 'agent' | 'system' | 'handoff'; by?: string;
  text: string; ts: number; runId?: string; steps?: Step[]; attachments?: Attachment[]; error?: boolean; threadId?: string;
  /** Emoji the agent reacted with instead of answering (only on user messages). */
  reaction?: string;
  /** A scheduled message (schedule_message) has arrived: the apps show a notification for it. */
  reminder?: boolean;
  /** Message in a group chat. User messages there have agentId ''. */
  groupId?: string;
  /** Reply to an earlier message: ID, who wrote it, and a short excerpt for the quote in the bubble. */
  reply?: { id: string; who: string; text: string };
};
export type Run = {
  id: string; agentId: string; trigger: 'chat' | 'routine' | 'webhook' | 'handoff' | 'group'; title: string;
  status: 'running' | 'waiting' | 'done' | 'error' | 'stopped'; startedAt: number; endedAt?: number;
  costUsd?: number; tokens?: number; turns?: number; steps: Step[]; error?: string;
  /** Run that started this one via hand_off. */
  parentRunId?: string;
  threadId?: string;
  /** Telegram message that started this run, so the agent can react to it. */
  tgMsg?: number;
  /** Hand-off from a task: the result goes back into this task conversation automatically. */
  reportTo?: string;
};
export type Approval = {
  id: string; agentId: string; runId: string; kind: 'tool' | 'action' | 'question' | 'hire';
  title: string; detail: string; toolName?: string; payload?: any;
  status: 'open' | 'approved' | 'denied' | 'answered' | 'expired';
  answer?: string; decidedBy?: string; reason?: string; note?: string; ts: number; decidedAt?: number;
  /** action: button label, destination and the full outgoing draft (Markdown). */
  verb?: string; channel?: string; draft?: string;
  /** question: 2–4 short suggested answers. */
  options?: string[];
  /** Tresor variables the command uses (names only). */
  vault?: string[];
  /** Connector tool: the server's own description and what it says the tool does (display only, never routing). */
  about?: string; effect?: 'read' | 'destructive';
  /** Connector or mailbox tool: the connection it belongs to (for "immer erlauben" per connection). */
  conId?: string;
  /** Telegram message that announced this approval (to update it after the decision). */
  tgMessageId?: number;
  /** Held back during quiet hours, still to be announced. */
  tgHeld?: boolean;
  /** Already announced by phone (server/calls.ts), so nobody calls twice. */
  calledAt?: number;
  /** Always waits for a human, whatever the agent's Freiraum (LinkedIn account: action is set to "immer fragen"). */
  strict?: boolean;
};
export type Routine = {
  id: string; name: string; agentId: string; prompt: string;
  kind: 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'webhook';
  time: string; weekday: number; enabled: boolean; token: string; nextAt?: number; lastRunAt?: number;
  /** Only for hourly: run every N hours, starting at `time` each day. Missing or 1 = every full hour. */
  every?: number;
  /** Only for hourly: last start of the day "HH:MM". With it the series runs only from `time` to `until` (e.g. business hours). */
  until?: string;
  /** Agent id that created it for a colleague via create_routine; that agent may still change it. */
  createdBy?: string;
};
/** updatedBy: who last changed the content ('human' or agent name). notes[].replaces: literal passage in the text that the suggestion replaces. notes[].section: heading it belongs under. */
export type Page = { id: string; title: string; body: string; updatedAt: number; updatedBy?: string; notes: { id: string; by: string; text: string; ts: number; replaces?: string; section?: string }[] };
/**
 * A MCP server the agents may use. catalogId links it to a ready-made entry (server/catalog.ts).
 * status: ready = usable; login = needs (re-)login; app = needs client ID first.
 */
export type Connector = {
  id: string; name: string; url: string; hasToken: boolean;
  /** Header in which the token is sent raw (e.g. x-api-key for Composio). Without it: Authorization: Bearer <token>. */
  tokenHeader?: string;
  /** mcp (default): remote MCP server at url · imap: e-mail account, tools come from server/mail.ts. */
  kind?: 'mcp' | 'imap'; mail?: MailSettings;
  catalogId?: string; auth?: 'token' | 'oauth' | 'app' | 'none' | 'fields' | 'composio' | 'cookie'; status?: 'ready' | 'login' | 'app' | 'setup';
  account?: string; connectedAt?: number; error?: string;
  /** Non-secret settings of built-in connectors (e.g. WhatsApp phone number ID). */
  config?: Record<string, string>;
  /** LinkedIn account (server/linkedin.ts): approvals and limits per action, waking on replies, who is connected. */
  linkedin?: LiSettings;
};
/**
 * E-mail account of a kind 'imap' connector. The password lives in secrets().mailPasswords[connector id].
 * oauth 'google': no password, IMAP/SMTP log in with XOAUTH2, tokens in secrets().googleTokens (server/google.ts).
 */
export type MailSettings = { host: string; port: number; user: string; smtpHost?: string; smtpPort?: number; from?: string; oauth?: 'google' };
export type Settings = {
  workspace: string; provider: Provider; defaultModel: string;
  /** Team picture as a data: URL (shrunk to 320 px by the browser), for invitations (server/invitecard.ts). Missing = coordination. */
  picture?: string;
  /** The team's language for everything without a browser behind it (server/i18n). Missing = German. */
  lang?: 'de' | 'en';
  /** Self-hosted: install new versions automatically (server/update.ts). Missing = on. */
  autoUpdate?: boolean;
  /** Code in the mail addresses of an additional team's agents (server/agentmail.ts), assigned once. */
  mailTeam?: string;
  /** Custom endpoint (provider 'custom'): Anthropic-compatible interface, e.g. LiteLLM or a provider with /v1/messages.
   *  The key lives in secrets().customKey. models: model IDs of this endpoint, the first one is the default. */
  custom: CustomEndpoint;
  /** Other providers (OpenRouter, DeepSeek, Ollama …), all usable at the same time. Keys in secrets().endpointKeys[id].
   *  Their models are called "@<id>:<model>" in agent.model / defaultModel (modelRef). */
  endpoints?: Endpoint[];
  /** The team's Freiraum; agents can have their own. rules: what the Prüfer sticks to in "auto" mode. */
  mode: Mode; rules: string;
  /** Teams (formerly "Bereiche"). The coordination (isChief) belongs to no team. */
  boxes: string[];
  /** Lead per team: agent ID. If it is missing or the agent is not (or no longer) in the team, the first one hired leads. */
  leads?: Record<string, string>;
  notify: { telegram: boolean; chatId: string };
  /** Telegram stays silent in this window; held approvals go out when it ends. Times are HH:MM, server time. */
  quiet: { on: boolean; from: string; to: string };
  /** Chat via Telegram: only linked chats may write to the bot. */
  telegramChat: { on: boolean; links: TgLink[]; scheduled: TgScheduled[] };
  /** Calls to the mobile phone via Twilio (server/calls.ts). Auth token and PIN live in secrets.json. */
  phone?: { on: boolean; to: string; mode: 'immediate' | 'delay' | 'agent'; delayMin: number; maxPerHour: number; sid: string; from: string; base?: string };
};
export type Provider = 'subscription' | 'token' | 'apikey' | 'custom';
export const PROVIDERS: Provider[] = ['subscription', 'token', 'apikey', 'custom'];
/** auth: how the key is sent. x-api-key (ANTHROPIC_API_KEY) or Authorization: Bearer (ANTHROPIC_AUTH_TOKEN). */
export type CustomEndpoint = { baseUrl: string; models: string[]; auth: 'x-api-key' | 'bearer' };
/** A private Telegram chat that was linked with a one-time link from Plush. agentId: who answers there. */
export type TgLink = { chatId: string; name: string; username?: string; agentId: string; linkedAt: number; lastAt?: number };
/** A Telegram message an agent wants sent later (send_telegram with delay). Survives restarts. */
export type TgScheduled = { id: string; chatId: string; agentId: string; text: string; at: number };
export type LogEntry = { id: string; ts: number; who: string; what: string };
/**
 * Tresor: passwords, logins and keys. Only the name, variable name and who may use the entry are stored here.
 * The values live in secrets.json (secrets().vault[id]) and never go to the UI or to a model.
 */
export type VaultEntry = {
  id: string; kind: 'secret' | 'login'; name: string;
  /** Variable name, e.g. GUTHABEN_DB_URL. For logins this produces KEY_USER and KEY_PASSWORD. */
  key: string; description: string; url?: string; username?: string;
  sharedWithAll: boolean; agentIds: string[]; createdAt: number; updatedAt: number; lastUsedAt?: number; lastUsedBy?: string;
};
/** One member of a group chat. role: short label (e.g. "Kritik"), brief: what the role means, goes into the agent's system prompt. */
export type GroupMember = { agentId: string; role: string; brief: string };
/**
 * Group chat: the human and several agents in one conversation. Each agent speaks in its role for this group.
 * rounds: how often everyone speaks in turn before it is the human's turn again.
 * live: who is speaking now and who is next (cleared when the round ends or the server restarts).
 */
export type Group = {
  id: string; title: string; topic: string; members: GroupMember[]; rounds: number; createdAt: number; updatedAt: number;
  live?: { speaker?: string; queue: string[] };
};
/**
 * A human in the team. Access is granted to whoever is listed here or in TEAMWERK_ALLOWED_EMAILS (those are always admin
 * and can't be removed in the app). admin: additionally manages members, models,
 * connections, vault, Freiraum and settings · member: works with the agents.
 */
export type Role = 'admin' | 'member';
export type Member = {
  id: string; email: string; name: string; role: Role; invitedAt: number; invitedBy?: string;
  /** First sign-in; missing while the invitation is open. */
  joinedAt?: number; lastSeenAt?: number;
  /** Profile picture as a data: URL (shrunk to 160 px by the browser). Missing = initials. */
  avatar?: string;
};
export type DB = {
  settings: Settings; agents: Agent[]; messages: Message[]; runs: Run[]; approvals: Approval[];
  routines: Routine[]; pages: Page[]; connectors: Connector[]; log: LogEntry[]; vault: VaultEntry[]; threads: Thread[];
  groups: Group[];
  members: Member[];
  /** Personal data per member (appearance, onboarding, read state), key = member ID, '' without sign-in.
   *  Never goes to everyone in /state, only your own as `mine`. */
  personal: Record<string, Record<string, unknown>>;
  /** Phones that connected via QR code (server/pair.ts), so you can see on the PC who is connected. */
  devices?: { memberId: string; name: string; at: number }[];
  /** Messages that agents scheduled for later in the chat (runtime.ts schedule_message). wake: the agent is woken instead of posting text. */
  scheduled?: { id: string; agentId: string; threadId: string; text: string; at: number; wake?: boolean }[];
  /** Claude connections (server/mcp.ts). Only hashes of the tokens. */
  mcpGrants?: McpGrant[];
};
/** preset: template from the UI's catalog (web/src/providers.ts), display only. */
export type Endpoint = { id: string; preset: string; name: string; baseUrl: string; models: string[]; auth: 'x-api-key' | 'bearer';
  /** Which interface: anthropic (direct, default), openai (Chat Completions via server/llmproxy.ts) or
   *  opencode (per model the matching interface according to OpenCode's model list, also via the translator). */
  api?: 'anthropic' | 'openai' | 'opencode';
  /** Per model: interface and address (OpenCode). If a model is missing, the interface's default applies. */
  routes?: Record<string, EndpointRoute> };
export type EndpointRoute = { api: 'messages' | 'chat' | 'responses'; base: string };
export const modelRef = (ep: string, model: string) => `@${ep}:${model}`;
/** "@id:model" → provider and model. Model IDs may contain colons themselves (Ollama: qwen3:8b). */
export function parseRef(ref?: string): { ep: Endpoint; model: string } | null {
  const m = ref?.match(/^@([a-z0-9]+):(.+)$/);
  const ep = m && db.settings.endpoints?.find((e) => e.id === m[1]);
  return ep && ep.models.includes(m![2]) ? { ep, model: m![2] } : null;
}
/** Everything that can be chosen right now: Claude models (if a Claude access is selected) and the models of all providers. */
export function availableModels(): { id: string; label: string; ep?: Endpoint }[] {
  const out: { id: string; label: string; ep?: Endpoint }[] = db.settings.provider === 'custom' ? [] : MODELS.map((m) => ({ id: m.id, label: m.label }));
  for (const ep of db.settings.endpoints ?? []) for (const m of ep.models) out.push({ id: modelRef(ep.id, m), label: m, ep });
  return out;
}
export type McpGrant = { id: string; memberId: string; client: string; createdAt: number; lastUsedAt?: number; access: string; accessExp: number; refresh: string; refreshExp: number };

export const uid = (p = '') => p + randomUUID().replace(/-/g, '').slice(0, 10);
/** Webhook token of an automation. Carries the team ID so the gateway can route the call. */
export const token = () => scoped(randomBytes(18).toString('base64url'));

export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5', hint: 'Standard' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', hint: 'schnell' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', hint: 'am schnellsten' },
  { id: 'claude-fable-5-2', label: 'Fable 5.2', hint: 'am stärksten' },
];

/**
 * Which model a call gets: the chosen one if it is available right now, otherwise the default, otherwise the first
 * available one. That way each agent's choice is kept when you remove a provider and add it again.
 */
export function modelFor(id?: string): string {
  const list = availableModels(), ok = (x?: string) => !!x && list.some((m) => m.id === x);
  if (ok(id)) return id!;
  if (ok(db.settings.defaultModel)) return db.settings.defaultModel;
  return list[0]?.id ?? MODELS[0].id;
}

const RULES = 'Befehle, die nur lesen oder im Arbeitsordner arbeiten, darfst du freigeben.\nAlles, was etwas löscht, Geld kostet oder Daten aus dem Haus gibt, wartet auf mich.';

const CHIEF_ROLE = 'Nimmt deine Aufträge an und verteilt sie an die passenden Agenten.';
const CHIEF_INSTR = 'Du nimmst Aufträge entgegen, klärst kurz, was gebraucht wird, und gibst die Arbeit an den passenden Agenten weiter. Du behältst den Überblick über alle Agenten, Läufe und Freigaben.';
/** Texts from the time with teams and leads; switched to the new ones on load. */
const TEAM_CHIEF_ROLE = 'Nimmt deine Aufträge an und verteilt sie an die Teams.';
const TEAM_CHIEF_INSTR = 'Du nimmst Aufträge entgegen, klärst kurz, was gebraucht wird, und gibst die Arbeit an die Leitung des passenden Teams weiter. Du behältst den Überblick über alle Teams, Läufe und Freigaben.';
const OLD_CHIEF_ROLE = 'Leitet das Team, verteilt Aufträge und stellt neue Agenten ein.';
const OLD_CHIEF_INSTR = 'Du nimmst Aufträge entgegen, klärst kurz, was gebraucht wird, und gibst die Arbeit an den passenden Agenten weiter. Du behältst den Überblick über alle Läufe und Freigaben.';


/** Starter data in English (key: German value from seed()). Only for agents/pages that are still exactly like that. */
const SEED_EN: Record<string, string> = {
  'Koordination': 'Coordinator',
  [CHIEF_ROLE]: 'Takes your tasks and hands them to the right agents.',
  [CHIEF_INSTR]: 'You take on tasks, briefly clarify what is needed, and hand the work to the right agent. You keep track of all agents, runs, and approvals.',
  'Was ist gerade los im Team?': "What's going on in the team right now?",
  'Ich brauche jemanden, der jeden Morgen meine Branche nach Neuigkeiten durchsucht': 'I need someone who scans my industry for news every morning',
  'Stell mir ein Team für Akquise zusammen': 'Put together a team for lead generation',
  'Recherche': 'Research',
  'Recherchiert im Web und liefert belegte Zusammenfassungen.': 'Researches the web and delivers sourced summaries.',
  'Du recherchierst gründlich im Web, prüfst Aussagen an mindestens zwei Quellen und lieferst eine kurze, belegte Zusammenfassung mit Links. Trenne Fakten von Einschätzungen.': 'You research the web thoroughly, check claims against at least two sources, and deliver a short, sourced summary with links. Keep facts separate from opinions.',
  'Recherchiere die drei wichtigsten Wettbewerber von …': 'Research the three most important competitors of …',
  'Was hat sich diese Woche in meiner Branche getan?': 'What happened in my industry this week?',
  'Prüfe diese Behauptung: …': 'Check this claim: …',
  'Schreibt Beiträge, Artikel und Newsletter im Ton des Hauses.': 'Writes posts, articles, and newsletters in your house style.',
  'Du schreibst Texte im Ton, der im Wissen beschrieben ist. Du lieferst fertige Entwürfe, keine Gliederungen. Veröffentlicht wird nur nach Freigabe.': 'You write in the tone described in Knowledge. You deliver finished drafts, not outlines. Nothing is published without approval.',
  'Schreib drei LinkedIn-Beiträge zu …': 'Write three LinkedIn posts about …',
  'Mach aus diesen Stichpunkten einen Newsletter': 'Turn these notes into a newsletter',
  'Schlag mir zehn Themen für die nächsten vier Wochen vor': 'Suggest ten topics for the next four weeks',
  'Akquise': 'Outreach',
  'Findet passende Kontakte und entwirft die Erstansprache.': 'Finds matching contacts and drafts the first message.',
  'Du suchst Unternehmen und Ansprechpartner, die zum Angebot im Wissen passen, begründest kurz, warum sie passen, und entwirfst eine persönliche Erstansprache. Nichts wird ohne Freigabe verschickt.': 'You look for companies and contacts that fit the offer in Knowledge, briefly explain why they fit, and draft a personal first message. Nothing is sent without approval.',
  'Finde zehn Unternehmen, die zu unserem Angebot passen': 'Find ten companies that fit our offer',
  'Entwirf eine Erstansprache für …': 'Draft a first message for …',
  'Schreib eine Nachfass-Nachricht nach zehn Tagen': 'Write a follow-up message after ten days',
  [RULES]: 'You may approve commands that only read or work in the working folder.\nAnything that deletes something, costs money, or shares data outside the company waits for me.',
  'Angebot': 'Offer', 'Zielgruppe': 'Target audience', 'Ton': 'Tone', 'Regeln': 'Rules',
};

/**
 * Sets up a team in English (setup in the English language): starter agents, rules and empty knowledge pages
 * that are still exactly as in seed() get the English version. Everything someone changed stays.
 * An agent only counts as unchanged if name, role, instructions and starter questions all still match the start.
 */
export function localizeSeed() {
  const en = (v: string) => SEED_EN[v];
  for (const a of db.agents) {
    // Content is called the same in English.
    if (!(en(a.name) || a.name === 'Content') || !en(a.role) || !en(a.instructions) || !a.starters.every((x) => !!en(x))) continue;
    a.name = en(a.name) ?? a.name; a.role = en(a.role); a.instructions = en(a.instructions); a.starters = a.starters.map(en);
    upsert('agents', a);
  }
  if (db.settings.rules === RULES) { db.settings.rules = en(RULES); save(); }
  for (const p of db.pages) if (!p.body.trim() && !p.notes.length && ['Angebot', 'Zielgruppe', 'Ton', 'Regeln'].includes(p.title)) { p.title = en(p.title); upsert('pages', p); }
}

function seed(): DB {
  const t = Date.now();
  const model = 'claude-opus-5-5';
  const a = (p: Partial<Agent>): Agent => ({
    id: uid('a_'), name: '', role: '', instructions: '', box: 'Vertrieb', color: 'ember', model,
    tools: ['web', 'files'], connectors: [], alwaysAllow: [], starters: [], createdAt: t, ...p,
  });
  return {
    settings: {
      workspace: 'Plush', provider: 'subscription', defaultModel: model,
      custom: { baseUrl: '', models: [], auth: 'x-api-key' },
      mode: 'edits', rules: RULES,
      boxes: ['Vertrieb', 'Marketing', 'Backoffice'],
      notify: { telegram: false, chatId: '' },
      quiet: { on: false, from: '22:00', to: '07:00' },
      telegramChat: { on: false, links: [], scheduled: [] },
    },
    agents: [
      a({ id: 'chief', isChief: true, name: 'Koordination', color: 'ember', box: '', tools: ['web'],
        role: CHIEF_ROLE, instructions: CHIEF_INSTR,
        starters: ['Was ist gerade los im Team?', 'Ich brauche jemanden, der jeden Morgen meine Branche nach Neuigkeiten durchsucht', 'Stell mir ein Team für Akquise zusammen'] }),
      a({ name: 'Recherche', color: 'sky', box: 'Vertrieb',
        role: 'Recherchiert im Web und liefert belegte Zusammenfassungen.',
        instructions: 'Du recherchierst gründlich im Web, prüfst Aussagen an mindestens zwei Quellen und lieferst eine kurze, belegte Zusammenfassung mit Links. Trenne Fakten von Einschätzungen.',
        starters: ['Recherchiere die drei wichtigsten Wettbewerber von …', 'Was hat sich diese Woche in meiner Branche getan?', 'Prüfe diese Behauptung: …'] }),
      a({ name: 'Content', color: 'violet', box: 'Marketing',
        role: 'Schreibt Beiträge, Artikel und Newsletter im Ton des Hauses.',
        instructions: 'Du schreibst Texte im Ton, der im Wissen beschrieben ist. Du lieferst fertige Entwürfe, keine Gliederungen. Veröffentlicht wird nur nach Freigabe.',
        starters: ['Schreib drei LinkedIn-Beiträge zu …', 'Mach aus diesen Stichpunkten einen Newsletter', 'Schlag mir zehn Themen für die nächsten vier Wochen vor'] }),
      a({ name: 'Akquise', color: 'mint', box: 'Vertrieb',
        role: 'Findet passende Kontakte und entwirft die Erstansprache.',
        instructions: 'Du suchst Unternehmen und Ansprechpartner, die zum Angebot im Wissen passen, begründest kurz, warum sie passen, und entwirfst eine persönliche Erstansprache. Nichts wird ohne Freigabe verschickt.',
        starters: ['Finde zehn Unternehmen, die zu unserem Angebot passen', 'Entwirf eine Erstansprache für …', 'Schreib eine Nachfass-Nachricht nach zehn Tagen'] }),
    ],
    messages: [], runs: [], approvals: [], routines: [], connectors: [], vault: [], threads: [], groups: [], members: [], personal: {},
    pages: [
      { id: uid('p_'), title: 'Angebot', body: '', updatedAt: t, notes: [] },
      { id: uid('p_'), title: 'Zielgruppe', body: '', updatedAt: t, notes: [] },
      { id: uid('p_'), title: 'Ton', body: '', updatedAt: t, notes: [] },
      { id: uid('p_'), title: 'Regeln', body: '', updatedAt: t, notes: [] },
    ],
    log: [],
  };
}

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** True while the quiet window is active. Handles windows across midnight (22:00–07:00). */
export function quietNow(at = new Date()): boolean {
  const q = db.settings.quiet;
  if (!q?.on || q.from === q.to) return false;
  const m = at.getHours() * 60 + at.getMinutes();
  const [f, t] = [q.from, q.to].map((x) => { const [h, mm] = x.split(':').map(Number); return h * 60 + mm; });
  return f < t ? m >= f && m < t : m >= f || m < t;
}

/** Renames: Chief of Staff/Teamleitung → Koordination (Teamleitung now means the lead of a team),
 *  Brain/Handbuch → Wissen. Only touches untouched defaults. */
function migrate(d: DB): DB {
  for (const a of d.agents) {
    if (a.isChief && (a.name === 'Chief of Staff' || a.name === 'Teamleitung')) a.name = 'Koordination';
    if (a.isChief && (a.role === OLD_CHIEF_ROLE || a.role === TEAM_CHIEF_ROLE)) a.role = CHIEF_ROLE;
    if (a.isChief && (a.instructions === OLD_CHIEF_INSTR || a.instructions === TEAM_CHIEF_INSTR)) a.instructions = CHIEF_INSTR;
    a.instructions = a.instructions.replace(/\b(im|aus dem|ins) (Brain|Handbuch)\b/g, '$1 Wissen');
  }
  if (!d.settings.notify || typeof d.settings.notify !== 'object') d.settings.notify = { telegram: false, chatId: '' };
  d.settings.notify = { telegram: !!d.settings.notify.telegram, chatId: String(d.settings.notify.chatId ?? '') };
  if (!Array.isArray(d.vault)) d.vault = [];
  if (!Array.isArray(d.threads)) d.threads = [];
  if (!Array.isArray(d.groups)) d.groups = [];
  for (const g of d.groups) delete g.live;
  if (!Array.isArray(d.members)) d.members = [];
  if (!d.personal || typeof d.personal !== 'object' || Array.isArray(d.personal)) d.personal = {};
  if (!Array.isArray(d.devices)) d.devices = [];
  if (!Array.isArray(d.scheduled)) d.scheduled = [];
  for (const a of d.agents) if (a.sessionId && !d.threads.some((t) => t.agentId === a.id && t.main)) {
    d.threads.push({ id: 't_' + a.id, agentId: a.id, title: 'Hauptgespräch', main: true, sessionId: a.sessionId, createdAt: a.createdAt, updatedAt: Date.now() });
    a.sessionId = undefined;
  }
  // 0.2: auto-approval on/off → Freiraum. Off matched "edits" (files in the folder already ran without asking).
  const st: any = d.settings;
  if (!isMode(st.mode)) st.mode = st.autopilot?.on ? 'auto' : 'edits';
  if (typeof st.rules !== 'string') st.rules = String(st.autopilot?.rules ?? RULES);
  delete st.autopilot;
  for (const a of d.agents) if (a.mode !== undefined && !isMode(a.mode)) delete a.mode;
  // 29.11.2026: the app is now called Plush. The team's old default name moves along.
  if (d.settings.workspace === 'Teamwerk' || d.settings.workspace === 'Plüsch') d.settings.workspace = 'Plush';
  if (!PROVIDERS.includes(d.settings.provider)) d.settings.provider = 'subscription';
  const cu: any = d.settings.custom ?? {};
  d.settings.custom = { baseUrl: typeof cu.baseUrl === 'string' ? cu.baseUrl : '', models: Array.isArray(cu.models) ? cu.models.filter((m: unknown) => typeof m === 'string' && m) : [],
    auth: cu.auth === 'bearer' ? 'bearer' : 'x-api-key' };
  // 29.11.2026: several providers. The former single custom endpoint becomes the provider "custom", its models "@custom:…".
  if (!Array.isArray(d.settings.endpoints)) {
    d.settings.endpoints = [];
    const c = d.settings.custom;
    if (c.baseUrl) {
      let name = c.baseUrl; try { name = new URL(c.baseUrl).host; } catch {}
      const known: [RegExp, string][] = [[/openrouter\.ai/, 'openrouter'], [/ai-gateway\.vercel/, 'vercel'], [/opencode\.ai/, 'opencode'], [/deepseek\.com/, 'deepseek'],
        [/z\.ai|bigmodel\.cn/, 'zai'], [/moonshot/, 'kimi'], [/minimax/, 'minimax'], [/dashscope|aliyuncs/, 'qwen'], [/:11434/, 'ollama']];
      const preset = known.find(([re]) => re.test(c.baseUrl))?.[1] ?? 'custom';
      d.settings.endpoints.push({ id: 'custom', preset, name, baseUrl: c.baseUrl, models: c.models, auth: c.auth });
      const re = (m?: string) => (m && c.models.includes(m) ? `@custom:${m}` : m);
      for (const a of d.agents) a.model = re(a.model) ?? a.model;
      d.settings.defaultModel = re(d.settings.defaultModel) ?? d.settings.defaultModel;
      d.settings.custom = { baseUrl: '', models: [], auth: 'x-api-key' };
    }
  }
  d.settings.endpoints = d.settings.endpoints.filter((e: any) => e && typeof e.id === 'string' && /^[a-z0-9]+$/.test(e.id) && typeof e.baseUrl === 'string')
    .map((e: any) => ({ id: e.id, preset: String(e.preset || 'custom'), name: String(e.name || e.id).slice(0, 60), baseUrl: e.baseUrl,
      models: Array.isArray(e.models) ? e.models.filter((m: unknown) => typeof m === 'string' && m) : [], auth: e.auth === 'bearer' ? 'bearer' : 'x-api-key',
      ...(e.api === 'openai' || e.api === 'opencode' ? { api: e.api } : {}),
      ...(e.routes && typeof e.routes === 'object' ? { routes: Object.fromEntries(Object.entries(e.routes).filter(([, r]: any) => r && ['messages', 'chat', 'responses'].includes(r.api) && typeof r.base === 'string')) as Record<string, EndpointRoute> } : {}) }));
  // The former OpenCode template pointed to /zen (Claude interface only); OpenCode now runs via the translator.
  for (const e of d.settings.endpoints) if (e.preset === 'opencode' && !e.api) { e.api = 'opencode'; e.baseUrl = 'https://opencode.ai/zen/v1'; }
  // Teams: names only, lead only as an agent ID. The coordination sits above the teams (formerly the area "Zentrale").
  if (!Array.isArray(d.settings.boxes)) d.settings.boxes = [];
  d.settings.boxes = [...new Set(d.settings.boxes.filter((b) => typeof b === 'string' && b.trim()))];
  for (const a of d.agents) if (a.isChief) a.box = '';
  if (!d.settings.boxes.length) d.settings.boxes = [...new Set(d.agents.filter((a) => !a.isChief && a.box).map((a) => a.box))].slice(0, 20);
  if (!d.settings.boxes.length) d.settings.boxes = ['Team'];
  const ld: any = d.settings.leads;
  if (ld !== undefined) d.settings.leads = ld && typeof ld === 'object' && !Array.isArray(ld)
    ? Object.fromEntries(Object.entries(ld).filter(([k, v]) => typeof v === 'string' && d.settings.boxes.includes(k))) as Record<string, string> : {};
  const q: any = d.settings.quiet ?? {};
  d.settings.quiet = { on: !!q.on, from: HHMM.test(q.from) ? q.from : '22:00', to: HHMM.test(q.to) ? q.to : '07:00' };
  const tc: any = d.settings.telegramChat ?? {};
  d.settings.telegramChat = { on: !!tc.on, links: Array.isArray(tc.links) ? tc.links.filter((l: any) => l && l.chatId) : [],
    scheduled: Array.isArray(tc.scheduled) ? tc.scheduled.filter((m: any) => m && m.chatId && m.at) : [] };
  return d;
}

function load(): DB {
  if (!fs.existsSync(FILE)) return seed();
  let d: DB | undefined;
  try { d = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
  // migrate() deliberately outside the try: an error there should abort loudly, not set the data aside.
  if (d && Array.isArray(d.agents) && d.settings) return migrate(d);
  // Don't overwrite an unreadable file with an empty team on the next save: set it aside.
  const keep = `${FILE}.kaputt-${Date.now()}`;
  try { fs.renameSync(FILE, keep); } catch {}
  console.error(`[store] ${FILE} war nicht lesbar und liegt jetzt unter ${keep}. Plush startet mit einem neuen Team.`);
  return seed();
}
export const db: DB = load();
// The key of the former custom endpoint moves along to the provider "custom" (see migrate).
{ const s = secrets(); if (s.customKey && db.settings.endpoints?.some((e) => e.id === 'custom') && !s.endpointKeys?.custom) { s.endpointKeys = { ...s.endpointKeys, custom: s.customKey }; delete s.customKey; saveSecrets(s); } }
// Additional teams: only their own API key or their own endpoint (server/tenant.ts).
if (apiKeyOnly && (db.settings.provider === 'subscription' || db.settings.provider === 'token')) db.settings.provider = 'apikey';

let timer: NodeJS.Timeout | null = null;
export function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    db.messages = db.messages.slice(-3000);
    db.runs = db.runs.slice(-400);
    db.log = db.log.slice(-600);
    db.approvals = db.approvals.slice(-400);
    const tmp = FILE + '.tmp';
    // A write error (disk full, permissions) must not stop the server; try again in a few seconds.
    try { fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, FILE); }
    catch (e: any) { console.error('[store] db.json konnte nicht gespeichert werden:', e?.message ?? e); setTimeout(save, 5000); }
  }, 150);
}

/** OAuth state of one connection. Never leaves the server. */
export type OAuthGrant = {
  clientId?: string; clientSecret?: string; authMethod?: string; redirectUri?: string; issuer?: string; manual?: boolean;
  tokenEndpoint?: string; accessToken?: string; refreshToken?: string; expiresAt?: number; scope?: string;
};
export type Secrets = {
  anthropicKey?: string; oauthToken?: string; telegramToken?: string;
  /** Key of the custom endpoint (settings.custom). */
  customKey?: string;
  /** Keys of the providers in settings.endpoints, by their id. */
  endpointKeys?: Record<string, string>;
  connectorTokens?: Record<string, string>; connectorOAuth?: Record<string, OAuthGrant>;
  vault?: Record<string, { value: string }>;
  /** Passwords of e-mail connectors. Kept apart from connectorTokens, which go out as Bearer headers. */
  mailPasswords?: Record<string, string>;
  /** Gmail via Google login (server/google.ts), keyed by connector id. */
  googleTokens?: Record<string, GoogleGrant>;
  /** Google services via Composio (server/composio.ts): fixed user ID of this installation and account ID per connection. */
  composioUser?: string; composioAccounts?: Record<string, string>;
  /** Composio API key entered in the app (Connections). Wins over COMPOSIO_API_KEY from the environment. */
  composioKey?: string;
  /** LinkedIn account: session cookie (li_at, JSESSIONID) per connection. Never goes to the UI. */
  linkedinCookies?: Record<string, LiSession>;
  /** Calls (server/calls.ts): Twilio auth token and the PIN you enter on the phone. */
  twilioToken?: string; phonePin?: string;
  /** Open invitations (server/invite.ts): token per member ID. */
  invites?: Record<string, string>;
};
export type GoogleGrant = { refreshToken: string; accessToken?: string; expiresAt?: number; scope?: string };
export function secrets(): Secrets {
  try { return JSON.parse(fs.readFileSync(SECRETS, 'utf8')); } catch { return {}; }
}
/** Atomic: if the server dies mid-write, the old file stays intact (otherwise all keys would be gone). */
export function saveSecrets(s: Secrets) {
  const tmp = SECRETS + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
  fs.renameSync(tmp, SECRETS);
}
export const tail = (s?: string) => (s ? '…' + s.slice(-4) : '');

// ---- live events ----
type Listener = (ev: any) => void;
const listeners = new Set<Listener>();
export const subscribe = (l: Listener) => { listeners.add(l); return () => listeners.delete(l); };
export function emit(ev: any) { for (const l of listeners) { try { l(ev); } catch {} } }
export function upsert<K extends 'agents' | 'messages' | 'runs' | 'approvals' | 'routines' | 'pages' | 'connectors' | 'vault' | 'threads' | 'groups' | 'members'>(coll: K, item: DB[K][number]) {
  const arr = db[coll] as any[];
  const i = arr.findIndex((x) => x.id === (item as any).id);
  if (i >= 0) arr[i] = item; else arr.push(item);
  save();
  emit({ type: 'upsert', coll, item: coll === 'agents' ? publicAgent(item as Agent) : coll === 'threads' ? publicThread(item as Thread) : item });
}
export function remove(coll: 'agents' | 'routines' | 'pages' | 'connectors' | 'vault' | 'threads' | 'groups' | 'members', id: string) {
  (db as any)[coll] = (db[coll] as any[]).filter((x) => x.id !== id);
  save();
  emit({ type: 'remove', coll, id });
}
/** Who is making the current request (only with sign-in). Runs it starts inherit that. */
export const actorStore = new AsyncLocalStorage<Member>();
export const actor = () => actorStore.getStore();
/** Set by auth.ts at startup. Default on: if nobody says otherwise, missing sign-in never means admin rights. */
export const authMode = { on: true };
/** Without sign-in there is only you, and you may do everything. With sign-in only a member with the admin role. */
export const isAdmin = () => { const a = actor(); return a ? a.role === 'admin' : !authMode.on; };
/** With sign-in "Du" becomes the name, so the team can see who did what. */
export const me = () => actor()?.name ?? 'Du';

export function log(who: string, what: string) {
  if (who === 'Du') who = me();
  const e = { id: uid('l_'), ts: Date.now(), who, what: what.length > 220 ? what.slice(0, 220) + '…' : what };
  db.log.push(e); save(); emit({ type: 'upsert', coll: 'log', item: e });
}
/** Show starter questions from seed() that were never changed in English (they stay stored as they are). */
const starterView = (xs: string[]) => (currentLang() === 'en' ? xs.map((x) => SEED_EN[x] ?? x) : xs);
export const publicAgent = (a: Agent) => { const { sessionId, ...rest } = a; return { ...rest, starters: starterView(a.starters), hasSession: db.threads.some((t) => t.agentId === a.id && !!t.sessionId) }; };
export const publicThread = (t: Thread) => { const { sessionId, ...rest } = t; return { ...rest, hasSession: !!sessionId }; };
/** The agent's main thread; created on first use. */
export function mainThread(agentId: string): Thread {
  let t = db.threads.find((x) => x.agentId === agentId && x.main);
  if (!t) { t = { id: 't_' + agentId, agentId, title: tr('Hauptgespräch'), main: true, createdAt: Date.now(), updatedAt: Date.now() }; db.threads.push(t); save(); emit({ type: 'upsert', coll: 'threads', item: publicThread(t) }); }
  return t;
}
export const threadOf = (m: { agentId: string; threadId?: string }) => m.threadId ?? 't_' + m.agentId;

// ---- schedule ----
export function nextRun(r: Routine, from = new Date()): number | undefined {
  if (r.kind === 'webhook' || !r.enabled) return undefined;
  const [hh, mm] = (r.time || '07:00').split(':').map(Number);
  if (r.kind === 'hourly') {
    const n = everyOf(r);
    // Time window: only starts from time to until (minutes of the day, server local time = TZ).
    const hi = r.until ? toMin(r.until) : null;
    const inWin = (d: Date) => hi === null || (d.getHours() * 60 + d.getMinutes() >= hh * 60 + mm && d.getHours() * 60 + d.getMinutes() <= hi);
    if (n === 1) {
      const d = new Date(from); d.setMinutes(0, 0, 0);
      for (let k = 0; k < 49; k++) { d.setHours(d.getHours() + 1); if (inWin(d)) return d.getTime(); }
      return undefined;
    }
    // hh:mm, hh+n, hh+2n … each day; the series starts over at hh the next day.
    for (let i = 0; i < 3; i++) for (let h = hh; h < hh + 24; h += n) {
      if (hi !== null && h * 60 + mm > hi) break;
      const c = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i - 1, h, mm);
      if (c > from) return c.getTime();
    }
    return undefined;
  }
  for (let i = 0; i < 40; i++) {
    const c = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, hh, mm);
    if (c <= from) continue;
    const wd = c.getDay();
    if (r.kind === 'daily') return c.getTime();
    if (r.kind === 'weekdays' && wd >= 1 && wd <= 5) return c.getTime();
    if (r.kind === 'weekly' && wd === r.weekday % 7) return c.getTime();
    if (r.kind === 'monthly' && new Date(c.getFullYear(), c.getMonth(), c.getDate() + 1).getDate() === 1) return c.getTime();
  }
  return undefined;
}

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const everyOf = (r: { every?: number }) => Math.min(12, Math.max(1, Math.round(Number(r.every) || 1)));
export const DAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const cadence = (r: Routine) => {
  const v = { time: r.time, until: r.until, n: everyOf(r) };
  return r.kind === 'webhook' ? tr('Wenn eine App den Webhook aufruft')
    : r.kind === 'hourly' ? (everyOf(r) > 1 ? (r.until ? tr('Alle {n} Stunden von {time} bis {until}', v) : tr('Alle {n} Stunden ab {time}', v)) : r.until ? tr('Jede volle Stunde von {time} bis {until}', v) : tr('Jede volle Stunde'))
    : r.kind === 'daily' ? tr('Täglich um {time}', v) : r.kind === 'weekdays' ? tr('Werktags um {time}', v)
    : r.kind === 'weekly' ? tr('Jeden {day} um {time}', { ...v, day: tr(DAYS[r.weekday % 7]) }) : tr('Am letzten Tag des Monats um {time}', v);
};
export const fixRoutine = (r: Routine) => {
  // A time window only exists for hourly, and it must end after the first run.
  if (r.until !== undefined && (r.kind !== 'hourly' || typeof r.until !== 'string' || !HHMM.test(r.until) || toMin(r.until) < toMin(HHMM.test(r.time) ? r.time : '07:00'))) delete r.until;
  r.nextAt = nextRun(r); return r;
};
/** Shared by POST /routines and the create_routine tool. */
export function createRoutine(b: { name?: unknown; agentId: string; prompt?: unknown; kind?: Routine['kind']; time?: string; weekday?: unknown; every?: unknown; until?: unknown; createdBy?: string }, by: string): Routine {
  const kind = b.kind ?? 'daily';
  const r: Routine = fixRoutine({ id: uid('rt_'), name: String(b.name || 'Automation').slice(0, 80), agentId: String(b.agentId), prompt: String(b.prompt || ''), kind, time: b.time || '07:00', weekday: Number(b.weekday ?? 1), enabled: true, token: token(), ...(b.createdBy ? { createdBy: b.createdBy } : {}), ...(kind === 'hourly' ? { every: everyOf({ every: Number(b.every) }), ...(typeof b.until === 'string' && b.until ? { until: b.until } : {}) } : {}) });
  upsert('routines', r);
  log(by, tr('legt Automation an: {name}', { name: r.name }));
  return r;
}

/** Accepted suggestion: under its heading (if missing, it is created at the end), with a blank line before it, so no wall of text forms.
 *  Only a list item following a list item goes on without a blank line. */
export function appendNote(body: string, text: string, section?: string): string {
  const t = text.trim();
  const item = (l: string) => /^\s*(?:[-*•]|\d+[.)])\s/.test(l);
  const join = (a: string, b: string) => { a = a.trimEnd(); if (!a) return b; return a + (item(a.split('\n').pop()!) && item(b.split('\n')[0]) ? '\n' : '\n\n') + b; };
  const sec = section?.trim().replace(/^#+\s*/, '');
  if (!sec) return join(body, t);
  const lines = body.split('\n');
  const at = lines.findIndex((l) => l.match(/^#{1,4}\s+(.*)$/)?.[1].trim().toLowerCase() === sec.toLowerCase());
  if (at < 0) return join(body, `## ${sec}\n\n${t}`);
  const level = lines[at].match(/^#+/)![0].length;
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) { const m = lines[i].match(/^(#{1,4})\s/); if (m && m[1].length <= level) { end = i; break; } }
  const tail = lines.slice(end).join('\n').trim();
  return join(lines.slice(0, end).join('\n'), t) + (tail ? '\n\n' + tail : '');
}

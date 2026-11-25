import { useSyncExternalStore } from 'react';
import { authHeaders, withToken, onTokenRefresh } from './auth';
import { hydrate, applyRemote } from './sync';

/** Widget data for a tool call (server/stepcard.ts). Older steps have none. */
export type StepCard =
  | { kind: 'mail'; op: 'send' | 'draft'; to?: string; subject?: string; preview?: string; via?: string; reply?: boolean }
  | { kind: 'search'; query: string; links?: { title: string; url: string }[] }
  | { kind: 'web'; url: string; title?: string }
  | { kind: 'file'; path: string; op: 'write' | 'edit'; add?: number; del?: number }
  | { kind: 'message'; channel: string; op?: string; to?: string; preview: string; later?: number };
export type Step = { tool: string; label: string; ts: number; card?: StepCard; ok?: boolean };
export type Attachment = { kind: 'approval'; id: string; text: string } | { kind: 'handoff'; agentId: string; text: string } | { kind: 'memory'; pageId: string; text: string; note?: string } | { kind: 'file'; name: string; path: string } | { kind: 'voice'; path: string; ms: number } | { kind: 'routine'; id: string; text: string; name?: string; cadence?: string; nextAt?: number; agentId?: string };
export type AgentT = { id: string; name: string; role: string; instructions: string; box: string; color: string; model: string; tools: string[]; connectors: string[]; alwaysAllow: string[]; starters: string[]; isChief?: boolean; pinned?: boolean; mode?: ModeT; hasSession: boolean; createdAt: number };
export type ModeT = 'ask' | 'edits' | 'auto' | 'full';
export type MessageT = { id: string; agentId: string; from: 'user' | 'agent' | 'system' | 'handoff'; by?: string; text: string; ts: number; runId?: string; steps?: Step[]; attachments?: Attachment[]; error?: boolean; threadId?: string; reaction?: string; groupId?: string };
export type RunT = { id: string; agentId: string; trigger: 'chat' | 'routine' | 'webhook' | 'handoff' | 'group'; title: string; status: 'running' | 'waiting' | 'done' | 'error' | 'stopped'; startedAt: number; endedAt?: number; costUsd?: number; tokens?: number; turns?: number; steps: Step[]; error?: string; parentRunId?: string; threadId?: string };
export type ThreadT = { id: string; agentId: string; title: string; main?: boolean; routineId?: string; hasSession: boolean; createdAt: number; updatedAt: number; ctx?: number; tgChat?: string; groupId?: string };
export type ApprovalT = { id: string; agentId: string; runId: string; kind: 'tool' | 'action' | 'question' | 'hire'; title: string; detail: string; toolName?: string; status: 'open' | 'approved' | 'denied' | 'answered' | 'expired'; answer?: string; decidedBy?: string; reason?: string; note?: string; ts: number; decidedAt?: number; verb?: string; channel?: string; draft?: string; options?: string[]; vault?: string[]; about?: string; effect?: 'read' | 'destructive' };
export type RoutineT = { id: string; name: string; agentId: string; prompt: string; kind: 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'webhook'; time: string; weekday: number; enabled: boolean; token: string; nextAt?: number; lastRunAt?: number; every?: number; until?: string };
export type PageT = { id: string; title: string; body: string; updatedAt: number; notes: { id: string; by: string; text: string; ts: number }[] };
export type ConnectorT = { id: string; name: string; url: string; hasToken: boolean; tokenHeader?: string; catalogId?: string; auth?: 'token' | 'oauth' | 'app' | 'none' | 'fields' | 'composio' | 'cookie'; status?: 'ready' | 'login' | 'app' | 'setup'; account?: string; connectedAt?: number; error?: string; config?: Record<string, string>;
  kind?: 'mcp' | 'imap'; mail?: MailT; linkedin?: LiSettingsT };
export type LiActionT = 'inbox' | 'search' | 'profile' | 'message' | 'invite' | 'comment' | 'react' | 'post';
export type LiModeT = 'ask' | 'auto' | 'off';
/** LinkedIn-Konto (server/linkedin.ts): Regeln pro Aktion, Aufwachen bei Antworten, Verbrauch heute. */
export type LiSettingsT = { actions: Record<LiActionT, { mode: LiModeT; limit: number }>; watch: { on: boolean; agentId: string; minutes: number }; usage: { day: string; counts: Partial<Record<LiActionT, number>> }; me?: { name: string; publicId: string; id: string; headline?: string }; cookieTail?: string; lastPoll?: number; pollError?: string };
export type MailT = { host: string; port: number; user: string; smtpHost?: string; smtpPort?: number; from?: string; oauth?: 'google' };
export type CatalogT = { id: string; name: string; cat: string; url: string; auth: 'oauth' | 'app' | 'none' | 'fields' | 'mailbox' | 'google' | 'composio' | 'cookie'; google?: boolean; soon?: boolean; native?: 'linkedin' | 'whatsapp' | 'linkedin-session'; logo?: string; fields?: { key: string; label: string; secret?: boolean; optional?: boolean }[]; short: string; does: string; for: ('business' | 'creator' | 'life')[]; note?: string; setup?: string };
export type VaultT = { id: string; kind: 'secret' | 'login'; name: string; key: string; description: string; url?: string; username?: string; sharedWithAll: boolean; agentIds: string[]; createdAt: number; updatedAt: number; lastUsedAt?: number; lastUsedBy?: string };
export const varNames = (e: Pick<VaultT, 'kind' | 'key'>) => (e.kind === 'login' ? [`${e.key}_USER`, `${e.key}_PASSWORD`] : [e.key]);
export const suggestKey = (name: string) =>
  name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'SS').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^[^A-Z]+|_+$/g, '').slice(0, 40);
export type ProviderT = 'subscription' | 'token' | 'apikey' | 'custom';
export type CustomT = { baseUrl: string; models: string[]; auth: 'x-api-key' | 'bearer' };
export type SettingsT = { workspace: string; provider: ProviderT; defaultModel: string; custom?: CustomT; hasCustomKey?: boolean; customKeyTail?: string; mode: ModeT; rules: string; boxes: string[]; hasApiKey: boolean; apiKeyTail: string; hasToken: boolean; tokenTail: string; notify?: { telegram: boolean; chatId: string }; quiet?: { on: boolean; from: string; to: string }; hasTelegramToken?: boolean; telegramTokenTail?: string; telegramConflict?: number; telegramChat?: { on: boolean; links: TgLinkT[] } };
export type TgLinkT = { chatId: string; name: string; username?: string; agentId: string; linkedAt: number; lastAt?: number };
export type LogT = { id: string; ts: number; who: string; what: string };
export type GroupMemberT = { agentId: string; role: string; brief: string };
export type GroupT = { id: string; title: string; topic: string; members: GroupMemberT[]; rounds: number; createdAt: number; updatedAt: number; live?: { speaker?: string; queue: string[] } };
export type RoleT = 'admin' | 'member';
export type MemberT = { id: string; email: string; name: string; role: RoleT; invitedAt: number; invitedBy?: string; joinedAt?: number; lastSeenAt?: number };
export type MeT = { id: string; email: string; name: string; role: RoleT };
export type State = {
  settings: SettingsT; models: { id: string; label: string; hint: string }[]; agents: AgentT[]; messages: MessageT[]; runs: RunT[];
  approvals: ApprovalT[]; routines: RoutineT[]; pages: PageT[]; connectors: ConnectorT[]; catalog: CatalogT[]; categories: string[]; vault: VaultT[]; threads: ThreadT[]; groups: GroupT[]; log: LogT[]; live: Record<string, string>;
  members: MemberT[]; fixedIds: string[]; authOn: boolean; me: MeT;
  /** Eigenes Persönliches (nur beim Laden; Änderungen laufen über sync.ts). */
  mine?: Record<string, unknown>;
};

let state: State | null = null;
let offline = false;
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => subs.delete(f); };
export const useStore = () => useSyncExternalStore(subscribe, () => state);
export const useOffline = () => useSyncExternalStore(subscribe, () => offline);

function apply(ev: any) {
  if (ev.type === 'mine') { applyRemote(ev); return; }
  if (!state) return;
  if (ev.type === 'upsert') {
    const arr = (state as any)[ev.coll] as any[];
    const i = arr.findIndex((x) => x.id === ev.item.id);
    state = { ...state, [ev.coll]: i >= 0 ? arr.map((x, j) => (j === i ? ev.item : x)) : [...arr, ev.item] };
    if (ev.coll === 'members' && ev.item.id === state.me?.id) state = { ...state, me: { ...state.me, name: ev.item.name, role: ev.item.role } };
  } else if (ev.type === 'remove') {
    state = { ...state, [ev.coll]: ((state as any)[ev.coll] as any[]).filter((x) => x.id !== ev.id) };
  } else if (ev.type === 'settings') {
    state = { ...state, settings: { ...state.settings, ...ev.item } };
  } else if (ev.type === 'delta') {
    const live = { ...state.live };
    if (ev.text === null) delete live[ev.agentId]; else live[ev.agentId] = ev.text;
    state = { ...state, live };
  } else if (ev.type === 'reset') {
    state = { ...state, messages: state.messages.filter((m) => ev.groupId ? m.groupId !== ev.groupId : ev.threadId ? threadOf(m) !== ev.threadId : m.agentId !== ev.agentId || !!m.groupId) };
  } else return;
  notify();
}

/** Server lehnt die Anmeldung ab (401/403): Text für den Hinweis, sonst null. */
let denied: string | null = null;
export const useDenied = () => useSyncExternalStore(subscribe, () => denied);
const checkAuth = async (r: Response) => {
  if (r.status !== 401 && r.status !== 403) return;
  const j = await r.clone().json().catch(() => ({}));
  // 403 „forbidden“ heißt nur: deine Rolle darf das nicht. Das ist ein normaler Fehler, kein Rauswurf.
  if (j.code === 'forbidden') return;
  if (denied !== (j.error || 'Kein Zugang.')) { denied = j.error || 'Kein Zugang.'; notify(); }
  throw new Error(denied!);
};

/** Ein älterer Server (noch nicht neu gestartet) kennt Mitglieder noch nicht. Dann gilt: nur du, als Admin. */
const withDefaults = (j: any): State => ({ ...j, members: j.members ?? [], fixedIds: j.fixedIds ?? [], authOn: !!j.authOn, me: j.me ?? { id: '', email: '', name: 'Du', role: 'admin' } });
async function load() {
  const r = await fetch('/api/state', { headers: await authHeaders() });
  await checkAuth(r);
  state = withDefaults(await r.json());
  hydrate(state.me.id, state.mine);
  notify();
}
let booted = false;
export function boot() {
  if (booted) return;
  booted = true;
  load().catch(() => { if (!denied) { offline = true; notify(); } });
  let es: EventSource | null = null;
  let retry = 0;
  const connect = () => {
    es?.close();
    es = new EventSource(withToken('/api/events'));
    es.onopen = () => { retry = 0; };
    es.onmessage = (e) => { if (offline) { offline = false; void load(); } apply(JSON.parse(e.data)); };
    es.onerror = () => {
      if (!offline && !denied) { offline = true; notify(); }
      // Bei 401/403 oder falscher Antwort gibt EventSource auf; dann selbst neu verbinden (mit frischem Token).
      if (es?.readyState === EventSource.CLOSED && !denied) setTimeout(connect, Math.min(30000, 2000 * 2 ** retry++));
    };
  };
  connect();
  onTokenRefresh(connect);
}

export async function call<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch('/api' + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(await authHeaders()) }, body: body ? JSON.stringify(body) : undefined });
  await checkAuth(r);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Das hat nicht geklappt.'), { data: j });
  return j;
}

export const clock = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
export function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'gerade eben';
  if (m < 60) return `vor ${m} Min.`;
  if (m < 60 * 24) return `vor ${Math.round(m / 60)} Std.`;
  return new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
}
export function when(t: number) {
  const c = new Date(t), n = new Date();
  const d0 = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  const dd = Math.round((new Date(c.getFullYear(), c.getMonth(), c.getDate()).getTime() - d0) / 864e5);
  const z = clock(t);
  return dd === 0 ? `heute ${z}` : dd === 1 ? `morgen ${z}` : `${c.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })} ${z}`;
}
export const dur = (ms: number) => (ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`);
export const DAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
/** Hours between runs of an hourly routine (1 = every full hour). */
export const everyOf = (r: { every?: number }) => Math.min(12, Math.max(1, Math.round(Number(r.every) || 1)));
/** Mögliche letzte Starts einer hourly-Reihe: genau die Laufzeiten ab time im Abstand von every Stunden. */
export function lastStarts(time: string, every: number): string[] {
  const [hh, mm] = (time || '07:00').split(':').map(Number);
  const out: string[] = [];
  for (let h = hh + every; h < 24; h += every) out.push(`${String(h).padStart(2, '0')}:${String(every === 1 ? 0 : mm).padStart(2, '0')}`);
  return out;
}
export function cadence(r: RoutineT) {
  return r.kind === 'webhook' ? 'Wenn eine App den Webhook aufruft' : r.kind === 'hourly' ? (everyOf(r) > 1 ? `Alle ${everyOf(r)} Stunden ${r.until ? `von ${r.time} bis ${r.until}` : `ab ${r.time}`}` : r.until ? `Jede volle Stunde von ${r.time} bis ${r.until}` : 'Jede volle Stunde') : r.kind === 'daily' ? `Täglich um ${r.time}` : r.kind === 'weekdays' ? `Werktags um ${r.time}` : r.kind === 'weekly' ? `Jeden ${DAYS[r.weekday % 7]} um ${r.time}` : `Am letzten Tag des Monats um ${r.time}`;
}
export type Status = 'running' | 'waiting' | 'idle';
export function statusOf(s: State, agentId: string): Status {
  if (s.approvals.some((a) => a.agentId === agentId && a.status === 'open')) return 'waiting';
  return agentId in s.live ? 'running' : 'idle';
}
export function currentStep(s: State, agentId: string) {
  const run = [...s.runs].reverse().find((r) => r.agentId === agentId && (r.status === 'running' || r.status === 'waiting'));
  return run?.steps.at(-1)?.label;
}

/** Messages without threadId belong to the agent's main thread. */
export const mainThreadId = (agentId: string) => 't_' + agentId;
export const threadOf = (m: { agentId: string; threadId?: string }) => m.threadId ?? mainThreadId(m.agentId);
/** Offene Freigaben und Fragen mit ihrem Gespräch: dort zeigt der Chat die Karte, dort hängt das Badge in der Seitenleiste. Älteste zuerst. */
export function openAsks(s: State): { a: ApprovalT; threadId: string; groupId?: string }[] {
  return s.approvals.filter((a) => a.status === 'open').sort((x, y) => x.ts - y.ts).map((a) => {
    const r = s.runs.find((x) => x.id === a.runId);
    const threadId = r ? threadOf(r) : mainThreadId(a.agentId);
    return { a, threadId, groupId: (s.threads ?? []).find((t) => t.id === threadId)?.groupId };
  });
}
/** The agent's threads, main first, then most recently active. A main thread is shown even before the server has one. */
export function threadsOf(s: State, agentId: string): ThreadT[] {
  const list = (s.threads ?? []).filter((t) => t.agentId === agentId && !t.groupId);
  const main = list.find((t) => t.main) ?? { id: mainThreadId(agentId), agentId, title: 'Hauptgespräch', main: true, hasSession: false, createdAt: 0, updatedAt: 0 };
  return [main, ...list.filter((t) => !t.main).sort((a, b) => b.updatedAt - a.updatedAt)];
}

import { useSyncExternalStore } from 'react';
import { authHeaders, withToken, onTokenRefresh, userIdNow } from './auth';
import { readSnapshot, writeSnapshot, clearSnapshot } from './snapshot';
import { hydrate, applyRemote } from './sync';
import type { Look } from './look';
import { t, locale } from './i18n';

/** Widget data for a tool call (server/stepcard.ts). Older steps have none. */
export type StepCard =
  | { kind: 'mail'; op: 'send' | 'draft'; to?: string; subject?: string; preview?: string; via?: string; reply?: boolean }
  | { kind: 'search'; query: string; links?: { title: string; url: string }[] }
  | { kind: 'web'; url: string; title?: string }
  | { kind: 'file'; path: string; op: 'write' | 'edit'; add?: number; del?: number }
  | { kind: 'message'; channel: string; op?: string; to?: string; preview: string; later?: number };
export type Step = { tool: string; label: string; ts: number; card?: StepCard; ok?: boolean };
export type Attachment = { kind: 'approval'; id: string; text: string } | { kind: 'handoff'; agentId: string; text: string } | { kind: 'memory'; pageId: string; text: string; note?: string } | { kind: 'file'; name: string; path: string } | { kind: 'voice'; path: string; ms: number } | { kind: 'routine'; id: string; text: string; name?: string; cadence?: string; nextAt?: number; agentId?: string } | { kind: 'run'; runId: string; title: string; agentId: string } | { kind: 'connect'; text: string; name: string; state: 'new' | 'grant' | 'missing'; catalogId?: string; why?: string };
export type AgentT = { id: string; name: string; role: string; instructions: string; box: string; color: string; model: string; tools: string[]; connectors: string[]; alwaysAllow: string[]; starters: string[]; isChief?: boolean; pinned?: boolean; mode?: ModeT; mailName?: string; look?: Look; hasSession: boolean; createdAt: number };
export type ModeT = 'ask' | 'edits' | 'auto' | 'full';
export type MessageT = { id: string; agentId: string; from: 'user' | 'agent' | 'system' | 'handoff'; by?: string; text: string; ts: number; runId?: string; steps?: Step[]; attachments?: Attachment[]; error?: boolean; threadId?: string; reaction?: string; groupId?: string; reminder?: boolean; reply?: { id: string; who: string; text: string } };
export type RunT = { id: string; agentId: string; trigger: 'chat' | 'routine' | 'webhook' | 'handoff' | 'group'; title: string; status: 'running' | 'waiting' | 'done' | 'error' | 'stopped'; startedAt: number; endedAt?: number; costUsd?: number; tokens?: number; turns?: number; steps: Step[]; error?: string; parentRunId?: string; threadId?: string };
export type PlanStepT = { text: string; status: 'todo' | 'doing' | 'done' | 'skip'; who?: string };
export type TaskT = { goal: string; plan?: PlanStepT[]; rounds?: number; createdAt: number };
export type ThreadT = { id: string; agentId: string; title: string; main?: boolean; routineId?: string; hasSession: boolean; createdAt: number; updatedAt: number; ctx?: number; ctxBase?: { total: number; prompt: number; tools: number; top: { name: string; tokens: number }[] }; tgChat?: string; groupId?: string; task?: TaskT; mailConv?: string };
export type ApprovalT = { id: string; agentId: string; runId: string; kind: 'tool' | 'action' | 'question' | 'hire'; title: string; detail: string; toolName?: string; status: 'open' | 'approved' | 'denied' | 'answered' | 'expired'; answer?: string; decidedBy?: string; reason?: string; note?: string; ts: number; decidedAt?: number; verb?: string; channel?: string; draft?: string; options?: string[]; vault?: string[]; about?: string; effect?: 'read' | 'destructive'; conId?: string };
export type RoutineT = { id: string; name: string; agentId: string; prompt: string; kind: 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'webhook'; time: string; weekday: number; enabled: boolean; token: string; nextAt?: number; lastRunAt?: number; every?: number; until?: string };
export type PageT = { id: string; title: string; body: string; updatedAt: number; updatedBy?: string; notes: { id: string; by: string; text: string; ts: number; replaces?: string; section?: string }[] };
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
export type EndpointT = { id: string; preset: string; name: string; baseUrl: string; models: string[]; auth: 'x-api-key' | 'bearer'; api?: 'anthropic' | 'openai' | 'opencode' };
export type SettingsT = { workspace: string; /** Teambild (data:-URL) für Einladungen, '' = keins */ picture?: string; provider: ProviderT; apiKeyOnly?: boolean; /** Selbst gehostet (server/selfhost.ts) */ selfhost?: boolean; defaultModel: string; custom?: CustomT; endpoints?: EndpointT[]; endpointKeys?: Record<string, string>; mode: ModeT; rules: string; boxes: string[]; leads?: Record<string, string>; hasApiKey: boolean; apiKeyTail: string; hasToken: boolean; tokenTail: string; notify?: { telegram: boolean; chatId: string }; quiet?: { on: boolean; from: string; to: string }; hasTelegramToken?: boolean; telegramTokenTail?: string; telegramConflict?: number; telegramChat?: { on: boolean; links: TgLinkT[] }; agentMailDomain?: string; agentMailSuffix?: string };
export type TgLinkT = { chatId: string; name: string; username?: string; agentId: string; linkedAt: number; lastAt?: number };
export type LogT = { id: string; ts: number; who: string; what: string };
export type GroupMemberT = { agentId: string; role: string; brief: string };
export type GroupT = { id: string; title: string; topic: string; members: GroupMemberT[]; rounds: number; createdAt: number; updatedAt: number; live?: { speaker?: string; queue: string[] } };
export type RoleT = 'admin' | 'member';
export type MemberT = { id: string; email: string; name: string; role: RoleT; invitedAt: number; invitedBy?: string; joinedAt?: number; lastSeenAt?: number; avatar?: string };
/** Lizenz des Teams (server/license.ts, beantwortet vom Gateway). */
/** selfhost: eigener Server mit Lizenzschlüssel (server/selfhost.ts); admin: darf den Schlüssel eintragen. */
export type LicenseT = { on: boolean; exempt: boolean; licensed: boolean; paid: boolean; paidAt?: number; trialEnds?: number; price: number; currency: 'eur'; selfhost?: boolean; admin?: boolean; email?: string;
  /** Selbst gehostet: Update-Jahr. outdated: Schlüssel gültig, aber diese Version ist danach erschienen; lastVersion: Rückweg. */
  updatesUntil?: number; builtAt?: number; outdated?: boolean; lastVersion?: string };
export type MeT = { id: string; email: string; name: string; role: RoleT; avatar?: string };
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

/*
 * Mitlaufender Text der Agenten (Streaming) liegt bewusst außerhalb von state: Jedes Stück würde sonst die ganze App
 * neu zeichnen (auf dem iPhone spürbar). state.live sagt nur, wer gerade arbeitet: '' = noch kein Text, '…' = Text da.
 * Den Text selbst lesen nur die Blasen, die ihn zeigen (useLiveText), höchstens einmal pro Bild.
 */
let liveText: Record<string, string> = {};
const liveSubs = new Set<() => void>();
let liveFrame = 0;
const notifyLive = () => {
  if (liveFrame) return;
  const run = () => { liveFrame = 0; liveSubs.forEach((f) => f()); };
  // Im Hintergrund gibt es kein requestAnimationFrame; dann eben per Timer.
  liveFrame = document.hidden ? (setTimeout(run, 100) as unknown as number) : requestAnimationFrame(run);
};
const subscribeLive = (f: () => void) => { liveSubs.add(f); return () => liveSubs.delete(f); };
export const useLiveText = (agentId?: string) => useSyncExternalStore(subscribeLive, () => (agentId ? liveText[agentId] : undefined));
/** Aktueller Text ohne Abo (für Stellen, die ohnehin bei jeder Zustandsänderung neu rechnen). */
export const liveTextOf = (agentId: string) => liveText[agentId];
const liveMark = (t: string) => (t ? '…' : '');
/** Text aus dem Server-Zustand in den eigenen Speicher übernehmen, state.live behält nur die Markierung. */
function splitLive(live: Record<string, string> | undefined) {
  liveText = { ...(live ?? {}) };
  notifyLive();
  return Object.fromEntries(Object.entries(liveText).map(([k, v]) => [k, liveMark(v)]));
}
/** Aussehen eines Agenten; die Figur rendert nur neu, wenn sich genau dieses Aussehen ändert. */
export const useLook = (id?: string) => useSyncExternalStore(subscribe, () => (id ? state?.agents.find((a) => a.id === id)?.look : undefined));
export const useOffline = () => useSyncExternalStore(subscribe, () => offline);

function apply(ev: any) {
  if (ev.type === 'mine') { applyRemote(ev); return; }
  if (!state) return;
  if (ev.type === 'upsert') {
    const arr = ((state as any)[ev.coll] ?? []) as any[];
    const i = arr.findIndex((x) => x.id === ev.item.id);
    state = { ...state, [ev.coll]: i >= 0 ? arr.map((x, j) => (j === i ? ev.item : x)) : [...arr, ev.item] };
    if (ev.coll === 'members' && ev.item.id === state.me?.id) state = { ...state, me: { ...state.me, name: ev.item.name, role: ev.item.role, avatar: ev.item.avatar } };
  } else if (ev.type === 'remove') {
    state = { ...state, [ev.coll]: (((state as any)[ev.coll] ?? []) as any[]).filter((x) => x.id !== ev.id) };
  } else if (ev.type === 'settings') {
    state = { ...state, settings: { ...state.settings, ...ev.item } };
  } else if (ev.type === 'delta') {
    if (ev.text === null) { const { [ev.agentId]: _, ...rest } = liveText; liveText = rest; } else liveText = { ...liveText, [ev.agentId]: ev.text };
    notifyLive();
    // Nur wenn sich ändert, ob jemand arbeitet oder ob schon Text da ist, braucht die übrige App ein neues Bild.
    const was = state.live[ev.agentId], now = ev.text === null ? undefined : liveMark(ev.text);
    if (was === now) return;
    const live = { ...state.live };
    if (now === undefined) delete live[ev.agentId]; else live[ev.agentId] = now;
    state = { ...state, live };
  } else if (ev.type === 'reset') {
    state = { ...state, messages: state.messages.filter((m) => ev.groupId ? m.groupId !== ev.groupId : ev.threadId ? threadOf(m) !== ev.threadId : m.agentId !== ev.agentId || !!m.groupId) };
  } else return;
  notify();
}

/** Server lehnt die Anmeldung ab (401/403): Text für den Hinweis, sonst null. */
let denied: string | null = null;
/** Grund dazu: 'not_allowed' (nicht freigeschaltet) oder 'auth' (Anmeldung fehlt oder ist abgelaufen). */
let deniedCode: 'not_allowed' | 'auth' | null = null;
export const useDenied = () => useSyncExternalStore(subscribe, () => denied);
export const useDeniedCode = () => useSyncExternalStore(subscribe, () => deniedCode);
/** Keine Lizenz (402 vom Gateway oder vom selbst gehosteten Server): Stand für die Sperrseite, sonst null. */
let lock: LicenseT | null = null;
export const useLicenseLock = () => useSyncExternalStore(subscribe, () => lock);
const checkAuth = async (r: Response) => {
  if (r.status === 402) {
    const j = await r.clone().json().catch(() => ({}));
    if (j.code !== 'license') return;
    if (!lock) { lock = j.license ?? { on: true, exempt: false, licensed: false, paid: false, price: 10, currency: 'eur' }; notify(); }
    throw new Error(j.error || t('Kein Zugang.'));
  }
  if (r.status !== 401 && r.status !== 403) return;
  const j = await r.clone().json().catch(() => ({}));
  // 403 „forbidden“ heißt nur: deine Rolle darf das nicht. Das ist ein normaler Fehler, kein Rauswurf.
  if (j.code === 'forbidden') return;
  const text = j.error || t('Kein Zugang.');
  if (denied !== text) { denied = text; deniedCode = r.status === 401 ? 'auth' : 'not_allowed'; notify(); void clearSnapshot(); }
  throw new Error(denied!);
};
/** Netzwerkfehler (Server weg, offline) mit verständlichem Text statt „Failed to fetch“. */
const net = async (url: string, init?: RequestInit) => {
  try { return await fetch(url, init); } catch { throw new Error(t('Der Server ist gerade nicht erreichbar. Prüf deine Verbindung.')); }
};

/** Ein älterer Server (noch nicht neu gestartet) kennt Mitglieder noch nicht. Dann gilt: nur du, als Admin. */
const withDefaults = (j: any): State => ({ ...j, members: j.members ?? [], fixedIds: j.fixedIds ?? [], authOn: !!j.authOn, me: j.me ?? { id: '', email: '', name: 'Du', role: 'admin' } });
async function load() {
  const r = await fetch('/api/state', { headers: await authHeaders() });
  await checkAuth(r);
  // Ein Fehler (z. B. 500 mit { error }) darf den Zustand nicht durch ein halbes Objekt ersetzen.
  if (!r.ok) throw new Error('state ' + r.status);
  const j = withDefaults(await r.json());
  state = { ...j, live: splitLive(j.live) };
  hydrate(state.me.id, state.mine);
  notify();
}
let booted = false;
/** Stand kommt schon vom Server (nicht nur aus dem Gerätespeicher): erst dann wird er wieder gespeichert. */
let fresh = false;
export function boot() {
  if (booted) return;
  booted = true;
  const user = userIdNow();
  // Sofort den letzten Stand vom Gerät zeigen; /api/state ersetzt ihn, sobald es da ist.
  void readSnapshot(user).then((snap) => {
    if (state || denied || !snap) return;
    const j = withDefaults(snap);
    state = { ...j, live: {}, mine: undefined };
    notify();
  });
  // Nach jeder Änderung (gebündelt) und beim Wegwechseln speichern. Ohne live (gleich veraltet) und mine (läuft über sync.ts).
  let saveT: ReturnType<typeof setTimeout> | null = null;
  const save = () => { saveT = null; if (fresh && state && !denied) { const { live: _l, mine: _m, ...rest } = state; void writeSnapshot(user, rest); } };
  subs.add(() => { if (fresh && !saveT) saveT = setTimeout(save, 3000); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && saveT) { clearTimeout(saveT); save(); } });

  // „Verbindung unterbrochen“ erst nach einer Weile zeigen: Beim Zurückholen der iPhone-App aus dem Hintergrund
  // bricht die Live-Verbindung jedes Mal kurz ab und steht nach einem Augenblick wieder.
  let lost = false;
  let showT: ReturnType<typeof setTimeout> | null = null;
  const setLost = () => {
    lost = true;
    if (!offline && !showT) showT = setTimeout(() => { showT = null; if (lost && !denied) { offline = true; notify(); } }, 2500);
  };
  const setBack = () => {
    lost = false;
    if (showT) { clearTimeout(showT); showT = null; }
    if (offline) { offline = false; notify(); }
  };
  const reload = () => load().then(() => { fresh = true; }, () => { if (!denied) setLost(); });
  void reload();
  let es: EventSource | null = null;
  let retry = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const connect = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    es?.close();
    es = new EventSource(withToken('/api/events'));
    es.onopen = () => { retry = 0; };
    es.onmessage = (e) => {
      // Nach einer Unterbrechung im Hintergrund alles neu laden; scheitert das, bleibt der Hinweis stehen und der nächste Ping versucht es wieder.
      if (lost) { setBack(); void reload(); }
      let ev: any;
      try { ev = JSON.parse(e.data); } catch { return; }
      apply(ev);
    };
    es.onerror = () => {
      if (!denied) setLost();
      // Bei 401/403 oder falscher Antwort gibt EventSource auf; dann selbst neu verbinden (mit frischem Token).
      if (es?.readyState === EventSource.CLOSED && !denied && !timer) timer = setTimeout(connect, Math.min(30000, 2000 * 2 ** retry++));
    };
  };
  connect();
  onTokenRefresh(connect);
  // Netz wieder da oder App wieder im Vordergrund: nicht erst auf den nächsten Versuch nach bis zu 30 s warten.
  const kick = () => { if (!denied && es?.readyState !== EventSource.OPEN) { retry = 0; connect(); } };
  addEventListener('online', kick);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') kick(); });
}

export async function call<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await net('/api' + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(await authHeaders()) }, body: body ? JSON.stringify(body) : undefined });
  await checkAuth(r);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || t('Das hat nicht geklappt.')), { data: j });
  return j;
}

/** Wie call('POST', …), aber über XHR, damit der Fortschritt des Hochladens sichtbar wird (fetch kann das nicht). onProgress bekommt 0…1. */
export async function callWithProgress<T = any>(url: string, body: unknown, onProgress: (p: number) => void, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(await authHeaders()) };
  const r = await new Promise<Response>((done, fail) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api' + url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => { if (e.lengthComputable && e.total) onProgress(e.loaded / e.total); };
    x.onload = () => done(new Response(x.responseText || '{}', { status: x.status || 500, headers: { 'content-type': 'application/json' } }));
    x.onerror = () => fail(new Error(t('Der Server ist gerade nicht erreichbar. Prüf deine Verbindung.')));
    x.onabort = () => fail(Object.assign(new Error(''), { name: 'AbortError' }));
    signal?.addEventListener('abort', () => x.abort(), { once: true });
    x.send(JSON.stringify(body));
  });
  await checkAuth(r);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || t('Das hat nicht geklappt.')), { data: j });
  return j;
}

export const clock = (ts: number) => new Date(ts).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
/** Wie lange her: „vor 5 Min.“. bare = ohne „vor“/„ago“ („5 Min.“), für enge Spalten. */
export function ago(ts: number, bare = false) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return t('gerade eben');
  if (m < 60) return bare ? t('{n} Min.', { n: m }) : t('vor {n} Min.', { n: m });
  if (m < 60 * 24) { const h = Math.min(23, Math.round(m / 60)); return bare ? t('{n} Std.', { n: h }) : t('vor {n} Std.', { n: h }); }
  const d = new Date(ts);
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
/** ago() ohne „vor“: statt ago(x).replace('vor ', ''), das auf Englisch nicht greift. */
export const agoShort = (ts: number) => ago(ts, true);
export function when(ts: number) {
  const c = new Date(ts), n = new Date();
  const d0 = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  const dd = Math.round((new Date(c.getFullYear(), c.getMonth(), c.getDate()).getTime() - d0) / 864e5);
  const z = clock(ts);
  return dd === 0 ? t('heute {time}', { time: z }) : dd === 1 ? t('morgen {time}', { time: z }) : dd === -1 ? t('gestern {time}', { time: z }) : `${c.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'numeric' })} ${z}`;
}
/** Dauer: erst auf ganze Sekunden runden (sonst „1 min 60 s“), ab einer Stunde in h und min. */
export const dur = (ms: number) => {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
};
export const DAYS = [t('Sonntag'), t('Montag'), t('Dienstag'), t('Mittwoch'), t('Donnerstag'), t('Freitag'), t('Samstag')];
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
  const v = { n: everyOf(r), time: r.time, until: r.until ?? '', day: DAYS[r.weekday % 7] };
  return r.kind === 'webhook' ? t('Wenn eine App den Webhook aufruft') : r.kind === 'hourly' ? (everyOf(r) > 1 ? (r.until ? t('Alle {n} Stunden von {time} bis {until}', v) : t('Alle {n} Stunden ab {time}', v)) : r.until ? t('Jede volle Stunde von {time} bis {until}', v) : t('Jede volle Stunde')) : r.kind === 'daily' ? t('Täglich um {time}', v) : r.kind === 'weekdays' ? t('Werktags um {time}', v) : r.kind === 'weekly' ? t('Jeden {day} um {time}', v) : t('Am letzten Tag des Monats um {time}', v);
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
  const main = list.find((t) => t.main) ?? { id: mainThreadId(agentId), agentId, title: t('Hauptgespräch'), main: true, hasSession: false, createdAt: 0, updatedAt: 0 };
  return [main, ...list.filter((t) => !t.main).sort((a, b) => b.updatedAt - a.updatedAt)];
}

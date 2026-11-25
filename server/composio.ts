/**
 * Google-Dienste über Composio (composio.dev), für Server ohne eigenen Google-Client (GOOGLE_CLIENT_ID).
 *
 * Composio hat eine eigene, bei Google geprüfte App. Wer Teamwerk betreibt, trägt einmal COMPOSIO_API_KEY in
 * /etc/teamwerk.env ein; die Nutzer klicken bei Gmail, Kalender oder Drive auf „Verbinden“, melden sich bei
 * Google an und sind fertig. Von Composio sehen sie nichts.
 *
 * Ablauf: Kachel → POST /connectors → Verbindungslink von Composio → Google-Anmeldung → zurück zu
 * /api/oauth/callback?state=… (Composio hängt status und connected_account_id an) → Konto bei Composio
 * prüfen → Verbindung anlegen. Beim Agentenlauf gibt es pro Verbindung eine Composio-Sitzung, deren
 * MCP-Adresse nur dieses eine Konto bedient (composioMcp).
 *
 * Der Schlüssel bleibt auf dem Server: Er geht nur als x-api-key-Header an Composio, nie in den Browser und
 * nie in einen Prompt. Die Konto-IDs bei Composio liegen in secrets.json (composioAccounts), nicht in der
 * Verbindung, die der Browser sieht. Datenweg: Zugriffe auf Gmail usw. laufen über Composio (USA).
 */
import { randomBytes } from 'node:crypto';
import { db, upsert, uid, secrets, saveSecrets, log, type Connector } from './store.ts';
import { catalogEntry } from './catalog.ts';

const BASE = (process.env.COMPOSIO_BASE_URL || 'https://backend.composio.dev/api/v3.1').replace(/\/+$/, '');
const TIMEOUT = 20_000;
export const composioKey = () => process.env.COMPOSIO_API_KEY?.trim() || '';
export const composioConfigured = () => !!composioKey();
export const isComposio = (con?: Connector) => con?.auth === 'composio';
const enc = encodeURIComponent;

/** Für Menschen: was schiefging. Was Composio genau geantwortet hat, steht nur im Server-Log. */
async function api(method: string, p: string, body?: unknown): Promise<any> {
  let r: Response;
  try {
    r = await fetch(BASE + p, {
      method, signal: AbortSignal.timeout(TIMEOUT),
      headers: { 'x-api-key': composioKey(), accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch { throw new Error('Composio ist gerade nicht erreichbar. Versuch es gleich noch einmal.'); }
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error(`[composio] ${method} ${p.split('?')[0]} → ${r.status}`, JSON.stringify(j).slice(0, 500));
    throw new Error(r.status === 401 || r.status === 403
      ? 'Composio lehnt den Schlüssel dieses Servers ab (COMPOSIO_API_KEY).'
      : 'Composio hat die Anfrage abgelehnt. Die Details stehen im Server-Log.');
  }
  return j;
}

/** Eine feste, zufällige Nutzer-ID pro Teamwerk-Installation. Composio erfährt so weder Namen noch Adressen. */
function userId(): string {
  const s = secrets();
  if (!s.composioUser) { s.composioUser = 'teamwerk-' + randomBytes(9).toString('hex'); saveSecrets(s); }
  return s.composioUser;
}

/* Anmelde-Konfiguration pro Toolkit mit Composios eigener Google-App. Einmal gesucht oder angelegt, dann gemerkt. */
const configs = new Map<string, Promise<string>>();
function authConfig(toolkit: string): Promise<string> {
  let p = configs.get(toolkit);
  if (!p) {
    p = (async () => {
      const list = await api('GET', `/auth_configs?toolkit_slug=${enc(toolkit)}&is_composio_managed=true`);
      const hit = (list.items ?? []).find((a: any) => a?.id && a.status !== 'DISABLED' && (a.toolkit?.slug ?? toolkit) === toolkit);
      if (hit) return String(hit.id);
      const made = await api('POST', '/auth_configs', { toolkit: { slug: toolkit }, auth_config: { type: 'use_composio_managed_auth', credentials: {} } });
      const id = made.auth_config?.id ?? made.id;
      if (!id) throw new Error('Composio hat keine Anmeldung für diesen Dienst angelegt.');
      return String(id);
    })();
    configs.set(toolkit, p);
    p.catch(() => configs.delete(toolkit));
  }
  return p;
}

type Pending = { toolkit: string; catalogId: string; account: string; conId?: string; at: number };
const pending = new Map<string, Pending>();
export const isComposioState = (state: string) => pending.has(state);

/** Adresse der Google-Anmeldung (über Composio). conId: eine bestehende Verbindung neu anmelden. */
export async function startComposioLogin(origin: string, catalogId: string, conId?: string): Promise<string> {
  const toolkit = catalogEntry(catalogId)?.composio;
  if (!toolkit || !composioConfigured()) throw new Error('Die Anmeldung über Composio ist auf diesem Server nicht eingerichtet.');
  for (const [k, p] of pending) if (Date.now() - p.at > 20 * 60_000) pending.delete(k);
  const state = randomBytes(24).toString('base64url');
  const link = await api('POST', '/connected_accounts/link', {
    auth_config_id: await authConfig(toolkit), user_id: userId(), callback_url: `${origin}/api/oauth/callback?state=${state}`,
  });
  if (!link.redirect_url || !link.connected_account_id) throw new Error('Composio hat keinen Anmeldelink geliefert.');
  pending.set(state, { toolkit, catalogId, account: String(link.connected_account_id), conId, at: Date.now() });
  return String(link.redirect_url);
}

/* Welche Adresse angemeldet ist: Composio liefert sie nicht mit, also einmal bei Google nachfragen (über Composio). */
const WHO: Record<string, [string, (j: any) => unknown]> = {
  gmail: ['https://gmail.googleapis.com/gmail/v1/users/me/profile', (j) => j?.emailAddress],
  googlecalendar: ['https://www.googleapis.com/calendar/v3/calendars/primary', (j) => j?.id],
  googledrive: ['https://www.googleapis.com/drive/v3/about?fields=user', (j) => j?.user?.emailAddress],
};
async function accountEmail(toolkit: string, account: string): Promise<string> {
  const w = WHO[toolkit];
  if (!w) return '';
  try {
    const r = await api('POST', '/tools/execute/proxy', { endpoint: w[0], method: 'GET', connected_account_id: account });
    const v = w[1](r?.data ?? r);
    return typeof v === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? v.toLowerCase() : '';
  } catch { return ''; }
}

const drop = (account: string) => api('DELETE', `/connected_accounts/${enc(account)}?revoke_on_delete=true`).then(() => true, () => false);

/** Rücksprung von Composio: Konto prüfen, Verbindung anlegen oder auffrischen. */
export async function finishComposioLogin(q: Record<string, string>): Promise<Connector> {
  const p = pending.get(String(q.state ?? ''));
  if (!p) throw new Error('Diese Anmeldung ist abgelaufen oder unbekannt. Starte sie neu.');
  pending.delete(String(q.state));
  const fail = (msg: string): never => { void drop(p.account); throw new Error(msg); };
  // Die Parameter allein beweisen nichts: Konto-ID muss zu dieser Anmeldung passen, der Status kommt von Composio selbst.
  if (q.connected_account_id && q.connected_account_id !== p.account) fail('Die Rückmeldung passt nicht zu dieser Anmeldung. Starte sie neu.');
  if (q.status && q.status !== 'success') fail('Die Anmeldung bei Google wurde abgebrochen.');
  const acc = await api('GET', `/connected_accounts/${enc(p.account)}`);
  if (acc?.status !== 'ACTIVE') fail('Die Anmeldung bei Google ist nicht fertig geworden. Starte sie neu.');

  const entry = catalogEntry(p.catalogId)!;
  const email = await accountEmail(p.toolkit, p.account);
  let con = p.conId ? db.connectors.find((x) => x.id === p.conId)
    : email ? db.connectors.find((x) => isComposio(x) && x.catalogId === p.catalogId && x.account?.toLowerCase() === email) : undefined;
  if (p.conId && !con) fail('Die Verbindung gibt es nicht mehr.');
  if (p.conId && con?.account && email && con.account.toLowerCase() !== email) fail(`Du hast dich mit ${email} angemeldet, diese Verbindung gehört aber zu ${con.account}. Melde dich mit dem richtigen Konto an.`);

  if (!con) {
    const taken = (n: string) => db.connectors.some((x) => x.name.toLowerCase() === n.toLowerCase());
    const base = email ? (p.toolkit === 'gmail' ? email : `${entry.name} ${email}`) : entry.name;
    let name = base;
    for (let i = 2; taken(name); i++) name = `${base} ${i}`;
    con = { id: uid('c_'), name, url: '', hasToken: false, catalogId: p.catalogId, auth: 'composio', status: 'ready', connectedAt: Date.now() };
  }
  const s = secrets();
  const old = s.composioAccounts?.[con.id];
  s.composioAccounts = { ...(s.composioAccounts ?? {}), [con.id]: p.account };
  saveSecrets(s);
  if (old && old !== p.account) void drop(old);
  sessions.delete(con.id);
  Object.assign(con, { status: 'ready', error: undefined, connectedAt: Date.now(), ...(email ? { account: email } : {}) });
  upsert('connectors', con);
  log('Du', `verbindet ${entry.name}${email ? ' ' + email : ''}`);
  return con;
}

/* Pro Verbindung eine Sitzung bei Composio. Sitzungen laufen laut Composio nicht ab; gemerkt bis zum Neustart. */
const sessions = new Map<string, Promise<string | null>>();
const ENDED = new Set(['EXPIRED', 'FAILED', 'INACTIVE', 'REVOKED']);

/** MCP-Adresse und Header für einen Agentenlauf. null = gerade nicht nutzbar (nicht angemeldet, Composio weg). */
export async function composioMcp(con: Connector): Promise<{ url: string; headers: Record<string, string> } | null> {
  const account = secrets().composioAccounts?.[con.id];
  const toolkit = catalogEntry(con.catalogId)?.composio;
  if (!account || !toolkit || !composioConfigured() || con.status === 'login') return null;
  let job = sessions.get(con.id);
  if (!job) {
    job = (async () => {
      const acc = await api('GET', `/connected_accounts/${enc(account)}`);
      if (ENDED.has(String(acc?.status))) {
        Object.assign(con, { status: 'login', error: 'Der Google-Zugriff ist abgelaufen oder wurde widerrufen. Bitte neu anmelden.' });
        upsert('connectors', con);
        return null;
      }
      const ses = await api('POST', '/tool_router/session', {
        user_id: userId(),
        toolkits: { enable: [toolkit] },
        connected_accounts: { [toolkit]: [account] },
        // Nur die Werkzeuge dieses Dienstes, kein Verbinden neuer Konten und keine Composio-eigenen Hilfswerkzeuge.
        manage_connections: { enable: false }, workbench: { enable: false }, search: { enable: false },
        preload: { tools: 'all' }, execute: { enable_multi_execute: false },
      });
      const url = ses?.mcp?.url;
      if (!url) { console.error('[composio] Sitzung ohne MCP-Adresse', JSON.stringify(ses).slice(0, 300)); return null; }
      return String(url);
    })().catch((e) => { console.error('[composio] Sitzung nicht angelegt:', e?.message ?? e); return null; });
    sessions.set(con.id, job);
    void job.then((u) => { if (!u) sessions.delete(con.id); });
  }
  const url = await job;
  return url ? { url, headers: { 'x-api-key': composioKey() } } : null;
}

/** Trennen: Konto bei Composio löschen und den Zugriff bei Google widerrufen. Liefert einen Hinweis, wenn das nicht geklappt hat. */
export async function disconnectComposio(conId: string): Promise<string | undefined> {
  const s = secrets();
  const account = s.composioAccounts?.[conId];
  sessions.delete(conId);
  if (!account) return;
  delete s.composioAccounts![conId];
  saveSecrets(s);
  if (await drop(account)) return;
  return 'Composio war nicht erreichbar, der Zugriff ist dort noch nicht entfernt. Du kannst ihn unter myaccount.google.com/permissions selbst entziehen.';
}

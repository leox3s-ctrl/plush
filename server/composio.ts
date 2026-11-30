/**
 * Services via Composio (composio.dev): Google without our own Google client (GOOGLE_CLIENT_ID) and every service
 * for which you would otherwise have to create your own OAuth app (Slack, Outlook, HubSpot …, see server/catalog.ts).
 *
 * Composio has its own verified apps for these services. Whoever runs Plush pastes their own Composio API key once
 * under Connections (saved in secrets.json) or sets COMPOSIO_API_KEY in the environment; users click "Verbinden",
 * sign in with the service and are done.
 * They see nothing of Composio.
 *
 * Flow: tile → POST /connectors → connection link from Composio → Google sign-in → back to
 * /api/oauth/callback?state=… (Composio appends status and connected_account_id) → check the account at Composio
 * → create the connection. During an agent run there is one Composio session per connection, whose
 * MCP address serves only this one account (composioMcp).
 *
 * The key stays on the server: it only goes to Composio as an x-api-key header, never to the browser and
 * never into a prompt. The account IDs at Composio live in secrets.json (composioAccounts), not in the
 * connection the browser sees. Data path: access to Gmail etc. goes through Composio (USA).
 */
import { randomBytes } from 'node:crypto';
import { db, upsert, uid, secrets, saveSecrets, log, type Connector } from './store.ts';
import { catalogEntry } from './catalog.ts';
import { scoped } from './tenant.ts';
import { t } from './i18n/index.ts';

const BASE = (process.env.COMPOSIO_BASE_URL || 'https://backend.composio.dev/api/v3.1').replace(/\/+$/, '');
const TIMEOUT = 20_000;
const envKey = () => process.env.COMPOSIO_API_KEY?.trim() || '';
/** Key from the app (secrets.json) first, then the environment. */
export const composioKey = () => secrets().composioKey?.trim() || envKey();
export const composioConfigured = () => !!composioKey();
/** For the settings: is Composio on, and where does the key come from ('app' can be changed in the UI, 'env' only on the server). */
export function composioState(): { on: boolean; source?: 'app' | 'env'; tail?: string } {
  const app = secrets().composioKey?.trim();
  if (app) return { on: true, source: 'app', tail: '…' + app.slice(-4) };
  return envKey() ? { on: true, source: 'env' } : { on: false };
}
/** Checks a key with Composio before it is saved. Returns an error sentence, or null if Composio accepts it. */
export async function checkComposioKey(key: string): Promise<string | null> {
  let r: Response;
  try {
    r = await fetch(`${BASE}/auth_configs?limit=1`, { signal: AbortSignal.timeout(TIMEOUT), headers: { 'x-api-key': key, accept: 'application/json' } });
  } catch { return t('Composio ist gerade nicht erreichbar. Versuch es gleich noch einmal.'); }
  if (r.ok) return null;
  if (r.status === 401 || r.status === 403) return t('Composio kennt diesen Schlüssel nicht. Kopier ihn bitte vollständig aus deinem Composio-Projekt (Settings → API Keys).');
  console.error(`[composio] key check → ${r.status}`);
  return t('Composio hat die Anfrage abgelehnt. Die Details stehen im Server-Log.');
}
/** After a key change: auth configs belong to the old Composio project, so forget them. */
export function forgetComposioConfigs() { configs.clear(); }
/** Old connection with its own app (created before Composio) whose service is now available via Composio: signs in through it. */
export const composioReplaces = (con?: Connector) => con?.auth === 'app' && !!catalogEntry(con.catalogId ?? '')?.composio && composioConfigured();
export const isComposio = (con?: Connector) => con?.auth === 'composio';
/** Note on the tile. A function because the language is only known at delivery. */
export const composioNote = () => t('Anmeldung direkt beim Dienst, ohne Passwort oder Schlüssel in Plush. Die Zugriffe laufen über den Dienst Composio (USA); Plush speichert keine Zugangsdaten.');

type Offer = { auth: string; composio?: string; google?: boolean; note?: string; url: string; setup?: string; native?: string; endpoints?: unknown; scopes?: string[]; fields?: unknown };
/**
 * What the catalog offers: entries that only exist via Composio are not there without COMPOSIO_API_KEY. With the key,
 * services that would otherwise need their own app (auth 'app') become a one-click login. Google is handled by withGoogleClient.
 */
export function withComposio<T extends Offer>(catalog: T[]): T[] {
  if (!composioConfigured()) return catalog.filter((e) => e.auth !== 'composio');
  const COMPOSIO_NOTE = composioNote();
  return catalog.map((e) => {
    if (e.google) return e;
    if (e.auth === 'composio') return { ...e, note: e.note ? `${e.note} ${COMPOSIO_NOTE}` : COMPOSIO_NOTE };
    if (e.composio && e.auth === 'app') return { ...e, auth: 'composio', url: '', note: COMPOSIO_NOTE, setup: undefined, native: undefined, endpoints: undefined, scopes: undefined, fields: undefined };
    return e;
  });
}
const enc = encodeURIComponent;

/** For humans: what went wrong. What exactly Composio answered is only in the server log. */
async function api(method: string, p: string, body?: unknown): Promise<any> {
  let r: Response;
  try {
    r = await fetch(BASE + p, {
      method, signal: AbortSignal.timeout(TIMEOUT),
      headers: { 'x-api-key': composioKey(), accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch { throw new Error(t('Composio ist gerade nicht erreichbar. Versuch es gleich noch einmal.')); }
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error(`[composio] ${method} ${p.split('?')[0]} → ${r.status}`, JSON.stringify(j).slice(0, 500));
    throw new Error(r.status === 401 || r.status === 403
      ? t('Composio lehnt den Schlüssel ab. Trag unter Verbindungen einen neuen ein.')
      : t('Composio hat die Anfrage abgelehnt. Die Details stehen im Server-Log.'));
  }
  return j;
}

/** One fixed, random user ID per Plush installation. That way Composio learns neither names nor addresses. */
function userId(): string {
  const s = secrets();
  if (!s.composioUser) { s.composioUser = 'teamwerk-' + randomBytes(9).toString('hex'); saveSecrets(s); }
  return s.composioUser;
}

/* Auth config per toolkit with Composio's own Google app. Looked up or created once, then remembered. */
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
      if (!id) throw new Error(t('Composio hat keine Anmeldung für diesen Dienst angelegt.'));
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

/** Address of the Google sign-in (via Composio). conId: sign in an existing connection again. */
export async function startComposioLogin(origin: string, catalogId: string, conId?: string): Promise<string> {
  const toolkit = catalogEntry(catalogId)?.composio;
  if (!toolkit || !composioConfigured()) throw new Error(t('Die Anmeldung über Composio ist auf diesem Server nicht eingerichtet.'));
  for (const [k, p] of pending) if (Date.now() - p.at > 20 * 60_000) pending.delete(k);
  const state = scoped(randomBytes(24).toString('base64url'));
  const link = await api('POST', '/connected_accounts/link', {
    auth_config_id: await authConfig(toolkit), user_id: userId(), callback_url: `${origin}/api/oauth/callback?state=${state}`,
  });
  if (!link.redirect_url || !link.connected_account_id) throw new Error(t('Composio hat keinen Anmeldelink geliefert.'));
  pending.set(state, { toolkit, catalogId, account: String(link.connected_account_id), conId, at: Date.now() });
  return String(link.redirect_url);
}

/* Which address is signed in: Composio doesn't return it, so ask the service once (via Composio). */
type Who = [string, (j: any) => unknown];
const MICROSOFT: Who = ['https://graph.microsoft.com/v1.0/me', (j) => j?.mail || j?.userPrincipalName];
const WHO: Record<string, Who> = {
  gmail: ['https://gmail.googleapis.com/gmail/v1/users/me/profile', (j) => j?.emailAddress],
  googlecalendar: ['https://www.googleapis.com/calendar/v3/calendars/primary', (j) => j?.id],
  googledrive: ['https://www.googleapis.com/drive/v3/about?fields=user', (j) => j?.user?.emailAddress],
  googlesheets: ['https://www.googleapis.com/drive/v3/about?fields=user', (j) => j?.user?.emailAddress],
  googledocs: ['https://www.googleapis.com/drive/v3/about?fields=user', (j) => j?.user?.emailAddress],
  googleslides: ['https://www.googleapis.com/drive/v3/about?fields=user', (j) => j?.user?.emailAddress],
  ...Object.fromEntries(['outlook', 'one_drive', 'share_point', 'excel', 'microsoft_word', 'onenote', 'microsoft_bookings', 'microsoft_teams', 'microsoft_planner', 'microsoft_todo'].map((t) => [t, MICROSOFT])),
};
async function accountEmail(toolkit: string, account: string): Promise<string> {
  const w = WHO[toolkit];
  if (!w) return '';
  try {
    // user_id is required as soon as 2FA is on in the Composio project.
    const r = await api('POST', '/tools/execute/proxy', { endpoint: w[0], method: 'GET', connected_account_id: account, user_id: userId() });
    const v = w[1](r?.data ?? r);
    return typeof v === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? v.toLowerCase() : '';
  } catch { return ''; }
}

/**
 * Delete the account at Composio. revoke: also revoke it at the service. Not when replacing it with a new sign-in:
 * Google then revokes the app's entire access to the account, including the new account at Composio.
 */
const drop = (account: string, revoke = true) => api('DELETE', `/connected_accounts/${enc(account)}?revoke_on_delete=${revoke}`).then(() => true, () => false);

/** Return from Composio: check the account, create or refresh the connection. */
export async function finishComposioLogin(q: Record<string, string>): Promise<Connector> {
  const p = pending.get(String(q.state ?? ''));
  if (!p) throw new Error(t('Diese Anmeldung ist abgelaufen oder unbekannt. Starte sie neu.'));
  pending.delete(String(q.state));
  // On a re-sign-in the existing connection hangs on the same access at the service: only clean up at Composio.
  const fail = (msg: string): never => { void drop(p.account, !p.conId); throw new Error(msg); };
  const entry = catalogEntry(p.catalogId)!;
  // The parameters alone prove nothing: the account ID must match this sign-in, and the status comes from Composio itself.
  if (q.connected_account_id && q.connected_account_id !== p.account) fail(t('Die Rückmeldung passt nicht zu dieser Anmeldung. Starte sie neu.'));
  if (q.status && q.status !== 'success') fail(t('Die Anmeldung bei {name} wurde abgebrochen.', { name: entry.name }));
  const acc = await api('GET', `/connected_accounts/${enc(p.account)}`);
  if (acc?.status !== 'ACTIVE') fail(t('Die Anmeldung bei {name} ist nicht fertig geworden. Starte sie neu.', { name: entry.name }));

  const email = await accountEmail(p.toolkit, p.account);
  let con = p.conId ? db.connectors.find((x) => x.id === p.conId)
    : email ? db.connectors.find((x) => isComposio(x) && x.catalogId === p.catalogId && x.account?.toLowerCase() === email) : undefined;
  if (p.conId && !con) fail(t('Die Verbindung gibt es nicht mehr.'));
  if (p.conId && con?.account && email && con.account.toLowerCase() !== email) fail(t('Du hast dich mit {email} angemeldet, diese Verbindung gehört aber zu {account}. Melde dich mit dem richtigen Konto an.', { email, account: con.account }));

  if (!con) {
    const taken = (n: string) => db.connectors.some((x) => x.name.toLowerCase() === n.toLowerCase());
    const base = email ? (p.toolkit === 'gmail' || p.toolkit === 'outlook' ? email : `${entry.name} ${email}`) : entry.name;
    let name = base;
    for (let i = 2; taken(name); i++) name = `${base} ${i}`;
    con = { id: uid('c_'), name, url: '', hasToken: false, catalogId: p.catalogId, auth: 'composio', status: 'ready', connectedAt: Date.now() };
  }
  const s = secrets();
  const old = s.composioAccounts?.[con.id];
  s.composioAccounts = { ...(s.composioAccounts ?? {}), [con.id]: p.account };
  saveSecrets(s);
  if (old && old !== p.account) void drop(old, false);
  sessions.delete(con.id);
  // auth/url: an old connection with its own app becomes a Composio connection.
  Object.assign(con, { auth: 'composio', url: '', status: 'ready', error: undefined, connectedAt: Date.now(), ...(email ? { account: email } : {}) });
  upsert('connectors', con);
  log('Du', t('verbindet {name}', { name: `${entry.name}${email ? ' ' + email : ''}` }));
  return con;
}

/* One session at Composio per connection. According to Composio sessions don't expire; remembered until restart. */
const sessions = new Map<string, Promise<string | null>>();
const ENDED = new Set(['EXPIRED', 'FAILED', 'INACTIVE', 'REVOKED']);

/** MCP address and headers for an agent run. null = not usable right now (not signed in, Composio gone). */
export async function composioMcp(con: Connector): Promise<{ url: string; headers: Record<string, string> } | null> {
  const account = secrets().composioAccounts?.[con.id];
  const entry = catalogEntry(con.catalogId);
  const toolkit = entry?.composio;
  if (!account || !toolkit || !composioConfigured() || con.status === 'login') return null;
  let job = sessions.get(con.id);
  if (!job) {
    job = (async () => {
      const acc = await api('GET', `/connected_accounts/${enc(account)}`);
      if (ENDED.has(String(acc?.status))) {
        Object.assign(con, { status: 'login', error: t('Der Zugriff auf {name} ist abgelaufen oder wurde widerrufen. Bitte neu anmelden.', { name: entry?.name ?? con.name }) });
        upsert('connectors', con);
        return null;
      }
      const ses = await api('POST', '/tool_router/session', {
        user_id: userId(),
        toolkits: { enable: [toolkit] },
        connected_accounts: { [toolkit]: [account] },
        // Only this service's tools, no connecting of new accounts and no Composio helper tools.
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

/** Disconnect: delete the account at Composio and revoke access at the service. Returns a note if that didn't work. */
export async function disconnectComposio(conId: string, catalogId?: string): Promise<string | undefined> {
  const s = secrets();
  const account = s.composioAccounts?.[conId];
  sessions.delete(conId);
  if (!account) return;
  delete s.composioAccounts![conId];
  saveSecrets(s);
  if (await drop(account)) return;
  const entry = catalogEntry(catalogId);
  return entry?.google
    ? t('Composio war nicht erreichbar, der Zugriff ist dort noch nicht entfernt. Du kannst ihn unter myaccount.google.com/permissions selbst entziehen.')
    : entry?.name
      ? t('Composio war nicht erreichbar, der Zugriff ist dort noch nicht entfernt. Du kannst ihn in den Kontoeinstellungen von {name} selbst entziehen.', { name: entry.name })
      : t('Composio war nicht erreichbar, der Zugriff ist dort noch nicht entfernt. Du kannst ihn in den Kontoeinstellungen des Dienstes selbst entziehen.');
}

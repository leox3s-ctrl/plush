/**
 * OAuth for remote MCP servers (MCP authorization spec): discovery via protected-resource metadata,
 * dynamic client registration where the service allows it, otherwise your own client ID,
 * authorization code with PKCE, refresh before each run.
 * Tokens live in secrets.json and never reach the browser or the agents.
 */
import { createHash, randomBytes } from 'node:crypto';
import { db, upsert, secrets, saveSecrets, log, type Connector, type OAuthGrant } from './store.ts';
import { catalogEntry } from './catalog.ts';
import { googleClient } from './google.ts';
import { scoped } from './tenant.ts';
import { t as tr } from './i18n/index.ts';
import { guardedFetch, blockPrivate } from './netguard.ts';

const UA = { 'user-agent': 'Plush' };
const TIMEOUT = 15000;
type Meta = Record<string, any>;
type Pending = { connectorId: string; verifier: string; pkce: boolean; redirectUri: string; resource: string; tokenEndpoint: string; clientId: string; clientSecret?: string; authMethod?: string; issuer: string; at: number };
const pending = new Map<string, Pending>();
const refreshing = new Map<string, Promise<string | null>>();

const b64url = (b: Buffer) => b.toString('base64url');

/**
 * Addresses from foreign metadata (authorization/token/registration endpoint, issuer, resource_metadata) end up in the
 * browser's location bar and in our own requests. Only https; http only for localhost when private addresses are allowed
 * (self-hosted development). Anything else (javascript:, data:, file: …) would be XSS under Plush's origin.
 */
export function safeEndpoint(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 2000) return null;
  let u: URL;
  try { u = new URL(v); } catch { return null; }
  if (u.username || u.password) return null;
  if (u.protocol === 'https:') return u.toString();
  if (u.protocol === 'http:' && !blockPrivate() && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return u.toString();
  return null;
}

async function getJson(url: string, retry = true): Promise<Meta | null> {
  try {
    const r = await guardedFetch(url, { headers: { accept: 'application/json', ...UA }, signal: AbortSignal.timeout(TIMEOUT) });
    if (r.status >= 500 && retry) return getJson(url, false);
    if (!r.ok) return null;
    const j = await r.json();
    return j && typeof j === 'object' ? j : null;
  } catch { return retry ? getJson(url, false) : null; }
}

/** Finds the authorization server of a MCP server and what it supports. */
export async function discover(mcpUrl: string) {
  const u = new URL(mcpUrl);
  let hinted = '';
  try {
    const r = await guardedFetch(mcpUrl, {
      method: 'POST', signal: AbortSignal.timeout(TIMEOUT),
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...UA },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Plush', version: '1' } } }),
    });
    hinted = r.headers.get('www-authenticate')?.match(/resource_metadata="([^"]+)"/)?.[1] ?? '';
    await r.body?.cancel().catch(() => {});
  } catch (e: any) { throw new Error(e?.readable ? e.message : tr('Der Dienst antwortet nicht. Stimmt die Adresse?')); }
  hinted = safeEndpoint(hinted) ?? '';
  const path = u.pathname.replace(/\/$/, '');
  let prm: Meta | null = null;
  for (const c of [hinted, `${u.origin}/.well-known/oauth-protected-resource${path}`, `${u.origin}/.well-known/oauth-protected-resource`]) if (c && (prm = await getJson(c))) break;
  const issuer: string = safeEndpoint(prm?.authorization_servers?.[0]) ?? u.origin;
  const a = new URL(issuer);
  const ap = a.pathname.replace(/\/$/, '');
  let as: Meta | null = null;
  for (const c of [`${a.origin}/.well-known/oauth-authorization-server${ap}`, `${a.origin}/.well-known/openid-configuration${ap}`, ap ? `${a.origin}${ap}/.well-known/openid-configuration` : '']) if (c && (as = await getJson(c))) break;
  if (!as?.authorization_endpoint || !as?.token_endpoint) throw new Error(tr('Dieser Dienst bietet keine Anmeldung per OAuth an. Trag stattdessen einen Token ein.'));
  // Never pass on foreign addresses unchecked: authorization_endpoint is opened in the browser.
  const authorize = safeEndpoint(as.authorization_endpoint), token = safeEndpoint(as.token_endpoint);
  if (!authorize || !token) throw new Error(tr('Der Dienst nennt eine unsichere Anmeldeadresse (nur https ist erlaubt).'));
  as = { ...as, authorization_endpoint: authorize, token_endpoint: token, registration_endpoint: safeEndpoint(as.registration_endpoint) ?? undefined };
  return { resource: String(prm?.resource ?? mcpUrl), scopes: (prm?.scopes_supported ?? []) as string[], issuer, as };
}

async function register(as: Meta, redirectUri: string): Promise<Pick<OAuthGrant, 'clientId' | 'clientSecret' | 'authMethod'>> {
  for (const method of ['none', 'client_secret_post']) {
    try {
      const r = await guardedFetch(as.registration_endpoint, {
        method: 'POST', signal: AbortSignal.timeout(TIMEOUT), headers: { 'content-type': 'application/json', accept: 'application/json', ...UA },
        body: JSON.stringify({ client_name: 'Plush', redirect_uris: [redirectUri], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: method }),
      });
      if (!r.ok) continue;
      const j = await r.json();
      if (j.client_id) return { clientId: j.client_id, clientSecret: j.client_secret, authMethod: j.token_endpoint_auth_method ?? method };
    } catch {}
  }
  throw new Error(tr('Plush konnte sich bei diesem Dienst nicht als App registrieren.'));
}

/** Public address of Plush's client metadata. Only over https and not local, because the service loads the document itself. */
export function clientMetadataUrl(origin: string): string | '' {
  const u = new URL(origin);
  return u.protocol === 'https:' && !/^(localhost|127\.|\[::1\])/.test(u.hostname) && !u.hostname.endsWith('.localhost') ? `${origin}/api/oauth/client-metadata` : '';
}
/** The document behind clientMetadataUrl: the client_id must be exactly its own address. */
export const clientMetadata = (origin: string) => ({
  client_id: `${origin}/api/oauth/client-metadata`, client_name: 'Plush', client_uri: origin,
  redirect_uris: [`${origin}/api/oauth/callback`], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
});

/** Basic auth if the server wants it, otherwise the secret goes into the body. */
function clientAuth(form: URLSearchParams, g: { clientId: string; clientSecret?: string; authMethod?: string }): Record<string, string> {
  form.set('client_id', g.clientId);
  if (!g.clientSecret) return {};
  if (g.authMethod === 'client_secret_basic') return { authorization: 'Basic ' + Buffer.from(`${encodeURIComponent(g.clientId)}:${encodeURIComponent(g.clientSecret)}`).toString('base64') };
  form.set('client_secret', g.clientSecret);
  return {};
}

async function tokenRequest(endpoint: string, form: URLSearchParams, headers: Record<string, string>) {
  const r = await guardedFetch(endpoint, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT), headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', ...UA, ...headers }, body: form });
  const text = await r.text();
  let j: any = {};
  try { j = JSON.parse(text); } catch { j = Object.fromEntries(new URLSearchParams(text)); }
  if (!r.ok || !j.access_token) throw Object.assign(new Error(j.error_description || j.error || tr('Anmeldung abgelehnt ({status}).', { status: r.status })), { status: r.status });
  return j as { access_token: string; refresh_token?: string; expires_in?: number | string; scope?: string };
}

function mark(con: Connector, patch: Partial<Connector>) { Object.assign(con, patch); upsert('connectors', con); }

/** Builds the login URL. The browser opens it; the service sends the user back to /api/oauth/callback. */
export async function startLogin(con: Connector, origin: string): Promise<string> {
  const entry = catalogEntry(con.catalogId);
  const redirectUri = `${origin}/api/oauth/callback`;
  // Services without MCP discovery (LinkedIn) bring fixed endpoints and always need your own app.
  const d = entry?.endpoints
    ? { resource: '', scopes: entry.scopes ?? [], issuer: entry.endpoints.authorize, as: { authorization_endpoint: entry.endpoints.authorize, token_endpoint: entry.endpoints.token, token_endpoint_auth_methods_supported: ['client_secret_post'] } as Meta }
    : await discover(con.url);
  const pkce = entry?.endpoints?.pkce ?? true;
  const g: OAuthGrant = { ...(secrets().connectorOAuth?.[con.id] ?? {}) };
  // Google services use Plush's own Google client if the server has one (unless you entered your own app).
  const gc = entry?.google && !g.manual ? googleClient() : null;
  if (gc) Object.assign(g, { clientId: gc.id, clientSecret: gc.secret, authMethod: 'client_secret_post' });
  // A client registered for another redirect address (e.g. local vs. VPS) or another issuer can't be reused.
  const dynamic = g.clientId && !g.manual && !gc;
  if (dynamic && (g.redirectUri !== redirectUri || g.issuer !== d.issuer)) { delete g.clientId; delete g.clientSecret; delete g.authMethod; }
  if (!g.clientId) {
    // Self-registration first; if the service refuses it (Vercel only allows verified addresses) or has none, Plush identifies
    // itself with its metadata document (Client ID Metadata Document): the client_id is then that document's public https address.
    const cimd = d.as.client_id_metadata_document_supported === true && clientMetadataUrl(origin);
    const reg = d.as.registration_endpoint ? await register(d.as, redirectUri).catch((e: Error) => e) : null;
    if (reg && !(reg instanceof Error)) Object.assign(g, reg);
    else if (cimd) Object.assign(g, { clientId: cimd, clientSecret: undefined, authMethod: 'none' });
    else if (reg instanceof Error) throw reg;
    else {
      mark(con, { status: 'app', auth: 'app' });
      throw new Error(tr('Dieser Dienst erlaubt keine Selbstregistrierung. Leg dort eine App an und trag Client-ID und Secret ein.'));
    }
  }
  if (!g.authMethod && g.clientSecret) {
    const sup: string[] = d.as.token_endpoint_auth_methods_supported ?? [];
    g.authMethod = sup.includes('client_secret_post') || !sup.length ? 'client_secret_post' : 'client_secret_basic';
  }
  Object.assign(g, { redirectUri, issuer: d.issuer, tokenEndpoint: d.as.token_endpoint });
  // Read again after the network calls: anything saved meanwhile (other tokens) must survive.
  if (!db.connectors.some((c) => c.id === con.id)) throw new Error(tr('Die Verbindung gibt es nicht mehr.'));
  const s = secrets();
  s.connectorOAuth = { ...(s.connectorOAuth ?? {}), [con.id]: g };
  saveSecrets(s);

  const verifier = b64url(randomBytes(32));
  const state = scoped(b64url(randomBytes(24)));
  for (const [k, p] of pending) if (Date.now() - p.at > 15 * 60_000) pending.delete(k);
  pending.set(state, { connectorId: con.id, verifier, pkce, redirectUri, resource: d.resource, tokenEndpoint: d.as.token_endpoint, clientId: g.clientId!, clientSecret: g.clientSecret, authMethod: g.authMethod, issuer: d.issuer, at: Date.now() });
  const authUrl = safeEndpoint(d.as.authorization_endpoint);
  if (!authUrl) throw new Error(tr('Der Dienst nennt eine unsichere Anmeldeadresse (nur https ist erlaubt).'));
  const q = new URL(authUrl);
  const scopes = entry?.scopes ?? d.scopes;
  const params: Record<string, string> = {
    response_type: 'code', client_id: g.clientId!, redirect_uri: redirectUri, state,
    ...(pkce ? { code_challenge: b64url(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256' } : {}),
    ...(d.resource ? { resource: d.resource } : {}),
    ...(scopes.length ? { scope: scopes.join(' ') } : {}), ...(entry?.authParams ?? {}),
  };
  for (const [k, v] of Object.entries(params)) q.searchParams.set(k, v);
  return q.toString();
}

/** Exchanges the code from the callback for tokens. */
export async function finishLogin(state: string, code: string): Promise<Connector> {
  const p = pending.get(state);
  if (!p) throw new Error(tr('Diese Anmeldung ist abgelaufen oder unbekannt. Starte sie neu.'));
  pending.delete(state);
  const con = db.connectors.find((c) => c.id === p.connectorId);
  if (!con) throw new Error(tr('Die Verbindung gibt es nicht mehr.'));
  const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: p.redirectUri });
  if (p.pkce) form.set('code_verifier', p.verifier);
  if (p.resource) form.set('resource', p.resource);
  try {
    const t = await tokenRequest(p.tokenEndpoint, form, clientAuth(form, p));
    const s = secrets();
    const g = s.connectorOAuth?.[con.id] ?? {};
    Object.assign(g, { accessToken: t.access_token, refreshToken: t.refresh_token ?? g.refreshToken, scope: t.scope, expiresAt: t.expires_in ? Date.now() + Number(t.expires_in) * 1000 : undefined });
    s.connectorOAuth = { ...(s.connectorOAuth ?? {}), [con.id]: g };
    saveSecrets(s);
    mark(con, { status: 'ready', connectedAt: Date.now(), error: undefined, auth: con.auth === 'app' ? 'app' : 'oauth' });
    log('Du', tr('verbindet {name}', { name: con.name }));
    return con;
  } catch (e: any) {
    mark(con, { status: 'login', error: String(e.message ?? e).slice(0, 200) });
    throw e;
  }
}

async function refresh(con: Connector): Promise<string | null> {
  const s = secrets();
  const g = s.connectorOAuth?.[con.id];
  if (!g?.refreshToken || !g.tokenEndpoint || !g.clientId) return null;
  const form = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: g.refreshToken });
  const entry = catalogEntry(con.catalogId);
  if (!entry?.url.includes('googleapis.com') && !entry?.endpoints) form.set('resource', con.url);
  try {
    const t = await tokenRequest(g.tokenEndpoint, form, clientAuth(form, g as any));
    const fresh = secrets();
    const fg = fresh.connectorOAuth?.[con.id];
    if (!fg) return null;
    Object.assign(fg, { accessToken: t.access_token, refreshToken: t.refresh_token ?? fg.refreshToken, expiresAt: t.expires_in ? Date.now() + Number(t.expires_in) * 1000 : undefined });
    saveSecrets(fresh);
    // A hiccup earlier may have left "Bitte neu anmelden" on the connection although it works again.
    if (con.status === 'login') mark(con, { status: 'ready', error: undefined });
    return t.access_token;
  } catch (e: any) {
    // Only a refusal by the service ends the login. Timeouts, network errors, 408/429 and 5xx are temporary: try again next run.
    if (e?.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) mark(con, { status: 'login', error: tr('Anmeldung abgelaufen. Bitte neu anmelden.') });
    return null;
  }
}

/* Headers that Plush or the MCP protocol set themselves. A token in one of them would break the connection. */
const RESERVED = new Set(['host', 'content-type', 'content-length', 'accept', 'connection', 'transfer-encoding', 'cookie', 'user-agent', 'mcp-session-id', 'mcp-protocol-version', 'last-event-id']);
/** Header name for the token of a custom connection. undefined = default (Authorization: Bearer), text = error message. */
export function parseTokenHeader(v: unknown): { name?: string } | string {
  const n = String(v ?? '').trim().replace(/:$/, '');
  if (!n || n.toLowerCase() === 'authorization') return {};
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(n)) return tr('Der Header-Name darf nur Buchstaben, Ziffern und Bindestriche enthalten, z. B. x-api-key.');
  if (RESERVED.has(n.toLowerCase())) return tr('Den Header „{name}“ setzt Plush selbst. Nimm einen anderen.', { name: n });
  return { name: n };
}

/** Headers for an agent run. null = the connection can't be used right now (not logged in, expired). */
export async function connectorHeaders(con: Connector): Promise<Record<string, string> | null> {
  const s = secrets();
  const tok = s.connectorTokens?.[con.id];
  if (tok) return con.tokenHeader ? { [con.tokenHeader]: tok } : { Authorization: `Bearer ${tok}` };
  if (con.auth === 'none' || (!con.auth && !con.catalogId)) return {};
  const g = s.connectorOAuth?.[con.id];
  if (!g?.accessToken) return null;
  let access: string | null = g.accessToken;
  if (g.expiresAt && g.expiresAt - 90_000 < Date.now()) {
    let job = refreshing.get(con.id);
    if (!job) { job = refresh(con).finally(() => refreshing.delete(con.id)); refreshing.set(con.id, job); }
    access = await job;
  }
  return access ? { Authorization: `Bearer ${access}` } : null;
}

/** Your own OAuth app for services without self-registration. */
export function setClient(con: Connector, clientId: string, clientSecret?: string) {
  const s = secrets();
  s.connectorOAuth = { ...(s.connectorOAuth ?? {}), [con.id]: { clientId: clientId.trim(), clientSecret: clientSecret?.trim() || undefined, manual: true } };
  saveSecrets(s);
  mark(con, { status: 'login', auth: 'app', error: undefined });
}

export function forget(id: string) {
  const s = secrets();
  let dirty = false;
  if (s.connectorTokens?.[id]) { delete s.connectorTokens[id]; dirty = true; }
  if (s.connectorOAuth?.[id]) { delete s.connectorOAuth[id]; dirty = true; }
  if (dirty) saveSecrets(s);
}

/** Behind a reverse proxy the browser sees a different address than the server. */
export function originOf(reqUrl: string, h: (name: string) => string | undefined) {
  const u = new URL(reqUrl);
  const proto = h('x-forwarded-proto')?.split(',')[0]?.trim() || u.protocol.replace(':', '');
  const host = h('x-forwarded-host')?.split(',')[0]?.trim() || h('host') || u.host;
  return `${proto}://${host}`;
}

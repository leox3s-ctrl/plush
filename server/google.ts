/**
 * Gmail per Google-Login: ein Klick, Google-Konto wählen, Zugriff erlauben, fertig.
 *
 * Teamwerk hat dafür einen eigenen OAuth-Client bei Google (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET,
 * Anleitung im README). Das Postfach läuft danach wie jedes andere über IMAP und SMTP (server/mail.ts),
 * nur meldet es sich mit XOAUTH2 und einem Access-Token statt mit einem Passwort an. So bleiben alle
 * Werkzeuge der Agenten gleich.
 *
 * Dieselbe Client-ID nutzen auch Googles MCP-Dienste aus dem Katalog (Kalender, Drive, Gmail-MCP), siehe
 * withGoogleClient() und server/oauth.ts: Auch dort reicht dann ein Klick statt einer eigenen App.
 *
 * Der Refresh-Token liegt in secrets.json unter googleTokens[connector id], nie im Browser und nie bei
 * den Agenten. Der Access-Token wird kurz vor Ablauf erneuert. Trennen widerruft den Zugriff bei Google.
 * Nichts davon und keine Mail-Inhalte landen im Log.
 */
import { createHash, randomBytes } from 'node:crypto';
import { db, upsert, uid, secrets, saveSecrets, log, type Connector, type MailSettings, type GoogleGrant } from './store.ts';
import { testMail, mailUrl } from './mail.ts';
import { composioConfigured } from './composio.ts';
import { scoped } from './tenant.ts';

const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const REVOKE = 'https://oauth2.googleapis.com/revoke';
/** IMAP und SMTP mit XOAUTH2 gehen nur mit dem vollen Gmail-Scope. openid + email liefern die Adresse. */
const GMAIL_SCOPE = 'https://mail.google.com/';
const SCOPES = [GMAIL_SCOPE, 'openid', 'email'];
const TIMEOUT = 15_000;
export const GMAIL_ENTRY = 'gmail-imap';
const GMAIL_SERVERS = { host: 'imap.gmail.com', port: 993, smtpHost: 'smtp.gmail.com', smtpPort: 465 };

type Pending = { verifier: string; redirectUri: string; conId?: string; at: number };
const pending = new Map<string, Pending>();
const refreshing = new Map<string, Promise<string>>();
const b64url = (b: Buffer) => b.toString('base64url');

export const googleClient = () => {
  const id = process.env.GOOGLE_CLIENT_ID?.trim(), secret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return id && secret ? { id, secret } : null;
};
export const googleConfigured = () => !!googleClient();

/**
 * Catalog as the browser sees it: with Teamwerk's Google client, Google's MCP services (Kalender, Drive …)
 * are one click (auth oauth) instead of "bring your own app". server/oauth.ts then uses that client.
 */
/**
 * Google connections created before the server had a Google client wait for "your own app" (auth app).
 * Once there is one, they switch to the one-click login, unless you entered your own client for them.
 */
export function adoptGoogleClient(isGoogle: (catalogId?: string) => boolean) {
  if (!googleConfigured()) return;
  const own = secrets().connectorOAuth ?? {};
  for (const c of db.connectors) {
    if (c.auth !== 'app' || !isGoogle(c.catalogId) || own[c.id]?.manual) continue;
    Object.assign(c, { auth: 'oauth', status: c.status === 'app' ? 'login' : c.status, error: undefined });
    upsert('connectors', c);
  }
}

/**
 * Without Teamwerk's Google client the Google tiles are "Bald verfügbar": nobody in a team should have to create
 * an OAuth client in the Google Cloud Console. Connections that already exist keep working.
 */
export function withGoogleClient<T extends { google?: boolean; composio?: string; auth: string; note?: string; soon?: boolean }>(catalog: T[]): T[] {
  // Ohne eigenen Google-Client, aber mit Composio: Gmail, Kalender und Drive laufen über Composios Google-App.
  // Gmail (Google-MCP) gibt es dort nicht doppelt.
  if (!googleConfigured() && composioConfigured()) return catalog.filter((e) => !e.google || e.composio).map((e) => (e.google ? { ...e, auth: 'composio', note: COMPOSIO_NOTE } : e));
  if (!googleConfigured()) return catalog.map((e) => (e.google ? { ...e, soon: true } : e));
  return catalog.map((e) => (e.google && e.auth === 'app' ? { ...e, auth: 'oauth', note: undefined } : e));
}
const COMPOSIO_NOTE = 'Anmeldung über Google, kein Passwort. Die Zugriffe laufen über den Dienst Composio (USA); Teamwerk speichert keine Google-Zugangsdaten.';
/** Shown to people in the app. The technical part (which variables are missing) only goes to the server log. */
export const GOOGLE_SOON = 'Die Anmeldung mit Google ist hier noch nicht freigeschaltet. Bis dahin klappt Gmail über „E-Mail-Postfach“ mit einem App-Passwort.';
export function warnGoogleMissing() {
  if (!googleConfigured() && !composioConfigured()) console.warn('Google-Dienste sind ausgeblendet: GOOGLE_CLIENT_ID und GOOGLE_CLIENT_SECRET fehlen (README: „Einrichten in der Google Cloud Console“).');
}
export const isGoogleMail = (con?: Connector) => con?.kind === 'imap' && con.mail?.oauth === 'google';
export const isGoogleState = (state: string) => pending.has(state);

const grant = (conId: string) => secrets().googleTokens?.[conId];
function saveGrant(conId: string, g: GoogleGrant | null) {
  const s = secrets();
  const all = { ...(s.googleTokens ?? {}) };
  if (g) all[conId] = g; else delete all[conId];
  s.googleTokens = all; saveSecrets(s);
}

async function tokenCall(form: URLSearchParams) {
  const c = googleClient();
  if (!c) throw new Error(GOOGLE_SOON);
  form.set('client_id', c.id); form.set('client_secret', c.secret);
  const r = await fetch(TOKEN, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT), headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: form });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    const err = new Error(j.error_description || j.error || `Google lehnt ab (${r.status}).`) as Error & { code?: string };
    err.code = j.error;
    throw err;
  }
  return j as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string; id_token?: string };
}

/** Widerruft den Zugriff bei Google. Ein schon ungültiger Token zählt als widerrufen. */
export async function revoke(token: string): Promise<boolean> {
  try {
    const r = await fetch(REVOKE, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) });
    if (r.ok) return true;
    const j: any = await r.json().catch(() => ({}));
    return j.error === 'invalid_token';
  } catch { return false; }
}

/** Login-Adresse bei Google. conId: eine bestehende Gmail-Verbindung neu anmelden. */
export function startGoogleLogin(origin: string, conId?: string): string {
  const c = googleClient();
  if (!c) { warnGoogleMissing(); throw new Error(GOOGLE_SOON); }
  const con = conId ? db.connectors.find((x) => x.id === conId) : undefined;
  if (conId && !isGoogleMail(con)) throw new Error('Diese Verbindung meldet sich nicht über Google an.');
  const redirectUri = `${origin}/api/oauth/callback`;
  const verifier = b64url(randomBytes(32));
  const state = scoped(b64url(randomBytes(24)));
  for (const [k, p] of pending) if (Date.now() - p.at > 15 * 60_000) pending.delete(k);
  pending.set(state, { verifier, redirectUri, conId, at: Date.now() });
  const q = new URL(AUTHORIZE);
  const params: Record<string, string> = {
    client_id: c.id, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '), state,
    code_challenge: b64url(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
    // offline + consent: Google gibt nur so (jedes Mal) einen Refresh-Token heraus.
    access_type: 'offline', prompt: con ? 'consent' : 'select_account consent',
    ...(con?.mail?.user ? { login_hint: con.mail.user } : {}),
  };
  for (const [k, v] of Object.entries(params)) q.searchParams.set(k, v);
  return q.toString();
}

/** E-Mail-Adresse aus dem ID-Token. Er kommt direkt vom Token-Endpunkt über TLS, die Signatur muss man dann nicht prüfen (OIDC Core 3.1.3.7). */
function emailOf(idToken?: string): string {
  try {
    const p = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8'));
    return p.email && p.email_verified !== false ? String(p.email).toLowerCase() : '';
  } catch { return ''; }
}

/** Callback: Code gegen Tokens tauschen, IMAP/SMTP einmal prüfen, Verbindung anlegen oder auffrischen. */
export async function finishGoogleLogin(state: string, code: string): Promise<Connector> {
  const p = pending.get(state);
  if (!p) throw new Error('Diese Anmeldung ist abgelaufen oder unbekannt. Starte sie neu.');
  pending.delete(state);
  const t = await tokenCall(new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: p.redirectUri, code_verifier: p.verifier }));
  const email = emailOf(t.id_token);
  // Ein Widerruf bei Google nimmt der App den ganzen Zugriff auf das Konto, nicht nur diesen Token. Gibt es für das Konto
  // schon eine Gmail-Verbindung, würde ein Widerruf nach einer misslungenen Neuanmeldung auch sie trennen.
  const shared = email ? db.connectors.some((x) => isGoogleMail(x) && x.mail?.user.toLowerCase() === email) : !!p.conId;
  const fail = async (msg: string): Promise<never> => { if (!shared) await revoke(t.refresh_token ?? t.access_token); throw new Error(msg); };
  // Google lässt einzelne Häkchen auf der Zustimmungsseite abwählen.
  if (!(t.scope ?? '').split(' ').includes(GMAIL_SCOPE)) await fail('Du hast den Zugriff auf Gmail nicht erlaubt. Starte die Anmeldung neu und setz bei Gmail das Häkchen.');
  if (!t.refresh_token) await fail('Google hat keinen Refresh-Token geschickt. Starte die Anmeldung neu.');
  if (!email) await fail('Google hat keine E-Mail-Adresse geliefert.');

  let con = p.conId ? db.connectors.find((x) => x.id === p.conId) : db.connectors.find((x) => isGoogleMail(x) && x.mail?.user.toLowerCase() === email);
  if (p.conId && !con) await fail('Die Verbindung gibt es nicht mehr.');
  if (con && con.mail!.user.toLowerCase() !== email) await fail(`Du hast dich mit ${email} angemeldet, diese Verbindung gehört aber zu ${con.mail!.user}. Melde dich mit dem richtigen Konto an.`);

  const m: MailSettings = con?.mail ?? { ...GMAIL_SERVERS, user: email, oauth: 'google' };
  const err = await testMail(m, { accessToken: t.access_token });
  if (err) await fail(`${err} Bei Google-Workspace-Konten muss der Admin IMAP erlauben.`);

  if (!con) {
    const taken = (n: string) => db.connectors.some((x) => x.name.toLowerCase() === n.toLowerCase());
    let name = email;
    for (let i = 2; taken(name); i++) name = `${email} ${i}`;
    con = { id: uid('c_'), name, url: mailUrl(m), hasToken: false, kind: 'imap', mail: m, catalogId: GMAIL_ENTRY, auth: 'oauth', status: 'ready', account: email, connectedAt: Date.now() };
  }
  saveGrant(con.id, { refreshToken: t.refresh_token!, accessToken: t.access_token, expiresAt: Date.now() + Number(t.expires_in ?? 3600) * 1000, scope: t.scope });
  // Den alten Refresh-Token nicht widerrufen: Google widerruft dabei den ganzen Zugriff der App, also auch den neuen Token.
  // Der alte liegt nirgends mehr und verfällt bei Google von selbst (Obergrenze pro Konto und App).
  Object.assign(con, { status: 'ready', error: undefined, connectedAt: Date.now(), account: email });
  upsert('connectors', con);
  log('Du', `verbindet Gmail ${email}`);
  return con;
}

/** Gültiger Access-Token für IMAP/SMTP, bei Bedarf erneuert. Wirft mit einem Satz für Mensch und Agent. */
export async function googleAccessToken(con: Connector): Promise<string> {
  const g = grant(con.id);
  if (!g?.refreshToken) throw new Error('Gmail ist nicht mehr angemeldet. Der Mensch muss sich unter „Verbindungen“ neu bei Google anmelden.');
  if (g.accessToken && g.expiresAt && g.expiresAt - 90_000 > Date.now()) return g.accessToken;
  let job = refreshing.get(con.id);
  if (!job) {
    job = (async () => {
      try {
        const t = await tokenCall(new URLSearchParams({ grant_type: 'refresh_token', refresh_token: g.refreshToken }));
        const now = grant(con.id);
        if (!now) throw new Error('Gmail wurde inzwischen getrennt.');
        saveGrant(con.id, { ...now, accessToken: t.access_token, expiresAt: Date.now() + Number(t.expires_in ?? 3600) * 1000, ...(t.refresh_token ? { refreshToken: t.refresh_token } : {}) });
        if (con.status !== 'ready') { Object.assign(con, { status: 'ready', error: undefined }); upsert('connectors', con); }
        return t.access_token;
      } catch (e: any) {
        if (e?.code === 'invalid_grant') {
          // Widerrufen, Passwort geändert, oder im Testmodus der App nach 7 Tagen abgelaufen.
          Object.assign(con, { status: 'login', error: 'Der Google-Zugriff ist abgelaufen oder wurde widerrufen. Bitte neu anmelden.' });
          upsert('connectors', con);
          throw new Error('Gmail ist nicht mehr angemeldet. Der Mensch muss sich unter „Verbindungen“ neu bei Google anmelden.');
        }
        throw new Error(e?.code ? `Google lehnt die Erneuerung des Zugriffs ab: ${String(e.message).slice(0, 120)}` : 'Google ist gerade nicht erreichbar. Versuch es gleich noch einmal.');
      }
    })().finally(() => refreshing.delete(con.id));
    refreshing.set(con.id, job);
  }
  return job;
}

/** Trennen: Zugriff bei Google widerrufen und den Token löschen. Liefert einen Hinweis, wenn der Widerruf nicht geklappt hat. */
export async function disconnectGoogle(conId: string): Promise<string | undefined> {
  const g = grant(conId);
  saveGrant(conId, null);
  if (!g?.refreshToken) return;
  if (await revoke(g.refreshToken)) return;
  return 'Google war nicht erreichbar, der Zugriff ist dort noch nicht widerrufen. Entferne Teamwerk unter myaccount.google.com/permissions.';
}

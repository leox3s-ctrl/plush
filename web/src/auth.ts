import { lang, t } from './i18n';
import { createClient, type AuthError, type EmailOtpType, type Session } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { clearSnapshot } from './snapshot';

/**
 * Anmeldung über Supabase Auth. Ohne VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY ist sie aus
 * (lokaler Betrieb wie bisher). Links aus den Mails kommen mit ?code= (PKCE) oder ?token_hash=&type=
 * zurück; die Hash-Route der App bleibt dadurch unberührt.
 */
const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const authEnabled = !!(URL_ && KEY);
export const sb = authEnabled
  ? createClient(URL_!, KEY!, { auth: { flowType: 'pkce', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true, storageKey: 'tw-auth' } })
  : null;

/** normal: angemeldet oder nicht · recovery: kam über Passwort-Link, muss neues Passwort setzen · change: will Passwort ändern */
export type Mode = 'normal' | 'recovery' | 'change';
export type Notice = { kind: 'ok' | 'err'; text: string };
type AuthState = { ready: boolean; session: Session | null; mode: Mode; notice?: Notice };

let st: AuthState = { ready: !authEnabled, session: null, mode: 'normal' };
const subs = new Set<() => void>();
const set = (p: Partial<AuthState>) => { st = { ...st, ...p }; subs.forEach((f) => f()); };
export const useAuth = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => st);
export const setMode = (mode: Mode) => set({ mode });
export const setNotice = (notice?: Notice) => set({ notice });

/** Aktuelles Access-Token, synchron (für EventSource und keepalive-Requests). */
export const tokenNow = () => st.session?.access_token;
/** Wer angemeldet ist ('' ohne Anmeldung). Der Start-Cache (snapshot.ts) gehört immer zu genau dieser Anmeldung. */
export const userIdNow = () => st.session?.user?.id ?? '';
/** Frisches Token für fetch; Supabase erneuert es bei Bedarf. */
export async function authHeaders(): Promise<Record<string, string>> {
  const l = { 'x-tw-lang': lang };
  if (!sb) return l;
  const { data } = await sb.auth.getSession();
  return data.session ? { ...l, authorization: `Bearer ${data.session.access_token}` } : l;
}
/** Hängt ?access_token= an (nur GET, für EventSource und Downloads). */
export const withToken = (url: string) => {
  const t = tokenNow();
  return t ? `${url}${url.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(t)}` : url;
};

const tokenSubs = new Set<() => void>();
/** Wird aufgerufen, wenn sich das Token ändert (Refresh), damit der Live-Stream neu verbindet. */
export const onTokenRefresh = (f: () => void) => { tokenSubs.add(f); return () => tokenSubs.delete(f); };

export const redirectTo = (kind: 'signup' | 'recovery') => `${location.origin}/app?auth=${kind}`;

const MSG: Record<string, string> = {
  invalid_credentials: 'E-Mail oder Passwort stimmt nicht.',
  email_not_confirmed: 'Du hast deine E-Mail-Adresse noch nicht bestätigt.',
  user_already_exists: 'Für diese E-Mail gibt es schon ein Konto. Melde dich an.',
  email_exists: 'Für diese E-Mail gibt es schon ein Konto. Melde dich an.',
  weak_password: 'Das Passwort ist zu schwach. Nimm mindestens 8 Zeichen, gemischt aus Buchstaben und Ziffern.',
  same_password: 'Das neue Passwort muss sich vom alten unterscheiden.',
  over_email_send_rate_limit: 'Es wurden gerade zu viele Mails verschickt. Warte kurz und versuch es dann noch einmal.',
  over_request_rate_limit: 'Zu viele Versuche. Warte kurz und versuch es dann noch einmal.',
  signup_disabled: 'Neue Registrierungen sind gerade geschlossen.',
  email_address_invalid: 'Diese E-Mail-Adresse wird nicht akzeptiert.',
  validation_failed: 'Bitte prüf deine Eingaben.',
  otp_expired: 'Der Link ist abgelaufen oder wurde schon benutzt. Fordere einen neuen an.',
  flow_state_not_found: 'Der Link gehört zu einer anderen Sitzung. Öffne ihn im selben Browser, in dem du ihn angefordert hast, oder fordere einen neuen an.',
  flow_state_expired: 'Der Link ist abgelaufen. Fordere einen neuen an.',
  bad_code_verifier: 'Der Link gehört zu einer anderen Sitzung. Öffne ihn im selben Browser, in dem du ihn angefordert hast, oder fordere einen neuen an.',
  session_not_found: 'Deine Sitzung ist abgelaufen. Melde dich neu an.',
  reauthentication_needed: 'Melde dich zur Sicherheit neu an und ändere dann dein Passwort.',
  user_banned: 'Dieses Konto ist gesperrt.',
  email_provider_disabled: 'Anmelden per E-Mail ist gerade abgeschaltet.',
  captcha_failed: 'Die Sicherheitsprüfung hat nicht geklappt. Lade die Seite neu und versuch es noch einmal.',
  refresh_token_not_found: 'Deine Sitzung ist abgelaufen. Melde dich neu an.',
  refresh_token_already_used: 'Deine Sitzung ist abgelaufen. Melde dich neu an.',
};
/** Übersetzter Text zu einem Supabase-Fehlercode (undefined, wenn unbekannt). */
const msgOf = (code: string) => (MSG[code] ? t(MSG[code]) : undefined);
export const authMessage = (e: AuthError | Error | null | undefined) =>
  !e ? '' : msgOf((e as AuthError).code ?? '') ?? (/fetch|network/i.test(e.message) ? t('Die Anmeldung ist gerade nicht erreichbar. Prüf deine Verbindung.') : e.message);

/** Liest Rückkehr-Links aus den Mails aus und räumt die Adresse danach auf. */
async function consumeUrl() {
  const q = new URLSearchParams(location.search);
  const hq = new URLSearchParams(location.hash.startsWith('#') && !location.hash.startsWith('#/') ? location.hash.slice(1) : '');
  const kind = q.get('auth');
  const code = q.get('code');
  const tokenHash = q.get('token_hash');
  const type = q.get('type') as EmailOtpType | null;
  const err = q.get('error_code') ?? hq.get('error_code') ?? q.get('error') ?? hq.get('error');
  if (!kind && !code && !tokenHash && !err) return;
  const clean = () => history.replaceState(null, '', location.pathname + (location.hash.startsWith('#/') ? location.hash : ''));
  const recovery = kind === 'recovery' || type === 'recovery';

  if (err) {
    clean();
    const desc = q.get('error_description') ?? hq.get('error_description');
    set({ notice: { kind: 'err', text: msgOf(err) ?? desc ?? t('Der Link hat nicht funktioniert. Fordere einen neuen an.') } });
    return;
  }
  const { error } = tokenHash && type
    ? await sb!.auth.verifyOtp({ token_hash: tokenHash, type })
    : code ? await sb!.auth.exchangeCodeForSession(code) : { error: null };
  clean();
  if (error) {
    // Bei der Bestätigung ist die Adresse serverseitig meist schon bestätigt, nur die Sitzung fehlt (anderer Browser).
    set({ notice: { kind: 'err', text: recovery ? authMessage(error) : t('Falls deine E-Mail bestätigt wurde, kannst du dich jetzt anmelden. Sonst fordere einen neuen Link an.') } });
    return;
  }
  if (recovery) set({ mode: 'recovery' });
  else if (code || tokenHash) set({ notice: { kind: 'ok', text: t('E-Mail bestätigt. Willkommen bei Teamwerk.') } });
}

/** Kam die Seite aus der iPhone-App nach dem QR-Code am PC (?pair=)? Code einlösen und damit anmelden (server/pair.ts). */
async function consumePair() {
  const code = new URLSearchParams(location.search).get('pair');
  if (!code) return;
  history.replaceState(null, '', location.pathname + (location.hash.startsWith('#/') ? location.hash : ''));
  const r = await fetch(`/api/pair/${encodeURIComponent(code)}`, { method: 'POST' });
  const j = (await r.json().catch(() => ({}))) as { error?: string; tokenHash?: string };
  if (!r.ok) { set({ notice: { kind: 'err', text: j.error ?? t('Der QR-Code hat nicht funktioniert. Lass dir am PC einen neuen zeigen.') } }); return; }
  if (!j.tokenHash) return; // Ohne Service-Role-Key bringt der Code nur die Adresse mit.
  const { error } = await sb!.auth.verifyOtp({ token_hash: j.tokenHash, type: 'magiclink' });
  set({ notice: error ? { kind: 'err', text: authMessage(error) } : { kind: 'ok', text: t('Mit dem PC verbunden. Du bist angemeldet.') } });
}

export async function initAuth() {
  // Den Code aus dem QR-Code immer einlösen (auch ohne Anmeldung), damit er sofort verbraucht ist und die Adresse sauber wird.
  if (!sb) { try { await consumePair(); } catch { /* ohne Anmeldung gibt es nichts zu tun */ } return; }
  sb.auth.onAuthStateChange((event, session) => {
    const prev = st.session?.access_token;
    set({ session, ...(event === 'PASSWORD_RECOVERY' ? { mode: 'recovery' as Mode } : {}) });
    if (session?.access_token && prev && session.access_token !== prev) tokenSubs.forEach((f) => f());
  });
  try { await consumeUrl(); } catch (e) { set({ notice: { kind: 'err', text: authMessage(e as Error) } }); }
  try { await consumePair(); } catch (e) { set({ notice: { kind: 'err', text: authMessage(e as Error) } }); }
  const { data } = await sb.auth.getSession();
  set({ session: data.session, ready: true });
}

export async function signOut() {
  await clearSnapshot();
  // Scheitert die Abmeldung am Server (offline), wenigstens dieses Gerät abmelden; sonst wäre man nach dem Neuladen wieder drin.
  try {
    const { error } = (await sb?.auth.signOut()) ?? {};
    if (error) await sb?.auth.signOut({ scope: 'local' });
  } catch { /* weiter zur Anmeldung */ }
  location.replace('/app');
}

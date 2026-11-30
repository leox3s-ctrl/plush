import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { authEnabled, authMessage, localAuth, redirectTo, sb, setMode, setNotice, signOut, useAuth, type Notice } from './auth';
import { boot, useDenied, useDeniedCode } from './api';
import { toast } from './bus';
import { Icon, AppMark } from './ui';
import { setLang } from './prefs';
import { t, lang, LANGS } from './i18n';
import { inDesktop, inIOS, deskTry } from './desktop';
import './login.css';

type View = 'login' | 'register' | 'forgot' | 'sent';
type Sent = { email: string; kind: 'signup' | 'recovery' };
const MIN = 8;
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

/** The session got lost along the way (token expired, signed out elsewhere). */
let hadSession = false, lostSession = false;

/** Shows the sign-in until there is a valid session; only then does the app start (boot). */
export function AuthGate({ children }: { children: ReactNode }) {
  const a = useAuth();
  const denied = useDenied();
  const signedIn = !!a.session;
  useEffect(() => {
    // Whoever signs in again after a lost session (possibly with a different account) gets a fresh page:
    // otherwise the old session's data and live connection would stick around.
    if (authEnabled && signedIn && lostSession) { location.reload(); return; }
    if (authEnabled && signedIn) hadSession = true;
    if (authEnabled && !signedIn && hadSession) lostSession = true;
    if (!authEnabled || signedIn) boot();
  }, [signedIn]);
  useEffect(() => {
    if (signedIn && a.notice?.kind === 'ok' && a.mode === 'normal') {
      const t = a.notice.text;
      setNotice(undefined);
      setTimeout(() => toast(t), 400);
    }
  }, [signedIn, a.notice, a.mode]);

  if (!authEnabled) return <>{children}</>;
  if (!a.ready || (signedIn && lostSession)) return <div className="boot"><AppMark size={52} /><p>{t('Plush startet …')}</p></div>;
  if (signedIn && (a.mode === 'recovery' || a.mode === 'change')) return <NewPassword mode={a.mode} />;
  if (!signedIn) return <AuthScreens notice={a.notice} />;
  if (denied) return <Denied text={denied} email={a.session?.user.email} />;
  return <>{children}</>;
}

function Shell({ title, sub, children, foot, banner }: { title: string; sub?: ReactNode; children: ReactNode; foot?: ReactNode; banner?: ReactNode }) {
  return (
    <main className="auth">
      <div className={banner ? 'auth-card has-banner' : 'auth-card'}>
        {banner ?? <div className="auth-brand"><AppMark size={40} /><span>{t('Plush')}</span></div>}
        <div className="auth-head"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
        {children}
      </div>
      {foot && <div className="auth-foot">{foot}</div>}
      <ServerLine />
      <LangSwitch />
    </main>
  );
}

/** Which server you are signing in to. In the Mac and iPhone apps it can be changed here (otherwise only after signing in). */
function ServerLine() {
  const app = inDesktop || inIOS;
  return (
    <div className="auth-server">
      <span>{t('Server')}: <b className="mono">{location.host}</b></span>
      {app && <><i aria-hidden="true">·</i><button type="button" onClick={() => void deskTry('disconnect').catch((e) => toast(e.message))}>{t('Server wechseln')}</button></>}
    </div>
  );
}

/** Language picker below the sign-in (you aren't in the settings yet at this point). */
function LangSwitch() {
  return (
    <div className="auth-lang" role="group" aria-label={t('Sprache')}>
      {LANGS.map((l, i) => <span key={l.id}>{i > 0 && <i aria-hidden="true">·</i>}<button type="button" className={l.id === lang ? 'on' : ''} aria-pressed={l.id === lang} title={l.label} onClick={() => setLang(l.id)}>{l.id.toUpperCase()}</button></span>)}
    </div>
  );
}

/** Split text with <b> from the dictionary into JSX: word order differs per language. */
const rich = (s: string) => s.split(/(<b>.*?<\/b>)/).map((p, i) => { const m = p.match(/^<b>(.*)<\/b>$/); return m ? <b key={i}>{m[1]}</b> : p; });

function Note({ n }: { n?: Notice | null }) {
  if (!n) return null;
  return <div className={`auth-note ${n.kind}`} role={n.kind === 'err' ? 'alert' : 'status'}><Icon n={n.kind === 'ok' ? 'check' : 'x'} size={15} /><span>{n.text}</span></div>;
}

function Password({ value, set, auto, label, autoFocus, name }: { value: string; set: (v: string) => void; auto: 'current-password' | 'new-password'; label?: string; autoFocus?: boolean; name?: string }) {
  const [show, setShow] = useState(false);
  return (
    <label>{label ?? t('Passwort')}
      <div className="auth-pw">
        <input name={name} type={show ? 'text' : 'password'} value={value} onChange={(e) => set(e.target.value)} autoComplete={auto} required minLength={auto === 'new-password' ? MIN : undefined} autoFocus={autoFocus} />
        <button type="button" className="auth-eye" onClick={() => setShow(!show)} aria-label={show ? t('Passwort verbergen') : t('Passwort anzeigen')} aria-pressed={show}>{show ? t('Verbergen') : t('Zeigen')}</button>
      </div>
    </label>
  );
}

function useCooldown(): [number, () => void] {
  const [until, setUntil] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => { if (until <= Date.now()) return; const t = setInterval(() => { tick((n) => n + 1); if (Date.now() >= until) clearInterval(t); }, 1000); return () => clearInterval(t); }, [until]);
  return [Math.max(0, Math.ceil((until - Date.now()) / 1000)), () => setUntil(Date.now() + 60000)];
}

/** For the SSH command: 1-2-3-4.sslip.io → 1.2.3.4, otherwise the hostname. */
const sshHost = () => { const m = location.hostname.match(/^(\d+)-(\d+)-(\d+)-(\d+)\.sslip\.io$/); return m ? m.slice(1).join('.') : location.hostname; };

/** Command in a box with a copy button. There are no toasts before sign-in, so the button itself shows „Kopiert“. */
function CopyCode({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const copy = () => {
    let p: Promise<void>;
    try { p = navigator.clipboard.writeText(text); } catch (e) { p = Promise.reject(e); }
    p.then(() => { setDone(true); setTimeout(() => setDone(false), 1600); }, () => {});
  };
  return (
    <div className="auth-codebox">
      <pre className="auth-code">{text}</pre>
      <button type="button" className="auth-copy" onClick={copy} title={t('Kopieren')} aria-label={t('Kopieren')}>
        <Icon n={done ? 'check' : 'copy'} size={14} /><span>{done ? t('Kopiert') : t('Kopieren')}</span>
      </button>
    </div>
  );
}

/**
 * Invite link from Settings → Members: /app?einladung=<code> opens sign-up directly and fills in the address
 * via /api/invite/<code>. The code is remembered for this tab (reload); self-hosted, sign-up needs it.
 * Older links: =1 (sign-up only) and =name@firma.de (address directly).
 */
const invite = new URLSearchParams(location.search).get('einladung');
const INVITE_KEY = 'tw-invite';
const inviteCode = invite && invite !== '1' && !emailOk(invite) ? invite.trim() : (() => { try { return sessionStorage.getItem(INVITE_KEY) ?? ''; } catch { return ''; } })();
const invited = invite !== null || !!inviteCode;
const invitedEmail = invite && emailOk(invite) ? invite.trim() : '';
if (invite !== null) history.replaceState(null, '', location.pathname + location.hash);
try { if (inviteCode) sessionStorage.setItem(INVITE_KEY, inviteCode); } catch { /* private mode */ }

/** Setup code for the first account (self-hosted): install.sh prints the link /app?setup=<code>. Kept for this tab, then the address is cleaned. */
const SETUP_KEY = 'tw-setup';
const setupParam = new URLSearchParams(location.search).get('setup');
const setupFromUrl = setupParam?.trim() || (() => { try { return sessionStorage.getItem(SETUP_KEY) ?? ''; } catch { return ''; } })();
if (setupParam !== null) { const q = new URLSearchParams(location.search); q.delete('setup'); history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash); }
try { if (setupParam) sessionStorage.setItem(SETUP_KEY, setupParam.trim()); } catch { /* private mode */ }

/** What /api/invite/<code> reveals about the invite (server/invitecard.ts). */
type InviteInfo = { email: string; by?: string; team?: string; picture?: string; plush?: { color: string; fur: string; cheeks: boolean }[] };

/** Plush figure like on the home page: fur render, with eyes (and cheeks) as SVG on top. */
function InvitePlush({ p, size, x, i }: { p: { color: string; fur: string; cheeks: boolean }; size: number; x: string; i: number }) {
  return (
    <span className="ib-plush" style={{ '--s': `${size}px`, '--x': x, '--i': i } as CSSProperties} aria-hidden="true">
      <img src={`/fell/${p.color}-${p.fur}.webp`} onError={(e) => { const img = e.currentTarget; if (!img.src.includes('-fluffy.')) img.src = `/fell/${p.color}-fluffy.webp`; }} alt="" draggable={false} />
      <svg viewBox="0 0 40 40">
        {p.cheeks && <g className="ib-cheeks"><ellipse cx="10.8" cy="26.4" rx="2.6" ry="1.6" /><ellipse cx="29.2" cy="26.4" rx="2.6" ry="1.6" /></g>}
        <g className="ib-eyes"><ellipse cx="15.4" cy="21" rx="2.5" ry="3.6" /><ellipse cx="24.6" cy="21" rx="2.5" ry="3.6" /></g>
      </svg>
    </span>
  );
}

/** Header of the invite page: team picture in the middle, the team's plush figures peek up from the bottom edge.
 *  The same motif as the preview image in messengers (server/invitecard.ts). Without a team picture the coordinator sits in the circle. */
const SPOT: Record<string, { x: string; s: number }> = { ll: { x: '8%', s: 62 }, l: { x: '24%', s: 80 }, m: { x: '50%', s: 50 }, r: { x: '76%', s: 80 }, rr: { x: '92%', s: 62 } };
const LAYOUT = [[], ['m'], ['l', 'r'], ['l', 'm', 'r'], ['ll', 'l', 'r', 'rr'], ['ll', 'l', 'm', 'r', 'rr']];
function InviteBanner({ info }: { info: InviteInfo }) {
  const plush = info.plush ?? [];
  const chief = info.picture ? undefined : plush[0];
  const around = (info.picture ? plush : plush.slice(1)).slice(0, 5);
  return (
    <div className="ib" aria-hidden="true">
      <div className="ib-pic">
        {info.picture ? <img src={info.picture} alt="" draggable={false} />
          : chief ? <span className={`ib-chief c-${chief.color}`}><InvitePlush p={chief} size={92} x="50%" i={0} /></span>
          : <AppMark size={56} />}
      </div>
      {around.map((p, k) => { const sp = SPOT[LAYOUT[around.length][k]]; return <InvitePlush key={k} p={p} size={sp.s} x={sp.x} i={k + 1} />; })}
    </div>
  );
}

function AuthScreens({ notice }: { notice?: Notice }) {
  const [view, setView] = useState<View>(invited ? 'register' : 'login');
  const [email, setEmail] = useState(invitedEmail);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Notice | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const [wait, startWait] = useCooldown();
  /** Who sent the invite, team, team picture and figures (from the invite link). */
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const by = info?.by ?? '';
  useEffect(() => {
    if (!inviteCode) return;
    void fetch(`/api/invite/${encodeURIComponent(inviteCode)}`, { headers: { 'x-tw-lang': lang } })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as InviteInfo & { error?: string };
        if (r.ok && j.email) { setEmail((e) => e || j.email); setInfo(j); }
        else { try { sessionStorage.removeItem(INVITE_KEY); } catch {} if (j.error) setMsg({ kind: 'err', text: j.error }); }
      }, () => {});
  }, []);

  /** Self-hosted and no account yet: the first account becomes admin, with the setup code. */
  const [setup, setSetup] = useState(false);
  const [setupCode, setSetupCode] = useState(setupFromUrl);
  useEffect(() => { if (localAuth) void fetch('/api/auth/state').then((r) => r.json()).then((j: { setup?: boolean }) => { if (j.setup) { setSetup(true); setView('register'); } }, () => {}); }, []);
  const go = (v: View) => { setView(v); setMsg(null); setUnconfirmed(false); setNotice(undefined); };
  const run = async (f: () => Promise<void>) => { setBusy(true); setMsg(null); setNotice(undefined); try { await f(); } finally { setBusy(false); } };

  const login = (e: FormEvent<HTMLFormElement>) => { e.preventDefault();
    // Password managers sometimes fill in fields without React noticing: so read the fields directly.
    const f = e.currentTarget.elements;
    const em = ((f.namedItem('email') as HTMLInputElement | null)?.value ?? email).trim();
    const pass = (f.namedItem('password') as HTMLInputElement | null)?.value ?? pw;
    if (em !== email) setEmail(em);
    if (pass !== pw) setPw(pass);
    if (!emailOk(em) || !pass) return setMsg({ kind: 'err', text: t('Gib deine E-Mail-Adresse und dein Passwort ein.') });
    void run(async () => {
      const { error } = await sb!.auth.signInWithPassword({ email: em, password: pass });
      if (error) { setUnconfirmed(error.code === 'email_not_confirmed'); setMsg({ kind: 'err', text: authMessage(error) }); }
    });
  };

  const register = (e: FormEvent) => { e.preventDefault();
    if (pw.length < MIN) return setMsg({ kind: 'err', text: t('Das Passwort braucht mindestens {n} Zeichen.', { n: MIN }) });
    void run(async () => {
      const { data, error } = await sb!.auth.signUp({ email: email.trim(), password: pw, options: { emailRedirectTo: redirectTo('signup'), ...(localAuth && inviteCode ? { invite: inviteCode } : {}), ...(localAuth && setup ? { setup: setupCode.trim() } : {}) } });
      if (error) return setMsg({ kind: 'err', text: authMessage(error) });
      if (setup) try { sessionStorage.removeItem(SETUP_KEY); } catch { /* private mode */ }
      if (data.session) return; // Confirmation is off in the project: signed in directly.
      setPw(''); setSent({ email: email.trim(), kind: 'signup' }); startWait(); setView('sent');
    });
  };

  const forgot = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    const { error } = await sb!.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectTo('recovery') });
    if (error) return setMsg({ kind: 'err', text: authMessage(error) });
    setSent({ email: email.trim(), kind: 'recovery' }); startWait(); setView('sent');
  }); };

  const resend = async (s: Sent) => {
    let ok = false;
    await run(async () => {
      const { error } = s.kind === 'signup'
        ? await sb!.auth.resend({ type: 'signup', email: s.email, options: { emailRedirectTo: redirectTo('signup') } })
        : await sb!.auth.resetPasswordForEmail(s.email, { redirectTo: redirectTo('recovery') });
      if (error) return setMsg({ kind: 'err', text: authMessage(error) });
      ok = true; startWait(); setMsg({ kind: 'ok', text: t('Wir haben dir den Link noch einmal geschickt.') });
    });
    return ok;
  };

  const top = <Note n={msg ?? notice} />;
  const emailField = (
    <label>{t('E-Mail')}
      <input name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete={view === 'login' ? 'username' : 'email'} inputMode="email" required autoFocus={!email} />
    </label>
  );

  if (view === 'sent' && sent) return (
    <Shell title={t('Schau in dein Postfach')} sub={<>{rich(t('Wir haben einen Link an <b>{email}</b> geschickt.', { email: sent.email }))} {sent.kind === 'signup' ? t('Klick darauf, um dein Konto zu bestätigen.') : t('Darüber setzt du ein neues Passwort.')}</>}
      foot={<button className="auth-link" onClick={() => go('login')}>{t('Zurück zur Anmeldung')}</button>}>
      {top}
      <ul className="auth-tips">
        <li>{t('Die Mail kann ein, zwei Minuten brauchen. Schau auch im Spam-Ordner nach.')}</li>
        <li>{t('Öffne den Link am besten in diesem Browser.')}</li>
        {sent.kind === 'signup' && <li>{t('Keine Mail? Vielleicht gibt es schon ein Konto mit dieser Adresse. Dann melde dich an oder setz dein Passwort zurück.')}</li>}
        <li>{t('Plush auf deinem eigenen Server installiert? Dann liegt dein Konto dort und nicht auf {host}. Öffne die Adresse deines Servers, dort steht, wie du das Passwort zurücksetzt.', { host: location.host })}</li>
      </ul>
      <button className="btn ghost auth-wide" disabled={busy || wait > 0} onClick={() => void resend(sent)}>
        {wait > 0 ? t('Erneut senden in {n} s', { n: wait }) : busy ? t('Wird gesendet …') : t('Mail erneut senden')}
      </button>
      <button className="auth-link" onClick={() => go(sent.kind === 'signup' ? 'register' : 'forgot')}>{t('Andere E-Mail-Adresse verwenden')}</button>
    </Shell>
  );

  if (view === 'forgot' && localAuth) return (
    <Shell title={t('Passwort vergessen')} sub={t('Dieses Plush läuft auf eurem eigenen Server ({host}). Es verschickt keine Mails, deshalb geht das Zurücksetzen hier anders.', { host: location.host })}
      foot={<button className="auth-link" onClick={() => go('login')}>{t('Zurück zur Anmeldung')}</button>}>
      <div className="form auth-form">
        <p className="auth-step"><b>{t('Du hast Plush eingerichtet?')}</b> {t('Dann setzt du das Passwort auf dem Server zurück. Melde dich per SSH an und gib im Plush-Ordner (meist /opt/plush) diesen Befehl ein:')}</p>
        {emailField}
        <CopyCode text={`docker compose exec plush npm run passwort -- ${email.trim() || t('deine@adresse.de')}`} />
        <small className="auth-hint">{t('Das gibt ein neues Zufallspasswort aus. Damit anmelden und im Menü unter „Passwort ändern“ ein eigenes setzen.')}</small>
        <details className="auth-more">
          <summary>{t('Alles in einem Schritt von deinem Rechner aus')}</summary>
          <CopyCode text={`ssh root@${sshHost()} "cd /opt/plush && docker compose exec -T plush npm run passwort -- ${email.trim() || t('deine@adresse.de')}"`} />
        </details>
      </div>
      <div className="auth-alt">
        <p className="auth-step"><b>{t('Jemand anderes hat Plush eingerichtet?')}</b> {t('Bitte diese Person, dein Passwort zurückzusetzen. Sie bekommt dafür ein neues Passwort, das sie dir gibt.')}</p>
      </div>
    </Shell>
  );

  if (view === 'forgot') return (
    <Shell title={t('Passwort vergessen')} sub={t('Gib deine E-Mail ein. Wir schicken dir einen Link, mit dem du ein neues Passwort setzt.')}
      foot={<button className="auth-link" onClick={() => go('login')}>{t('Zurück zur Anmeldung')}</button>}>
      <form className="form auth-form" onSubmit={forgot}>
        {top}
        {emailField}
        <small className="auth-hint">{t('Plush auf deinem eigenen Server installiert? Dann öffne die Adresse deines Servers, dort steht, wie du das Passwort zurücksetzt.')}</small>
        <button className="btn auth-wide" disabled={busy || !emailOk(email)}>{busy ? t('Wird gesendet …') : t('Link schicken')}</button>
      </form>
    </Shell>
  );

  if (view === 'register') return (
    <Shell banner={!setup && info ? <InviteBanner info={info} /> : undefined}
      title={setup ? t('Plush einrichten') : invited ? (by && info?.team ? t('{name} lädt dich zu {team} ein', { name: by, team: info.team }) : by ? t('{name} hat dich eingeladen', { name: by }) : t('Du bist eingeladen')) : t('Konto anlegen')}
      sub={setup ? t('Leg das erste Konto an. Es bekommt Admin-Rechte, weitere Leute lädst du danach unter „Mitglieder“ ein. Dafür brauchst du den Einrichtungs-Code vom Ende der Installation.')
        : localAuth ? t('Leg dein Konto mit der Adresse an, an die die Einladung ging.')
        : invited ? t('Leg dein Konto mit der Adresse an, an die die Einladung ging. Danach bestätigst du sie über einen Link.') : t('Danach bestätigst du deine E-Mail-Adresse über einen Link.')}
      foot={setup ? undefined : <>{t('Schon ein Konto?')} <button className="auth-link" onClick={() => go('login')}>{t('Anmelden')}</button></>}>
      <form className="form auth-form" onSubmit={register}>
        {top}
        {setup && (
          <label>{t('Einrichtungs-Code')}
            <input name="setup" value={setupCode} onChange={(e) => setSetupCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" required autoFocus={!setupCode} />
          </label>
        )}
        {setup && !setupFromUrl && <small className="auth-hint">{t('Steht am Ende der Installation. Vergessen? Auf dem Server: plush logs')}</small>}
        {emailField}
        <Password value={pw} set={setPw} auto="new-password" />
        <small className="auth-hint">{t('Mindestens {n} Zeichen.', { n: MIN })}</small>
        <button className="btn auth-wide" disabled={busy || !emailOk(email) || !pw || (setup && !setupCode.trim())}>{busy ? t('Wird angelegt …') : t('Konto anlegen')}</button>
      </form>
    </Shell>
  );

  return (
    <Shell title={t('Anmelden')} foot={<>{t('Noch kein Konto?')} <button className="auth-link" onClick={() => go('register')}>{t('Registrieren')}</button></>}>
      <form className="form auth-form" onSubmit={login}>
        {top}
        {unconfirmed && (
          <button type="button" className="btn ghost small auth-wide" disabled={busy || wait > 0}
            onClick={() => { const s: Sent = { email: email.trim(), kind: 'signup' }; void resend(s).then((ok) => { if (ok) { setSent(s); setView('sent'); } }); }}>
            {wait > 0 ? t('Erneut senden in {n} s', { n: wait }) : t('Bestätigungsmail erneut senden')}
          </button>
        )}
        {emailField}
        <Password value={pw} set={setPw} auto="current-password" name="password" />
        <button type="button" className="auth-link auth-forgot" onClick={() => go('forgot')}>{t('Passwort vergessen?')}</button>
        <button className="btn auth-wide" disabled={busy}>{busy ? t('Wird angemeldet …') : t('Anmelden')}</button>
      </form>
    </Shell>
  );
}

/** New password: after the link from the mail (recovery) or from the menu (change). */
function NewPassword({ mode }: { mode: 'recovery' | 'change' }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Notice | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.length < MIN) return setMsg({ kind: 'err', text: t('Das Passwort braucht mindestens {n} Zeichen.', { n: MIN }) });
    if (pw !== pw2) return setMsg({ kind: 'err', text: t('Die beiden Passwörter stimmen nicht überein.') });
    setBusy(true); setMsg(null);
    const { error } = await sb!.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setMsg({ kind: 'err', text: authMessage(error) });
    setNotice({ kind: 'ok', text: t('Dein Passwort ist geändert.') });
    setMode('normal');
  };
  return (
    <Shell title={mode === 'recovery' ? t('Neues Passwort setzen') : t('Passwort ändern')} sub={mode === 'recovery' ? t('Wähle ein neues Passwort für dein Konto.') : undefined}
      foot={mode === 'change' ? <button className="auth-link" onClick={() => setMode('normal')}>{t('Abbrechen')}</button> : <button className="auth-link" onClick={() => void signOut()}>{t('Abmelden')}</button>}>
      <form className="form auth-form" onSubmit={save}>
        <Note n={msg} />
        <Password value={pw} set={setPw} auto="new-password" label={t('Neues Passwort')} autoFocus />
        <Password value={pw2} set={setPw2} auto="new-password" label={t('Passwort wiederholen')} />
        <small className="auth-hint">{t('Mindestens {n} Zeichen.', { n: MIN })}</small>
        <button className="btn auth-wide" disabled={busy || !pw || !pw2}>{busy ? t('Wird gespeichert …') : t('Passwort speichern')}</button>
      </form>
    </Shell>
  );
}

function Denied({ text, email }: { text: string; email?: string }) {
  const code = useDeniedCode();
  if (code === 'auth') return (
    <Shell title={t('Bitte neu anmelden')} sub={text} foot={email ? <>{t('Angemeldet als {email}', { email })}</> : undefined}>
      <button className="btn auth-wide" onClick={() => void signOut()}>{t('Neu anmelden')}</button>
    </Shell>
  );
  return (
    <Shell title={t('Kein Zugang')} sub={text} foot={email ? <>{t('Angemeldet als {email}', { email })}</> : undefined}>
      <p className="auth-hint">{t('Wer Plush betreibt, muss deine Adresse freischalten. Falls du das selbst bist: trag sie in')} <code>TEAMWERK_ALLOWED_EMAILS</code> {t('ein und starte den Server neu.')}</p>
      {/* As soon as someone has invited you, another try is enough; without the button the only option would be signing out. */}
      <button className="btn auth-wide" onClick={() => location.reload()}>{t('Erneut versuchen')}</button>
      <button className="btn ghost auth-wide" onClick={() => void signOut()}>{t('Mit anderem Konto anmelden')}</button>
    </Shell>
  );
}

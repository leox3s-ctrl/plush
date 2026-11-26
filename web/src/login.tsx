import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { authEnabled, authMessage, redirectTo, sb, setMode, setNotice, signOut, useAuth, type Notice } from './auth';
import { boot, useDenied, useDeniedCode } from './api';
import { toast } from './bus';
import { Bot, Icon } from './ui';
import './login.css';

type View = 'login' | 'register' | 'forgot' | 'sent';
type Sent = { email: string; kind: 'signup' | 'recovery' };
const MIN = 8;
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

/** Sitzung ist unterwegs verloren gegangen (Token abgelaufen, anderswo abgemeldet). */
let hadSession = false, lostSession = false;

/** Zeigt die Anmeldung, bis eine gültige Sitzung da ist; erst dann startet die App (boot). */
export function AuthGate({ children }: { children: ReactNode }) {
  const a = useAuth();
  const denied = useDenied();
  const signedIn = !!a.session;
  useEffect(() => {
    // Wer nach verlorener Sitzung neu anmeldet (evtl. mit anderem Konto), bekommt eine frische Seite:
    // sonst blieben Daten und Live-Verbindung der alten Sitzung stehen.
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
  if (!a.ready || (signedIn && lostSession)) return <div className="boot"><Bot color="ember" shape="nut" status="running" size={52} /><p>Teamwerk startet …</p></div>;
  if (signedIn && (a.mode === 'recovery' || a.mode === 'change')) return <NewPassword mode={a.mode} />;
  if (!signedIn) return <AuthScreens notice={a.notice} />;
  if (denied) return <Denied text={denied} email={a.session?.user.email} />;
  return <>{children}</>;
}

function Shell({ title, sub, children, foot }: { title: string; sub?: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-card">
        <div className="auth-brand"><Bot color="ember" shape="nut" size={40} /><span>Teamwerk</span></div>
        <div className="auth-head"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
        {children}
      </div>
      {foot && <div className="auth-foot">{foot}</div>}
    </main>
  );
}

function Note({ n }: { n?: Notice | null }) {
  if (!n) return null;
  return <div className={`auth-note ${n.kind}`} role={n.kind === 'err' ? 'alert' : 'status'}><Icon n={n.kind === 'ok' ? 'check' : 'x'} size={15} /><span>{n.text}</span></div>;
}

function Password({ value, set, auto, label = 'Passwort', autoFocus, name }: { value: string; set: (v: string) => void; auto: 'current-password' | 'new-password'; label?: string; autoFocus?: boolean; name?: string }) {
  const [show, setShow] = useState(false);
  return (
    <label>{label}
      <div className="auth-pw">
        <input name={name} type={show ? 'text' : 'password'} value={value} onChange={(e) => set(e.target.value)} autoComplete={auto} required minLength={auto === 'new-password' ? MIN : undefined} autoFocus={autoFocus} />
        <button type="button" className="auth-eye" onClick={() => setShow(!show)} aria-label={show ? 'Passwort verbergen' : 'Passwort anzeigen'} aria-pressed={show}>{show ? 'Verbergen' : 'Zeigen'}</button>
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

/** Einladungslink aus Einstellungen → Mitglieder: /app?einladung=1 öffnet direkt die Registrierung. */
const invite = new URLSearchParams(location.search).get('einladung');
const invited = invite !== null;
/** ?einladung=name@firma.de füllt die Adresse schon aus (der Link aus „Mitglieder“ trägt bisher nur =1). */
const invitedEmail = invite && emailOk(invite) ? invite.trim() : '';
if (invited) history.replaceState(null, '', location.pathname + location.hash);

function AuthScreens({ notice }: { notice?: Notice }) {
  const [view, setView] = useState<View>(invited ? 'register' : 'login');
  const [email, setEmail] = useState(invitedEmail);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Notice | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const [wait, startWait] = useCooldown();

  const go = (v: View) => { setView(v); setMsg(null); setUnconfirmed(false); setNotice(undefined); };
  const run = async (f: () => Promise<void>) => { setBusy(true); setMsg(null); setNotice(undefined); try { await f(); } finally { setBusy(false); } };

  const login = (e: FormEvent<HTMLFormElement>) => { e.preventDefault();
    // Passwort-Manager füllen manchmal aus, ohne dass React davon erfährt: deshalb die Felder selbst lesen.
    const f = e.currentTarget.elements;
    const em = ((f.namedItem('email') as HTMLInputElement | null)?.value ?? email).trim();
    const pass = (f.namedItem('password') as HTMLInputElement | null)?.value ?? pw;
    if (em !== email) setEmail(em);
    if (pass !== pw) setPw(pass);
    if (!emailOk(em) || !pass) return setMsg({ kind: 'err', text: 'Gib deine E-Mail-Adresse und dein Passwort ein.' });
    void run(async () => {
      const { error } = await sb!.auth.signInWithPassword({ email: em, password: pass });
      if (error) { setUnconfirmed(error.code === 'email_not_confirmed'); setMsg({ kind: 'err', text: authMessage(error) }); }
    });
  };

  const register = (e: FormEvent) => { e.preventDefault();
    if (pw.length < MIN) return setMsg({ kind: 'err', text: `Das Passwort braucht mindestens ${MIN} Zeichen.` });
    void run(async () => {
      const { data, error } = await sb!.auth.signUp({ email: email.trim(), password: pw, options: { emailRedirectTo: redirectTo('signup') } });
      if (error) return setMsg({ kind: 'err', text: authMessage(error) });
      if (data.session) return; // Bestätigung ist im Projekt aus: direkt angemeldet.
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
      ok = true; startWait(); setMsg({ kind: 'ok', text: 'Wir haben dir den Link noch einmal geschickt.' });
    });
    return ok;
  };

  const top = <Note n={msg ?? notice} />;
  const emailField = (
    <label>E-Mail
      <input name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete={view === 'login' ? 'username' : 'email'} inputMode="email" required autoFocus={!email} />
    </label>
  );

  if (view === 'sent' && sent) return (
    <Shell title="Schau in dein Postfach" sub={<>Wir haben einen Link an <b>{sent.email}</b> geschickt. {sent.kind === 'signup' ? 'Klick darauf, um dein Konto zu bestätigen.' : 'Darüber setzt du ein neues Passwort.'}</>}
      foot={<button className="auth-link" onClick={() => go('login')}>Zurück zur Anmeldung</button>}>
      {top}
      <ul className="auth-tips">
        <li>Die Mail kann ein, zwei Minuten brauchen. Schau auch im Spam-Ordner nach.</li>
        <li>Öffne den Link am besten in diesem Browser.</li>
        {sent.kind === 'signup' && <li>Keine Mail? Vielleicht gibt es schon ein Konto mit dieser Adresse. Dann melde dich an oder setz dein Passwort zurück.</li>}
      </ul>
      <button className="btn ghost auth-wide" disabled={busy || wait > 0} onClick={() => void resend(sent)}>
        {wait > 0 ? `Erneut senden in ${wait} s` : busy ? 'Wird gesendet …' : 'Mail erneut senden'}
      </button>
      <button className="auth-link" onClick={() => go(sent.kind === 'signup' ? 'register' : 'forgot')}>Andere E-Mail-Adresse verwenden</button>
    </Shell>
  );

  if (view === 'forgot') return (
    <Shell title="Passwort vergessen" sub="Gib deine E-Mail ein. Wir schicken dir einen Link, mit dem du ein neues Passwort setzt."
      foot={<button className="auth-link" onClick={() => go('login')}>Zurück zur Anmeldung</button>}>
      <form className="form auth-form" onSubmit={forgot}>
        {top}
        {emailField}
        <button className="btn auth-wide" disabled={busy || !emailOk(email)}>{busy ? 'Wird gesendet …' : 'Link schicken'}</button>
      </form>
    </Shell>
  );

  if (view === 'register') return (
    <Shell title={invited ? 'Du bist eingeladen' : 'Konto anlegen'} sub={invited ? 'Leg dein Konto mit der Adresse an, an die die Einladung ging. Danach bestätigst du sie über einen Link.' : 'Danach bestätigst du deine E-Mail-Adresse über einen Link.'}
      foot={<>Schon ein Konto? <button className="auth-link" onClick={() => go('login')}>Anmelden</button></>}>
      <form className="form auth-form" onSubmit={register}>
        {top}
        {emailField}
        <Password value={pw} set={setPw} auto="new-password" />
        <small className="auth-hint">Mindestens {MIN} Zeichen.</small>
        <button className="btn auth-wide" disabled={busy || !emailOk(email) || !pw}>{busy ? 'Wird angelegt …' : 'Konto anlegen'}</button>
      </form>
    </Shell>
  );

  return (
    <Shell title="Anmelden" foot={<>Noch kein Konto? <button className="auth-link" onClick={() => go('register')}>Registrieren</button></>}>
      <form className="form auth-form" onSubmit={login}>
        {top}
        {unconfirmed && (
          <button type="button" className="btn ghost small auth-wide" disabled={busy || wait > 0}
            onClick={() => { const s: Sent = { email: email.trim(), kind: 'signup' }; void resend(s).then((ok) => { if (ok) { setSent(s); setView('sent'); } }); }}>
            {wait > 0 ? `Erneut senden in ${wait} s` : 'Bestätigungsmail erneut senden'}
          </button>
        )}
        {emailField}
        <Password value={pw} set={setPw} auto="current-password" name="password" />
        <button type="button" className="auth-link auth-forgot" onClick={() => go('forgot')}>Passwort vergessen?</button>
        <button className="btn auth-wide" disabled={busy}>{busy ? 'Wird angemeldet …' : 'Anmelden'}</button>
      </form>
    </Shell>
  );
}

/** Neues Passwort: nach dem Link aus der Mail (recovery) oder aus dem Menü (change). */
function NewPassword({ mode }: { mode: 'recovery' | 'change' }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Notice | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.length < MIN) return setMsg({ kind: 'err', text: `Das Passwort braucht mindestens ${MIN} Zeichen.` });
    if (pw !== pw2) return setMsg({ kind: 'err', text: 'Die beiden Passwörter stimmen nicht überein.' });
    setBusy(true); setMsg(null);
    const { error } = await sb!.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setMsg({ kind: 'err', text: authMessage(error) });
    setNotice({ kind: 'ok', text: 'Dein Passwort ist geändert.' });
    setMode('normal');
  };
  return (
    <Shell title={mode === 'recovery' ? 'Neues Passwort setzen' : 'Passwort ändern'} sub={mode === 'recovery' ? 'Wähle ein neues Passwort für dein Konto.' : undefined}
      foot={mode === 'change' ? <button className="auth-link" onClick={() => setMode('normal')}>Abbrechen</button> : <button className="auth-link" onClick={() => void signOut()}>Abmelden</button>}>
      <form className="form auth-form" onSubmit={save}>
        <Note n={msg} />
        <Password value={pw} set={setPw} auto="new-password" label="Neues Passwort" autoFocus />
        <Password value={pw2} set={setPw2} auto="new-password" label="Passwort wiederholen" />
        <small className="auth-hint">Mindestens {MIN} Zeichen.</small>
        <button className="btn auth-wide" disabled={busy || !pw || !pw2}>{busy ? 'Wird gespeichert …' : 'Passwort speichern'}</button>
      </form>
    </Shell>
  );
}

function Denied({ text, email }: { text: string; email?: string }) {
  const code = useDeniedCode();
  if (code === 'auth') return (
    <Shell title="Bitte neu anmelden" sub={text} foot={email ? <>Angemeldet als {email}</> : undefined}>
      <button className="btn auth-wide" onClick={() => void signOut()}>Neu anmelden</button>
    </Shell>
  );
  return (
    <Shell title="Kein Zugang" sub={text} foot={email ? <>Angemeldet als {email}</> : undefined}>
      <p className="auth-hint">Wer Teamwerk betreibt, muss deine Adresse freischalten. Falls du das selbst bist: trag sie in <code>TEAMWERK_ALLOWED_EMAILS</code> ein und starte den Server neu.</p>
      {/* Sobald dich jemand eingeladen hat, reicht ein neuer Versuch; ohne den Knopf bliebe nur Abmelden. */}
      <button className="btn auth-wide" onClick={() => location.reload()}>Erneut versuchen</button>
      <button className="btn ghost auth-wide" onClick={() => void signOut()}>Mit anderem Konto anmelden</button>
    </Shell>
  );
}

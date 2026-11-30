import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { authEnabled, authMessage, localAuth, redirectTo, resetWithLicense, sb, setMode, setNotice, signOut, useAuth, type Notice } from './auth';
import { boot, useDenied, useDeniedCode, useLicenseLock, type LicenseT } from './api';
import { BUY_URL, buyLicense, date, priceText, sendLicenseKey, useLicense } from './license';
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

/** Sitzung ist unterwegs verloren gegangen (Token abgelaufen, anderswo abgemeldet). */
let hadSession = false, lostSession = false;

/** Zeigt die Anmeldung, bis eine gültige Sitzung da ist; erst dann startet die App (boot). */
export function AuthGate({ children }: { children: ReactNode }) {
  const a = useAuth();
  const denied = useDenied();
  const lock = useLicenseLock();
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
  if (!a.ready || (signedIn && lostSession)) return <div className="boot"><AppMark size={52} /><p>{t('Plush startet …')}</p></div>;
  if (signedIn && (a.mode === 'recovery' || a.mode === 'change')) return <NewPassword mode={a.mode} />;
  if (!signedIn) return <AuthScreens notice={a.notice} />;
  if (denied) return <Denied text={denied} email={a.session?.user.email} />;
  if (lock) return <LicenseWall lock={lock} email={a.session?.user.email} />;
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

/** Mit welchem Server man sich gerade anmeldet. In der Mac- und iPhone-App lässt er sich hier wechseln (sonst erst nach dem Anmelden). */
function ServerLine() {
  const app = inDesktop || inIOS;
  return (
    <div className="auth-server">
      <span>{t('Server')}: <b className="mono">{location.host}</b></span>
      {app && <><i aria-hidden="true">·</i><button type="button" onClick={() => void deskTry('disconnect').catch((e) => toast(e.message))}>{t('Server wechseln')}</button></>}
    </div>
  );
}

/** Sprachwahl unter der Anmeldung (in den Einstellungen ist man hier noch nicht). */
function LangSwitch() {
  return (
    <div className="auth-lang" role="group" aria-label={t('Sprache')}>
      {LANGS.map((l, i) => <span key={l.id}>{i > 0 && <i aria-hidden="true">·</i>}<button type="button" className={l.id === lang ? 'on' : ''} aria-pressed={l.id === lang} title={l.label} onClick={() => setLang(l.id)}>{l.id.toUpperCase()}</button></span>)}
    </div>
  );
}

/** Text mit <b> aus dem Wörterbuch in JSX zerlegen: die Wortstellung ist je Sprache anders. */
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

/** Für den SSH-Befehl: 1-2-3-4.sslip.io → 1.2.3.4, sonst der Hostname. */
const sshHost = () => { const m = location.hostname.match(/^(\d+)-(\d+)-(\d+)-(\d+)\.sslip\.io$/); return m ? m.slice(1).join('.') : location.hostname; };

/**
 * Einladungslink aus Einstellungen → Mitglieder: /app?einladung=<code> öffnet direkt die Registrierung und füllt die Adresse
 * über /api/invite/<code> aus. Der Code bleibt für diesen Tab gemerkt (Neuladen), selbst gehostet braucht ihn die Registrierung.
 * Ältere Links: =1 (nur Registrierung) und =name@firma.de (Adresse direkt).
 */
const invite = new URLSearchParams(location.search).get('einladung');
const INVITE_KEY = 'tw-invite';
const inviteCode = invite && invite !== '1' && !emailOk(invite) ? invite.trim() : (() => { try { return sessionStorage.getItem(INVITE_KEY) ?? ''; } catch { return ''; } })();
const invited = invite !== null || !!inviteCode;
const invitedEmail = invite && emailOk(invite) ? invite.trim() : '';
if (invite !== null) history.replaceState(null, '', location.pathname + location.hash);
try { if (inviteCode) sessionStorage.setItem(INVITE_KEY, inviteCode); } catch { /* privater Modus */ }

/** Was /api/invite/<code> über die Einladung verrät (server/invitecard.ts). */
type InviteInfo = { email: string; by?: string; team?: string; picture?: string; plush?: { color: string; fur: string; cheeks: boolean }[] };

/** Plüschfigur wie auf der Startseite: Fell-Render, darüber Augen (und Bäckchen) als SVG. */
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

/** Kopf der Einladungsseite: Teambild in der Mitte, die Plüschfiguren des Teams gucken vom unteren Rand hoch.
 *  Dasselbe Motiv wie das Vorschaubild im Messenger (server/invitecard.ts). Ohne Teambild steht die Koordination im Kreis. */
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
  const [lic, setLic] = useState('');
  /** Wer eingeladen hat, Team, Teambild und Figuren (aus dem Einladungslink). */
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

  /** Selbst gehostet und noch ohne Konto: Das erste Konto wird Admin. */
  const [setup, setSetup] = useState(false);
  useEffect(() => { if (localAuth) void fetch('/api/auth/state').then((r) => r.json()).then((j: { setup?: boolean }) => { if (j.setup) { setSetup(true); setView('register'); } }, () => {}); }, []);
  const go = (v: View) => { setView(v); setMsg(null); setUnconfirmed(false); setNotice(undefined); };
  const run = async (f: () => Promise<void>) => { setBusy(true); setMsg(null); setNotice(undefined); try { await f(); } finally { setBusy(false); } };

  const login = (e: FormEvent<HTMLFormElement>) => { e.preventDefault();
    // Passwort-Manager füllen manchmal aus, ohne dass React davon erfährt: deshalb die Felder selbst lesen.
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
      const { data, error } = await sb!.auth.signUp({ email: email.trim(), password: pw, options: { emailRedirectTo: redirectTo('signup'), ...(localAuth && inviteCode ? { invite: inviteCode } : {}) } });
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

  const resetLic = (e: FormEvent) => { e.preventDefault();
    if (pw.length < MIN) return setMsg({ kind: 'err', text: t('Das Passwort braucht mindestens {n} Zeichen.', { n: MIN }) });
    void run(async () => {
      const { error } = await resetWithLicense({ email: email.trim(), key: lic.trim(), password: pw });
      if (error) return setMsg({ kind: 'err', text: authMessage(error) });
      setLic(''); setPw('');
    });
  };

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
        <li>{t('Plush auf deinem eigenen Server installiert? Dann liegt dein Konto dort und nicht auf {host}. Öffne die Adresse deines Servers und setz das Passwort dort mit deinem Lizenzschlüssel zurück.', { host: location.host })}</li>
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
      <form className="form auth-form" onSubmit={resetLic}>
        {top}
        <p className="auth-step"><b>{t('Du hast Plush eingerichtet?')}</b> {t('Dann setzt du dein Passwort mit deinem Lizenzschlüssel neu. Er steht in der Mail zu deinem Kauf und beginnt mit PLUSH1.')}</p>
        {emailField}
        <label>{t('Lizenzschlüssel')}
          <input name="license" value={lic} onChange={(e) => setLic(e.target.value)} placeholder="PLUSH1.…" autoComplete="off" spellCheck={false} required />
        </label>
        <Password value={pw} set={setPw} auto="new-password" label={t('Neues Passwort')} />
        <small className="auth-hint">{t('Mindestens {n} Zeichen.', { n: MIN })}</small>
        <button className="btn auth-wide" disabled={busy || !emailOk(email) || !lic.trim() || pw.length < MIN}>{busy ? t('Wird gespeichert …') : t('Neues Passwort setzen')}</button>
      </form>
      <div className="auth-alt">
        <p className="auth-step"><b>{t('Jemand anderes hat Plush eingerichtet?')}</b> {t('Bitte diese Person, dein Passwort zurückzusetzen. Sie bekommt dafür ein neues Passwort, das sie dir gibt.')}</p>
        <details className="auth-more">
          <summary>{t('Für Betreiber: im Terminal zurücksetzen')}</summary>
          <pre className="auth-code">{`ssh root@${sshHost()} "cd /opt/plush && docker compose exec -T plush npm run passwort -- ${email.trim() || t('deine@adresse.de')}"`}</pre>
          <small className="auth-hint">{t('Das gibt ein neues Zufallspasswort aus. Damit anmelden und im Menü unter „Passwort ändern“ ein eigenes setzen.')}</small>
        </details>
      </div>
    </Shell>
  );

  if (view === 'forgot') return (
    <Shell title={t('Passwort vergessen')} sub={t('Gib deine E-Mail ein. Wir schicken dir einen Link, mit dem du ein neues Passwort setzt.')}
      foot={<button className="auth-link" onClick={() => go('login')}>{t('Zurück zur Anmeldung')}</button>}>
      <form className="form auth-form" onSubmit={forgot}>
        {top}
        {emailField}
        <small className="auth-hint">{t('Plush auf deinem eigenen Server installiert? Dann öffne die Adresse deines Servers, dort setzt du das Passwort mit deinem Lizenzschlüssel zurück.')}</small>
        <button className="btn auth-wide" disabled={busy || !emailOk(email)}>{busy ? t('Wird gesendet …') : t('Link schicken')}</button>
      </form>
    </Shell>
  );

  if (view === 'register') return (
    <Shell banner={!setup && info ? <InviteBanner info={info} /> : undefined}
      title={setup ? t('Plush einrichten') : invited ? (by && info?.team ? t('{name} lädt dich zu {team} ein', { name: by, team: info.team }) : by ? t('{name} hat dich eingeladen', { name: by }) : t('Du bist eingeladen')) : t('Konto anlegen')}
      sub={setup ? t('Leg das erste Konto an. Es bekommt Admin-Rechte, weitere Leute lädst du danach unter „Mitglieder“ ein.')
        : localAuth ? t('Leg dein Konto mit der Adresse an, an die die Einladung ging.')
        : invited ? t('Leg dein Konto mit der Adresse an, an die die Einladung ging. Danach bestätigst du sie über einen Link.') : t('Danach bestätigst du deine E-Mail-Adresse über einen Link.')}
      foot={setup ? undefined : <>{t('Schon ein Konto?')} <button className="auth-link" onClick={() => go('login')}>{t('Anmelden')}</button></>}>
      <form className="form auth-form" onSubmit={register}>
        {top}
        {emailField}
        <Password value={pw} set={setPw} auto="new-password" />
        <small className="auth-hint">{t('Mindestens {n} Zeichen.', { n: MIN })}</small>
        <button className="btn auth-wide" disabled={busy || !emailOk(email) || !pw}>{busy ? t('Wird angelegt …') : t('Konto anlegen')}</button>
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

/** Neues Passwort: nach dem Link aus der Mail (recovery) oder aus dem Menü (change). */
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

/** Keine Lizenz: kaufen (gehostet über Polar) oder Schlüssel eintragen (selbst gehostet). Fragt regelmäßig nach, damit die Seite nach dem Kauf von selbst aufgeht. */
function LicenseWall({ lock, email }: { lock: LicenseT; email?: string }) {
  const now = useLicense(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [key, setKey] = useState('');
  useEffect(() => { if (now?.licensed) location.reload(); }, [now?.licensed]);
  const price = priceText(now ?? lock);
  const foot = email ? <>{t('Angemeldet als {email}', { email })}</> : undefined;
  if (lock.selfhost) {
    const save = (e: FormEvent) => { e.preventDefault(); setBusy(true); setErr(''); sendLicenseKey(key.trim()).then(() => location.reload(), (e: Error) => { setErr(e.message); setBusy(false); }); };
    const cur = now ?? lock;
    // Schlüssel gültig, aber diese Version ist nach dem Update-Jahr erschienen: neuer Schlüssel oder zurück auf die alte Version.
    const old = !!cur.outdated;
    const until = cur.updatesUntil ? date(cur.updatesUntil) : '';
    if (!cur.admin) return (
      <Shell title={old ? t('Update-Jahr abgelaufen') : t('Lizenz fehlt noch')} sub={old ? t('Diese Plush-Version ist nach dem Update-Jahr eurer Lizenz erschienen. Jemand mit Admin-Rechten trägt einen neuen Schlüssel ein oder wechselt zurück auf die vorige Version.') : t('Für dieses Plush ist noch kein Lizenzschlüssel eingetragen. Das macht jemand mit Admin-Rechten.')} foot={foot}>
        <button className="btn ghost auth-wide" onClick={() => void signOut()}>{t('Abmelden')}</button>
      </Shell>
    );
    const back = old && <p className="auth-hint">{cur.lastVersion
      ? <>{t('Oder zurück auf deine bisherige Version, die unbefristet weiterläuft. Auf dem Server:')} <code>sudo plush version {cur.lastVersion.slice(0, 40)}</code></>
      : t('Oder zurück auf deine bisherige Version, die unbefristet weiterläuft: auf dem Server mit sudo plush version <commit> (Anleitung auf useplush.com/install).')}</p>;
    return (
      <Shell title={old ? t('Update-Jahr abgelaufen') : t('Lizenzschlüssel eintragen')} sub={old
        ? t('Deine Lizenz enthält Updates bis {date}. Diese Version ist danach erschienen. Mit einem neuen Schlüssel ({price}) bekommst du ein weiteres Jahr Updates.', { date: until, price })
        : t('Plush kostet einmalig {price}, inklusive einem Jahr Updates. Deine Version läuft unbefristet. Den Schlüssel bekommst du direkt nach dem Kauf.', { price })} foot={foot}>
        <form className="form auth-form" onSubmit={save}>
          {err && <Note n={{ kind: 'err', text: err }} />}
          <label>{t('Lizenzschlüssel')}
            <textarea className="auth-key" rows={3} value={key} onChange={(e) => setKey(e.target.value)} placeholder="PLUSH1.…" spellCheck={false} autoCapitalize="off" autoCorrect="off" autoFocus required />
          </label>
          <button className="btn auth-wide" disabled={busy || !key.trim()}>{busy ? t('Wird geprüft …') : t('Freischalten')}</button>
        </form>
        <a className="btn ghost auth-wide" href={BUY_URL} target="_blank" rel="noopener">{old ? t('Neuen Schlüssel für {price} kaufen', { price }) : t('Lizenz für {price} kaufen', { price })}</a>
        {back}
        <button className="auth-link" onClick={() => void signOut()}>{t('Abmelden')}</button>
      </Shell>
    );
  }
  const buy = () => { setBusy(true); setErr(''); buyLicense().catch((e: Error) => setErr(e.message)).finally(() => setBusy(false)); };
  return (
    <Shell title={t('Plush freischalten')} sub={t('Mit der Lizenz geht es sofort los: einmalig {price}, kein Abo, lebenslang.', { price })} foot={foot}>
      {err && <Note n={{ kind: 'err', text: err }} />}
      <button className="btn auth-wide" disabled={busy} onClick={buy}>{t('Lizenz für {price} kaufen', { price })}</button>
      <p className="auth-hint">{t('Bezahlt wird über Polar. Danach schaltet sich Plush von selbst frei.')}</p>
      <button className="btn ghost auth-wide" onClick={() => void signOut()}>{t('Abmelden')}</button>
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
      {/* Sobald dich jemand eingeladen hat, reicht ein neuer Versuch; ohne den Knopf bliebe nur Abmelden. */}
      <button className="btn auth-wide" onClick={() => location.reload()}>{t('Erneut versuchen')}</button>
      <button className="btn ghost auth-wide" onClick={() => void signOut()}>{t('Mit anderem Konto anmelden')}</button>
    </Shell>
  );
}

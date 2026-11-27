import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import './landing.css';
import { authEnabled, authMessage, redirectTo, sb } from './auth';

/* Öffentliche Startseite im Glut-Stil: Warum, Funktionen, Abläufe, Datenschutz, Preise, FAQ.
   Anmelden und Registrieren laufen direkt hier über Supabase; nach dem Login geht es nach /app.
   Ohne Supabase-Variablen (lokaler Betrieb) führen alle Knöpfe einfach in die App. */

const APP = '/app';
const MIN = 8;
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
const d = (s: number) => ({ '--d': `${s}s` }) as CSSProperties;

/* ---------- Inhalte ---------- */

const LOGOS: [string, string][] = [
  ['gmail', 'Gmail'], ['gcal', 'Google Kalender'], ['gdrive', 'Google Drive'], ['notion', 'Notion'], ['slack', 'Slack'], ['pipedrive', 'Pipedrive'],
  ['qonto', 'Qonto'], ['xero', 'Xero'], ['stripe', 'Stripe'], ['canva', 'Canva'], ['brevo', 'Brevo'], ['buffer', 'Buffer'],
  ['linkedin', 'LinkedIn'], ['zoom', 'Zoom'], ['calendly', 'Calendly'], ['whatsapp', 'WhatsApp Business'], ['wordpress', 'WordPress'], ['mandatswerk', 'Mandatswerk'],
];

const WHY = [
  { t: 'Vertrauen, das wächst', d: 'Neue Agenten starten in der Probezeit. Teamwerk zählt mit, was du freigibst, änderst oder ablehnst, und schlägt erst dann mehr Freiraum vor. Ein Fehler setzt die Stufe zurück.' },
  { t: 'Deine Daten bleiben bei dir', d: 'Jede Firma bekommt eine eigene Instanz auf einem Server in der EU. Mit Datenkarte, AVV und Protokoll, damit deine Datenschutzbeauftragte nicht lange suchen muss.' },
  { t: 'Fertige Abläufe statt leerer Werkbank', d: 'Du musst keine Agenten bauen. Wir richten einen Ablauf ein, der in deinem Betrieb sofort Stunden spart, und testen ihn erst im Trockenlauf mit deinen echten Daten.' },
];

const ICONS: Record<string, ReactNode> = {
  pen: <><path d="M4 19h4L19 8l-4-4L4 15z" /><path d="M13 6l4 4" /></>,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>,
  screen: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></>,
  team: <><circle cx="8" cy="9" r="3" /><circle cx="16" cy="9" r="3" /><path d="M3 19c.7-2.8 2.7-4 5-4s4.3 1.2 5 4M13 16c.8-.7 1.8-1 3-1 2.3 0 4.3 1.2 5 4" /></>,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  shield: <><path d="M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6z" /><path d="M9 12l2 2 4-4" /></>,
};
const Ico = ({ n }: { n: string }) => <span className="ico"><svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[n]}</svg></span>;

const FEATURES = [
  { i: 'pen', t: 'Korrekturen werden zu Regeln', soon: true, d: 'Änderst du einen Entwurf, fragt Teamwerk, ob das künftig immer so sein soll. Die Regel landet sichtbar im Wissen des Agenten.' },
  { i: 'clock', t: 'Trockenlauf', soon: true, d: 'Bevor ein Ablauf scharf geschaltet wird, spielt er die letzte Woche durch, ohne etwas zu senden. Du siehst jede Aktion, die er gemacht hätte.' },
  { i: 'screen', t: 'Eigener Rechner pro Agent', d: 'Jeder Agent arbeitet auf einem eigenen, abgeschotteten Rechner mit Browser und Büroprogrammen. Du schaust live zu und greifst ein, wenn nötig.' },
  { i: 'mail', t: 'Eigene Mailadresse', soon: true, d: 'Kollegen ohne Login geben Aufträge per Mail oder setzen den Agenten in CC. Die Antwort kommt per Mail, nach außen nur mit Freigabe.' },
  { i: 'mic', t: 'Sprachnachrichten', d: 'Aufträge einfach einsprechen. Die Spracherkennung läuft auf deinem eigenen Server, die Aufnahme verlässt ihn nicht.' },
  { i: 'team', t: 'Team statt Einzelkämpfer', d: 'Agenten übergeben Aufgaben untereinander und beraten sich in Gruppenchats. Ein Chief behält den Überblick und meldet sich bei dir.' },
  { i: 'chart', t: 'Wochenzeugnis in Euro', soon: true, d: '„17 Stunden erledigt, entspricht etwa 640 € Sachbearbeitung, Modellkosten 23 €.“ Damit überzeugst du auch deine Geschäftsführung.' },
];

const LEVELS: [string, string, ('w' | 'on' | '')[]][] = [
  ['Recherchieren', 'macht er selbst', ['w', 'w', 'w']],
  ['Termin bestätigen', 'verdient sich Freiraum', ['on', 'on', '']],
  ['Angebot senden', 'fragt immer', ['on', '', '']],
  ['Zahlung auslösen', 'gesperrt', ['', '', '']],
];

const STEPS = [
  ['Ablauf wählen', 'Wir sprechen 30 Minuten über deinen Betrieb und suchen den Ablauf, der am meisten Zeit frisst.'],
  ['Einrichten', 'Wir verbinden Postfach, Ablage und Buchhaltung und bringen dem Agenten eure Preise und Vorlagen bei.'],
  ['Trockenlauf', 'Der Agent arbeitet eine Woche mit echten Daten, sendet aber nichts. Du prüfst und korrigierst.'],
  ['Scharf schalten', 'Ab jetzt läuft er mit Freigabe. Mit jeder guten Entscheidung verdient er sich mehr Freiraum.'],
];

type Flow = { area: string; t: string; d: string; steps: [string, boolean][]; saves: string };
const FLOWS: Flow[] = [
  { area: 'Vertrieb', t: 'Posteingang Vertrieb', d: 'Aus einer Anfrage wird ein Angebot, ohne dass jemand abtippt.', saves: '6 Std. / Woche',
    steps: [['Anfrage im Postfach erkennen', false], ['Angebot aus Preisliste und alten Angeboten entwerfen', false], ['Angebot senden', true], ['Nach 7 Tagen freundlich nachfassen', false]] },
  { area: 'Buchhaltung', t: 'Offene Posten', d: 'Zahlungen abgleichen und freundlich, aber konsequent erinnern.', saves: '4 Std. / Woche',
    steps: [['Zahlungseingänge mit Rechnungen abgleichen', false], ['Erinnerung nach Stufe senden', true], ['Mahnung vorbereiten', true], ['Wochenliste an die Buchhaltung', false]] },
  { area: 'Personal', t: 'Bewerbereingang', d: 'Keine Bewerbung bleibt liegen, jede bekommt schnell eine Antwort.', saves: '5 Std. / Woche',
    steps: [['Bewerbungen sichten und Kurzprofil anlegen', false], ['Eingangsbestätigung senden', true], ['Passende Kandidaten für dich markieren', false], ['Terminvorschläge schicken', true]] },
];

const DATA = [
  ['Eigene Instanz pro Firma', 'Ein eigener Server in Deutschland, nicht geteilt mit anderen Kunden.'],
  ['AVV und TOMs auf Knopfdruck', 'Inklusive Liste aller Unterauftragnehmer, fertig für deine Datenschutzbeauftragte.'],
  ['Lückenloses Protokoll', 'Jede Aktion jedes Agenten, mit Freigabe, Zeitpunkt und Rückweg. Exportierbar.'],
  ['KI-Modelle über EU-Rechenzentren', 'Claude über eine EU-Region, Spracherkennung direkt auf deinem Server.'],
];
const MAP: [string, string, string, string, 'de' | 'us', string][] = [
  ['Postfach', 'Mails & Anhänge', 'Teamwerk-Instanz', 'Frankfurt', 'de', 'DE'],
  ['Teamwerk-Instanz', 'Entwürfe, Wissen', 'Claude', 'EU-Region', 'de', 'EU'],
  ['Sprachnachricht', 'Audio', 'Spracherkennung', 'auf deinem Server', 'de', 'DE'],
  ['Teamwerk-Instanz', 'CRM-Abgleich', 'Verbindungsdienst', 'für Drittanbieter', 'us', 'USA'],
];

type Plan = { name: string; for: string; m?: number; y?: number; price?: string; per?: string; setup: string; items: string[]; cta: string; hot?: boolean; ghost?: boolean };
const PLANS: Plan[] = [
  { name: 'Pilot', for: 'Ein Ablauf im Trockenlauf mit deinen echten Daten.', price: '0 €', per: 'für 14 Tage', setup: 'Ohne Kreditkarte, endet automatisch', ghost: true, cta: 'Pilot anfragen',
    items: ['1 fertiger Ablauf', 'Trockenlauf, nichts wird gesendet', 'Auswertung in Euro am Ende', 'Persönliche Einrichtung'] },
  { name: 'Start', for: 'Für Betriebe, die mit einer Abteilung anfangen.', m: 390, y: 330, setup: '+ Einrichtung einmalig 990 €', cta: 'Start wählen',
    items: ['Bis 3 Agenten', '1 eingerichteter Ablauf', 'Eigene Instanz in Deutschland', 'Modellkosten bis 50 € inklusive', 'Support per Mail'] },
  { name: 'Betrieb', for: 'Für mehrere Abteilungen mit eigenen Agenten.', m: 890, y: 760, setup: '+ Einrichtung einmalig 1.900 €', hot: true, cta: 'Betrieb wählen',
    items: ['Bis 10 Agenten', '3 eingerichtete Abläufe', 'Eigener Rechner pro Agent', 'Modellkosten bis 150 € inklusive', 'Feste Ansprechpartnerin', 'AVV, Protokoll, Datenkarte'] },
  { name: 'Enterprise', for: 'Für eigene Server, besondere Auflagen und große Teams.', price: 'Auf Anfrage', setup: '', ghost: true, cta: 'Gespräch anfragen',
    items: ['Unbegrenzt viele Agenten', 'Self-Hosting oder eigene Cloud', 'Eigener API-Key möglich', 'SSO und Rollen', 'SLA mit Reaktionszeit'] },
];

const FAQ = [
  ['Was passiert, wenn ein Agent einen Fehler macht?', 'Alles, was nach außen geht oder etwas verändert, braucht anfangs deine Freigabe. Jede Aktion steht im Protokoll. Macht ein Agent einen Fehler, fällt er in der Probezeit eine Stufe zurück.'],
  ['Brauchen wir dafür technisches Wissen?', 'Nein. Wir richten den ersten Ablauf mit dir ein und verbinden eure Werkzeuge. Danach gibst du Aufträge im Chat oder per Sprachnachricht.'],
  ['Wo liegen unsere Daten?', 'Auf einer eigenen Instanz in einem deutschen Rechenzentrum. Die KI-Modelle laufen über eine EU-Region. Wo ein Dienst außerhalb der EU nötig ist, zeigt die Datenkarte das offen an.'],
  ['Ersetzt Teamwerk Mitarbeiter?', 'Teamwerk übernimmt Routine, die heute Stunden frisst, damit dein Team mehr Zeit für Kunden und Entscheidungen hat. Entschieden wird weiter von Menschen.'],
  ['Können wir einen eigenen API-Key nutzen?', 'Ja, im Enterprise-Tarif. In den anderen Tarifen ist ein Kontingent an Modellkosten bereits enthalten.'],
  ['Wie schnell können wir kündigen?', 'Monatlich. Bei jährlicher Zahlung zum Ende der Laufzeit. Deine Daten bekommst du vollständig als Export.'],
];

/* ---------- Hilfen ---------- */

/** Blendet .in-Elemente beim Hineinscrollen weich ein. */
function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>('.lp .in');
    if (!('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('seen')); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('seen'); io.unobserve(e.target); } }), { threshold: 0.12 });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
}

function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <polygon points="11,4.5 29,4.5 37.5,20 29,35.5 11,35.5 2.5,20" fill="#fc964c" stroke="#fc964c" strokeWidth="3.5" strokeLinejoin="round" />
      <rect x="13.5" y="14.5" width="4" height="9" rx="2" fill="#120c08" /><rect x="22.5" y="14.5" width="4" height="9" rx="2" fill="#120c08" />
    </svg>
  );
}
const Brand = () => <span className="brand"><Mark />teamwerk</span>;

/* ---------- Anmelden / Registrieren ---------- */

type View = 'login' | 'register' | 'forgot' | 'sent';
type Sent = { email: string; kind: 'signup' | 'recovery' };
type Note = { kind: 'ok' | 'err'; text: string } | null;

function Auth({ view, setView, close }: { view: View; setView: (v: View) => void; close: () => void }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const [wait, setWait] = useState(0);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);
  useEffect(() => { setNote(null); setUnconfirmed(false); setTimeout(() => card.current?.querySelector<HTMLInputElement>('input:not([value]), input')?.focus(), 60); }, [view]);

  const run = async (f: () => Promise<void>) => { setBusy(true); setNote(null); try { await f(); } catch (e) { setNote({ kind: 'err', text: authMessage(e as Error) }); } finally { setBusy(false); } };

  const login = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Passwort-Manager füllen manchmal aus, ohne dass React davon erfährt: deshalb die Felder selbst lesen.
    const f = e.currentTarget.elements;
    const em = ((f.namedItem('email') as HTMLInputElement | null)?.value ?? email).trim();
    const pass = (f.namedItem('password') as HTMLInputElement | null)?.value ?? pw;
    if (!emailOk(em) || !pass) return setNote({ kind: 'err', text: 'Gib deine E-Mail-Adresse und dein Passwort ein.' });
    void run(async () => {
      const { error } = await sb!.auth.signInWithPassword({ email: em, password: pass });
      if (error) { setUnconfirmed(error.code === 'email_not_confirmed'); return setNote({ kind: 'err', text: authMessage(error) }); }
      location.assign(APP);
    });
  };

  const register = (e: FormEvent) => {
    e.preventDefault();
    if (!emailOk(email)) return setNote({ kind: 'err', text: 'Bitte prüf deine E-Mail-Adresse.' });
    if (pw.length < MIN) return setNote({ kind: 'err', text: `Das Passwort braucht mindestens ${MIN} Zeichen.` });
    void run(async () => {
      const { data, error } = await sb!.auth.signUp({ email: email.trim(), password: pw, options: { emailRedirectTo: redirectTo('signup'), data: { name: name.trim(), company: company.trim() } } });
      if (error) return setNote({ kind: 'err', text: authMessage(error) });
      if (data.session) return location.assign(APP); // Bestätigung ist im Projekt aus: direkt angemeldet.
      setPw(''); setSent({ email: email.trim(), kind: 'signup' }); setWait(60); setView('sent');
    });
  };

  const forgot = (e: FormEvent) => {
    e.preventDefault();
    if (!emailOk(email)) return setNote({ kind: 'err', text: 'Bitte prüf deine E-Mail-Adresse.' });
    void run(async () => {
      const { error } = await sb!.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectTo('recovery') });
      if (error) return setNote({ kind: 'err', text: authMessage(error) });
      setSent({ email: email.trim(), kind: 'recovery' }); setWait(60); setView('sent');
    });
  };

  const resend = (s: Sent, after?: () => void) => run(async () => {
    const { error } = s.kind === 'signup'
      ? await sb!.auth.resend({ type: 'signup', email: s.email, options: { emailRedirectTo: redirectTo('signup') } })
      : await sb!.auth.resetPasswordForEmail(s.email, { redirectTo: redirectTo('recovery') });
    if (error) return setNote({ kind: 'err', text: authMessage(error) });
    setWait(60); setNote({ kind: 'ok', text: 'Wir haben dir den Link noch einmal geschickt.' }); after?.();
  });

  const Msg = () => note ? <div className={`note ${note.kind}`} role={note.kind === 'err' ? 'alert' : 'status'}>{note.text}</div> : null;
  const emailField = (
    <div className="field"><label htmlFor="a-email">{view === 'register' ? 'Geschäftliche E-Mail' : 'E-Mail'}</label>
      <input id="a-email" name="email" type="email" inputMode="email" placeholder="name@firma.de" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete={view === 'login' ? 'username' : 'email'} required /></div>
  );
  const pwField = (auto: 'current-password' | 'new-password') => (
    <div className="field">
      <label htmlFor="a-pw">Passwort {view === 'login' && <button type="button" className="link" onClick={() => setView('forgot')}>Vergessen?</button>}</label>
      <div className="pw">
        <input id="a-pw" name="password" type={show ? 'text' : 'password'} placeholder={auto === 'new-password' ? `Mindestens ${MIN} Zeichen` : '••••••••'} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={auto} minLength={auto === 'new-password' ? MIN : undefined} required />
        <button type="button" className="eye" onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Verbergen' : 'Zeigen'}</button>
      </div>
    </div>
  );

  return (
    <div className="auth" ref={card} role="dialog" aria-modal="true" aria-labelledby="a-title">
      <button className="close" onClick={close} aria-label="Schließen">×</button>
      <div className="auth-brand"><Brand /></div>
      {(view === 'login' || view === 'register') && (
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={view === 'login'} className={view === 'login' ? 'on' : ''} onClick={() => setView('login')}>Anmelden</button>
          <button role="tab" aria-selected={view === 'register'} className={view === 'register' ? 'on' : ''} onClick={() => setView('register')}>Registrieren</button>
        </div>
      )}

      {view === 'login' && (
        <form onSubmit={login} noValidate>
          <h3 id="a-title">Willkommen zurück</h3>
          <p className="sub">Melde dich bei Teamwerk an.</p>
          <Msg />
          {unconfirmed && (
            <button type="button" className="btn ghost block small-gap" disabled={busy || wait > 0}
              onClick={() => { const s: Sent = { email: email.trim(), kind: 'signup' }; void resend(s, () => { setSent(s); setView('sent'); }); }}>
              {wait > 0 ? `Erneut senden in ${wait} s` : 'Bestätigungsmail erneut senden'}
            </button>
          )}
          {emailField}
          {pwField('current-password')}
          <button className="btn relief block lg" disabled={busy}>{busy ? 'Wird angemeldet …' : 'Anmelden'}</button>
          <p className="alt">Noch kein Konto? <button type="button" onClick={() => setView('register')}>Pilot starten</button></p>
        </form>
      )}

      {view === 'register' && (
        <form onSubmit={register} noValidate>
          <h3 id="a-title">Pilot starten</h3>
          <p className="sub">14 Tage kostenlos, ohne Kreditkarte. Nach der Bestätigung deiner E-Mail melden wir uns und schalten deinen Pilot frei.</p>
          <Msg />
          <div className="row2">
            <div className="field"><label htmlFor="a-name">Name</label><input id="a-name" placeholder="Vor- und Nachname" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
            <div className="field"><label htmlFor="a-co">Firma</label><input id="a-co" placeholder="Firma GmbH" value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="organization" /></div>
          </div>
          {emailField}
          {pwField('new-password')}
          <p className="legal">Mit der Registrierung stimmst du den AGB zu und bestätigst, die Datenschutzerklärung gelesen zu haben.</p>
          <button className="btn relief block lg" disabled={busy || !email || !pw}>{busy ? 'Wird angelegt …' : <>Konto anlegen <span className="arrow">→</span></>}</button>
          <p className="alt">Schon ein Konto? <button type="button" onClick={() => setView('login')}>Anmelden</button></p>
        </form>
      )}

      {view === 'forgot' && (
        <form onSubmit={forgot} noValidate>
          <h3 id="a-title">Passwort vergessen</h3>
          <p className="sub">Gib deine E-Mail ein. Wir schicken dir einen Link, mit dem du ein neues Passwort setzt.</p>
          <Msg />
          {emailField}
          <button className="btn relief block lg" disabled={busy || !emailOk(email)}>{busy ? 'Wird gesendet …' : 'Link schicken'}</button>
          <p className="alt"><button type="button" onClick={() => setView('login')}>Zurück zur Anmeldung</button></p>
        </form>
      )}

      {view === 'sent' && sent && (
        <div className="done">
          <div className="ok" aria-hidden="true">✓</div>
          <h3 id="a-title">Schau in dein Postfach</h3>
          <p className="sub">Wir haben einen Link an <b>{sent.email}</b> geschickt. {sent.kind === 'signup' ? 'Klick darauf, um dein Konto zu bestätigen.' : 'Darüber setzt du ein neues Passwort.'}</p>
          <Msg />
          <ul className="tips">
            <li>Die Mail kann ein, zwei Minuten brauchen. Schau auch im Spam-Ordner nach.</li>
            <li>Öffne den Link am besten in diesem Browser.</li>
          </ul>
          <button className="btn ghost block" disabled={busy || wait > 0} onClick={() => void resend(sent)}>
            {wait > 0 ? `Erneut senden in ${wait} s` : busy ? 'Wird gesendet …' : 'Mail erneut senden'}
          </button>
          <p className="alt"><button type="button" onClick={() => setView(sent.kind === 'signup' ? 'register' : 'forgot')}>Andere E-Mail-Adresse verwenden</button></p>
        </div>
      )}
    </div>
  );
}

/* ---------- Seite ---------- */

function Landing() {
  useReveal();
  const [scrolled, setScrolled] = useState(false);
  const [yearly, setYearly] = useState(false);
  const [view, setView] = useState<View | null>(null);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    const f = () => setScrolled(scrollY > 8);
    addEventListener('scroll', f, { passive: true }); f();
    void sb?.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
    const h = location.hash;
    if (h === '#anmelden') open('login');
    if (h === '#registrieren') open('register');
    return () => removeEventListener('scroll', f);
  }, []);

  useEffect(() => {
    if (!view) return;
    document.documentElement.classList.add('lp-lock');
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', k);
    return () => { document.documentElement.classList.remove('lp-lock'); removeEventListener('keydown', k); };
  }, [view]);

  function open(v: 'login' | 'register') {
    // Ohne Supabase (lokal) gibt es keine Anmeldung: direkt in die App. Wer schon angemeldet ist, auch.
    if (!authEnabled || signedIn) return location.assign(APP);
    setView(v);
    history.replaceState(null, '', v === 'login' ? '#anmelden' : '#registrieren');
  }
  function close() { setView(null); history.replaceState(null, '', location.pathname); }
  const cta = (v: 'login' | 'register') => ({ onClick: () => open(v) });

  return (
    <div className="lp">
      <header className={`top ${scrolled ? 'scrolled' : ''}`}>
        <div className="wrap">
          <a href="#" className="home" aria-label="Teamwerk, nach oben"><Brand /></a>
          <nav className="nav" aria-label="Seiten">
            <a href="#warum">Warum Teamwerk</a><a href="#funktionen">Funktionen</a><a href="#ablaeufe">Abläufe</a>
            <a href="#daten">Datenschutz</a><a href="#preise">Preise</a><a href="#faq">FAQ</a>
          </nav>
          <div className="top-cta">
            {signedIn ? <a className="btn" href={APP}>Zur App <span className="arrow">→</span></a> : <>
              <button className="link-btn" {...cta('login')}>Anmelden</button>
              <button className="btn" {...cta('register')}>Pilot starten <span className="arrow">→</span></button>
            </>}
          </div>
        </div>
      </header>

      <main>
        {/* Kopf */}
        <section className="hero">
          <div className="dots" />
          <div className="wrap hero-grid">
            <div>
              <div className="label in">KI-Mitarbeiter für den Mittelstand</div>
              <h1 className="in" style={d(0.08)}>Das KI-Team, dem du <em>Schritt für Schritt</em> mehr zutraust.</h1>
              <p className="lead in" style={d(0.16)}>Teamwerk erledigt die Routine in Vertrieb, Buchhaltung und Personal: Mails beantworten, Angebote vorbereiten, Zahlungen nachhalten. Nichts geht raus, bevor du es freigibst. Und deine Daten bleiben in Deutschland.</p>
              <div className="hero-cta in" style={d(0.24)}>
                <button className="btn relief lg" {...cta('register')}>14 Tage Pilot starten <span className="arrow">→</span></button>
                <a className="btn ghost lg" href="#ablaeufe">So sieht ein Ablauf aus</a>
              </div>
              <div className="hero-note in" style={d(0.32)}><span>Eigene Instanz in der EU</span><span>AVV inklusive</span><span>Ohne Kreditkarte</span></div>
            </div>
            <Preview />
          </div>
        </section>

        <section className="tools" aria-label="Verbindungen">
          <p>Arbeitet mit den Werkzeugen, die ihr schon nutzt</p>
          <div className="marquee"><div className="marquee-track">
            {[...LOGOS, ...LOGOS].map(([k, n], i) => <span key={i} aria-hidden={i >= LOGOS.length}><img src={`/logos/${k}.png`} alt="" width={20} height={20} loading="lazy" />{n}</span>)}
          </div></div>
        </section>

        {/* Warum */}
        <section className="sec" id="warum">
          <div className="wrap">
            <div className="label in" style={{ marginBottom: 24 }}>Warum Teamwerk</div>
            <p className="quote in" style={d(0.08)}>Bei anderen KI-Tools steht im Prompt, dass der Agent fragen soll. <span className="dim">Bei Teamwerk kann er gar nicht anders.</span> Jede heikle Aktion braucht deine Freigabe, bis sich der Agent das Vertrauen verdient hat.</p>
            <div className="why-grid">
              {WHY.map((w, i) => <div key={w.t} className="card why in" style={d(i * 0.08)}><span className="num">0{i + 1}</span><h3>{w.t}</h3><p>{w.d}</p></div>)}
            </div>
            <div className="compare">
              <div className="card bad in"><h3>KI-Tools von der Stange</h3><ul>
                <li>Agent darf nach einer Zustimmung alles</li><li>Daten liegen irgendwo in der Cloud</li><li>Du baust dir alles selbst aus Vorlagen</li><li>Englische Oberfläche, Support per Ticket</li>
              </ul></div>
              <div className="card good in" style={d(0.08)}><h3>Teamwerk</h3><ul>
                <li>Freigabe pro Aktion, im Code durchgesetzt</li><li>Eigene Instanz in der EU, AVV inklusive</li><li>Fertig eingerichteter Ablauf ab Tag 1</li><li>Deutsch, mit fester Ansprechpartnerin</li>
              </ul></div>
            </div>
          </div>
        </section>

        {/* Funktionen */}
        <section className="sec tight" id="funktionen">
          <div className="wrap">
            <div className="sec-head">
              <div className="label in">Funktionen</div>
              <h2 className="in" style={d(0.06)}>Agenten, die arbeiten wie neue Kolleginnen</h2>
              <p className="lead in" style={d(0.12)}>Mit eigener Rolle, eigenem Rechner und eigenem Postfach. Sie lernen aus deinen Korrekturen und fragen, wenn sie unsicher sind.</p>
            </div>
            <div className="feat-grid">
              <div className="card feat wide in">
                <div>
                  <Ico n="shield" />
                  <h3>Freiraum pro Aktion</h3>
                  <p>Du legst fest, was ein Agent allein darf und wo er fragt. Lesen läuft frei, Mails nach außen, Löschen und Zahlungen nur mit Freigabe. Freigeben kannst du im Browser, auf dem iPhone, in der Mac-Menüleiste oder per Telegram.</p>
                </div>
                <div className="demo" aria-hidden="true">
                  {LEVELS.map(([a, b, s]) => <div key={a} className="lvl"><span>{a}</span><small>{b}</small><span className="seg">{s.map((c, i) => <i key={i} className={c} />)}</span></div>)}
                </div>
              </div>
              {FEATURES.map((f, i) => (
                <div key={f.t} className="card feat in" style={d((i % 3) * 0.06)}>
                  <Ico n={f.i} /><h3>{f.t} {f.soon && <span className="tag">bald</span>}</h3><p>{f.d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* So startest du */}
        <section className="sec tight">
          <div className="wrap">
            <div className="sec-head center">
              <div className="label in">So startest du</div>
              <h2 className="in" style={d(0.06)}>Vom ersten Gespräch zum scharfen Ablauf in zwei Wochen</h2>
            </div>
            <div className="steps">
              {STEPS.map(([t, p], i) => <div key={t} className="card step in" style={d(i * 0.08)}><span className="n">{i + 1}</span><h3>{t}</h3><p>{p}</p></div>)}
            </div>
          </div>
        </section>

        {/* Abläufe */}
        <section className="sec tight" id="ablaeufe">
          <div className="wrap">
            <div className="sec-head">
              <div className="label in">Fertige Abläufe</div>
              <h2 className="in" style={d(0.06)}>Drei Abläufe, die es in fast jedem Betrieb gibt</h2>
              <p className="lead in" style={d(0.12)}>Fertig eingerichtet, auf Deutsch, mit Freigabe an den richtigen Stellen. Weitere bauen wir mit dir.</p>
            </div>
            <div className="flows">
              {FLOWS.map((f, i) => (
                <div key={f.t} className="card flow in" style={d(i * 0.08)}>
                  <div className="flow-top"><span className="pill run">{f.area}</span><h3>{f.t}</h3><p>{f.d}</p></div>
                  <ol>{f.steps.map(([s, gate]) => <li key={s} className={gate ? 'gate' : ''}><span>{s}</span>{gate && <em>Freigabe</em>}</li>)}</ol>
                  <div className="flow-foot"><span>Spart etwa</span><b>{f.saves}</b></div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Datenschutz */}
        <section className="sec tight" id="daten">
          <div className="wrap data-grid">
            <div>
              <div className="label in">Datenschutz</div>
              <h2 className="in" style={{ ...d(0.06), marginTop: 18 }}>Du weißt jederzeit, wohin deine Daten fließen</h2>
              <ul className="checks">{DATA.map(([t, s], i) => <li key={t} className="in" style={d(i * 0.06)}><span>{t}<small>{s}</small></span></li>)}</ul>
            </div>
            <div className="card map in" style={d(0.1)} aria-label="Beispiel einer Datenkarte">
              <div className="map-head"><span>Datenkarte · Lisa (Vertrieb)</span><span>Beispiel</span></div>
              {MAP.map(([a, as, b, bs, cls, loc], i) => (
                <div key={i} className="flowrow"><span>{a}<small>{as}</small></span><span className="line" /><span>{b}<small>{bs}</small></span><span className={`loc ${cls}`}>{loc}</span></div>
              ))}
              <div className="map-foot" aria-hidden="true"><span className="btn ghost static">AVV-Paket erzeugen</span><span className="btn ghost static">Nur EU erzwingen</span></div>
            </div>
          </div>
        </section>

        {/* Preise */}
        <section className="sec tight" id="preise">
          <div className="wrap">
            <div className="sec-head center">
              <div className="label in">Preise</div>
              <h2 className="in" style={d(0.06)}>Ein Preis pro Firma. Unbegrenzt viele Nutzer.</h2>
              <p className="lead in" style={d(0.12)}>Du zahlst für eingerichtete Abläufe und deine eigene Instanz, nicht für jeden Kopf im Team.</p>
              <div className="toggle in" style={d(0.18)} role="group" aria-label="Abrechnung">
                <button className={yearly ? '' : 'on'} aria-pressed={!yearly} onClick={() => setYearly(false)}>Monatlich</button>
                <button className={yearly ? 'on' : ''} aria-pressed={yearly} onClick={() => setYearly(true)}>Jährlich <small>−15 %</small></button>
              </div>
            </div>
            <div className="prices">
              {PLANS.map((p, i) => (
                <div key={p.name} className={`card price in ${p.hot ? 'hot' : ''}`} style={d(i * 0.06)}>
                  {p.hot && <span className="badge">Am häufigsten gewählt</span>}
                  <div><h3>{p.name}</h3><p className="for">{p.for}</p></div>
                  <div className={`amount ${p.m ? '' : 'text'}`}>
                    <b>{p.m ? `${(yearly ? p.y! : p.m).toLocaleString('de-DE')} €` : p.price}</b>
                    {(p.m || p.per) && <span>{p.m ? '/ Monat' : p.per}</span>}
                  </div>
                  <div className="setup">{p.setup || ' '}</div>
                  <ul>{p.items.map((it) => <li key={it}>{it}</li>)}</ul>
                  <button className={`btn block ${p.hot ? 'relief' : p.ghost ? 'ghost' : ''}`} {...cta('register')}>{p.cta}{p.hot && <span className="arrow"> →</span>}</button>
                </div>
              ))}
            </div>
            <div className="price-note">
              <div className="card in"><b>Kauf auf Rechnung</b>Monatlich kündbar, jährliche Zahlung spart 15 %. Alle Preise zzgl. MwSt.</div>
              <div className="card in" style={d(0.06)}><b>Modellkosten transparent</b>Ein Kontingent ist inklusive. Darüber hinaus rechnen wir zum Einkaufspreis plus 10 % ab oder du bringst deinen eigenen API-Key mit.</div>
              <div className="card in" style={d(0.12)}><b>Für Systemhäuser</b>Du betreust Mittelständler? Werde Partner und erhalte wiederkehrende Provision.</div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="sec tight" id="faq">
          <div className="wrap">
            <div className="sec-head center"><div className="label in">FAQ</div><h2 className="in" style={d(0.06)}>Häufige Fragen</h2></div>
            <div className="faq">{FAQ.map(([q, a]) => <details key={q} className="in"><summary>{q}</summary><p>{a}</p></details>)}</div>
          </div>
        </section>

        <section className="final">
          <div className="dots" />
          <div className="wrap">
            <div className="label in">Bereit?</div>
            <h2 className="in" style={{ ...d(0.06), marginTop: 18 }}>Stell dein erstes KI-Teammitglied ein</h2>
            <p className="lead in" style={d(0.12)}>14 Tage Pilot im Trockenlauf. Am Ende siehst du in Euro, was es deinem Betrieb gebracht hätte.</p>
            <div className="hero-cta in" style={d(0.18)}>
              <button className="btn relief lg" {...cta('register')}>Pilot starten <span className="arrow">→</span></button>
              {signedIn ? <a className="btn ghost lg" href={APP}>Zur App</a> : <button className="btn ghost lg" {...cta('login')}>Ich habe schon ein Konto</button>}
            </div>
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap">
          <div className="foot">
            <div><Brand /><p>KI-Mitarbeiter für den Mittelstand. Gehostet in Deutschland.</p></div>
            <div><h4>Produkt</h4><ul><li><a href="#funktionen">Funktionen</a></li><li><a href="#ablaeufe">Abläufe</a></li><li><a href="#preise">Preise</a></li><li><a href="#faq">FAQ</a></li></ul></div>
            <div><h4>Konto</h4><ul>
              {signedIn ? <li><a href={APP}>Zur App</a></li> : <><li><button {...cta('login')}>Anmelden</button></li><li><button {...cta('register')}>Pilot starten</button></li></>}
            </ul></div>
            <div><h4>Rechtliches</h4><ul><li><span>Impressum</span></li><li><span>Datenschutz</span></li><li><span>AGB</span></li></ul></div>
          </div>
          <div className="foot-bottom"><span>© {new Date().getFullYear()} Teamwerk</span><span>Preise vorläufig</span></div>
        </div>
      </footer>

      <div className={`modal ${view ? 'open' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }} aria-hidden={!view}>
        {view && <Auth view={view} setView={setView} close={close} />}
      </div>
    </div>
  );
}

/** Vorschau der App im Kopf: eine Freigabe mit Korrektur, ein arbeitender Agent, die Probezeit. Rein zur Ansicht. */
function Preview() {
  return (
    <div className="shot in" style={d(0.2)} aria-hidden="true">
      <div className="shot-in">
        <div className="shot-bar"><i /><i /><i /><span>Teamwerk · Heute</span></div>
        <div className="shot-body">
          <div className="agent-row"><span className="av">✉</span><div><b>Lisa · Vertrieb</b><small>Angebot für Anfrage #2193 vorbereitet</small></div><span className="pill wait">wartet auf dich</span></div>
          <div className="approve">
            <div className="approve-head"><b>Lisa möchte eine Mail senden</b><span className="mut">vor 2 Min.</span></div>
            <div className="mail">
              <div className="meta">An: einkauf@beispiel-gmbh.de · Betreff: Ihr Angebot Nr. A-2026-118</div>
              <del>Sehr geehrte Frau Berger,</del> <ins>Hallo Frau Berger,</ins><br />
              anbei unser Angebot über 240 Stück wie besprochen, inklusive Lieferung bis KW 51 …
            </div>
            <div className="rule">Du hast die Anrede geändert. Bei Bestandskunden künftig immer so?</div>
            <div className="approve-actions"><span className="btn relief static">Freigeben &amp; Regel merken</span><span className="btn ghost static">Nur freigeben</span><span className="btn ghost static">Ablehnen</span></div>
          </div>
          <div className="agent-row"><span className="av">€</span><div><b>Jonas · Buchhaltung</b><small>Gleicht 46 Zahlungseingänge ab</small></div><span className="pill run">arbeitet</span></div>
          <div className="agent-row col">
            <div className="score"><span>Probezeit „Terminbestätigung“</span><span className="push"><b>38</b> freigegeben</span><span><b>2</b> geändert</span><span><b>0</b> abgelehnt</span></div>
            <div className="bar"><i /></div>
          </div>
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Landing />);

import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import './landing.css';
import { authEnabled, authMessage, redirectTo, sb } from './auth';
import { t, lang, locale, LANGS, type Lang } from './i18n';

/* Öffentliche Startseite im Glut-Stil: Warum, Funktionen, Abläufe, Datenschutz, Preise, FAQ.
   Anmelden und Registrieren laufen direkt hier über Supabase; nach dem Login geht es nach /app.
   Ohne Supabase-Variablen (lokaler Betrieb) führen alle Knöpfe einfach in die App. */

const APP = '/app';
const MIN = 8;
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
const d = (s: number) => ({ '--d': `${s}s` }) as CSSProperties;
/** Text mit <b>/<em> aus dem Wörterbuch in JSX zerlegen: die Wortstellung ist je Sprache anders. */
const rich = (s: string) => s.split(/(<(?:b|em)>.*?<\/(?:b|em)>)/).map((p, i) => {
  const m = p.match(/^<(b|em)>(.*)<\/\1>$/);
  return !m ? p : m[1] === 'b' ? <b key={i}>{m[2]}</b> : <em key={i}>{m[2]}</em>;
});

/* ---------- Inhalte ---------- */

const LOGOS: [string, string][] = [
  ['gmail', 'Gmail'], ['gcal', t('Google Kalender')], ['gdrive', 'Google Drive'], ['notion', 'Notion'], ['slack', 'Slack'], ['pipedrive', 'Pipedrive'],
  ['qonto', 'Qonto'], ['xero', 'Xero'], ['stripe', 'Stripe'], ['canva', 'Canva'], ['brevo', 'Brevo'], ['buffer', 'Buffer'],
  ['linkedin', 'LinkedIn'], ['zoom', 'Zoom'], ['calendly', 'Calendly'], ['whatsapp', 'WhatsApp Business'], ['wordpress', 'WordPress'], ['mandatswerk', 'Mandatswerk'],
];

const WHY = [
  { t: t('Vertrauen, das wächst'), d: t('Neue Agenten starten in der Probezeit. Teamwerk zählt mit, was du freigibst, änderst oder ablehnst, und schlägt erst dann mehr Freiraum vor. Ein Fehler setzt die Stufe zurück.') },
  { t: t('Deine Daten bleiben bei dir'), d: t('Jede Firma bekommt eine eigene Instanz auf einem Server in der EU. Mit Datenkarte, AVV und Protokoll, damit deine Datenschutzbeauftragte nicht lange suchen muss.') },
  { t: t('Fertige Abläufe statt leerer Werkbank'), d: t('Du musst keine Agenten bauen. Wir richten einen Ablauf ein, der in deinem Betrieb sofort Stunden spart, und testen ihn erst im Trockenlauf mit deinen echten Daten.') },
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
  { i: 'pen', t: t('Korrekturen werden zu Regeln'), soon: true, d: t('Änderst du einen Entwurf, fragt Teamwerk, ob das künftig immer so sein soll. Die Regel landet sichtbar im Wissen des Agenten.') },
  { i: 'clock', t: t('Trockenlauf'), soon: true, d: t('Bevor ein Ablauf scharf geschaltet wird, spielt er die letzte Woche durch, ohne etwas zu senden. Du siehst jede Aktion, die er gemacht hätte.') },
  { i: 'screen', t: t('Eigener Rechner pro Agent'), d: t('Jeder Agent arbeitet auf einem eigenen, abgeschotteten Rechner mit Browser und Büroprogrammen. Du schaust live zu und greifst ein, wenn nötig.') },
  { i: 'mail', t: t('Eigene Mailadresse'), soon: true, d: t('Kollegen ohne Login geben Aufträge per Mail oder setzen den Agenten in CC. Die Antwort kommt per Mail, nach außen nur mit Freigabe.') },
  { i: 'mic', t: t('Sprachnachrichten'), d: t('Aufträge einfach einsprechen. Die Spracherkennung läuft auf deinem eigenen Server, die Aufnahme verlässt ihn nicht.') },
  { i: 'team', t: t('Team statt Einzelkämpfer'), d: t('Agenten übergeben Aufgaben untereinander und beraten sich in Gruppenchats. Ein Chief behält den Überblick und meldet sich bei dir.') },
  { i: 'chart', t: t('Wochenzeugnis in Euro'), soon: true, d: t('„17 Stunden erledigt, entspricht etwa 640 € Sachbearbeitung, Modellkosten 23 €.“ Damit überzeugst du auch deine Geschäftsführung.') },
];

const LEVELS: [string, string, ('w' | 'on' | '')[]][] = [
  [t('Recherchieren'), t('macht er selbst'), ['w', 'w', 'w']],
  [t('Termin bestätigen'), t('verdient sich Freiraum'), ['on', 'on', '']],
  [t('Angebot senden'), t('fragt immer'), ['on', '', '']],
  [t('Zahlung auslösen'), t('gesperrt'), ['', '', '']],
];

const STEPS = [
  [t('Ablauf wählen'), t('Wir sprechen 30 Minuten über deinen Betrieb und suchen den Ablauf, der am meisten Zeit frisst.')],
  [t('Einrichten'), t('Wir verbinden Postfach, Ablage und Buchhaltung und bringen dem Agenten eure Preise und Vorlagen bei.')],
  [t('Trockenlauf'), t('Der Agent arbeitet eine Woche mit echten Daten, sendet aber nichts. Du prüfst und korrigierst.')],
  [t('Scharf schalten'), t('Ab jetzt läuft er mit Freigabe. Mit jeder guten Entscheidung verdient er sich mehr Freiraum.')],
];

type Flow = { area: string; t: string; d: string; steps: [string, boolean][]; saves: string };
const FLOWS: Flow[] = [
  { area: t('Vertrieb'), t: t('Posteingang Vertrieb'), d: t('Aus einer Anfrage wird ein Angebot, ohne dass jemand abtippt.'), saves: t('6 Std. / Woche'),
    steps: [[t('Anfrage im Postfach erkennen'), false], [t('Angebot aus Preisliste und alten Angeboten entwerfen'), false], [t('Angebot senden'), true], [t('Nach 7 Tagen freundlich nachfassen'), false]] },
  { area: t('Buchhaltung'), t: t('Offene Posten'), d: t('Zahlungen abgleichen und freundlich, aber konsequent erinnern.'), saves: t('4 Std. / Woche'),
    steps: [[t('Zahlungseingänge mit Rechnungen abgleichen'), false], [t('Erinnerung nach Stufe senden'), true], [t('Mahnung vorbereiten'), true], [t('Wochenliste an die Buchhaltung'), false]] },
  { area: t('Personal'), t: t('Bewerbereingang'), d: t('Keine Bewerbung bleibt liegen, jede bekommt schnell eine Antwort.'), saves: t('5 Std. / Woche'),
    steps: [[t('Bewerbungen sichten und Kurzprofil anlegen'), false], [t('Eingangsbestätigung senden'), true], [t('Passende Kandidaten für dich markieren'), false], [t('Terminvorschläge schicken'), true]] },
];

const DATA = [
  [t('Eigene Instanz pro Firma'), t('Ein eigener Server in Deutschland, nicht geteilt mit anderen Kunden.')],
  [t('AVV und TOMs auf Knopfdruck'), t('Inklusive Liste aller Unterauftragnehmer, fertig für deine Datenschutzbeauftragte.')],
  [t('Lückenloses Protokoll'), t('Jede Aktion jedes Agenten, mit Freigabe, Zeitpunkt und Rückweg. Exportierbar.')],
  [t('KI-Modelle über EU-Rechenzentren'), t('Claude über eine EU-Region, Spracherkennung direkt auf deinem Server.')],
];
const MAP: [string, string, string, string, 'de' | 'us', string][] = [
  [t('Postfach'), t('Mails & Anhänge'), t('Teamwerk-Instanz'), t('Frankfurt'), 'de', t('DE')],
  [t('Teamwerk-Instanz'), t('Entwürfe, Wissen'), t('Claude'), t('EU-Region'), 'de', t('EU')],
  [t('Sprachnachricht'), t('Audio'), t('Spracherkennung'), t('auf deinem Server'), 'de', t('DE')],
  [t('Teamwerk-Instanz'), t('CRM-Abgleich'), t('Verbindungsdienst'), t('für Drittanbieter'), 'us', t('USA')],
];

type Plan = { name: string; for: string; m?: number; y?: number; price?: string; per?: string; setup: string; items: string[]; cta: string; hot?: boolean; ghost?: boolean };
const PLANS: Plan[] = [
  { name: t('Pilot'), for: t('Ein Ablauf im Trockenlauf mit deinen echten Daten.'), price: t('0 €'), per: t('für 14 Tage'), setup: t('Ohne Kreditkarte, endet automatisch'), ghost: true, cta: t('Pilot anfragen'),
    items: [t('1 fertiger Ablauf'), t('Trockenlauf, nichts wird gesendet'), t('Auswertung in Euro am Ende'), t('Persönliche Einrichtung')] },
  { name: t('Start'), for: t('Für Betriebe, die mit einer Abteilung anfangen.'), m: 390, y: 330, setup: t('+ Einrichtung einmalig 990 €'), cta: t('Start wählen'),
    items: [t('Bis 3 Agenten'), t('1 eingerichteter Ablauf'), t('Eigene Instanz in Deutschland'), t('Modellkosten bis 50 € inklusive'), t('Support per Mail')] },
  { name: t('Betrieb'), for: t('Für mehrere Abteilungen mit eigenen Agenten.'), m: 890, y: 760, setup: t('+ Einrichtung einmalig 1.900 €'), hot: true, cta: t('Betrieb wählen'),
    items: [t('Bis 10 Agenten'), t('3 eingerichtete Abläufe'), t('Eigener Rechner pro Agent'), t('Modellkosten bis 150 € inklusive'), t('Feste Ansprechpartnerin'), t('AVV, Protokoll, Datenkarte')] },
  { name: t('Enterprise'), for: t('Für eigene Server, besondere Auflagen und große Teams.'), price: t('Auf Anfrage'), setup: '', ghost: true, cta: t('Gespräch anfragen'),
    items: [t('Unbegrenzt viele Agenten'), t('Self-Hosting oder eigene Cloud'), t('Eigener API-Key möglich'), t('SSO und Rollen'), t('SLA mit Reaktionszeit')] },
];

const FAQ = [
  [t('Was passiert, wenn ein Agent einen Fehler macht?'), t('Alles, was nach außen geht oder etwas verändert, braucht anfangs deine Freigabe. Jede Aktion steht im Protokoll. Macht ein Agent einen Fehler, fällt er in der Probezeit eine Stufe zurück.')],
  [t('Brauchen wir dafür technisches Wissen?'), t('Nein. Wir richten den ersten Ablauf mit dir ein und verbinden eure Werkzeuge. Danach gibst du Aufträge im Chat oder per Sprachnachricht.')],
  [t('Wo liegen unsere Daten?'), t('Auf einer eigenen Instanz in einem deutschen Rechenzentrum. Die KI-Modelle laufen über eine EU-Region. Wo ein Dienst außerhalb der EU nötig ist, zeigt die Datenkarte das offen an.')],
  [t('Ersetzt Teamwerk Mitarbeiter?'), t('Teamwerk übernimmt Routine, die heute Stunden frisst, damit dein Team mehr Zeit für Kunden und Entscheidungen hat. Entschieden wird weiter von Menschen.')],
  [t('Können wir einen eigenen API-Key nutzen?'), t('Ja, im Enterprise-Tarif. In den anderen Tarifen ist ein Kontingent an Modellkosten bereits enthalten.')],
  [t('Wie schnell können wir kündigen?'), t('Monatlich. Bei jährlicher Zahlung zum Ende der Laufzeit. Deine Daten bekommst du vollständig als Export.')],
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
const Brand = () => <span className="brand"><Mark />{t('teamwerk')}</span>;

/** Sprachwahl auf der Startseite. Ohne Anmeldung gibt es nichts zu synchronisieren: nur tw-prefs ergänzen und neu laden
 *  (prefs.ts zöge api.ts mit auf die Startseite). */
function pickLang(l: Lang) {
  if (l === lang) return;
  try { const p = JSON.parse(localStorage.getItem('tw-prefs') || '{}'); localStorage.setItem('tw-prefs', JSON.stringify({ ...p, lang: l })); } catch { /* privat-modus */ }
  const u = new URL(location.href); u.searchParams.delete('lang');
  location.replace(u.toString());
}
const LangSwitch = () => (
  <div className="lang" role="group" aria-label={t('Sprache')}>
    {LANGS.map((l, i) => <span key={l.id}>{i > 0 && <i aria-hidden="true">·</i>}<button className={l.id === lang ? 'on' : ''} aria-pressed={l.id === lang} title={l.label} onClick={() => pickLang(l.id)}>{l.id.toUpperCase()}</button></span>)}
  </div>
);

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
    if (!emailOk(em) || !pass) return setNote({ kind: 'err', text: t('Gib deine E-Mail-Adresse und dein Passwort ein.') });
    void run(async () => {
      const { error } = await sb!.auth.signInWithPassword({ email: em, password: pass });
      if (error) { setUnconfirmed(error.code === 'email_not_confirmed'); return setNote({ kind: 'err', text: authMessage(error) }); }
      location.assign(APP);
    });
  };

  const register = (e: FormEvent) => {
    e.preventDefault();
    if (!emailOk(email)) return setNote({ kind: 'err', text: t('Bitte prüf deine E-Mail-Adresse.') });
    if (pw.length < MIN) return setNote({ kind: 'err', text: t('Das Passwort braucht mindestens {n} Zeichen.', { n: MIN }) });
    void run(async () => {
      const { data, error } = await sb!.auth.signUp({ email: email.trim(), password: pw, options: { emailRedirectTo: redirectTo('signup'), data: { name: name.trim(), company: company.trim() } } });
      if (error) return setNote({ kind: 'err', text: authMessage(error) });
      if (data.session) return location.assign(APP); // Bestätigung ist im Projekt aus: direkt angemeldet.
      setPw(''); setSent({ email: email.trim(), kind: 'signup' }); setWait(60); setView('sent');
    });
  };

  const forgot = (e: FormEvent) => {
    e.preventDefault();
    if (!emailOk(email)) return setNote({ kind: 'err', text: t('Bitte prüf deine E-Mail-Adresse.') });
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
    setWait(60); setNote({ kind: 'ok', text: t('Wir haben dir den Link noch einmal geschickt.') }); after?.();
  });

  const Msg = () => note ? <div className={`note ${note.kind}`} role={note.kind === 'err' ? 'alert' : 'status'}>{note.text}</div> : null;
  const emailField = (
    <div className="field"><label htmlFor="a-email">{view === 'register' ? t('Geschäftliche E-Mail') : t('E-Mail')}</label>
      <input id="a-email" name="email" type="email" inputMode="email" placeholder={t('name@firma.de')} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete={view === 'login' ? 'username' : 'email'} required /></div>
  );
  const pwField = (auto: 'current-password' | 'new-password') => (
    <div className="field">
      <label htmlFor="a-pw">{t('Passwort')} {view === 'login' && <button type="button" className="link" onClick={() => setView('forgot')}>{t('Vergessen?')}</button>}</label>
      <div className="pw">
        <input id="a-pw" name="password" type={show ? 'text' : 'password'} placeholder={auto === 'new-password' ? t('Mindestens {n} Zeichen', { n: MIN }) : '••••••••'} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={auto} minLength={auto === 'new-password' ? MIN : undefined} required />
        <button type="button" className="eye" onClick={() => setShow(!show)} aria-pressed={show}>{show ? t('Verbergen') : t('Zeigen')}</button>
      </div>
    </div>
  );

  return (
    <div className="auth" ref={card} role="dialog" aria-modal="true" aria-labelledby="a-title">
      <button className="close" onClick={close} aria-label={t('Schließen')}>×</button>
      <div className="auth-brand"><Brand /></div>
      {(view === 'login' || view === 'register') && (
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={view === 'login'} className={view === 'login' ? 'on' : ''} onClick={() => setView('login')}>{t('Anmelden')}</button>
          <button role="tab" aria-selected={view === 'register'} className={view === 'register' ? 'on' : ''} onClick={() => setView('register')}>{t('Registrieren')}</button>
        </div>
      )}

      {view === 'login' && (
        <form onSubmit={login} noValidate>
          <h3 id="a-title">{t('Willkommen zurück')}</h3>
          <p className="sub">{t('Melde dich bei Teamwerk an.')}</p>
          <Msg />
          {unconfirmed && (
            <button type="button" className="btn ghost block small-gap" disabled={busy || wait > 0}
              onClick={() => { const s: Sent = { email: email.trim(), kind: 'signup' }; void resend(s, () => { setSent(s); setView('sent'); }); }}>
              {wait > 0 ? t('Erneut senden in {n} s', { n: wait }) : t('Bestätigungsmail erneut senden')}
            </button>
          )}
          {emailField}
          {pwField('current-password')}
          <button className="btn relief block lg" disabled={busy}>{busy ? t('Wird angemeldet …') : t('Anmelden')}</button>
          <p className="alt">{t('Noch kein Konto?')} <button type="button" onClick={() => setView('register')}>{t('Pilot starten')}</button></p>
        </form>
      )}

      {view === 'register' && (
        <form onSubmit={register} noValidate>
          <h3 id="a-title">{t('Pilot starten')}</h3>
          <p className="sub">{t('14 Tage kostenlos, ohne Kreditkarte. Nach der Bestätigung deiner E-Mail melden wir uns und schalten deinen Pilot frei.')}</p>
          <Msg />
          <div className="row2">
            <div className="field"><label htmlFor="a-name">{t('Name')}</label><input id="a-name" placeholder={t('Vor- und Nachname')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
            <div className="field"><label htmlFor="a-co">{t('Firma')}</label><input id="a-co" placeholder={t('Firma GmbH')} value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="organization" /></div>
          </div>
          {emailField}
          {pwField('new-password')}
          <p className="legal">{t('Mit der Registrierung stimmst du den AGB zu und bestätigst, die Datenschutzerklärung gelesen zu haben.')}</p>
          <button className="btn relief block lg" disabled={busy || !email || !pw}>{busy ? t('Wird angelegt …') : <>{t('Konto anlegen')} <span className="arrow">→</span></>}</button>
          <p className="alt">{t('Schon ein Konto?')} <button type="button" onClick={() => setView('login')}>{t('Anmelden')}</button></p>
        </form>
      )}

      {view === 'forgot' && (
        <form onSubmit={forgot} noValidate>
          <h3 id="a-title">{t('Passwort vergessen')}</h3>
          <p className="sub">{t('Gib deine E-Mail ein. Wir schicken dir einen Link, mit dem du ein neues Passwort setzt.')}</p>
          <Msg />
          {emailField}
          <button className="btn relief block lg" disabled={busy || !emailOk(email)}>{busy ? t('Wird gesendet …') : t('Link schicken')}</button>
          <p className="alt"><button type="button" onClick={() => setView('login')}>{t('Zurück zur Anmeldung')}</button></p>
        </form>
      )}

      {view === 'sent' && sent && (
        <div className="done">
          <div className="ok" aria-hidden="true">✓</div>
          <h3 id="a-title">{t('Schau in dein Postfach')}</h3>
          <p className="sub">{rich(t('Wir haben einen Link an <b>{email}</b> geschickt.', { email: sent.email }))} {sent.kind === 'signup' ? t('Klick darauf, um dein Konto zu bestätigen.') : t('Darüber setzt du ein neues Passwort.')}</p>
          <Msg />
          <ul className="tips">
            <li>{t('Die Mail kann ein, zwei Minuten brauchen. Schau auch im Spam-Ordner nach.')}</li>
            <li>{t('Öffne den Link am besten in diesem Browser.')}</li>
          </ul>
          <button className="btn ghost block" disabled={busy || wait > 0} onClick={() => void resend(sent)}>
            {wait > 0 ? t('Erneut senden in {n} s', { n: wait }) : busy ? t('Wird gesendet …') : t('Mail erneut senden')}
          </button>
          <p className="alt"><button type="button" onClick={() => setView(sent.kind === 'signup' ? 'register' : 'forgot')}>{t('Andere E-Mail-Adresse verwenden')}</button></p>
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
          <a href="#" className="home" aria-label={t('Teamwerk, nach oben')}><Brand /></a>
          <nav className="nav" aria-label={t('Seiten')}>
            <a href="#warum">{t('Warum Teamwerk')}</a><a href="#funktionen">{t('Funktionen')}</a><a href="#ablaeufe">{t('Abläufe')}</a>
            <a href="#daten">{t('Datenschutz')}</a><a href="#preise">{t('Preise')}</a><a href="#faq">{t('FAQ')}</a>
          </nav>
          <div className="top-cta">
            <LangSwitch />
            {signedIn ? <a className="btn" href={APP}>{t('Zur App')} <span className="arrow">→</span></a> : <>
              <button className="link-btn" {...cta('login')}>{t('Anmelden')}</button>
              <button className="btn" {...cta('register')}>{t('Pilot starten')} <span className="arrow">→</span></button>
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
              <div className="label in">{t('KI-Mitarbeiter für den Mittelstand')}</div>
              <h1 className="in" style={d(0.08)}>{rich(t('Das KI-Team, dem du <em>Schritt für Schritt</em> mehr zutraust.'))}</h1>
              <p className="lead in" style={d(0.16)}>{t('Teamwerk erledigt die Routine in Vertrieb, Buchhaltung und Personal: Mails beantworten, Angebote vorbereiten, Zahlungen nachhalten. Nichts geht raus, bevor du es freigibst. Und deine Daten bleiben in Deutschland.')}</p>
              <div className="hero-cta in" style={d(0.24)}>
                <button className="btn relief lg" {...cta('register')}>{t('14 Tage Pilot starten')} <span className="arrow">→</span></button>
                <a className="btn ghost lg" href="#ablaeufe">{t('So sieht ein Ablauf aus')}</a>
              </div>
              <div className="hero-note in" style={d(0.32)}><span>{t('Eigene Instanz in der EU')}</span><span>{t('AVV inklusive')}</span><span>{t('Ohne Kreditkarte')}</span></div>
            </div>
            <Preview />
          </div>
        </section>

        <section className="tools" aria-label={t('Verbindungen')}>
          <p>{t('Arbeitet mit den Werkzeugen, die ihr schon nutzt')}</p>
          <div className="marquee"><div className="marquee-track">
            {[...LOGOS, ...LOGOS].map(([k, n], i) => <span key={i} aria-hidden={i >= LOGOS.length}><img src={`/logos/${k}.png`} alt="" width={20} height={20} loading="lazy" />{n}</span>)}
          </div></div>
        </section>

        {/* Warum */}
        <section className="sec" id="warum">
          <div className="wrap">
            <div className="label in" style={{ marginBottom: 24 }}>{t('Warum Teamwerk')}</div>
            <p className="quote in" style={d(0.08)}>{t('Bei anderen KI-Tools steht im Prompt, dass der Agent fragen soll.')} <span className="dim">{t('Bei Teamwerk kann er gar nicht anders.')}</span> {t('Jede heikle Aktion braucht deine Freigabe, bis sich der Agent das Vertrauen verdient hat.')}</p>
            <div className="why-grid">
              {WHY.map((w, i) => <div key={w.t} className="card why in" style={d(i * 0.08)}><span className="num">0{i + 1}</span><h3>{w.t}</h3><p>{w.d}</p></div>)}
            </div>
            <div className="compare">
              <div className="card bad in"><h3>{t('KI-Tools von der Stange')}</h3><ul>
                <li>{t('Agent darf nach einer Zustimmung alles')}</li><li>{t('Daten liegen irgendwo in der Cloud')}</li><li>{t('Du baust dir alles selbst aus Vorlagen')}</li><li>{t('Englische Oberfläche, Support per Ticket')}</li>
              </ul></div>
              <div className="card good in" style={d(0.08)}><h3>{t('Teamwerk')}</h3><ul>
                <li>{t('Freigabe pro Aktion, im Code durchgesetzt')}</li><li>{t('Eigene Instanz in der EU, AVV inklusive')}</li><li>{t('Fertig eingerichteter Ablauf ab Tag 1')}</li><li>{t('Deutsch, mit fester Ansprechpartnerin')}</li>
              </ul></div>
            </div>
          </div>
        </section>

        {/* Funktionen */}
        <section className="sec tight" id="funktionen">
          <div className="wrap">
            <div className="sec-head">
              <div className="label in">{t('Funktionen')}</div>
              <h2 className="in" style={d(0.06)}>{t('Agenten, die arbeiten wie neue Kolleginnen')}</h2>
              <p className="lead in" style={d(0.12)}>{t('Mit eigener Rolle, eigenem Rechner und eigenem Postfach. Sie lernen aus deinen Korrekturen und fragen, wenn sie unsicher sind.')}</p>
            </div>
            <div className="feat-grid">
              <div className="card feat wide in">
                <div>
                  <Ico n="shield" />
                  <h3>{t('Freiraum pro Aktion')}</h3>
                  <p>{t('Du legst fest, was ein Agent allein darf und wo er fragt. Lesen läuft frei, Mails nach außen, Löschen und Zahlungen nur mit Freigabe. Freigeben kannst du im Browser, auf dem iPhone, in der Mac-Menüleiste oder per Telegram.')}</p>
                </div>
                <div className="demo" aria-hidden="true">
                  {LEVELS.map(([a, b, s]) => <div key={a} className="lvl"><span>{a}</span><small>{b}</small><span className="seg">{s.map((c, i) => <i key={i} className={c} />)}</span></div>)}
                </div>
              </div>
              {FEATURES.map((f, i) => (
                <div key={f.t} className="card feat in" style={d((i % 3) * 0.06)}>
                  <Ico n={f.i} /><h3>{f.t} {f.soon && <span className="tag">{t('bald')}</span>}</h3><p>{f.d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* So startest du */}
        <section className="sec tight">
          <div className="wrap">
            <div className="sec-head center">
              <div className="label in">{t('So startest du')}</div>
              <h2 className="in" style={d(0.06)}>{t('Vom ersten Gespräch zum scharfen Ablauf in zwei Wochen')}</h2>
            </div>
            <div className="steps">
              {STEPS.map(([h, p], i) => <div key={h} className="card step in" style={d(i * 0.08)}><span className="n">{i + 1}</span><h3>{h}</h3><p>{p}</p></div>)}
            </div>
          </div>
        </section>

        {/* Abläufe */}
        <section className="sec tight" id="ablaeufe">
          <div className="wrap">
            <div className="sec-head">
              <div className="label in">{t('Fertige Abläufe')}</div>
              <h2 className="in" style={d(0.06)}>{t('Drei Abläufe, die es in fast jedem Betrieb gibt')}</h2>
              <p className="lead in" style={d(0.12)}>{t('Fertig eingerichtet, auf Deutsch, mit Freigabe an den richtigen Stellen. Weitere bauen wir mit dir.')}</p>
            </div>
            <div className="flows">
              {FLOWS.map((f, i) => (
                <div key={f.t} className="card flow in" style={d(i * 0.08)}>
                  <div className="flow-top"><span className="pill run">{f.area}</span><h3>{f.t}</h3><p>{f.d}</p></div>
                  <ol>{f.steps.map(([s, gate]) => <li key={s} className={gate ? 'gate' : ''}><span>{s}</span>{gate && <em>{t('Freigabe')}</em>}</li>)}</ol>
                  <div className="flow-foot"><span>{t('Spart etwa')}</span><b>{f.saves}</b></div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Datenschutz */}
        <section className="sec tight" id="daten">
          <div className="wrap data-grid">
            <div>
              <div className="label in">{t('Datenschutz')}</div>
              <h2 className="in" style={{ ...d(0.06), marginTop: 18 }}>{t('Du weißt jederzeit, wohin deine Daten fließen')}</h2>
              <ul className="checks">{DATA.map(([h, s], i) => <li key={h} className="in" style={d(i * 0.06)}><span>{h}<small>{s}</small></span></li>)}</ul>
            </div>
            <div className="card map in" style={d(0.1)} aria-label={t('Beispiel einer Datenkarte')}>
              <div className="map-head"><span>{t('Datenkarte · Lisa (Vertrieb)')}</span><span>{t('Beispiel')}</span></div>
              {MAP.map(([a, as, b, bs, cls, loc], i) => (
                <div key={i} className="flowrow"><span>{a}<small>{as}</small></span><span className="line" /><span>{b}<small>{bs}</small></span><span className={`loc ${cls}`}>{loc}</span></div>
              ))}
              <div className="map-foot" aria-hidden="true"><span className="btn ghost static">{t('AVV-Paket erzeugen')}</span><span className="btn ghost static">{t('Nur EU erzwingen')}</span></div>
            </div>
          </div>
        </section>

        {/* Preise */}
        <section className="sec tight" id="preise">
          <div className="wrap">
            <div className="sec-head center">
              <div className="label in">{t('Preise')}</div>
              <h2 className="in" style={d(0.06)}>{t('Ein Preis pro Firma. Unbegrenzt viele Nutzer.')}</h2>
              <p className="lead in" style={d(0.12)}>{t('Du zahlst für eingerichtete Abläufe und deine eigene Instanz, nicht für jeden Kopf im Team.')}</p>
              <div className="toggle in" style={d(0.18)} role="group" aria-label={t('Abrechnung')}>
                <button className={yearly ? '' : 'on'} aria-pressed={!yearly} onClick={() => setYearly(false)}>{t('Monatlich')}</button>
                <button className={yearly ? 'on' : ''} aria-pressed={yearly} onClick={() => setYearly(true)}>{t('Jährlich')} <small>−15 %</small></button>
              </div>
            </div>
            <div className="prices">
              {PLANS.map((p, i) => (
                <div key={p.name} className={`card price in ${p.hot ? 'hot' : ''}`} style={d(i * 0.06)}>
                  {p.hot && <span className="badge">{t('Am häufigsten gewählt')}</span>}
                  <div><h3>{p.name}</h3><p className="for">{p.for}</p></div>
                  <div className={`amount ${p.m ? '' : 'text'}`}>
                    <b>{p.m ? t('{n} €', { n: (yearly ? p.y! : p.m).toLocaleString(locale) }) : p.price}</b>
                    {(p.m || p.per) && <span>{p.m ? t('/ Monat') : p.per}</span>}
                  </div>
                  <div className="setup">{p.setup || ' '}</div>
                  <ul>{p.items.map((it) => <li key={it}>{it}</li>)}</ul>
                  <button className={`btn block ${p.hot ? 'relief' : p.ghost ? 'ghost' : ''}`} {...cta('register')}>{p.cta}{p.hot && <span className="arrow"> →</span>}</button>
                </div>
              ))}
            </div>
            <div className="price-note">
              <div className="card in"><b>{t('Kauf auf Rechnung')}</b>{t('Monatlich kündbar, jährliche Zahlung spart 15 %. Alle Preise zzgl. MwSt.')}</div>
              <div className="card in" style={d(0.06)}><b>{t('Modellkosten transparent')}</b>{t('Ein Kontingent ist inklusive. Darüber hinaus rechnen wir zum Einkaufspreis plus 10 % ab oder du bringst deinen eigenen API-Key mit.')}</div>
              <div className="card in" style={d(0.12)}><b>{t('Für Systemhäuser')}</b>{t('Du betreust Mittelständler? Werde Partner und erhalte wiederkehrende Provision.')}</div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="sec tight" id="faq">
          <div className="wrap">
            <div className="sec-head center"><div className="label in">{t('FAQ')}</div><h2 className="in" style={d(0.06)}>{t('Häufige Fragen')}</h2></div>
            <div className="faq">{FAQ.map(([q, a]) => <details key={q} className="in"><summary>{q}</summary><p>{a}</p></details>)}</div>
          </div>
        </section>

        <section className="final">
          <div className="dots" />
          <div className="wrap">
            <div className="label in">{t('Bereit?')}</div>
            <h2 className="in" style={{ ...d(0.06), marginTop: 18 }}>{t('Stell dein erstes KI-Teammitglied ein')}</h2>
            <p className="lead in" style={d(0.12)}>{t('14 Tage Pilot im Trockenlauf. Am Ende siehst du in Euro, was es deinem Betrieb gebracht hätte.')}</p>
            <div className="hero-cta in" style={d(0.18)}>
              <button className="btn relief lg" {...cta('register')}>{t('Pilot starten')} <span className="arrow">→</span></button>
              {signedIn ? <a className="btn ghost lg" href={APP}>{t('Zur App')}</a> : <button className="btn ghost lg" {...cta('login')}>{t('Ich habe schon ein Konto')}</button>}
            </div>
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap">
          <div className="foot">
            <div><Brand /><p>{t('KI-Mitarbeiter für den Mittelstand. Gehostet in Deutschland.')}</p></div>
            <div><h4>{t('Produkt')}</h4><ul><li><a href="#funktionen">{t('Funktionen')}</a></li><li><a href="#ablaeufe">{t('Abläufe')}</a></li><li><a href="#preise">{t('Preise')}</a></li><li><a href="#faq">{t('FAQ')}</a></li></ul></div>
            <div><h4>{t('Konto')}</h4><ul>
              {signedIn ? <li><a href={APP}>{t('Zur App')}</a></li> : <><li><button {...cta('login')}>{t('Anmelden')}</button></li><li><button {...cta('register')}>{t('Pilot starten')}</button></li></>}
            </ul></div>
            <div><h4>{t('Rechtliches')}</h4><ul><li><span>{t('Impressum')}</span></li><li><span>{t('Datenschutz')}</span></li><li><span>{t('AGB')}</span></li></ul></div>
          </div>
          <div className="foot-bottom"><span>© {new Date().getFullYear()} {t('Teamwerk')}</span><span>{t('Preise vorläufig')}</span></div>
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
        <div className="shot-bar"><i /><i /><i /><span>{t('Teamwerk · Heute')}</span></div>
        <div className="shot-body">
          <div className="agent-row"><span className="av">✉</span><div><b>{t('Lisa · Vertrieb')}</b><small>{t('Angebot für Anfrage #2193 vorbereitet')}</small></div><span className="pill wait">{t('wartet auf dich')}</span></div>
          <div className="approve">
            <div className="approve-head"><b>{t('Lisa möchte eine Mail senden')}</b><span className="mut">{t('vor 2 Min.')}</span></div>
            <div className="mail">
              <div className="meta">{t('An: einkauf@beispiel-gmbh.de · Betreff: Ihr Angebot Nr. A-2026-118')}</div>
              <del>{t('Sehr geehrte Frau Berger,')}</del> <ins>{t('Hallo Frau Berger,')}</ins><br />
              {t('anbei unser Angebot über 240 Stück wie besprochen, inklusive Lieferung bis KW 51 …')}
            </div>
            <div className="rule">{t('Du hast die Anrede geändert. Bei Bestandskunden künftig immer so?')}</div>
            <div className="approve-actions"><span className="btn relief static">{t('Freigeben & Regel merken')}</span><span className="btn ghost static">{t('Nur freigeben')}</span><span className="btn ghost static">{t('Ablehnen')}</span></div>
          </div>
          <div className="agent-row"><span className="av">€</span><div><b>{t('Jonas · Buchhaltung')}</b><small>{t('Gleicht 46 Zahlungseingänge ab')}</small></div><span className="pill run">{t('arbeitet')}</span></div>
          <div className="agent-row col">
            <div className="score"><span>{t('Probezeit „Terminbestätigung“')}</span><span className="push"><b>38</b> {t('freigegeben')}</span><span><b>2</b> {t('geändert')}</span><span><b>0</b> {t('abgelehnt')}</span></div>
            <div className="bar"><i /></div>
          </div>
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Landing />);

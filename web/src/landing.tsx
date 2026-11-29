import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/eb-garamond';
import './landing.css';
import { authEnabled, authMessage, redirectTo, sb } from './auth';
import { t, lang, locale, LANGS, type Lang } from './i18n';

/* Öffentliche Startseite (seit 29.11. heller Stil mit Haarlinien und Kreuzen, EB Garamond + Geist, beide lokal):
   Freigabe-Karte mit Plüsch-Agent, Warum, Freiraum, Abläufe, Start, Datenschutz, Preise, FAQ.
   Anmelden und Registrieren laufen direkt hier über Supabase; nach dem Login geht es nach /app.
   Ohne Supabase-Variablen (lokaler Betrieb) führen alle Knöpfe einfach in die App. */

const APP = '/app';
const MIN = 8;
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
/** Text mit <b>/<em> aus dem Wörterbuch in JSX zerlegen: die Wortstellung ist je Sprache anders. */
const rich = (s: string) => s.split(/(<(?:b|em)>.*?<\/(?:b|em)>)/).map((p, i) => {
  const m = p.match(/^<(b|em)>(.*)<\/\1>$/);
  return !m ? p : m[1] === 'b' ? <b key={i}>{m[2]}</b> : <em key={i}>{m[2]}</em>;
});


/* ---------- Inhalte ---------- */

const WHY = [
  { t: t('Vertrauen, das wächst'), d: t('Neue Agenten starten in der Probezeit. Teamwerk zählt mit, was du freigibst, änderst oder ablehnst, und schlägt erst dann mehr Freiraum vor. Ein Fehler setzt die Stufe zurück.') },
  { t: t('Deine Daten bleiben bei dir'), d: t('Jede Firma bekommt eine eigene Instanz auf einem Server in der EU. Mit Datenkarte, AVV und Protokoll, damit deine Datenschutzbeauftragte nicht lange suchen muss.') },
  { t: t('Fertige Abläufe statt leerer Werkbank'), d: t('Du musst keine Agenten bauen. Wir richten einen Ablauf ein, der in deinem Betrieb sofort Stunden spart, und testen ihn erst im Trockenlauf mit deinen echten Daten.') },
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
  { name: 'Start', /* nicht übersetzen: "Start" heißt in der App "start" (Verb) */ for: t('Für Betriebe, die mit einer Abteilung anfangen.'), m: 390, y: 330, setup: t('+ Einrichtung einmalig 990 €'), cta: t('Start wählen'),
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


/* ---------- Marke, Sprache ---------- */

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

/* ---------- Plüsch-Agent, der hinter einer Karte hervorschaut ----------
   Fell = gerendertes Bild aus /fell (wie Bot in ui.tsx), Augen als SVG in derselben 40er-Box.
   Lebendig (29.11.): atmet, blinzelt unregelmäßig, schaut umher, wenn der Zeiger ruht, und schaut bei der Arbeit
   auf die Karte (data-look). Stimmung und Abtauchen als data-Attribute, weil usePeeks Klassen (seen, blink, hop) selbst setzt
   und React sie sonst beim nächsten Rendern überschreiben würde. Stimmungen: happy (Augen zu Bögen), sad (Lider halb zu), busy (atmet schneller, tippt). */

const EY = 22.5, EL = 15.4, ER = 24.6;
type Mood = 'idle' | 'happy' | 'sad' | 'busy';
function Peek({ color, side, mood = 'idle', look, ducked }: { color: string; side?: boolean; mood?: Mood; look?: string; ducked?: boolean }) {
  return (
    <div className={side ? 'peek peek-side' : 'peek peek-top'} data-mood={mood} data-ducked={ducked ? '' : undefined} data-look={look} aria-hidden="true">
      <div className="peek-fig">
        <div className="peek-body">
          <img className="peek-fur" src={`/fell/${color}-fluffy.webp`} alt="" width={256} height={256} draggable={false} loading={side ? 'lazy' : undefined} />
          <svg className="peek-face" viewBox="0 0 40 40">
            <g className="gaze">
              <g className="eyes-open"><ellipse cx={EL} cy={EY} rx="2.5" ry="3.7" /><ellipse cx={ER} cy={EY} rx="2.5" ry="3.7" /></g>
              <path className="eyes-happy" d={`M${EL - 2.7} ${EY + 1} q2.7 -3.4 5.4 0 M${ER - 2.7} ${EY + 1} q2.7 -3.4 5.4 0`} />
              <path className="eyes-sad" d={`M${EL - 2.7} ${EY - 0.4} q2.7 2.8 5.4 0 M${ER - 2.7} ${EY - 0.4} q2.7 2.8 5.4 0`} />
              {!side && <g className="cheeks"><ellipse cx="10.6" cy="27.2" rx="2.7" ry="1.7" /><ellipse cx="29.4" cy="27.2" rx="2.7" ry="1.7" /></g>}
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'calm';
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Auftauchen beim Hineinscrollen, Blick (Zeiger > Ziel aus data-look > Umherschauen), unregelmäßiges Blinzeln.
 *  Bei reduzierter Bewegung tauchen die Agenten nur auf und bleiben sonst still. */
function usePeeks() {
  useEffect(() => {
    const peeks = [...document.querySelectorAll<HTMLElement>('.peek')];
    const show = (el: Element) => el.classList.add('seen');
    if (still() || !('IntersectionObserver' in window)) { peeks.forEach(show); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { show(e.target); io.unobserve(e.target); } }), { threshold: 0.15 });
    peeks.forEach((p) => io.observe(p));

    const aim = (p: HTMLElement, x: number, y: number) => {
      const g = p.querySelector<SVGGElement>('.gaze');
      g?.style.setProperty('--ex', x.toFixed(2)); g?.style.setProperty('--ey', y.toFixed(2));
    };
    let mx = 0, my = 0, moved = -1e9, queued = false;
    const follow = () => {
      queued = false;
      for (const p of peeks) {
        const r = p.getBoundingClientRect();
        const dx = mx - (r.left + r.width / 2), dy = my - (r.top + r.height / 2);
        const len = Math.hypot(dx, dy) || 1, k = Math.min(1, len / 260) * 1.4;
        aim(p, (dx / len) * k, (dy / len) * k * 0.8);
      }
    };
    const move = (e: PointerEvent) => { mx = e.clientX; my = e.clientY; moved = performance.now(); if (!queued) { queued = true; requestAnimationFrame(follow); } };
    addEventListener('pointermove', move, { passive: true });
    // Ruht der Zeiger: auf das Ziel schauen (data-look), sonst ab und zu woanders hin
    const idle = setInterval(() => {
      if (performance.now() - moved < 2500 || document.hidden) return;
      for (const p of peeks) {
        const l = p.dataset.look;
        if (l) { const [x, y] = l.split(',').map(Number); aim(p, x, y); }
        else if (Math.random() < 0.3) aim(p, rnd(-1.3, 1.3), rnd(-0.7, 0.9));
      }
    }, 650);
    const blinks = peeks.map((p) => {
      let to = 0;
      const blink = () => { p.classList.add('blink'); setTimeout(() => p.classList.remove('blink'), 130); };
      const next = () => { to = window.setTimeout(() => { blink(); if (Math.random() < 0.22) setTimeout(blink, 280); next(); }, rnd(2200, 6200)); };
      next();
      return () => clearTimeout(to);
    });
    return () => { io.disconnect(); removeEventListener('pointermove', move); clearInterval(idle); blinks.forEach((f) => f()); };
  }, []);
}

/* ---------- Live-Demo im Hero: drei Agenten arbeiten nacheinander und fragen dich ---------- */

type Scene = { color: string; dot: string; agent: string; busy: [string, string]; title: string; from: string; incoming: string;
  to: string; subject: string; body: string[]; steps: [string, string, string, string]; next: string };
const SCENES: Scene[] = [
  { color: 'teal', dot: '#2bb5a4', agent: t('Agent Vertrieb · Ablauf „Posteingang Vertrieb“'),
    busy: [t('Neue Anfrage im Postfach …'), t('Ich entwerfe das Angebot …')], title: t('Darf ich das Angebot an die Werkstatt Brandt senden?'),
    from: 'einkauf@werkstatt-brandt.example', incoming: t('„Hallo, wir bräuchten bis Mitte Januar 40 Wartungssätze. Was kostet das bei Ihnen?“'),
    to: 'einkauf@werkstatt-brandt.example', subject: t('Ihr Angebot für 40 Wartungssätze'),
    body: [t('Guten Tag Frau Brandt, vielen Dank für Ihre Anfrage vom Dienstag.'), t('Anbei unser Angebot über 40 Wartungssätze zum Staffelpreis,'), t('lieferbar ab KW 3. Viele Grüße …')],
    steps: [t('Anfrage im Postfach erkannt'), t('Angebot aus Preisliste und alten Angeboten entworfen'), t('Angebot senden'), t('Nach 7 Tagen freundlich nachfassen')], next: t('geplant') },
  { color: 'amber', dot: '#d9932b', agent: t('Agent Buchhaltung · Ablauf „Offene Posten“'),
    busy: [t('Ich gleiche die Zahlungseingänge ab …'), t('Ich schreibe die Erinnerung …')], title: t('Darf ich Hofmann & Söhne an die offene Rechnung erinnern?'),
    from: t('Kontoauszug vom Montag'), incoming: t('12 Zahlungseingänge, 11 zugeordnet. Rechnung 2026-0412 über 1.240 € ist seit 14 Tagen offen.'),
    to: 'buchhaltung@hofmann-soehne.example', subject: t('Erinnerung: Rechnung 2026-0412'),
    body: [t('Guten Tag, unsere Rechnung vom 2. November über 1.240 € ist noch offen.'), t('Falls sich das mit Ihrer Zahlung überschnitten hat,'), t('betrachten Sie diese Nachricht bitte als gegenstandslos …')],
    steps: [t('Zahlungseingänge mit Rechnungen abgeglichen'), t('Offene Rechnung gefunden, Erinnerung entworfen'), t('Erinnerung senden'), t('Wochenliste an die Buchhaltung')], next: t('Freitag') },
  { color: 'rose', dot: '#e0607e', agent: t('Agent Personal · Ablauf „Bewerbereingang“'),
    busy: [t('Neue Bewerbung eingegangen …'), t('Ich lege das Kurzprofil an …')], title: t('Darf ich Lena Vogt den Eingang ihrer Bewerbung bestätigen?'),
    from: 'l.vogt@example.com', incoming: t('„Sehr geehrte Damen und Herren, anbei meine Bewerbung als Industriekauffrau …“'),
    to: 'l.vogt@example.com', subject: t('Ihre Bewerbung als Industriekauffrau'),
    body: [t('Hallo Frau Vogt, vielen Dank für Ihre Bewerbung.'), t('Ihre Unterlagen sind vollständig bei uns angekommen.'), t('Wir melden uns bis Freitag bei Ihnen …')],
    steps: [t('Bewerbung gesichtet, Kurzprofil angelegt'), t('Eingangsbestätigung entworfen'), t('Eingangsbestätigung senden'), t('Passende Kandidaten für dich markieren')], next: t('geplant') },
];

type Phase = 'read' | 'draft' | 'wait' | 'done';
type Result = 'ok' | 'edit' | 'no' | null;
const PAUSE = 'M8 5v14M16 5v14', PLAY = 'M8 5v14l11-7z';

function AskDemo() {
  const calm = useRef(still()).current;
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<Phase>(calm ? 'wait' : 'read');
  const [lines, setLines] = useState(calm ? 3 : 0);
  const [result, setResult] = useState<Result>(null);
  const [paused, setPaused] = useState(false);
  const [hold, setHold] = useState(false);       // Zeiger/Fokus auf der Karte: nicht von selbst freigeben
  const [hover, setHover] = useState(false);     // Zeiger auf „Freigeben“: Agent freut sich schon
  const [ducked, setDucked] = useState(false);
  const [hop, setHop] = useState(0);
  const [pressed, setPressed] = useState(false); // Demo „klickt“ selbst
  const fig = useRef<HTMLDivElement>(null);
  const s = SCENES[i];

  useEffect(() => { SCENES.forEach((x) => { new Image().src = `/fell/${x.color}-fluffy.webp`; }); }, []);

  const decide = (r: Exclude<Result, null>) => { setResult(r); setPhase('done'); setPressed(false); if (r === 'ok') setHop((h) => h + 1); };

  useEffect(() => {
    if (calm || paused) return;
    const tm: number[] = [];
    const at = (ms: number, f: () => void) => { tm.push(window.setTimeout(f, ms)); };
    if (phase === 'read') at(1500, () => setPhase('draft'));
    if (phase === 'draft') { setLines(0); s.body.forEach((_, k) => at(500 + k * 600, () => setLines(k + 1))); at(500 + s.body.length * 600 + 400, () => setPhase('wait')); }
    if (phase === 'wait' && !hold) { at(4600, () => setPressed(true)); at(4900, () => decide('ok')); }
    if (phase === 'done') at(2800, () => { setDucked(true); at(420, () => { setI((n) => (n + 1) % SCENES.length); setResult(null); setLines(0); setPhase('read'); setDucked(false); }); });
    return () => tm.forEach(clearTimeout);
  }, [phase, paused, hold, i]);

  useEffect(() => {
    const p = fig.current?.querySelector('.peek');
    if (!hop || !p || calm) return;
    p.classList.remove('hop'); void (p as HTMLElement).offsetWidth; p.classList.add('hop');
  }, [hop]);

  const working = phase === 'read' || phase === 'draft';
  const mood: Mood = result === 'ok' || (hover && phase === 'wait') ? 'happy' : result === 'no' ? 'sad' : working ? 'busy' : 'idle';
  const look = phase === 'wait' ? '-1.1,1.2' : working ? '0.3,1.3' : undefined;
  const done = phase === 'read' ? 0 : phase === 'draft' ? 1 : phase === 'wait' ? 2 : result === 'ok' ? 3 : 2;
  const stepCls = (k: number) => k < done ? 'done' : k !== done ? '' : phase === 'wait' || (phase === 'done' && result !== 'ok') ? 'now' : phase === 'done' ? 'next' : 'run';
  const stepTag = (k: number) => k !== done ? null
    : phase === 'wait' ? t('wartet auf dich') : phase === 'done' ? (result === 'ok' ? s.next : result === 'edit' ? t('zurück an dich') : t('abgelehnt')) : null;
  const heading = working ? s.busy[phase === 'read' ? 0 : 1] : s.title;
  const state = result === 'ok' ? t('Freigegeben, steht im Protokoll') : result === 'edit' ? t('Du überarbeitest den Entwurf, er lernt daraus') : result === 'no' ? t('Abgelehnt, Freiraum fällt eine Stufe zurück') : '';
  const happyOn = { onPointerEnter: () => setHover(true), onPointerLeave: () => setHover(false), onFocus: () => setHover(true), onBlur: () => setHover(false) };

  return (
    <div className={`stage ${phase === 'draft' ? 'typing' : ''} ${ducked ? 'ducked' : ''}`} ref={fig} style={{ ['--fur' as string]: `url(/fell/${s.color}-fluffy.webp)` }}>
      <Peek color={s.color} mood={mood} look={look} ducked={ducked} />
      <span className="paw paw-l" aria-hidden="true" />
      <span className="paw paw-r" aria-hidden="true" />
      <article className={`ask ph-${phase} ${result ? `r-${result}` : ''}`} aria-labelledby="ask-t"
        onPointerEnter={() => setHold(true)} onPointerLeave={() => setHold(false)} onFocusCapture={() => setHold(true)} onBlurCapture={() => setHold(false)}>
        <header className="ask-head">
          <span className="ask-from"><span className="dot" style={{ ['--dot' as string]: s.dot }} aria-hidden="true" />{s.agent}</span>
          <span className="ask-meta">
            <span className="sample">{calm ? t('Beispiel') : t('Beispiel · live')}</span>
            {!calm && <button type="button" className="demo-toggle" onClick={() => setPaused((p) => !p)} aria-pressed={paused} aria-label={paused ? t('Demo fortsetzen') : t('Demo anhalten')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paused ? PLAY : PAUSE} /></svg></button>}
          </span>
        </header>
        <h2 id="ask-t" className="ask-t" key={heading}>{heading}</h2>
        <div className="ask-body">
          <div className={`mail ${phase === 'read' ? 'in' : 'out'}`} key={`${i}-${phase === 'read'}`}>
            <p className="mail-kind">{phase === 'read' ? t('Eingang') : t('Entwurf')}</p>
            {phase === 'read' ? <>
              <p className="mail-meta"><span>{t('Von')}</span> {s.from}</p>
              <p className="mail-text">{s.incoming}</p>
            </> : <>
              <p className="mail-meta"><span>{t('An')}</span> {s.to}</p>
              <p className="mail-meta"><span>{t('Betreff')}</span> {s.subject}</p>
              <p className="mail-text">{s.body.map((l, k) => <span key={k} className={k < lines ? 'ln on' : 'ln'}>{l} </span>)}</p>
            </>}
          </div>
          <ol className="trail" aria-label={t('Was der Agent bisher getan hat')}>
            {s.steps.map((st, k) => <li key={k} className={stepCls(k)}>{st}{stepTag(k) && <span className="tag">{stepTag(k)}</span>}</li>)}
          </ol>
        </div>
        <footer className="ask-foot">
          <button type="button" className={`btn dark ok-btn ${pressed ? 'pressed' : ''}`} disabled={phase !== 'wait'} {...happyOn} onClick={() => decide('ok')}>{t('Freigeben')}</button>
          <button type="button" className="btn light" disabled={phase !== 'wait'} onClick={() => decide('edit')}>{t('Ändern')}</button>
          <button type="button" className="btn ghost" disabled={phase !== 'wait'} onClick={() => decide('no')}>{t('Ablehnen')}</button>
          <p className="ask-state" role="status" aria-live="polite">{state}</p>
        </footer>
        <p className="cap">{calm ? t('Beispiel aus der App, Daten sind ausgedacht.') : t('Beispiel aus der App, Daten sind ausgedacht. Ohne Klick gibt die Demo nach ein paar Sekunden selbst frei.')}</p>
      </article>
    </div>
  );
}

/* ---------- Abläufe laufen live durch, sobald man hinscrollt ---------- */

/** Zähler, der einmal hochläuft, wenn das Element sichtbar wird. Bei reduzierter Bewegung sofort am Ende. -1 = noch nicht gestartet. */
function useRun(ref: React.RefObject<HTMLElement | null>, end: number, ms: number) {
  const [n, setN] = useState(-1);
  const [run, setRun] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (still() || !('IntersectionObserver' in window)) { setN(end); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setRun((r) => r + 1); io.disconnect(); } }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!run) return;
    setN(0);
    const iv = setInterval(() => setN((x) => { if (x >= end) { clearInterval(iv); return x; } return x + 1; }), ms);
    return () => clearInterval(iv);
  }, [run]);
  return [n, () => setRun((r) => r + 1)] as const;
}

/* Zeitplan in Takten à 150 ms: Zeile r beginnt bei r*5, jeder Schritt läuft 4 Takte, Freigabe-Schritte warten 5 Takte länger. */
const RUN = 4, WAIT = 5;
const flowPlan = FLOWS.map((f, r) => { let at = r * 5; return f.steps.map(([, ask]) => { const s = at; at += RUN + (ask ? WAIT : 0) + 1; return s; }); });
const FLOW_END = Math.max(...flowPlan.map((p, r) => p[p.length - 1] + RUN + (FLOWS[r].steps[p.length - 1][1] ? WAIT : 0) + 1));

function FlowsLive() {
  const box = useRef<HTMLUListElement>(null);
  const [tick, replay] = useRun(box, FLOW_END, 150);
  const st = (r: number, k: number): string => {
    if (tick < 0) return '';
    const s = flowPlan[r][k], ask = FLOWS[r].steps[k][1];
    if (tick < s) return 'todo';
    if (tick < s + RUN) return 'run';
    if (ask && tick < s + RUN + WAIT) return 'wait';
    return 'ok';
  };
  return (
    <>
      <ul className={`flow-list ${tick >= 0 ? 'live' : ''}`} ref={box}>
        {FLOWS.map((f, r) => {
          const all = f.steps.every((_, k) => st(r, k) === 'ok');
          return (
            <li className="flow" key={f.t}>
              <p className="flow-area">{f.area}</p>
              <div className="flow-main"><h3>{f.t}</h3><p>{f.d}</p></div>
              <ol className="flow-steps">{f.steps.map(([s, ask], k) => {
                const c = st(r, k);
                return <li key={s} className={c}>{s}{ask && <span className={`tag ${c}`}>{c === 'wait' ? t('wartet auf dich') : c === 'ok' ? t('freigegeben') : t('Freigabe')}</span>}</li>;
              })}</ol>
              <p className="flow-saves">{f.saves}{tick >= 0 && <span className={`flow-done ${all ? 'on' : ''}`}>{all ? t('erledigt') : t('läuft …')}</span>}</p>
            </li>
          );
        })}
      </ul>
      <p className="note flows-note">{t('Die Stunden sind unsere Schätzung für einen typischen Betrieb. Im Pilot rechnen wir sie mit deinen Zahlen nach.')}
        {tick >= FLOW_END && !still() && <> <button type="button" className="replay" onClick={replay}>{t('Nochmal abspielen')}</button></>}</p>
    </>
  );
}

/* ---------- Freiraum: Probezeit zählt hoch, bei 20 schlägt Teamwerk die nächste Stufe vor ---------- */

const GOAL = 20;
function TrustLive() {
  const box = useRef<HTMLDivElement>(null);
  const [n] = useRun(box, GOAL, 140);
  const c = Math.max(0, n);
  const up = c >= GOAL;
  return (
    <div className="trust-side" ref={box}>
      <table className="levels">
        <caption className="vh">{t('Freiraum pro Aktion in drei Stufen')}</caption>
        <thead><tr><th scope="col">{t('Aktion')}</th><th scope="col">{t('Stand')}</th><th scope="col"><span className="vh">{t('Stufen 1 bis 3')}</span></th></tr></thead>
        <tbody>
          {LEVELS.map(([a, s, lv], r) => {
            const cells = r === 1 && up ? (['on', 'on', 'on'] as const) : lv;
            return (
              <tr key={a} className={r === 1 ? 'probe-row' : ''}><th scope="row">{a}</th><td>{r === 1 && up ? t('Vorschlag: Stufe 3') : s}</td>
                <td><span className="lv" aria-label={t('{n} von 3 Stufen', { n: cells.filter(Boolean).length })}>{cells.map((x, i) => <i key={i} className={`${x} ${r === 1 && i === 2 && up ? 'new' : ''}`} />)}</span></td></tr>
            );
          })}
        </tbody>
      </table>
      <div className={`probe ${up ? 'up' : ''}`}>
        <div className="probe-top">
          <span>{t('Probezeit „Termin bestätigen“')}</span>
          <span className="sample">{t('Beispiel')}</span>
        </div>
        <div className="probe-bar" role="progressbar" aria-valuemin={0} aria-valuemax={GOAL} aria-valuenow={c} aria-label={t('Freigaben ohne Änderung')}><i style={{ width: `${(c / GOAL) * 100}%` }} /></div>
        <p className="probe-text">{up ? t('{n} Freigaben ohne Änderung. Teamwerk schlägt dir vor, dass er Termine künftig selbst bestätigt.', { n: GOAL }) : t('{n} von {g} Freigaben ohne Änderung', { n: c, g: GOAL })}</p>
      </div>
    </div>
  );
}

/* ---------- Funktionen: Karten mit kleiner Szene aus der App, die in Schleife läuft ----------
   Hintergrund = stark verschwommenes Plüsch-Fell in einer Agentenfarbe. Die Szenen sind reines CSS (Keyframes mit
   gemeinsamem 9-s-Takt) und laufen nur, solange die Karte zu sehen ist (.play). Bei reduzierter Bewegung zeigen sie
   ihr Endbild. Daten sind ausgedacht. */

/** Heller Grundton je Fellfarbe: die Fläche bleibt ruhig, das Fell gibt nur Struktur. */
const TINT: Record<string, string> = { sky: '#d6e7f7', mint: '#d3efe2', clay: '#f4ddd2', amber: '#f7e5c6', rose: '#f6d8e0', teal: '#cfece8', lime: '#e3efca' };
/** Versatz pro Balken der Wellenform, damit sie nicht gleichförmig pumpt. */
const WAVE = [-0.1, -0.5, -0.2, -0.8, -0.35, -0.65, -0.05, -0.45, -0.9, -0.25, -0.7, -0.15, -0.55, -0.85, -0.3, -0.6, -0.1, -0.75, -0.4, -0.95];
const furBg = (c: string) => ({ ['--art' as string]: `url(/fell/${c}-fluffy.webp)`, ['--tint' as string]: TINT[c] ?? '#ece9e4' });
const MiniFur = ({ c }: { c: string }) => <span className="mini-fur" style={{ backgroundImage: `url(/fell/${c}-fluffy.webp)` }} aria-hidden="true" />;

function Feat({ wide, color, title, soon, text, children }: { wide?: boolean; color: string; title: string; soon?: boolean; text: string; children: ReactNode }) {
  return (
    <article className={`feat ${wide ? 'wide' : ''}`}>
      <div className="feat-art" style={furBg(color)} aria-hidden="true"><div className="scene">{children}</div></div>
      <h3>{title}{soon && <span className="soon">{t('bald')}</span>}</h3>
      <p>{text}</p>
    </article>
  );
}

function Features() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const cards = [...(box.current?.querySelectorAll<HTMLElement>('.feat') ?? [])];
    if (still()) return; // CSS zeigt dann das Endbild
    if (!('IntersectionObserver' in window)) { cards.forEach((c) => c.classList.add('play')); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('play', e.isIntersecting)), { threshold: 0.3 });
    cards.forEach((c) => io.observe(c));
    return () => io.disconnect();
  }, []);
  const words = t('Schick Brandt bitte das Angebot von letzter Woche nochmal, mit fünf Prozent Rabatt.').split(' ');
  return (
    <div className="feats" ref={box}>
      <Feat wide color="sky" title={t('Eigener Rechner pro Agent')} text={t('Jeder Agent arbeitet auf einem eigenen, abgeschotteten Rechner mit Browser und Büroprogrammen. Du schaust live zu und greifst ein, wenn nötig.')}>
        <div className="sc-pc">
          <div className="pc-stage">
          <Peek color="amber" look="-0.6,1.3" />
          <div className="win">
            <div className="win-bar"><i /><i /><i /><span>{t('Rechner von Agent Vertrieb')}</span><b className="live-dot">{t('live')}</b></div>
            <div className="win-body">
              <p className="win-h">{t('Kontakt bearbeiten')}</p>
              {[[t('Firma'), 'Werkstatt Brandt'], [t('Ansprechpartnerin'), 'Hanna Brandt'], [t('Status'), t('Angebot gesendet')]].map(([l, v], k) => (
                <div className={`fld f${k}`} key={l}><span>{l}</span><span className="val"><span>{v}</span></span></div>
              ))}
              <span className="save">{t('Speichern')}</span>
            </div>
            <svg className="cursor" viewBox="0 0 16 20"><path d="M1 1l13 10-6 .8 3.6 6.4-2.4 1.2-3.5-6.5L1 16.5z" /></svg>
            <span className="toast">✓ {t('Im CRM gespeichert')}</span>
          </div>
          </div>
          <div className="watch"><span className="eye-ico" />{t('Du schaust zu')}<span className="grab">{t('Eingreifen')}</span></div>
        </div>
      </Feat>

      <Feat color="mint" title={t('Sprachnachrichten')} text={t('Aufträge einfach einsprechen. Die Spracherkennung läuft auf deinem eigenen Server, die Aufnahme verlässt ihn nicht.')}>
        <div className="sc-voice">
          <div className="pill-rec"><span className="rec" /><span className="wave">{WAVE.map((d, k) => <i key={k} style={{ ['--d' as string]: `${d}s` }} />)}</span><span className="sec">0:06</span></div>
          <p className="said">{words.map((w, k) => <span key={k} style={{ ['--k' as string]: k }}>{w} </span>)}</p>
        </div>
      </Feat>

      <Feat color="clay" soon title={t('Korrekturen werden zu Regeln')} text={t('Änderst du einen Entwurf, fragt Teamwerk, ob das künftig immer so sein soll. Die Regel landet sichtbar im Wissen des Agenten.')}>
        <div className="sc-rule">
          <div className="draft"><p className="d-k">{t('Entwurf')}</p><p><del>{t('Sehr geehrte Frau Berger,')}</del> <ins>{t('Hallo Frau Berger,')}</ins></p><p className="d-rest">{t('anbei wie besprochen unser Angebot …')}</p></div>
          <div className="rule-slot">
            <div className="ask-rule"><span>{t('Bei Bestandskunden künftig immer so?')}</span><b>{t('Als Regel merken')}</b></div>
            <div className="saved">✓ {t('Regel gespeichert')}</div>
          </div>
        </div>
      </Feat>

      <Feat color="amber" title={t('Team statt Einzelkämpfer')} text={t('Agenten übergeben Aufgaben untereinander und beraten sich in Gruppenchats. Ein Chief behält den Überblick und meldet sich bei dir.')}>
        <div className="sc-team">
          <p className="msg m0"><MiniFur c="teal" /><span><b>{t('Vertrieb')}</b>{t('Brandt hat angenommen. Legst du die Rechnung an?')}</span></p>
          <p className="msg m1"><MiniFur c="amber" /><span><b>{t('Buchhaltung')}</b>{t('Rechnung R-118 ist angelegt.')}</span></p>
          <p className="msg m2"><MiniFur c="sun" /><span><b>{t('Chief')}</b>{t('Ich sag dir Bescheid, sobald sie bezahlt ist.')}</span></p>
        </div>
      </Feat>

      <Feat color="rose" title={t('Eigene Mailadresse')} text={t('Kollegen ohne Login geben Aufträge per Mail oder setzen den Agenten in CC. Die Antwort kommt per Mail, nach außen nur mit Freigabe.')}>
        <div className="sc-mail">
          <div className="note-in"><span className="ni-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><path d="M4.5 7.5l7.5 5.5 7.5-5.5" /></svg></span><div><b>Jonas Keller</b><small>{t('CC: Agent Vertrieb')}</small><p>{t('Kannst du bei Brandt wegen des Angebots nachfassen?')}</p></div></div>
          <div className="reply"><MiniFur c="teal" /><p>{t('Mach ich. Der Entwurf liegt dir zur Freigabe vor.')}</p></div>
        </div>
      </Feat>

      <Feat wide color="teal" soon title={t('Trockenlauf')} text={t('Bevor ein Ablauf scharf geschaltet wird, spielt er die letzte Woche durch, ohne etwas zu senden. Du siehst jede Aktion, die er gemacht hätte.')}>
        <div className="sc-dry">
          <div className="dry-head"><span>{t('Trockenlauf · letzte Woche')}</span><b>{t('nichts gesendet')}</b></div>
          {[[t('Mo 09:12'), t('Angebot an Werkstatt Brandt')], [t('Mo 14:30'), t('Erinnerung an Hofmann & Söhne')], [t('Di 08:05'), t('Eingangsbestätigung an Lena Vogt')], [t('Mi 10:48'), t('Nachfassen bei Werkstatt Brandt')]].map(([d, a], k) => (
            <div className={`dry-row r${k}`} key={k}><span className="when">{d}</span><span className="what">{a}</span><span className="stamp">{t('nicht gesendet')}</span></div>
          ))}
        </div>
      </Feat>

      <Feat wide color="lime" soon title={t('Wochenzeugnis in Euro')} text={t('„17 Stunden erledigt, entspricht etwa 640 € Sachbearbeitung, Modellkosten 23 €.“ Damit überzeugst du auch deine Geschäftsführung.')}>
        <div className="sc-week">
          <div className="wk-num"><span className="count" /><small>{t('Std. erledigt')}</small></div>
          <div className="wk-bars">{[3, 5, 2.5, 4, 2.5].map((h, k) => <i key={k} style={{ ['--h' as string]: h, ['--k' as string]: k }}><em>{[t('Mo'), t('Di'), t('Mi'), t('Do'), t('Fr')][k]}</em></i>)}</div>
          <div className="wk-eur"><b>≈ 640 €</b><span>{t('Sachbearbeitung')}</span><span className="cost">{t('Modellkosten 23 €')}</span></div>
        </div>
      </Feat>
    </div>
  );
}

/* ---------- Seite ---------- */

function Landing() {
  usePeeks();
  const [yearly, setYearly] = useState(false);
  const [view, setView] = useState<View | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [endHappy, setEndHappy] = useState(false);

  useEffect(() => {
    void sb?.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
    const h = location.hash;
    if (h === '#anmelden') open('login');
    if (h === '#registrieren') open('register');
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
  function close() { setView(null); history.replaceState(null, '', location.pathname + location.search); }
  const cta = (v: 'login' | 'register') => ({ type: 'button' as const, onClick: () => open(v) });
  const eur = (n: number) => n.toLocaleString(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

  return (
    <>
      <a className="skip" href="#inhalt">{t('Zum Inhalt springen')}</a>
      <header className="top">
        <div className="top-in">
          <a href="#" className="home" aria-label={t('Teamwerk, nach oben')}><Brand /></a>
          <nav aria-label={t('Seiten')}>
            <a href="#funktionen">{t('Funktionen')}</a><a href="#ablaeufe">{t('Abläufe')}</a><a href="#freiraum">{t('Freiraum')}</a><a href="#daten">{t('Datenschutz')}</a>
            <a href="#preise">{t('Preise')}</a><a href="#faq">{t('FAQ')}</a>
          </nav>
          <div className="top-cta">
            <LangSwitch />
            {signedIn ? <a className="btn dark sm" href={APP}>{t('Zur App')}</a> : <>
              <button className="btn light sm" {...cta('login')}>{t('Anmelden')}</button>
              <button className="btn dark sm" {...cta('register')}>{t('Pilot starten')}</button>
            </>}
          </div>
        </div>
      </header>

      <main id="inhalt">
        <section className="band hero" aria-labelledby="h-hero">
          <div className="frame">
            <div className="hero-head">
              <p className="kicker">{t('KI-Mitarbeiter für den Mittelstand')}</p>
              <h1 id="h-hero">{t('Routine, die liegen bleibt.')}<br /><em>{t('Erledigt, wenn du nickst.')}</em></h1>
              <p className="lede">{t('Fertige Abläufe für Vertrieb, Buchhaltung und Personal. Alles, was nach außen geht, braucht anfangs deine Freigabe, und jede Firma bekommt eine eigene Instanz in Deutschland.')}</p>
              <div className="cta">
                <button className="btn dark" {...cta('register')}>{t('14 Tage Pilot starten')}</button>
                <a className="btn light" href="#preise">{t('Preise ansehen')}</a>
              </div>
            </div>
            <AskDemo />
            <p className="works">{t('Verbindet sich mit Gmail, Google Kalender, Notion, Slack, Pipedrive, Qonto, Stripe, LinkedIn und rund 170 weiteren Diensten.')}</p>
          </div>
        </section>

        <section className="band" id="funktionen" aria-labelledby="h-feat">
          <div className="frame feat-sec">
            <div className="sec-head">
              <p className="kicker">{t('Funktionen')}</p>
              <h2 id="h-feat">{t('Was deine Agenten können')}</h2>
            </div>
            <Features />
            <p className="note">{t('Alle Szenen mit ausgedachten Daten. Mit „bald“ markierte Funktionen sind in Arbeit.')}</p>
          </div>
        </section>

        <section className="band" id="warum" aria-labelledby="h-why">
          <div className="frame why">
            <div className="why-lead">
              <p className="kicker">{t('Warum Teamwerk')}</p>
              <h2 id="h-why">{t('Kein Werkzeugkasten.')}<br />{t('Ein Team, das du einarbeitest.')}</h2>
            </div>
            <dl className="why-list">
              {WHY.map((w) => <div key={w.t}><dt>{w.t}</dt><dd>{w.d}</dd></div>)}
            </dl>
          </div>
        </section>

        <section className="band panel" id="freiraum" aria-labelledby="h-trust">
          <div className="frame trust">
            <div className="trust-copy">
              <p className="kicker">{t('Freiraum')}</p>
              <h2 id="h-trust">{t('Pro Aktion entscheidest du, wie viel er allein darf.')}</h2>
              <p>{t('Recherchieren darf ein Agent sofort. Zahlungen bleiben gesperrt, bis du es anders willst. Dazwischen verdient er sich Freiraum mit jeder guten Entscheidung.')}</p>
            </div>
            <TrustLive />
          </div>
        </section>

        <section className="band" id="ablaeufe" aria-labelledby="h-flows">
          <div className="frame flows">
            <div className="sec-head">
              <p className="kicker">{t('Fertige Abläufe')}</p>
              <h2 id="h-flows">{t('Drei Abläufe, mit denen Betriebe anfangen')}</h2>
            </div>
            <FlowsLive />
          </div>
        </section>

        <section className="band" aria-labelledby="h-steps">
          <div className="frame steps">
            <h2 id="h-steps">{t('So kommt der erste Agent in deinen Betrieb')}</h2>
            <ol className="step-row">
              {STEPS.map(([h, p], i) => <li key={h}><span className="n">{i + 1}</span><h3>{h}</h3><p>{p}</p></li>)}
            </ol>
          </div>
        </section>

        <section className="band" id="daten" aria-labelledby="h-data">
          <div className="frame data">
            <div className="data-copy">
              <p className="kicker">{t('Datenschutz')}</p>
              <h2 id="h-data">{t('Deine Daten sind deine. Wir zeigen, wo sie hingehen.')}</h2>
              <ul className="data-list">
                {DATA.map(([h, p]) => <li key={h}><strong>{h}.</strong> {p}</li>)}
              </ul>
            </div>
            <figure className="map">
              <table>
                <caption>{t('Datenkarte: was wohin fließt')}</caption>
                <thead><tr><th scope="col">{t('Von')}</th><th scope="col">{t('Was')}</th><th scope="col">{t('Nach')}</th><th scope="col">{t('Region')}</th></tr></thead>
                <tbody>
                  {MAP.map(([from, what, to, where, k, rg], i) => (
                    <tr key={i}><td>{from}</td><td>{what}</td><td>{to} <small>{where}</small></td><td><span className={`rg ${k}`}>{rg}</span></td></tr>
                  ))}
                </tbody>
              </table>
              <figcaption>{t('Wo ein Dienst außerhalb der EU nötig ist, steht er offen in der Karte.')}</figcaption>
            </figure>
          </div>
        </section>

        <section className="band" id="preise" aria-labelledby="h-price">
          <div className="frame price">
            <div className="price-head">
              <div>
                <p className="kicker">{t('Preise')}</p>
                <h2 id="h-price">{t('Erst ausprobieren, dann monatlich')}</h2>
              </div>
              <div className="bill" role="group" aria-label={t('Abrechnung')}>
                <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>{t('Monatlich')}</button>
                <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)}>{t('Jährlich')} <span>−15 %</span></button>
              </div>
            </div>
            <div className="plans">
              {PLANS.map((p) => (
                <article className={`plan ${p.hot ? 'hot' : ''}`} key={p.name}>
                  {p.hot && <p className="hot-tag">{t('Empfohlen ab zwei Abteilungen')}</p>}
                  <h3>{p.name}</h3><p className="for">{p.for}</p>
                  <p className="amt">{p.m ? <><b>{eur(yearly ? p.y! : p.m)}</b> <span>{yearly ? t('pro Monat, jährlich bezahlt') : t('pro Monat')}</span></> : <>{p.price} {p.per && <span>{p.per}</span>}</>}</p>
                  <p className="setup">{p.setup || ' '}</p>
                  <ul>{p.items.map((it) => <li key={it}>{it}</li>)}</ul>
                  <button className={`btn wide ${p.hot ? 'dark' : 'light'}`} {...cta('register')}>{p.cta}</button>
                </article>
              ))}
            </div>
            <p className="note">{t('Preise zzgl. MwSt. Monatlich kündbar, bei jährlicher Zahlung zum Ende der Laufzeit.')}</p>
          </div>
        </section>

        <section className="band" id="faq" aria-labelledby="h-faq">
          <div className="frame faq">
            <h2 id="h-faq">{t('Häufige Fragen')}</h2>
            <div className="faq-list">
              {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
            </div>
          </div>
        </section>

        <section className="band end" aria-labelledby="h-end">
          <div className="frame">
            <div className="end-stage">
              <Peek color="sun" side mood={endHappy ? 'happy' : 'idle'} />
              <div className="end-card">
                <h2 id="h-end">{t('Ein Ablauf. Zwei Wochen.')}<br /><em>{t('Nichts wird gesendet.')}</em></h2>
                <p>{t('Im Pilot arbeitet ein Agent mit deinen echten Daten im Trockenlauf. Am Ende siehst du, was er erledigt hätte, und was das in Euro bedeutet.')}</p>
                <button className="btn" {...cta('register')} onPointerEnter={() => setEndHappy(true)} onPointerLeave={() => setEndHappy(false)}
                  onFocus={() => setEndHappy(true)} onBlur={() => setEndHappy(false)}>{t('Pilot starten')}</button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="foot">
        <div className="foot-in">
          <span className="foot-brand">{t('teamwerk')} · © {new Date().getFullYear()} · {t('Preise vorläufig')}</span>
          <nav aria-label={t('Fußzeile')}>
            <a href="#ablaeufe">{t('Abläufe')}</a><a href="#daten">{t('Datenschutz')}</a><a href="#preise">{t('Preise')}</a>
            {signedIn ? <a href={APP}>{t('Zur App')}</a> : <button type="button" className="foot-link" onClick={() => open('login')}>{t('Anmelden')}</button>}
          </nav>
        </div>
      </footer>

      <div className={`modal ${view ? 'open' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }} aria-hidden={!view}>
        {view && <Auth view={view} setView={setView} close={close} />}
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Landing />);

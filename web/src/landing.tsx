import { useEffect, useRef, useState, type FormEvent } from 'react';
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
   Fell = gerendertes Bild aus /fell (wie Bot in ui.tsx), Augen als SVG in derselben 40er-Box. */

const EY = 22.5, EL = 15.4, ER = 24.6;
function Peek({ color, side, happy }: { color: string; side?: boolean; happy: boolean }) {
  return (
    <div className={`peek ${side ? 'peek-side' : 'peek-top'} ${happy ? 'is-happy' : ''}`} aria-hidden="true">
      <div className="peek-fig">
        <img className="peek-fur" src={`/fell/${color}-fluffy.webp`} alt="" width={256} height={256} draggable={false} loading={side ? 'lazy' : undefined} />
        <svg className="peek-face" viewBox="0 0 40 40">
          <g className="gaze">
            <g className="eyes-open"><ellipse cx={EL} cy={EY} rx="2.5" ry="3.7" /><ellipse cx={ER} cy={EY} rx="2.5" ry="3.7" /></g>
            <path className="eyes-happy" d={`M${EL - 2.7} ${EY + 1} q2.7 -3.4 5.4 0 M${ER - 2.7} ${EY + 1} q2.7 -3.4 5.4 0`} />
            {!side && <g className="cheeks"><ellipse cx="10.6" cy="27.2" rx="2.7" ry="1.7" /><ellipse cx="29.4" cy="27.2" rx="2.7" ry="1.7" /></g>}
          </g>
        </svg>
      </div>
    </div>
  );
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'calm';

/** Agenten tauchen beim Hineinscrollen auf und folgen mit den Augen dem Zeiger. Bei reduzierter Bewegung steht alles still. */
function usePeeks() {
  useEffect(() => {
    const peeks = [...document.querySelectorAll<HTMLElement>('.peek')];
    const show = (el: Element) => { el.classList.add('seen'); el.closest('.stage')?.classList.add('seen'); };
    if (still() || !('IntersectionObserver' in window)) { peeks.forEach(show); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { show(e.target); io.unobserve(e.target); } }), { threshold: 0.15 });
    peeks.forEach((p) => io.observe(p));
    let mx = 0, my = 0, queued = false;
    const look = () => {
      queued = false;
      for (const p of peeks) {
        const r = p.getBoundingClientRect();
        const dx = mx - (r.left + r.width / 2), dy = my - (r.top + r.height / 2);
        const len = Math.hypot(dx, dy) || 1, k = Math.min(1, len / 260) * 1.4;
        const g = p.querySelector<SVGGElement>('.gaze');
        g?.style.setProperty('--ex', ((dx / len) * k).toFixed(2));
        g?.style.setProperty('--ey', ((dy / len) * k * 0.8).toFixed(2));
      }
    };
    const move = (e: PointerEvent) => { mx = e.clientX; my = e.clientY; if (!queued) { queued = true; requestAnimationFrame(look); } };
    addEventListener('pointermove', move, { passive: true });
    return () => { io.disconnect(); removeEventListener('pointermove', move); };
  }, []);
}

/** Beispiel-Freigabe im Hero: Freigeben freut den Agenten, Ändern/Ablehnen setzt zurück. Rein zur Ansicht. */
function AskDemo() {
  const [hover, setHover] = useState(false);
  const [ok, setOk] = useState(false);
  const [hop, setHop] = useState(0);
  const fig = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const p = fig.current?.querySelector('.peek');
    if (!hop || !p || still()) return;
    p.classList.remove('hop'); void (p as HTMLElement).offsetWidth; p.classList.add('hop');
  }, [hop]);
  const happyOn = { onPointerEnter: () => setHover(true), onPointerLeave: () => setHover(false), onFocus: () => setHover(true), onBlur: () => setHover(false) };
  return (
    <div className="stage" ref={fig}>
      <Peek color="teal" happy={hover || ok} />
      <span className="paw paw-l" aria-hidden="true" />
      <span className="paw paw-r" aria-hidden="true" />
      <article className={`ask ${ok ? 'approved' : ''}`} aria-labelledby="ask-t">
        <header className="ask-head">
          <span className="ask-from"><span className="dot" aria-hidden="true" />{t('Agent Vertrieb · Ablauf „Posteingang Vertrieb“')}</span>
          <span className="sample">{t('Beispiel')}</span>
        </header>
        <h2 id="ask-t" className="ask-t">{t('Darf ich das Angebot an die Werkstatt Brandt senden?')}</h2>
        <div className="ask-body">
          <div className="mail">
            <p className="mail-meta"><span>{t('An')}</span> einkauf@werkstatt-brandt.example</p>
            <p className="mail-meta"><span>{t('Betreff')}</span> {t('Ihr Angebot für 40 Wartungssätze')}</p>
            <p className="mail-text">{t('Guten Tag Frau Brandt, vielen Dank für Ihre Anfrage vom Dienstag. Anbei unser Angebot über 40 Wartungssätze zum Staffelpreis, lieferbar ab KW 3 …')}</p>
          </div>
          <ol className="trail" aria-label={t('Was der Agent bisher getan hat')}>
            <li className="done">{t('Anfrage im Postfach erkannt')}</li>
            <li className="done">{t('Angebot aus Preisliste und alten Angeboten entworfen')}</li>
            <li className="now">{t('Angebot senden')} <span className="tag">{t('wartet auf dich')}</span></li>
            <li>{t('Nach 7 Tagen freundlich nachfassen')}</li>
          </ol>
        </div>
        <footer className="ask-foot">
          <button type="button" className="btn dark" {...happyOn} onClick={() => { setOk(true); setHop((h) => h + 1); }}>{t('Freigeben')}</button>
          <button type="button" className="btn light" onClick={() => setOk(false)}>{t('Ändern')}</button>
          <button type="button" className="btn ghost" onClick={() => setOk(false)}>{t('Ablehnen')}</button>
          <p className="ask-state" role="status" aria-live="polite">{ok ? t('Freigegeben, steht im Protokoll') : ''}</p>
        </footer>
        <p className="cap">{t('Beispiel aus der App, Daten sind ausgedacht.')}</p>
      </article>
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
            <a href="#ablaeufe">{t('Abläufe')}</a><a href="#freiraum">{t('Freiraum')}</a><a href="#daten">{t('Datenschutz')}</a>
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
            <table className="levels">
              <caption className="vh">{t('Freiraum pro Aktion in drei Stufen')}</caption>
              <thead><tr><th scope="col">{t('Aktion')}</th><th scope="col">{t('Stand')}</th><th scope="col"><span className="vh">{t('Stufen 1 bis 3')}</span></th></tr></thead>
              <tbody>
                {LEVELS.map(([a, s, lv]) => (
                  <tr key={a}><th scope="row">{a}</th><td>{s}</td>
                    <td><span className="lv" aria-label={t('{n} von 3 Stufen', { n: lv.filter(Boolean).length })}>{lv.map((c, i) => <i key={i} className={c} />)}</span></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="band" id="ablaeufe" aria-labelledby="h-flows">
          <div className="frame flows">
            <div className="sec-head">
              <p className="kicker">{t('Fertige Abläufe')}</p>
              <h2 id="h-flows">{t('Drei Abläufe, mit denen Betriebe anfangen')}</h2>
            </div>
            <ul className="flow-list">
              {FLOWS.map((f) => (
                <li className="flow" key={f.t}>
                  <p className="flow-area">{f.area}</p>
                  <div className="flow-main"><h3>{f.t}</h3><p>{f.d}</p></div>
                  <ol className="flow-steps">{f.steps.map(([s, ask]) => <li key={s}>{s}{ask && <span className="tag">{t('Freigabe')}</span>}</li>)}</ol>
                  <p className="flow-saves">{f.saves}</p>
                </li>
              ))}
            </ul>
            <p className="note">{t('Die Stunden sind unsere Schätzung für einen typischen Betrieb. Im Pilot rechnen wir sie mit deinen Zahlen nach.')}</p>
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
              <Peek color="sun" side happy={endHappy} />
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

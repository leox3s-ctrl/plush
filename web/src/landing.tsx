import { useEffect, useRef, useState, type FormEvent, type ReactNode, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/eb-garamond';
import '@fontsource-variable/caveat';
import './landing.css';
import './analytics';
import { authEnabled, authMessage, redirectTo, sb } from './auth';
import { t, lang, locale, LANGS, type Lang } from './i18n';
import { Connect, LicensePage, buyLicense } from './site';
import { InstallPage } from './install-page';
import { BlogPage } from './blog';
import { GuidesPage } from './guides';
import { Datenschutz, Impressum, Lizenzbedingungen, legalReady } from './legal';

/* Öffentliche Startseite (seit 29.11. heller Stil mit Haarlinien und Kreuzen, EB Garamond + Geist, beide lokal):
   Freigabe-Karte mit Plüsch-Agent, Warum, Freiraum, Abläufe, Start, Datenschutz, Preise, FAQ.
   Seit 29.11. hosten Kunden Plush selbst: „Loslegen“ führt zur Anleitung (/install), „Verbinden“ zum eigenen Server,
   der Kauf läuft über /license (site.tsx, api/license.ts). Die Supabase-Anmeldung (Auth) bleibt nur für alte Links. */

const APP = '/app';
const MIN = 8;
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
/** Text mit <b>/<em> aus dem Wörterbuch in JSX zerlegen: die Wortstellung ist je Sprache anders. */
const rich = (s: string) => s.split(/(<(?:b|em)>.*?<\/(?:b|em)>)/).map((p, i) => {
  const m = p.match(/^<(b|em)>(.*)<\/\1>$/);
  return !m ? p : m[1] === 'b' ? <b key={i}>{m[2]}</b> : <em key={i}>{m[2]}</em>;
});


/* ---------- Inhalte ---------- */



/** Harte Fakten unter dem Hero statt Kundenlogos (noch keine zahlenden Kunden, also nichts erfinden). */
const FACTS = [t('Läuft auf deinem eigenen Server'), t('Freigabe pro Aktion'), t('Mit deinem Claude-Abo oder API-Key'), t('10 € einmalig, 1 Jahr Updates')];

/** Ein Preis: die Lizenz für eine eigene Installation, einmalig über Polar (api/license.ts). */
const LICENSE_ITEMS = [t('Läuft auf deinem Server oder Mac'), t('Alle Funktionen ohne Aufpreis'), t('Unbefristet, kein Abo'), t('Mit deinem Claude-Abo oder API-Key'), t('Sichere Zahlung über Polar')];

const FAQ = [
  [t('Was passiert, wenn ein Agent einen Fehler macht?'), t('Alles, was nach außen geht oder etwas verändert, braucht anfangs deine Freigabe. Jede Aktion steht im Protokoll. Macht ein Agent einen Fehler, fällt er in der Probezeit eine Stufe zurück.')],
  [t('Ist Plush nur für Firmen?'), t('Nein. Plush hilft genauso im Alltag: Verträge kündigen, Treffen planen, Pakete zurückschicken. Wer eine Firma hat, nimmt es für Angebote, Rechnungen und Bewerbungen.')],
  [t('Brauche ich dafür technisches Wissen?'), t('Ein bisschen. Du mietest einen Server (ab etwa 5 € im Monat) und kopierst einen Befehl, die Anleitung führt dich durch. Danach gibst du Aufträge im Chat oder per Sprachnachricht.')],
  [t('Wo liegen meine Daten?'), t('Auf deinem eigenen Server oder Mac. Wir sehen sie nie. Nach außen gehen nur die Anfragen an Claude und an die Dienste, die du verbindest.')],
  [t('Kann ich mein Claude-Abo nutzen?'), t('Ja. Plush läuft mit deinem Claude-Abo (Pro oder Max) oder mit einem API-Key von Anthropic. Die Kosten dafür zahlst du direkt dort.')],
  [t('Was kostet Plush?'), t('Einmalig 10 € für die Lizenz. Ein Jahr Updates ist inklusive, deine Version läuft danach unbefristet weiter. Es gibt kein Abo, also auch nichts zu kündigen. Dazu kommen nur dein Server und deine Claude-Kosten.')],
];


/* ---------- Marke, Sprache ---------- */

function Mark({ size = 22 }: { size?: number }) {
  return <img className="mark" src="/app-icon.png" width={size} height={size} alt="" aria-hidden="true" draggable={false} style={{ borderRadius: Math.round(size * 0.24) }} />;
}
/* ---------- Schwebende Logos um den Warum-Satz: wie in der Schwerelosigkeit ----------
   Jede Kachel hat Platz (x/y in % des Abschnitts), Größe, Tiefe (klein = weiter weg = leicht unscharf) und eigene Dauer,
   damit sich nichts im Gleichtakt bewegt. Die Mitte bleibt für den Satz frei. */
const FLOAT: [string, number, number, number, number][] = [
  // Datei, x %, y %, Größe (1 = 64 px), Dauer s
  ['gmail.png', 7, 20, 1.05, 19], ['notion.png', 20, 10, 0.72, 23], ['slack.png', 4, 52, 0.85, 21], ['gcal.png', 15, 78, 0.62, 26],
  ['stripe.png', 26, 92, 0.9, 24], ['linkedin.png', 92, 17, 0.95, 22], ['hubspot.svg', 78, 9, 0.6, 27], ['github.svg', 95, 46, 0.7, 20],
  ['whatsapp.png', 91, 80, 1.0, 25], ['figma.svg', 73, 93, 0.66, 18], ['gdrive.png', 33, 30, 0.5, 29], ['trello.png', 67, 28, 0.52, 28],
];
function FloatingLogos() {
  const root = useRef<HTMLDivElement>(null);
  // Mit dem Zeiger wegschieben: jede Kachel hat eine Masse (größer = schwerer), wird vom Zeiger weggedrückt,
  // gleitet träge weiter und federt langsam an ihren Platz zurück. Das Treiben per CSS läuft darin weiter.
  useEffect(() => {
    const el = root.current;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'calm') return;
    const tiles = [...el.querySelectorAll<HTMLElement>('.float-at')].map((at, i) => ({
      at, push: at.querySelector<HTMLElement>('.float-push')!, m: 0.6 + FLOAT[i][3] * 1.4, x: 0, y: 0, vx: 0, vy: 0,
    }));
    let px = -1e4, py = -1e4, raf = 0, seen = false, last = 0;
    const R = 150, KICK = 2.4, SPRING = 0.012, DAMP = 0.93, MAX = 260;
    const onMove = (e: PointerEvent) => { px = e.clientX; py = e.clientY; };
    const onLeave = () => { px = py = -1e4; };
    const step = (now: number) => {
      const dt = Math.min(2, last ? (now - last) / 16.7 : 1); last = now;
      let moving = false;
      for (const t of tiles) {
        const r = t.at.getBoundingClientRect();
        const cx = r.left + r.width / 2 + t.x, cy = r.top + r.height / 2 + t.y;
        const dx = cx - px, dy = cy - py, d = Math.hypot(dx, dy);
        let fx = -SPRING * t.x, fy = -SPRING * t.y;
        if (d < R && d > 0.1) { const f = KICK * (1 - d / R) ** 2; fx += (dx / d) * f; fy += (dy / d) * f; }
        t.vx = (t.vx + (fx / t.m) * dt) * DAMP ** dt; t.vy = (t.vy + (fy / t.m) * dt) * DAMP ** dt;
        t.x = Math.max(-MAX, Math.min(MAX, t.x + t.vx * dt)); t.y = Math.max(-MAX, Math.min(MAX, t.y + t.vy * dt));
        if (Math.abs(t.x) + Math.abs(t.y) > 0.3 || Math.abs(t.vx) + Math.abs(t.vy) > 0.02) moving = true; else { t.x = t.y = t.vx = t.vy = 0; }
        t.push.style.transform = `translate(${t.x.toFixed(1)}px, ${t.y.toFixed(1)}px) rotate(${(t.vx * 2.2).toFixed(1)}deg)`;
      }
      raf = seen || moving ? requestAnimationFrame(step) : 0; if (!raf) last = 0;
    };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && !raf) raf = requestAnimationFrame(step); });
    const sec = el.closest('section') ?? el;
    io.observe(sec);
    sec.addEventListener('pointermove', onMove as EventListener, { passive: true });
    sec.addEventListener('pointerleave', onLeave);
    return () => { io.disconnect(); cancelAnimationFrame(raf); sec.removeEventListener('pointermove', onMove as EventListener); sec.removeEventListener('pointerleave', onLeave); };
  }, []);
  return (
    <div className="float-logos" aria-hidden="true" ref={root}>
      {FLOAT.map(([f, x, y, s, d], i) => (
        <span key={f} className={'float-at' + (s < 0.7 ? ' far' : '') + (y > 30 && y < 70 ? ' mid' : '')}
          style={{ left: `${x}%`, top: `${y}%`, '--s': s, '--d': `${d}s`, '--delay': `${-i * 3.7}s`, '--r': `${(i % 2 ? 1 : -1) * (6 + (i * 5) % 11)}deg` } as CSSProperties}>
          <span className="float-push"><span className="float-drift"><span className="logo-tile"><img src={`/logos/${f}`} alt="" width={34} height={34} draggable={false} /></span></span></span>
        </span>
      ))}
    </div>
  );
}

const Brand = () => <span className="brand"><Mark />{'plush'}</span>;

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
    <div className="field"><label htmlFor="a-email">{t('E-Mail')}</label>
      <input id="a-email" name="email" type="email" inputMode="email" placeholder={t('name@beispiel.de')} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete={view === 'login' ? 'username' : 'email'} required /></div>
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
          <p className="sub">{t('Melde dich bei Plush an.')}</p>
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
          <p className="alt">{t('Noch kein Konto?')} <button type="button" onClick={() => setView('register')}>{t('Konto anlegen')}</button></p>
        </form>
      )}

      {view === 'register' && (
        <form onSubmit={register} noValidate>
          <h3 id="a-title">{t('Willkommen bei Plush')}</h3>
          <p className="sub">{t('Leg dein Konto an. Nach der Bestätigung deiner E-Mail richtest du deinen ersten Agenten ein.')}</p>
          <Msg />
          <div className="row2">
            <div className="field"><label htmlFor="a-name">{t('Name')}</label><input id="a-name" placeholder={t('Vor- und Nachname')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
            <div className="field"><label htmlFor="a-co">{t('Firma')}</label><input id="a-co" placeholder={t('optional')} value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="organization" /></div>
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
function Peek({ color, side, mood = 'idle', look, ducked, whole }: { color: string; side?: boolean; mood?: Mood; look?: string; ducked?: boolean; whole?: boolean }) {
  // whole: ganze Kugel (render-fell.py --ganz, größerer Rahmen); die viewBox rückt das Gesicht an dieselbe Stelle
  return (
    <div className={(side ? 'peek peek-side' : 'peek peek-top') + (whole ? ' peek-whole' : '')} data-mood={mood} data-ducked={ducked ? '' : undefined} data-look={look} aria-hidden="true">
      <div className="peek-fig">
        <div className="peek-body">
          <img className="peek-fur" src={`/fell/${color}-fluffy${whole ? '-ganz' : ''}.webp`} alt="" width={256} height={256} draggable={false} loading={side ? 'lazy' : undefined} />
          <svg className="peek-face" viewBox={whole ? '-6 4.5 52 52' : '0 0 40 40'}>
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

/* ---------- Live-Demo im Hero: das Plush-Fenster, in dem Agenten Aufträge erledigen ----------
   Seit 30.11. statt der Freigabe-Karte: Links die Agenten mit Status, rechts der Chat. Du gibst einen Auftrag,
   der Agent hakt seine Schritte ab und fragt am Ende einmal nach. Ohne Klick gibt die Demo selbst frei.
   Alltägliche Abläufe, Daten sind ausgedacht. */

type Scene = { agent: string; ask: string; voice?: boolean; steps: [string, string][]; q: string; preview: string; go: string; done: string };
const AGENTS = [
  { id: 'haus', name: t('Haushalt'), color: 'teal' },
  { id: 'frei', name: t('Freizeit'), color: 'amber' },
  { id: 'kauf', name: t('Einkäufe'), color: 'rose' },
];
const SCENES: Scene[] = [
  { agent: 'haus', ask: t('Kündige mein Fitnessstudio, bevor es sich verlängert.'),
    steps: [[t('Vertrag in deinen Mails gefunden'), t('FitWerk, 29,90 € im Monat')], [t('Frist geprüft'), t('verlängert sich am 31.12., kündigen bis Freitag')], [t('Kündigung geschrieben'), '']],
    q: t('Kündigung an FitWerk senden?'), preview: t('„Hiermit kündige ich meine Mitgliedschaft fristgerecht …“'), go: t('Senden'),
    done: t('Gesendet. Ich sage Bescheid, wenn die Bestätigung kommt.') },
  { agent: 'frei', ask: t('Plan was mit Lisa und Ben am Freitag.'),
    steps: [[t('Eure Kalender abgeglichen'), t('alle frei ab 19 Uhr')], [t('Tisch gefunden'), t('Da Enzo, 19:30')], [t('Nachricht an die Gruppe geschrieben'), '']],
    q: t('Reservieren und der Gruppe schreiben?'), preview: t('„Freitag passt allen! Tisch bei Da Enzo um 19:30 …“'), go: t('Reservieren'),
    done: t('Reserviert. Steht schon in euren Kalendern.') },
  { agent: 'kauf', ask: t('Die Jacke ist zu klein.'), voice: true,
    steps: [[t('Bestellung gefunden'), t('Winterjacke, Größe M, 89 €')], [t('Rückgabe geprüft'), t('noch bis Sonntag möglich')], [t('Abholung vorbereitet'), t('Samstag, 10 bis 14 Uhr')]],
    q: t('Jacke zurückschicken und Abholung buchen?'), preview: t('89 € kommen zurück auf dein Konto'), go: t('Buchen'),
    done: t('Abholung gebucht, das Label liegt im Postfach.') },
];

type Phase = 'ask' | 'work' | 'wait' | 'done';
const PAUSE = 'M8 5v14M16 5v14', PLAY = 'M8 5v14l11-7z';
const Fur = ({ c, lg }: { c: string; lg?: boolean }) => <span className={lg ? 'aw-fur lg' : 'aw-fur'} style={{ backgroundImage: `url(/fell/${c}-fluffy.webp)` }} aria-hidden="true" />;

function AppDemo() {
  const calm = useRef(still()).current;
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<Phase>(calm ? 'wait' : 'ask');
  const [n, setN] = useState(calm ? 3 : 0);          // fertige Schritte
  const [result, setResult] = useState<'ok' | 'edit' | null>(null);
  const [paused, setPaused] = useState(false);
  const [hold, setHold] = useState(false);           // Zeiger/Fokus im Fenster: nicht von selbst freigeben
  const [hover, setHover] = useState(false);
  const [ducked, setDucked] = useState(false);
  const [hop, setHop] = useState(0);
  const [pressed, setPressed] = useState(false);
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const fig = useRef<HTMLDivElement>(null);
  const s = SCENES[i];
  const agent = AGENTS.find((a) => a.id === s.agent)!;

  useEffect(() => { AGENTS.forEach((a) => { new Image().src = `/fell/${a.color}-fluffy.webp`; }); }, []);

  const decide = (r: 'ok' | 'edit') => { setResult(r); setPhase('done'); setPressed(false); if (r === 'ok') { setHop((h) => h + 1); setDoneIds((d) => [...new Set([...d, s.agent])]); } };

  useEffect(() => {
    if (calm || paused) return;
    const tm: number[] = [];
    const at = (ms: number, f: () => void) => { tm.push(window.setTimeout(f, ms)); };
    if (phase === 'ask') at(1100, () => setPhase('work'));
    if (phase === 'work') { setN(0); s.steps.forEach((_, k) => at(1000 + k * 1000, () => setN(k + 1))); at(1000 + s.steps.length * 1000 + 200, () => setPhase('wait')); }
    if (phase === 'wait' && !hold) { at(3800, () => setPressed(true)); at(4100, () => decide('ok')); }
    if (phase === 'done') at(3000, () => { setDucked(true); at(420, () => { setI((x) => (x + 1) % SCENES.length); setResult(null); setN(0); setPhase('ask'); setDucked(false); }); });
    return () => tm.forEach(clearTimeout);
  }, [phase, paused, hold, i]);

  useEffect(() => {
    const p = fig.current?.querySelector('.peek');
    if (!hop || !p || calm) return;
    p.classList.remove('hop'); void (p as HTMLElement).offsetWidth; p.classList.add('hop');
  }, [hop]);

  const working = phase === 'ask' || phase === 'work';
  const mood: Mood = result === 'ok' || (hover && phase === 'wait') ? 'happy' : working ? 'busy' : 'idle';
  const look = phase === 'wait' ? '-0.6,1.3' : working ? '0.4,1.3' : undefined;
  const status = (id: string): [string, string] => id === s.agent
    ? (working ? ['busy', t('Arbeitet …')] : phase === 'wait' ? ['wait', t('Wartet auf dich')] : result === 'edit' ? ['', t('Du überarbeitest')] : ['ok', t('Erledigt')])
    : doneIds.includes(id) ? ['ok', t('Erledigt')] : ['', t('Nichts zu tun')];
  const shown = phase === 'ask' ? 0 : phase === 'work' ? Math.min(n + 1, s.steps.length) : s.steps.length;

  return (
    <div className={`stage ${phase === 'work' ? 'typing' : ''} ${ducked ? 'ducked' : ''}`} ref={fig} style={{ ['--fur' as string]: `url(/fell/${agent.color}-fluffy.webp)` }}>
      <Peek color={agent.color} mood={mood} look={look} ducked={ducked} />
      <span className="paw paw-l" aria-hidden="true" />
      <span className="paw paw-r" aria-hidden="true" />
      <figure className="aw" aria-label={t('Beispiel aus der App')}
        onPointerEnter={() => setHold(true)} onPointerLeave={() => setHold(false)} onFocusCapture={() => setHold(true)} onBlurCapture={() => setHold(false)}>
        <div className="aw-bar">
          <span className="aw-lights" aria-hidden="true"><i /><i /><i /></span>
          <b>Plush</b>
          <span className="aw-meta">
            <span className="sample">{calm ? t('Beispiel') : t('Beispiel · live')}</span>
            {!calm && <button type="button" className="demo-toggle" onClick={() => setPaused((p) => !p)} aria-pressed={paused} aria-label={paused ? t('Demo fortsetzen') : t('Demo anhalten')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paused ? PLAY : PAUSE} /></svg></button>}
          </span>
        </div>
        <div className="aw-body">
          <aside className="aw-side">
            <p className="aw-h">{t('Deine Agenten')}</p>
            <ul>{AGENTS.map((a) => { const [k, txt] = status(a.id); return (
              <li key={a.id} className={a.id === s.agent ? 'on' : ''}><Fur c={a.color} /><span><b>{a.name}</b><small className={k}>{txt}</small></span></li>
            ); })}</ul>
          </aside>
          <div className="aw-chat">
            <div className="aw-head"><Fur c={agent.color} lg /><span><b>{agent.name}</b><small>{t('Agent auf deinem Server')}</small></span></div>
            <div className="aw-msgs" key={i}>
              <p className={s.voice ? 'aw-me voice' : 'aw-me'}>
                {s.voice && <span className="aw-wave" aria-label={t('Sprachnachricht')}>{[5, 9, 6, 11, 7, 10, 4, 8, 6].map((h, k) => <i key={k} style={{ height: h }} />)}</span>}
                {s.voice ? <>„{s.ask}“</> : s.ask}
              </p>
              {shown > 0 && <ol className="aw-steps">
                {s.steps.slice(0, shown).map(([st, sub], k) => { const ok = k < n; return (
                  <li key={k} className={ok ? 'ok' : 'run'}><i aria-hidden="true">{ok ? '✓' : ''}</i><span>{st}{ok && sub && <small>{sub}</small>}</span></li>
                ); })}
              </ol>}
              {(phase === 'wait' || phase === 'done') && (result === 'ok'
                ? <p className="aw-ask sent" role="status">✓ {s.done}</p>
                : result === 'edit'
                  ? <p className="aw-ask sent edit" role="status">{t('Du überarbeitest den Entwurf, der Agent lernt daraus.')}</p>
                  : <div className="aw-ask">
                      <span className="q">{s.q}<small>{s.preview}</small></span>
                      <button type="button" className="btn light" onClick={() => decide('edit')}>{t('Ändern')}</button>
                      <button type="button" className={`btn dark ${pressed ? 'pressed' : ''}`} onClick={() => decide('ok')}
                        onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)} onFocus={() => setHover(true)} onBlur={() => setHover(false)}>{s.go}</button>
                    </div>)}
            </div>
          </div>
        </div>
      </figure>
      <p className="cap">{calm ? t('Beispiel aus der App, Daten sind ausgedacht.') : t('Beispiel aus der App, Daten sind ausgedacht. Ohne Klick gibt die Demo nach ein paar Sekunden selbst frei.')}</p>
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

      <Feat color="clay" soon title={t('Korrekturen werden zu Regeln')} text={t('Änderst du einen Entwurf, fragt Plush, ob das künftig immer so sein soll. Die Regel landet sichtbar im Wissen des Agenten.')}>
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

      <Feat color="rose" title={t('Eigene Mailadresse')} text={t('Familie oder Kollegen geben Aufträge per Mail oder setzen den Agenten in CC, ganz ohne Login. Die Antwort kommt per Mail, nach außen nur mit Freigabe.')}>
        <div className="sc-mail">
          <div className="note-in"><span className="ni-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><path d="M4.5 7.5l7.5 5.5 7.5-5.5" /></svg></span><div><b>Jonas Keller</b><small>{t('CC: Agent Vertrieb')}</small><p>{t('Kannst du bei Brandt wegen des Angebots nachfassen?')}</p></div></div>
          <div className="reply"><MiniFur c="teal" /><p>{t('Mach ich. Der Entwurf liegt dir zur Freigabe vor.')}</p></div>
        </div>
      </Feat>

      <Feat wide color="teal" title={t('Plush ruft dich an')} text={t('Braucht ein Agent dein Ja und du bist unterwegs, klingelt dein Handy. Plush liest dir die Sache vor, du entscheidest per Taste.')}>
        <div className="sc-call">
          <div className="call-bar">
            <span className="ring"><MiniFur c="teal" /></span>
            <span className="who"><b>Plush</b><small>{t('Anruf auf dein Handy')}</small></span>
            <span className="call-btn no" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 15.5c5-4.2 13-4.2 18 0l-2.3 2.6-3.6-1.4v-2.6c-2.2-.7-4-.7-6.2 0v2.6l-3.6 1.4z" /></svg></span>
            <span className="call-btn pick" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 15.5c5-4.2 13-4.2 18 0l-2.3 2.6-3.6-1.4v-2.6c-2.2-.7-4-.7-6.2 0v2.6l-3.6 1.4z" /></svg></span>
          </div>
          <p className="call-said">{t('„Agent Haushalt braucht dein Ja: Soll ich das Fitnessstudio kündigen? Eins für Ja, zwei für Nein.“')}</p>
          <div className="call-end">
            <span className="keys" aria-hidden="true"><i className="hit">1</i><i>2</i><i>3</i></span>
            <span className="call-ok">✓ {t('Freigegeben, Kündigung ist raus')}</span>
          </div>
        </div>
      </Feat>

      <Feat wide color="lime" soon title={t('Wochenzeugnis in Euro')} text={t('„17 Stunden erledigt, entspricht etwa 640 € Sachbearbeitung, Modellkosten 23 €.“ So siehst du schwarz auf weiß, was es dir bringt.')}>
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

/* ---------- Hilfe: runder Knopf unten rechts, öffnet ein kurzes Formular ----------
   Anfragen landen in Supabase (Tabelle help_requests, öffentlich nur Einfügen, kein Lesen). Ein verstecktes Feld fängt Bots ab. */
function Help({ close, brand }: { close: () => void; brand: ReactNode }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState('frage');
  const [msg, setMsg] = useState('');
  const [trap, setTrap] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  const ok = /\S+@\S+\.\S+/.test(email.trim()) && msg.trim().length >= 5;
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!ok || state === 'busy') return;
    if (trap) { setState('done'); return; }
    setState('busy');
    try {
      if (!sb) throw new Error('no backend');
      const { error } = await sb.from('help_requests').insert({ name: name.trim().slice(0, 120) || null, email: email.trim().slice(0, 200), topic, message: msg.trim().slice(0, 4000), lang, page: location.pathname + location.hash });
      if (error) throw error;
      setState('done');
    } catch { setState('error'); }
  }
  return (
    <div className="auth help" role="dialog" aria-modal="true" aria-labelledby="h-title">
      <button className="close" onClick={close} aria-label={t('Schließen')}>×</button>
      <div className="auth-brand">{brand}</div>
      {state === 'done' ? (
        <div className="help-done">
          <h3 id="h-title">{t('Danke, ist angekommen')}</h3>
          <p className="sub">{t('Wir melden uns per E-Mail bei dir, meist innerhalb eines Werktags.')}</p>
          <button className="btn relief block lg" onClick={close}>{t('Schließen')}</button>
        </div>
      ) : (
        <form onSubmit={send} noValidate>
          <h3 id="h-title">{t('Brauchst du Hilfe?')}</h3>
          <p className="sub">{t('Schreib uns kurz, worum es geht. Wir antworten per E-Mail.')}</p>
          <div className="row2">
            <div className="field"><label htmlFor="h-name">{t('Name')}</label><input id="h-name" ref={first} placeholder={t('optional')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={120} /></div>
            <div className="field"><label htmlFor="h-email">{t('E-Mail')}</label><input id="h-email" type="email" inputMode="email" placeholder={t('name@beispiel.de')} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={200} required /></div>
          </div>
          <div className="field">
            <label htmlFor="h-topic">{t('Worum geht es?')}</label>
            <select id="h-topic" value={topic} onChange={(e) => setTopic(e.target.value)}>
              <option value="frage">{t('Frage zu Plush')}</option>
              <option value="einrichtung">{t('Hilfe bei der Einrichtung')}</option>
              <option value="lizenz">{t('Lizenz und Bezahlung')}</option>
              <option value="fehler">{t('Etwas funktioniert nicht')}</option>
              <option value="sonstiges">{t('Etwas anderes')}</option>
            </select>
          </div>
          <div className="field"><label htmlFor="h-msg">{t('Nachricht')}</label><textarea id="h-msg" rows={5} placeholder={t('Was hast du vor, und wo hakt es?')} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={4000} required /></div>
          <input className="help-trap" tabIndex={-1} autoComplete="off" aria-hidden="true" value={trap} onChange={(e) => setTrap(e.target.value)} name="website" />
          {state === 'error' && <p className="help-err" role="alert">{t('Das hat nicht geklappt. Versuch es bitte gleich noch einmal.')}</p>}
          <button className="btn relief block lg" disabled={!ok || state === 'busy'}>{state === 'busy' ? t('Wird gesendet …') : t('Absenden')}</button>
        </form>
      )}
    </div>
  );
}

function Landing() {
  usePeeks();
  const [view, setView] = useState<View | 'connect' | 'help' | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [buyErr, setBuyErr] = useState('');
  const [buying, setBuying] = useState(false);
  const buy = () => { setBuying(true); setBuyErr(''); buyLicense().catch((e: Error) => { setBuyErr(e.message); setBuying(false); }); };
  const page = location.pathname.replace(/\/+$/, '');
  const [endHappy, setEndHappy] = useState(false);

  useEffect(() => {
    if (!/^\/(blog|guides)/.test(page)) document.title = `Plush · ${t('KI-Mitarbeiter für Alltag und Arbeit')}`; // Blog setzt Titel selbst
    void sb?.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
    const h = location.hash;
    if (h === '#login' || h === '#connect') connect();
    if (h === '#signup') location.replace('/install');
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
    history.replaceState(null, '', v === 'login' ? '#login' : '#signup');
  }
  function connect() { setView('connect'); history.replaceState(null, '', '#connect'); }
  function close() { setView(null); history.replaceState(null, '', location.pathname + location.search); }
  const cta = (v: 'login' | 'register') => ({ type: 'button' as const, onClick: () => open(v) });

  return (
    <>
      <a className="skip" href="#content">{t('Zum Inhalt springen')}</a>
      <header className="top">
        <div className="top-in">
          <a href={page ? '/' : '#'} className="home" aria-label={t('Plush, nach oben')}><Brand /></a>
          <nav aria-label={t('Seiten')}>
            <a href="/#features">{t('Funktionen')}</a>
            <a href="/#pricing">{t('Preise')}</a><a href="/install">{t('Installieren')}</a><a href="/guides">{t('Anleitungen')}</a><a href="/blog">Blog</a>
          </nav>
          <div className="top-cta">
            <LangSwitch />
            {signedIn ? <a className="btn dark sm" href={APP}>{t('Zur App')}</a> : <>
              <button className="btn light sm" type="button" onClick={connect}>{t('Verbinden')}</button>
              <a className="btn dark sm" href="/install">{t('Loslegen')}</a>
            </>}
          </div>
        </div>
      </header>

      {page === '/blog' || page.startsWith('/blog/') ? <main id="content"><BlogPage path={page} /></main> : page === '/guides' || page.startsWith('/guides/') ? <main id="content"><GuidesPage path={page} /></main> : page === '/license' || page === '/install' || page === '/imprint' || page === '/privacy' || page === '/terms' ? <main id="content">{page === '/license' ? <LicensePage /> : page === '/install' ? <InstallPage /> : page === '/imprint' ? <Impressum /> : page === '/privacy' ? <Datenschutz /> : <Lizenzbedingungen />}</main> : <main id="content">
        <section className="band hero" aria-labelledby="h-hero">
          <div className="frame">
            {/* Breit: Aussage links, Live-Demo rechts, beides im ersten Bildschirm. Schmal: untereinander. */}
            <div className="hero-grid">
              <div className="hero-head">
                <p className="kicker">{t('Dein eigenes KI-Team, auf deinem Server')}</p>
                <h1 id="h-hero">{t('Du sagst, was zu tun ist.')}<br /><em>{t('Dein Agent erledigt es.')}</em></h1>
                <p className="lede">{t('Plush gibt dir Agenten, die wie Mitarbeiter arbeiten: Sie lesen Mails, planen Termine und kümmern sich um Verträge, privat genauso wie im Job. Bevor etwas rausgeht, fragen sie dich.')}</p>
                <div className="cta">
                  <a className="btn dark" href="/install">{t('Loslegen')}</a>
                  <a className="btn light" href="#pricing">{t('Preise ansehen')}</a>
                </div>
                <ul className="facts" aria-label={t('Auf einen Blick')}>
                  {FACTS.map((f) => <li key={f}>{f}</li>)}
                </ul>
              </div>
              <AppDemo />
            </div>
          </div>
        </section>

        <section className="band" id="features" aria-labelledby="h-feat">
          <div className="frame feat-sec">
            <div className="sec-head">
              <p className="kicker">{t('Funktionen')}</p>
              <h2 id="h-feat">{t('Was deine Agenten können')}</h2>
            </div>
            <Features />
            <p className="note">{t('Alle Szenen mit ausgedachten Daten. Mit „bald“ markierte Funktionen sind in Arbeit.')}</p>
            {/* Verspielter Verweis auf die optionalen Extras der Installationsseite */}
            <a className="way-more" href="/install#more">{t('und noch viiiel mehr…')}<span aria-hidden="true">→</span></a>
          </div>
        </section>

        <section className="band why-one" id="why" aria-labelledby="h-why">
          <div className="frame">
            <FloatingLogos />
            <p className="kicker">{t('Warum Plush')}</p>
            <h2 id="h-why">{t('Kein Werkzeugkasten.')}<br /><em>{t('Ein Team, das du einarbeitest.')}</em></h2>
            {/* Plüsch steht ganz über der Kante des Abschnitts, Augen folgen dem Zeiger */}
            <div className="why-peek"><Peek color="rose" look="0,-1.2" whole /></div>
          </div>
        </section>

        <section className="band" id="pricing" aria-labelledby="h-price">
          <div className="frame price">
            <div className="price-head">
              <div>
                <p className="kicker">{t('Preise')}</p>
                <h2 id="h-price">{t('Scheiß auf Abos. Einmal zahlen, fertig.')}</h2>
              </div>
            </div>
            <div className="plans one">
              <div className="price-stage">
              <article className="plan hot">
                <div className="plan-main">
                  <h3>{t('Lizenz')}</h3><p className="for">{t('Ein Preis, egal ob für dich allein oder für ein ganzes Team.')}</p>
                  <p className="amt"><b>{t('10 €')}</b> <span>{t('einmalig')}</span> <span className="beta">{t('Beta-Preis')}</span></p>
                  <p className="setup">{t('Unbefristet für deine Installation, 1 Jahr Updates inklusive.')}</p>
                  <button className="btn wide dark" type="button" onClick={buy} disabled={buying}>{buying ? t('Einen Moment …') : t('Lizenz kaufen')}</button>
                  {buyErr && <p className="setup err-text" role="alert">{buyErr}</p>}
                </div>
                <div className="plan-incl">
                  <p className="incl-h">{t('Drin ist')}</p>
                  <ul>{LICENSE_ITEMS.map((it, i) => <li key={it} style={{ '--i': i } as CSSProperties}>{it}</li>)}</ul>
                </div>
              </article>
              </div>
            </div>
            <p className="note">{t('Den Lizenzschlüssel bekommst du direkt nach dem Kauf. Server und Claude zahlst du direkt bei deinem Anbieter.')}</p>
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
                <h2 id="h-end">{t('Fang mit einer Sache an,')}<br /><em>{t('die dich nervt.')}</em></h2>
                <p>{t('Ein Agent, ein Ablauf: Kündigungen, Termine, Anfragen. Du gibst frei, und er lernt mit jeder Antwort dazu.')}</p>
                <a className="btn" href="/install" onPointerEnter={() => setEndHappy(true)} onPointerLeave={() => setEndHappy(false)}
                  onFocus={() => setEndHappy(true)} onBlur={() => setEndHappy(false)}>{t('Loslegen')}</a>
              </div>
            </div>
          </div>
        </section>
      </main>}

      <footer className="foot">
        <div className="foot-in">
          <span className="foot-brand">{'plush'} · © {new Date().getFullYear()}</span>
          <nav aria-label={t('Fußzeile')}>
            <a href="/#features">{t('Funktionen')}</a><a href="/#pricing">{t('Preise')}</a><a href="/install">{t('Installieren')}</a><a href="/guides">{t('Anleitungen')}</a><a href="/blog">Blog</a><a href="/license">{t('Lizenz')}</a>
            {legalReady && <><a href="/imprint">{t('Impressum')}</a><a href="/privacy">{t('Datenschutz')}</a><a href="/terms">{t('Lizenzbedingungen')}</a></>}
            {signedIn ? <a href={APP}>{t('Zur App')}</a> : <button type="button" className="foot-link" onClick={connect}>{t('Verbinden')}</button>}
          </nav>
        </div>
      </footer>

      <button type="button" className={`help-fab ${view ? 'hide' : ''}`} onClick={() => setView('help')} aria-haspopup="dialog">
        <span className="help-q" aria-hidden="true">?</span>{t('Hilfe nötig?')}
      </button>

      <div className={`modal ${view ? 'open' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }} aria-hidden={!view}>
        {view === 'connect' ? <Connect close={close} brand={<Brand />} /> : view === 'help' ? <Help close={close} brand={<Brand />} /> : view && <Auth view={view} setView={setView} close={close} />}
      </div>
    </>
  );
}

/** Seit 30.11. sind alle Anker englisch. Alte Links (Mails, Lesezeichen, install.sh) auf den neuen Anker umlenken. */
const OLD_HASH: Record<string, string> = {
  funktionen: 'features', preise: 'pricing', warum: 'why', inhalt: 'content', anmelden: 'login', verbinden: 'connect', registrieren: 'signup',
  wege: 'paths', einrichten: 'setup', bedienen: 'updates', 'update-jahr': 'update-year', 'apps-mobil': 'phone-and-mac',
};
const OLD_GUIDE_HASH: Record<string, string> = { apps: 'connect-apps', mail: 'agent-email', anrufe: 'phone-calls' };
(() => {
  const h = decodeURIComponent(location.hash.slice(1));
  if (/^\/install\/?$/.test(location.pathname) && OLD_GUIDE_HASH[h]) return location.replace('/guides/' + OLD_GUIDE_HASH[h]);
  const n = OLD_HASH[h];
  if (!n) return;
  history.replaceState(null, '', location.pathname + location.search + '#' + n);
  // Inhalt entsteht erst mit React: danach zum Anker scrollen.
  setTimeout(() => document.getElementById(n)?.scrollIntoView(), 300);
})();

createRoot(document.getElementById('root')!).render(<Landing />);

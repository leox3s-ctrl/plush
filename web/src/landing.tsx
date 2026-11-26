import { useEffect, useState, type PointerEvent as RPointerEvent } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/schibsted-grotesk';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles.css';
import './landing.css';
import { Bot, Icon, type Shape } from './ui';
import { HomeDots } from './homebg';
import type { Status } from './api';

/* Öffentliche Startseite für Unternehmen: Kopf mit Live-Vorschau, Einsatzbereiche je Abteilung,
   Kontrolle & Sicherheit, Verbindungen, Abschluss. Gleiche Tokens und Figuren wie die App. */

const APP = '/app';
const calm = () => document.documentElement.dataset.motion === 'calm' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Inhalte ---------- */

const ROTATE = ['Vertrieb', 'Kundenservice', 'Marketing', 'Backoffice', 'Recruiting'];

type Agent = { name: string; role: string; color: string; shape: Shape };
const TEAM: Agent[] = [
  { name: 'Lea', role: 'Vertrieb', color: 'ember', shape: 'nut' },
  { name: 'Max', role: 'Kundenservice', color: 'sky', shape: 'washer' },
  { name: 'Ida', role: 'Marketing', color: 'mint', shape: 'block' },
  { name: 'Ben', role: 'Buchhaltung', color: 'violet', shape: 'nut' },
];

/** Was die Vorschau nacheinander zeigt: wer arbeitet, wer eine Freigabe braucht, was im Log landet. */
const SCRIPT = [
  { busy: 0, ask: 1, appr: { what: 'Max möchte eine Antwort senden', to: 'service@kunde-gmbh.de', subj: 'Re: Lieferung KW 12', body: 'Guten Tag Herr Albers, Ihre Lieferung ist unterwegs und kommt am Donnerstag …' }, log: 'recherchiert 20 Maschinenbauer in Baden-Württemberg' },
  { busy: 2, ask: 3, appr: { what: 'Ben möchte eine Zahlungserinnerung senden', to: 'buchhaltung@beispiel.de', subj: 'Rechnung 2026-118', body: 'Guten Tag, unsere Rechnung vom 2. März ist noch offen. Anbei eine Kopie …' }, log: 'Redaktionsplan für nächste Woche in Notion' },
  { busy: 1, ask: 0, appr: { what: 'Lea möchte 14 Leads ins CRM übernehmen', to: 'Pipedrive', subj: 'Pipeline „Neukunden Süd“', body: '14 Firmen mit Ansprechpartner, Branche und Größe, Dubletten bereits entfernt …' }, log: 'beantwortet 9 Anfragen aus dem Postfach' },
  { busy: 3, ask: 2, appr: { what: 'Ida möchte einen Beitrag veröffentlichen', to: 'LinkedIn · Firmenseite', subj: 'Messe-Rückblick', body: 'Drei Tage, über 200 Gespräche und eine Erkenntnis: Unsere Kunden wollen …' }, log: 'gleicht 37 Belege mit dem Konto ab' },
];

type Case = { key: string; label: string; icon: string; agent: Agent; lead: string; tasks: string[]; flow: [string, string, string, string]; logos: string[] };
const CASES: Case[] = [
  { key: 'sales', label: 'Vertrieb', icon: 'tag', agent: TEAM[0], lead: 'Mehr Zeit für Gespräche, weniger für Recherche und Pflege.',
    tasks: ['Zielkunden recherchieren und im CRM anlegen', 'Nachfass-Mails nach Terminen vorbereiten', 'Wöchentlicher Pipeline-Bericht an die Geschäftsführung'],
    flow: ['„Finde 20 Maschinenbauer in BW, 50 bis 200 Mitarbeitende“', 'recherchiert im Web, prüft Dubletten', '14 neue Leads ins CRM übernehmen?', 'In Pipedrive angelegt, Wiedervorlage gesetzt'],
    logos: ['pipedrive', 'gmail', 'gcal', 'zoom'] },
  { key: 'service', label: 'Kundenservice', icon: 'inbox', agent: TEAM[1], lead: 'Schnelle Antworten, ohne dass dein Team im Postfach versinkt.',
    tasks: ['Anfragen sortieren und Antworten aus eurem Wissen vorbereiten', 'Dringendes sofort per Telegram melden', 'Wiederkehrende Fragen ins Wiki übernehmen'],
    flow: ['Neue Mail: „Wo bleibt meine Lieferung?“', 'liest Bestellung und Versandstatus', 'Antwort an Kunde senden?', 'Gesendet, Vorgang in Slack dokumentiert'],
    logos: ['gmail', 'slack', 'notion', 'whatsapp'] },
  { key: 'marketing', label: 'Marketing', icon: 'spark', agent: TEAM[2], lead: 'Ein Redaktionsplan, der sich nicht von selbst vergisst.',
    tasks: ['Beiträge und Newsletter in eurem Ton entwerfen', 'Grafiken aus Canva-Vorlagen füllen', 'Kennzahlen jeden Montag zusammenfassen'],
    flow: ['Dauerauftrag: jeden Montag, 8 Uhr', 'entwirft drei Beiträge zur Messe', 'Beitrag auf LinkedIn veröffentlichen?', 'Geplant für Dienstag, 9 Uhr'],
    logos: ['canva', 'buffer', 'brevo', 'wordpress'] },
  { key: 'backoffice', label: 'Backoffice', icon: 'file', agent: TEAM[3], lead: 'Belege, Rechnungen und Fristen im Griff, ohne Excel-Marathon.',
    tasks: ['Offene Posten prüfen und Zahlungserinnerungen vorbereiten', 'Belege dem Konto zuordnen', 'Verträge und Fristen im Blick behalten'],
    flow: ['Dauerauftrag: jeden Freitag', 'prüft 37 Belege und 6 offene Rechnungen', '2 Zahlungserinnerungen senden?', 'Gesendet, Liste in Drive abgelegt'],
    logos: ['qonto', 'xero', 'stripe', 'gdrive'] },
  { key: 'recruiting', label: 'Recruiting', icon: 'user', agent: { name: 'Mia', role: 'Recruiting', color: 'amber', shape: 'washer' }, lead: 'Von der Stellenanzeige bis zum Termin, ohne Copy-and-paste.',
    tasks: ['Stellenanzeigen aus dem Briefing schreiben', 'Passende Kandidaten mit Mandatswerk finden', 'Gesprächstermine abstimmen und vorbereiten'],
    flow: ['„Wir suchen eine Teamleitung Logistik“', 'erstellt Suchprofil, sichtet Kandidaten', 'Shortlist mit 8 Profilen an den Kunden?', 'Shortlist geteilt, Termine angefragt'],
    logos: ['mandatswerk', 'linkedin', 'calendly', 'gcal'] },
];

const TRUST = [
  { i: 'shield', t: 'Nichts geht ungeprüft raus', d: 'Mails, Beiträge, Zahlungen: Alles, was euer Unternehmen nach außen vertritt, wartet auf eine Freigabe.' },
  { i: 'user', t: 'Rollen und Rechte', d: 'Admins steuern Modelle, Verbindungen und Tresor. Mitglieder geben Aufträge und entscheiden Freigaben.' },
  { i: 'runs', t: 'Lückenlos nachvollziehbar', d: 'Jeder Schritt steht im Log, mit Namen: wer was beauftragt, freigegeben oder abgelehnt hat.' },
  { i: 'server', t: 'Auf eurem Server', d: 'Teamwerk läuft auf eurer Infrastruktur. Zugangsdaten liegen im Tresor auf dem Server, nie im Browser.' },
  { i: 'laptop', t: 'Abgeschottet arbeiten', d: 'Jeder Agent hat einen eigenen Rechner in einer Sandbox und sieht nur seinen Arbeitsordner.' },
  { i: 'clock', t: 'Rund um die Uhr', d: 'Daueraufträge laufen nach Zeitplan oder per Webhook, auch nachts und am Wochenende.' },
];

const LOGOS: [string, string][] = [
  ['gmail', 'Gmail'], ['gcal', 'Google Kalender'], ['gdrive', 'Google Drive'], ['notion', 'Notion'], ['slack', 'Slack'], ['pipedrive', 'Pipedrive'],
  ['qonto', 'Qonto'], ['xero', 'Xero'], ['stripe', 'Stripe'], ['canva', 'Canva'], ['brevo', 'Brevo'], ['buffer', 'Buffer'],
  ['linkedin', 'LinkedIn'], ['zoom', 'Zoom'], ['calendly', 'Calendly'], ['whatsapp', 'WhatsApp Business'], ['wordpress', 'WordPress'], ['mandatswerk', 'Mandatswerk'],
];

/* ---------- Hilfen ---------- */

/** Blendet .rv-Elemente beim Hineinscrollen ein. */
function useReveal() {
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>('.rv')];
    if (calm()) { els.forEach((e) => e.classList.add('in')); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
}

function useTick(ms: number, paused = false) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (paused || calm()) return;
    const t = setInterval(() => setN((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms, paused]);
  return [n, setN] as const;
}

/** Lichtkegel, der dem Zeiger über eine Karte folgt. */
const spot = (e: RPointerEvent<HTMLElement>) => {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
};

function ThemeToggle() {
  const dark = () => (document.documentElement.dataset.theme ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')) === 'dark';
  const [isDark, setDark] = useState(dark);
  const flip = () => {
    const next = isDark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('tw-theme', next); } catch { /* privat-modus */ }
    setDark(!isDark);
  };
  return (
    <button className="lp-icon" onClick={flip} aria-label={isDark ? 'Helles Design' : 'Dunkles Design'} title={isDark ? 'Helles Design' : 'Dunkles Design'}>
      <Icon n={isDark ? 'sun' : 'moon'} size={17} />
    </button>
  );
}

/* ---------- Kopf ---------- */

function Rotator() {
  const [n] = useTick(2400);
  const word = ROTATE[n % ROTATE.length];
  return <span className="lp-rot" aria-live="off"><span key={word}>{word}.</span></span>;
}

/** Ein Ausschnitt der App, der von selbst arbeitet: Log läuft, Freigaben kommen und werden erteilt. */
function Preview() {
  const [n] = useTick(1500);
  const step = Math.floor(n / 4);            // alle 6 s eine neue Szene
  const phase = n % 4;                       // 0–2 wartet, 3 freigegeben
  const s = SCRIPT[step % SCRIPT.length];
  const approved = phase === 3;
  const logs = Array.from({ length: 3 }, (_, k) => {
    const i = step - k;
    const sc = SCRIPT[((i % SCRIPT.length) + SCRIPT.length) % SCRIPT.length];
    return { id: i, agent: TEAM[sc.busy], text: sc.log, time: `09:${String(12 + ((i % 40) + 40) % 40).padStart(2, '0')}` };
  });
  const status = (i: number): Status => (i === s.busy || (approved && i === s.ask) ? 'running' : i === s.ask ? 'waiting' : 'idle');
  const sub = (i: number) => (i === s.busy ? 'arbeitet …' : i === s.ask ? (approved ? 'sendet …' : 'wartet auf Freigabe') : TEAM[i].role);

  return (
    <div className="lp-win rv" aria-hidden="true">
      <div className="lp-win-bar"><i /><i /><i /><span>teamwerk</span><em className="pill running">live</em></div>
      <div className="lp-win-body">
        <aside className="lp-win-side">
          <div className="label sub">Team</div>
          {TEAM.map((a, i) => (
            <div key={a.name} className={`agent${i === s.ask ? ' on' : ''}`}>
              <Bot color={a.color} shape={a.shape} status={status(i)} size={30} />
              <div className="agent-t"><b>{a.name}</b><small className={status(i) === 'running' ? 'live' : ''}>{sub(i)}</small></div>
            </div>
          ))}
        </aside>
        <div className="lp-win-main">
          <div key={step} className={`lp-appr${approved ? ' done' : ''}`}>
            <div className="lp-appr-h">
              {approved ? <span className="pill ok"><Icon n="check" size={12} />Freigegeben</span> : <span className="pill waiting">Freigabe</span>}
              <small>{s.appr.what}</small>
            </div>
            <dl><dt>An</dt><dd>{s.appr.to}</dd><dt>Betreff</dt><dd>{s.appr.subj}</dd></dl>
            <p>{s.appr.body}</p>
            <div className="row">
              <span className={`btn small${phase === 2 ? ' press' : ''}`}>{approved ? 'Freigegeben' : 'Freigeben'}</span>
              <span className="btn small ghost">Ändern</span>
            </div>
          </div>
          <div className="lp-log">
            {logs.map((l) => (
              <div key={l.id}><time>{l.time}</time><span className="pill">{l.agent.name}</span><span>{l.text}</span></div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- Einsatzbereiche ---------- */

function Cases() {
  const [hold, setHold] = useState(false);
  const [n, setN] = useTick(7000, hold);
  const c = CASES[n % CASES.length];
  const pick = (i: number) => setN(i + Math.floor(n / CASES.length) * CASES.length);
  return (
    <section id="einsatz" className="lp-sec">
      <div className="lp-head rv"><span className="lp-kicker">Einsatzbereiche</span><h2>Wo Teamwerk in deinem Unternehmen mit anpackt</h2>
        <p>Jede Abteilung bekommt Agenten mit eigener Rolle, eigenem Wissen und Zugriff nur auf die Werkzeuge, die sie braucht.</p></div>
      <div className="lp-cases rv" onPointerEnter={() => setHold(true)} onPointerLeave={() => setHold(false)}
        onFocus={() => setHold(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHold(false); }}>
        <div className="lp-tabs" role="tablist" aria-label="Einsatzbereiche" onKeyDown={(e) => {
          // Pfeiltasten wechseln den Bereich, wie bei Tabs üblich.
          const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (!d) return;
          e.preventDefault();
          const i = (CASES.indexOf(c) + d + CASES.length) % CASES.length;
          pick(i); (e.currentTarget.children[i] as HTMLElement | undefined)?.focus();
        }}>
          {CASES.map((x, i) => (
            <button key={x.key} role="tab" aria-selected={x === c} tabIndex={x === c ? 0 : -1} className={x === c ? 'on' : ''} onClick={() => pick(i)}>
              <Icon n={x.icon} size={16} /><span>{x.label}</span>
              {x === c && <i key={n} className={`lp-prog${hold ? ' held' : ''}`} />}
            </button>
          ))}
        </div>
        <div key={c.key} className="lp-case" role="tabpanel">
          <div className="lp-case-info">
            <div className="lp-case-who"><Bot color={c.agent.color} shape={c.agent.shape} status="running" size={44} /><div><b>{c.agent.name}</b><small>{c.agent.role}</small></div></div>
            <h3>{c.lead}</h3>
            <ul>{c.tasks.map((t, i) => <li key={t} style={{ ['--d' as any]: `${0.1 + i * 0.08}s` }}><Icon n="check" size={15} />{t}</li>)}</ul>
            <div className="lp-case-logos">{c.logos.map((l) => <img key={l} src={`/logos/${l}.png`} alt="" width={22} height={22} />)}</div>
          </div>
          <ol className="lp-flow">
            {c.flow.map((f, i) => (
              <li key={i} style={{ ['--d' as any]: `${0.25 + i * 0.55}s` }} className={`f${i}`}>
                <span className="lp-flow-dot">{i === 3 ? <Icon n="check" size={13} /> : i + 1}</span>
                <div><small>{['Auftrag', `${c.agent.name} arbeitet`, 'Freigabe', 'Erledigt'][i]}</small><span>{f}</span></div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/* ---------- Seite ---------- */

function Landing() {
  useReveal();
  return (
    <div className="lp">
      <HomeDots />
      <header className="lp-nav">
        <a className="lp-brand" href="#top" aria-label="Teamwerk"><Bot color="ember" shape="nut" size={30} /><b>Teamwerk</b></a>
        <nav className="lp-links">
          <a href="#einsatz">Einsatzbereiche</a>
          <a href="#sicherheit">Sicherheit</a>
          <ThemeToggle />
          <a className="btn small" href={APP}>Anmelden</a>
        </nav>
      </header>

      <main id="top">
        <section className="lp-hero">
          <span className="lp-eyebrow"><span className="dot ok" />KI-Mitarbeiter für Unternehmen</span>
          <h1>Dein KI-Team für<br /><Rotator /></h1>
          <p>Teamwerk übernimmt die Routinearbeit, die jeden Tag Stunden frisst: recherchieren, Mails beantworten, Daten pflegen, Berichte schreiben. Dein Team entscheidet, was rausgeht.</p>
          <div className="lp-cta-row">
            <a className="btn" href={APP}>Jetzt starten<Icon n="arrow" size={16} /></a>
            <a className="btn ghost" href="#einsatz">Einsatzbereiche ansehen</a>
          </div>
          <small className="lp-fine">Läuft mit eurem Claude-Abo oder API-Key</small>
          <Preview />
        </section>

        <Cases />

        <section id="sicherheit" className="lp-sec">
          <div className="lp-head rv"><span className="lp-kicker">Kontrolle & Sicherheit</span><h2>KI, der du dein Unternehmen anvertrauen kannst</h2></div>
          <div className="lp-feat">
            {TRUST.map((f, i) => (
              <article key={f.t} className="lp-card rv" style={{ ['--d' as any]: `${(i % 3) * 0.08}s` }} onPointerMove={spot}>
                <span className="lp-ic"><Icon n={f.i} size={18} /></span><h3>{f.t}</h3><p>{f.d}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-logos rv" aria-label="Verbindungen">
          <small>Arbeitet mit den Werkzeugen, die ihr schon nutzt</small>
          <div className="lp-marquee">
            <div className="lp-track">
              {[...LOGOS, ...LOGOS].map(([k, name], i) => (
                <span key={i} className="lp-logo" aria-hidden={i >= LOGOS.length}><img src={`/logos/${k}.png`} alt="" width={22} height={22} loading="lazy" />{name}</span>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-final rv">
          <div className="lp-final-bots" aria-hidden="true">
            {TEAM.map((a, i) => <span key={a.name} style={{ ['--d' as any]: `${i * 0.18}s` }}><Bot color={a.color} shape={a.shape} status={i === 1 ? 'running' : 'idle'} size={i === 1 ? 48 : 36} /></span>)}
          </div>
          <h2>Stell dein erstes KI-Team ein</h2>
          <p>Klein anfangen, mit einer Abteilung und einem Agenten. Wachsen, sobald es sich lohnt.</p>
          <a className="btn" href={APP}>Jetzt starten<Icon n="arrow" size={16} /></a>
        </section>
      </main>

      <footer className="lp-foot">
        <span><Bot color="ember" shape="nut" size={18} />Teamwerk</span>
        <small>© {new Date().getFullYear()}</small>
      </footer>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Landing />);

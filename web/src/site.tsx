import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { t, lang } from './i18n';
import { legalReady } from './legal';
import { HetznerSetup, KEY_HANDOFF } from './hetzner';

/* Selbst hosten auf useplush.com: Lizenz kaufen (/lizenz), Anleitung (/installieren) und „Mit deinem Plush verbinden“.
   Plush läuft beim Kunden (Docker-Image, web/public/install.sh), diese Seiten verkaufen nur den Schlüssel und zeigen den Weg. */

export const INSTALL_CMD = 'curl -fsSL https://useplush.com/install.sh | sudo bash';
export const INSTALL_CMD_MAC = 'curl -fsSL https://useplush.com/install.sh | bash';

/** Polar-Bezahlseite öffnen (api/license.ts). */
export async function buyLicense(): Promise<void> {
  const r = await fetch('/api/license', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang }) });
  const j = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!r.ok || !j.url) throw new Error(j.error || t('Der Kauf ist gerade nicht möglich. Versuch es später noch einmal.'));
  location.href = j.url;
}

/** Code zum Kopieren. */
export function Cmd({ children }: { children: string }) {
  const [ok, setOk] = useState(false);
  const copy = () => { void navigator.clipboard?.writeText(children).then(() => { setOk(true); setTimeout(() => setOk(false), 1600); }); };
  return (
    <div className="cmd">
      <code>{children}</code>
      <button type="button" onClick={copy} aria-label={t('Kopieren')}>{ok ? t('Kopiert') : t('Kopieren')}</button>
    </div>
  );
}

// ---------- Mit deinem Plush verbinden ----------

const RECENT = 'tw-servers';
const recent = (): string[] => { try { return (JSON.parse(localStorage.getItem(RECENT) || '[]') as string[]).slice(0, 5); } catch { return []; } };
/** „plush.firma.de“ → https://plush.firma.de; localhost ohne https. */
export function normalizeServer(raw: string): string | null {
  let s = raw.trim().replace(/\/+$/, '').replace(/\/app$/, '');
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(s) ? 'http://' : 'https://') + s;
  try { const u = new URL(s); return u.origin; } catch { return null; }
}

export function Connect({ close, brand }: { close: () => void; brand: ReactNode }) {
  const [addr, setAddr] = useState('');
  const [err, setErr] = useState('');
  const list = recent();
  const go = (raw: string) => {
    const o = normalizeServer(raw);
    if (!o) return setErr(t('Das sieht nicht nach einer Adresse aus, z. B. plush.firma.de.'));
    try { localStorage.setItem(RECENT, JSON.stringify([o, ...list.filter((x) => x !== o)].slice(0, 5))); } catch { /* privat-modus */ }
    location.assign(`${o}/app`);
  };
  const submit = (e: FormEvent) => { e.preventDefault(); go(addr); };
  return (
    <div className="auth" role="dialog" aria-modal="true" aria-labelledby="c-title">
      <button className="close" onClick={close} aria-label={t('Schließen')}>×</button>
      <div className="auth-brand">{brand}</div>
      <h3 id="c-title">{t('Mit deinem Plush verbinden')}</h3>
      <p className="sub">{t('Plush läuft auf deinem eigenen Server oder Mac. Gib die Adresse ein, die dir die Installation gezeigt hat.')}</p>
      <form onSubmit={submit} noValidate>
        {err && <p className="note err">{err}</p>}
        <div className="field"><label htmlFor="c-addr">{t('Adresse')}</label>
          <input id="c-addr" value={addr} onChange={(e) => { setAddr(e.target.value); setErr(''); }} placeholder="plush.firma.de" autoFocus autoCapitalize="off" autoCorrect="off" spellCheck={false} inputMode="url" />
        </div>
        <button className="btn relief block lg" disabled={!addr.trim()}>{t('Verbinden')}</button>
      </form>
      {list.length > 0 && <div className="recent"><p>{t('Zuletzt verbunden')}</p>{list.map((o) => <button key={o} type="button" onClick={() => go(o)}>{o.replace(/^https?:\/\//, '')}</button>)}</div>}
      <p className="alt">{t('Noch kein Plush?')} <a href="/installieren">{t('So installierst du es')}</a></p>
    </div>
  );
}

// ---------- Kleines Plüsch zum Hinstellen: Fell aus /fell, Augen als SVG, eine Pfote winkt ----------
// mood: idle (blinzelt) | happy (Augen als Bögen). wave: rechte Pfote winkt. Rein dekorativ.
export function Plushie({ color = 'amber', size = 40, wave = true, mood = 'idle', className = '' }: { color?: string; size?: number; wave?: boolean; mood?: 'idle' | 'happy'; className?: string }) {
  const fur = `/fell/${color}-fluffy.webp`;
  return (
    <span className={`plushie ${wave ? 'waving' : ''} ${className}`} data-mood={mood} aria-hidden="true"
      style={{ '--size': `${size}px`, '--fur': `url(${fur})` } as CSSProperties}>
      <span className="pl-body">
        <img src={fur} alt="" draggable={false} />
        <svg viewBox="0 0 40 40">
          <g className="pl-open"><ellipse cx="15.4" cy="21" rx="2.5" ry="3.6" /><ellipse cx="24.6" cy="21" rx="2.5" ry="3.6" /></g>
          <path className="pl-happy" d="M12.7 22 q2.7 -3.4 5.4 0 M21.9 22 q2.7 -3.4 5.4 0" />
          <g className="pl-cheeks"><ellipse cx="10.8" cy="26.4" rx="2.6" ry="1.6" /><ellipse cx="29.2" cy="26.4" rx="2.6" ry="1.6" /></g>
        </svg>
      </span>
      <span className="pl-paw pl-paw-l" />
      <span className="pl-paw pl-paw-r" />
    </span>
  );
}

// ---------- Konfetti nach dem Kauf: ein Canvas über der Seite, fällt einmal und räumt sich selbst weg ----------
const CONFETTI = ['#fc964c', '#f6d8e0', '#d6e7f7', '#d3efe2', '#f7e5c6', '#cfece8', '#e3efca', '#8a3d0c'];
export function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const c = ref.current;
    if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'calm') { setDone(true); return; }
    const ctx = c.getContext('2d')!;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const size = () => { c.width = innerWidth * dpr; c.height = innerHeight * dpr; };
    size(); addEventListener('resize', size);
    const W = () => innerWidth, H = () => innerHeight;
    // Zwei Schübe von links und rechts unten, einer von oben in der Mitte.
    const burst = (n: number, x: number, y: number, ang: number, spread: number, speed: number) => Array.from({ length: n }, () => {
      const a = ang + (Math.random() - 0.5) * spread, v = speed * (0.55 + Math.random() * 0.6);
      return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: 6 + Math.random() * 6, h: 4 + Math.random() * 8, r: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.3,
        c: CONFETTI[(Math.random() * CONFETTI.length) | 0], round: Math.random() < 0.25, t: 0 };
    });
    const parts = [...burst(70, 0, H() * 0.75, -Math.PI / 3.2, 0.9, 17), ...burst(70, W(), H() * 0.75, -Math.PI + Math.PI / 3.2, 0.9, 17), ...burst(60, W() / 2, -10, Math.PI / 2, 1.6, 6)];
    let raf = 0; const t0 = performance.now();
    const tick = (now: number) => {
      const age = now - t0;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W(), H());
      for (const p of parts) {
        p.vy += 0.32; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.scale(1, Math.cos(p.r * 1.7));
        ctx.globalAlpha = Math.max(0, Math.min(1, (4200 - age) / 900)); ctx.fillStyle = p.c;
        if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2.4, 0, 6.3); ctx.fill(); } else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (age < 4200) raf = requestAnimationFrame(tick); else setDone(true);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); };
  }, []);
  return done ? null : <canvas ref={ref} className="confetti" aria-hidden="true" />;
}

// ---------- /lizenz: kaufen und Schlüssel abholen ----------

type KeyState = { state: 'paid'; key: string; email?: string } | { state: 'open' | 'expired' } | { error: string };

export function LicensePage() {
  const session = new URLSearchParams(location.search).get('checkout_id');
  const [res, setRes] = useState<KeyState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!session) return;
    let n = 0, off = false;
    // Polar meldet die Zahlung manchmal erst Sekunden nach der Rückkehr: kurz nachfragen.
    const load = () => void fetch(`/api/license?checkout_id=${encodeURIComponent(session)}`).then((r) => r.json()).then((j: KeyState) => {
      if (off) return;
      setRes(j);
      if ('state' in j && j.state === 'paid') try { sessionStorage.setItem(KEY_HANDOFF, j.key); } catch { /* privat-modus */ }
      if ('state' in j && j.state === 'open' && ++n < 20) setTimeout(load, 3000);
    }, () => !off && setRes({ error: t('Der Schlüssel ließ sich gerade nicht laden. Lade die Seite neu.') }));
    load();
    return () => { off = true; };
  }, [session]);
  const buy = () => { setBusy(true); setErr(''); buyLicense().catch((e: Error) => { setErr(e.message); setBusy(false); }); };
  const save = (key: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`${t('Plush-Lizenzschlüssel')}\n\n${key}\n\n${t('Eintragen: Plush öffnen → Lizenzschlüssel eintragen.')}\n${t('Anleitung: {url}', { url: 'https://useplush.com/installieren' })}\n`], { type: 'text/plain' }));
    a.download = t('plush-lizenz.txt'); a.click();
  };

  if (session) return (
    <section className="band doc"><div className="frame doc-in">
      <p className="kicker">{t('Lizenz')}</p>
      {!res && <h1>{t('Einen Moment …')}</h1>}
      {res && 'error' in res && <><h1>{t('Das hat nicht geklappt')}</h1><p className="note">{res.error}</p></>}
      {res && 'state' in res && res.state === 'open' && <><h1>{t('Zahlung wird bestätigt …')}</h1><p className="note">{t('Das dauert meist nur ein paar Sekunden. Die Seite aktualisiert sich von selbst.')}</p></>}
      {res && 'state' in res && res.state === 'expired' && <><h1>{t('Der Kauf ist abgelaufen')}</h1><p className="note">{t('Es wurde nichts abgebucht. Du kannst die Lizenz einfach neu kaufen.')}</p><button className="btn dark" onClick={buy} disabled={busy}>{t('Lizenz kaufen')}</button></>}
      {res && 'state' in res && res.state === 'paid' && <>
        <Confetti />
        <div className="thanks-head">
          <h1>{t('Danke! Hier ist dein Lizenzschlüssel.')}</h1>
          <Plushie color="amber" size={92} mood="happy" className="thanks-plush" />
        </div>
        <p className="lede">{t('Er gilt unbefristet für eine Plush-Installation, Updates sind ein Jahr lang inklusive. Speicher ihn gut ab: Diese Seite ist der einzige Ort, an dem er steht.')}</p>
        <Cmd>{res.key}</Cmd>
        <div className="cta"><button className="btn light" onClick={() => save(res.key)}>{t('Als Datei speichern')}</button><a className="btn dark" href="/installieren">{t('Weiter zur Installation')}</a></div>
        {res.email && <p className="note">{t('Gekauft mit {email}. Die Quittung kommt von Polar per Mail.', { email: res.email })}</p>}
      </>}
    </div></section>
  );

  return (
    <section className="band doc lic"><div className="frame doc-in lic-in">
      <div className="lic-hero">
        <div className="lic-copy">
          <p className="kicker lic-rise" style={{ '--i': 0 } as CSSProperties}>{t('Lizenz')}</p>
          <h1 className="lic-rise" style={{ '--i': 1 } as CSSProperties}>{t('Einmal 10 €,')}<br /><em>{t('für immer deins.')}</em></h1>
          <p className="lede lic-rise" style={{ '--i': 2 } as CSSProperties}>{t('Mit der Lizenz läuft Plush auf deinem eigenen Server oder Mac, für dich allein oder dein ganzes Team. Kein Abo, ein Jahr Updates inklusive.')}</p>
          {err && <p className="note err-text">{err}</p>}
          <div className="cta lic-rise" style={{ '--i': 3 } as CSSProperties}>
            <button className="btn dark lic-buy" onClick={buy} disabled={busy}>{busy ? t('Einen Moment …') : <>{t('Lizenz für 10 € kaufen')} <span className="arrow">→</span></>}</button>
            <a className="btn light" href="/installieren">{t('Erst die Anleitung lesen')}</a>
          </div>
          <p className="lic-safe lic-rise" style={{ '--i': 4 } as CSSProperties}>{t('Sicher bezahlt über Polar · Schlüssel sofort auf dieser Seite')}</p>
          {legalReady && <p className="lic-safe lic-terms">{t('Mit dem Kauf gelten unsere')} <a href="/lizenzbedingungen">{t('Lizenzbedingungen')}</a>. {t('Verkäufer und Rechnungssteller ist Polar.')}</p>}
        </div>
        <LicenseCard />
      </div>

      <ul className="lic-perks">
        {[
          ['∞', t('Einmal zahlen'), t('Kein Abo, nichts zu kündigen. Ein Jahr Updates ist dabei, deine Version läuft danach unbefristet weiter.')],
          ['✦', t('Dein Claude-Abo'), t('Die KI läuft mit deinem Claude Pro oder Max oder einem API-Key. Das zahlst du direkt bei Anthropic.')],
          ['⌂', t('Dein Server oder Mac'), t('Deine Daten bleiben bei dir. Ein kleiner Server kostet ab etwa 5 € im Monat, ein Mac geht auch.')],
        ].map(([icon, h, p], i) => (
          <li key={h} className="lic-perk" style={{ '--i': i } as CSSProperties}><span className="lic-icon" aria-hidden="true">{icon}</span><h3>{h}</h3><p>{p}</p></li>
        ))}
      </ul>

      <div className="lic-steps">
        <h2>{t('So geht es weiter')}</h2>
        <ol>
          <li style={{ '--i': 0 } as CSSProperties}><b>{t('Bezahlen')}</b><span>{t('Kurz und sicher über Polar.')}</span></li>
          <li style={{ '--i': 1 } as CSSProperties}><b>{t('Schlüssel abholen')}</b><span>{t('Er erscheint direkt danach hier. Speicher ihn als Datei.')}</span></li>
          <li style={{ '--i': 2 } as CSSProperties}><b>{t('Plush einrichten')}</b><span>{t('Installieren, Schlüssel eintragen, fertig. Etwa 15 Minuten.')}</span></li>
        </ol>
      </div>
    </div></section>
  );
}

/** Die Lizenz als Karte: schwebt, kippt mit dem Zeiger, ein Glanz läuft darüber, oben schaut ein Plüsch drüber und winkt. */
function LicenseCard() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches || !matchMedia('(hover: hover)').matches) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      el.style.setProperty('--rx', `${(-y * 10).toFixed(2)}deg`); el.style.setProperty('--ry', `${(x * 14).toFixed(2)}deg`);
      el.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(1)}%`);
    };
    const leave = () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerleave', leave);
    return () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); };
  }, []);
  return (
    <div className="lic-stage" aria-hidden="true">
      <div className="lic-float">
        <div className="lic-card" ref={ref}>
          <Plushie color="amber" size={92} className="lic-peeker" />
          <div className="lic-card-top"><span className="lic-mark"><img src="/app-icon.png" alt="" width={22} height={22} />plush</span><span className="lic-chip">{t('Beta-Preis')}</span></div>
          <div className="lic-price"><span className="lic-cur">€</span><span className="lic-num">10</span><span className="lic-once">{t('einmalig')}</span></div>
          <dl className="lic-rows">
            <div><dt>{t('Laufzeit')}</dt><dd>{t('lebenslang')}</dd></div>
            <div><dt>{t('Updates')}</dt><dd>{t('1 Jahr inklusive')}</dd></div>
            <div><dt>{t('Nutzer')}</dt><dd>{t('du oder dein ganzes Team')}</dd></div>
            <div><dt>{t('Installation')}</dt><dd>{t('eine')}</dd></div>
          </dl>
          <div className="lic-key"><span>PLSH</span><span>••••</span><span>••••</span><span>••••</span></div>
          <span className="lic-shine" />
        </div>
      </div>
    </div>
  );
}

// ---------- /installieren: Anleitung ----------

const Step = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
  <section className="doc-step" id={`schritt-${n}`}><h2><span className="num">{n}</span>{title}</h2>{children}</section>
);

export function InstallPage() {
  return (
    <section className="band doc"><div className="frame doc-in">
      <p className="kicker">{t('Anleitung')}</p>
      <h1>{t('Plush installieren')}</h1>
      <p className="lede">{t('Plush läuft bei dir, nicht bei uns: auf einem eigenen Server, der rund um die Uhr läuft, oder auf deinem Mac. Deine Daten und dein Claude-Abo bleiben dort. Das dauert etwa 15 Minuten.')}</p>
      <nav className="doc-toc" aria-label={t('Inhalt')}>
        <a href="#schritt-1">{t('Was du brauchst')}</a><a href="#schritt-2">{t('Installieren')}</a><a href="#schritt-3">{t('Einrichten')}</a>
        <a href="#schritt-4">{t('Claude verbinden')}</a><a href="#apps">{t('Apps')}</a><a href="#mail">{t('Agenten-Mail')}</a><a href="#anrufe">{t('Anrufe')}</a><a href="#bedienen">{t('Updates und Hilfe')}</a>
      </nav>

      <Step n={1} title={t('Was du brauchst')}>
        <ul className="doc-list">
          <li>{t('Einen Lizenzschlüssel.')} <a className="lic-link" href="/lizenz">{t('Lizenz kaufen (10 €, einmalig)')}<Plushie color="amber" size={34} /></a></li>
          <li>{t('Ein Claude-Abo (Pro oder Max) oder einen API-Key von Anthropic.')}</li>
          <li>{t('Einen Server mit Ubuntu 24.04 oder Debian 12, mindestens 2 Kerne und 4 GB Arbeitsspeicher, besser 8 GB. Zum Beispiel bei Hetzner, OVH oder Hostinger, ab etwa 5 € im Monat.')}</li>
          <li>{t('Oder einen Mac mit Docker Desktop. Dann arbeiten deine Agenten nur, solange der Mac an ist.')}</li>
        </ul>
        <p className="note">{t('Eine eigene Domain brauchst du nicht. Ohne Domain bekommt dein Plush eine Adresse wie 203-0-113-7.sslip.io, mit HTTPS.')}</p>
      </Step>

      <Step n={2} title={t('Installieren')}>
        <h3 id="hetzner">{t('Per Klick bei Hetzner, ohne Terminal')}</h3>
        <p>{t('Plush legt in deinem Hetzner-Konto einen Server an und richtet alles ein. Du brauchst nur einen API-Token von Hetzner.')}</p>
        <HetznerSetup />
        <h3>{t('Auf einem eigenen Server')}</h3>
        <p>{t('Melde dich per SSH auf dem Server an und führ diesen Befehl aus:')}</p>
        <Cmd>{INSTALL_CMD}</Cmd>
        <p>{t('Das Skript installiert Docker, fragt nach der Adresse und startet Plush mit HTTPS. Für eine eigene Domain wie plush.firma.de setzt du vorher bei deinem Domain-Anbieter einen A-Eintrag auf die IP des Servers.')}</p>
        <h3>{t('Auf dem Mac')}</h3>
        <p>{t('Docker Desktop installieren und starten, dann im Terminal:')}</p>
        <Cmd>{INSTALL_CMD_MAC}</Cmd>
        <p>{t('Plush läuft danach unter http://localhost:4321 und ist nur auf diesem Mac erreichbar.')}</p>
      </Step>

      <Step n={3} title={t('Einrichten')}>
        <ol className="doc-list">
          <li>{t('Die Adresse öffnen, die das Skript am Ende zeigt.')}</li>
          <li>{t('Das erste Konto anlegen. Es bekommt Admin-Rechte. Weitere Leute lädst du später unter „Mitglieder“ ein.')}</li>
          <li>{t('Den Lizenzschlüssel eintragen.')}</li>
          <li>{t('Die Einrichtung beantworten: Was macht dein Business, wobei soll das Team helfen? Daraus schlägt Plush passende Agenten vor.')}</li>
        </ol>
      </Step>

      <Step n={4} title={t('Claude verbinden')}>
        <p>{t('Mit Claude-Abo: Auf deinem eigenen Rechner Claude Code installieren und einen Token erzeugen. Den Token fügst du in Plush im Schritt „KI“ ein.')}</p>
        <Cmd>curl -fsSL https://claude.ai/install.sh | bash</Cmd>
        <Cmd>claude setup-token</Cmd>
        <p>{t('Mit API-Key: einen Key unter console.anthropic.com anlegen und in Plush einfügen. Abgerechnet wird dann pro Nutzung.')}</p>
        <p className="note">{t('Der Token gehört zu deinem Abo und bleibt auf deinem Server. Nach den Regeln von Anthropic nutzt jede Person ihr eigenes Abo: Teil deinen Token nicht mit anderen.')}</p>
      </Step>

      <section className="doc-step" id="apps">
        <h2>{t('Apps verbinden (optional)')}</h2>
        <p>{t('Gmail, Google Kalender, Notion, Slack und rund 170 weitere Dienste verbindet Plush über Composio. Dafür brauchst du einen eigenen Key von composio.dev. Trag ihn auf dem Server ein und starte Plush neu:')}</p>
        <Cmd>sudo nano /opt/plush/.env</Cmd>
        <p>{t('Dort COMPOSIO_API_KEY= ausfüllen, speichern, dann:')}</p>
        <Cmd>sudo plush restart</Cmd>
      </section>

      <section className="doc-step" id="mail">
        <h2>{t('E-Mail-Adressen für Agenten (optional)')}</h2>
        <p>{t('Jeder Agent kann eine eigene Adresse bekommen, etwa lisa@agenten.firma.de, und darüber Mails empfangen und mit deiner Freigabe senden. Dafür brauchst du ein eigenes Konto bei resend.com und eine Domain oder Subdomain, deren DNS du ändern kannst.')}</p>
        <ol className="doc-list">
          <li>{t('In Resend die Domain hinzufügen, Senden und Empfangen einschalten und die angezeigten DNS-Einträge bei deinem Domain-Anbieter setzen.')}</li>
          <li>{t('In Resend unter Webhooks einen Webhook für eingehende Mails (email.received) auf diese Adresse anlegen:')} <code>https://plush.firma.de/api/mail/inbound</code></li>
          <li>{t('Einen API-Key anlegen und das Signing Secret des Webhooks kopieren.')}</li>
          <li>{t('Alle drei Werte auf dem Server eintragen: RESEND_API_KEY, AGENT_MAIL_DOMAIN (die Domain aus Schritt 1) und RESEND_WEBHOOK_SECRET. Dann neu starten:')}</li>
        </ol>
        <Cmd>sudo nano /opt/plush/.env</Cmd>
        <Cmd>sudo plush restart</Cmd>
        <p className="note">{t('Fehlt einer der drei Werte, bleibt die Agenten-Mail einfach aus. Postfächer wie Gmail kannst du unabhängig davon über Apps verbinden.')}</p>
      </section>

      <section className="doc-step" id="anrufe">
        <h2>{t('Anrufe (optional)')}</h2>
        <p>{t('Plush kann dich anrufen, wenn eine Freigabe wartet. Dafür brauchst du ein eigenes Konto bei twilio.com. Account SID, Auth Token und Nummer trägst du direkt in Plush in den Einstellungen bei „Bei Freigaben anrufen“ ein, auf dem Server ist nichts zu tun.')}</p>
        <p className="note">{t('Anrufe gehen nur, wenn Plush aus dem Internet erreichbar ist, also auf einem Server. Auf dem Mac (localhost) erreicht Twilio Plush nicht.')}</p>
      </section>

      <section className="doc-step" id="apps-mobil">
        <h2>{t('Am Handy und am Mac')}</h2>
        <p>{t('Plush läuft in jedem Browser. Auf dem iPhone kannst du es über „Teilen → Zum Home-Bildschirm“ wie eine App ablegen. Die Mac- und iPhone-App sind noch nicht öffentlich erhältlich.')}</p>
      </section>

      <section className="doc-step" id="bedienen">
        <h2>{t('Updates und Hilfe')}</h2>
        <p>{t('Auf dem Server gibt es den Befehl plush (auf dem Mac: ~/plush/plush):')}</p>
        <table className="doc-table"><tbody>
          <tr><td><code>sudo plush update</code></td><td>{t('Neueste Version laden und neu starten')}</td></tr>
          <tr><td><code>sudo plush version &lt;commit&gt;</code></td><td>{t('Auf eine bestimmte Version wechseln, z. B. zurück auf die letzte aus deinem Update-Jahr')}</td></tr>
          <tr><td><code>sudo plush logs</code></td><td>{t('Protokoll ansehen, wenn etwas hakt')}</td></tr>
          <tr><td><code>sudo plush passwort name@firma.de</code></td><td>{t('Passwort zurücksetzen (Plush verschickt keine Mails)')}</td></tr>
          <tr><td><code>sudo plush restart</code></td><td>{t('Neu starten, z. B. nach Änderungen an /opt/plush/.env')}</td></tr>
        </tbody></table>
        <p className="note">{t('Gibt es eine neue Version, zeigt Plush Admins oben einen Hinweis. Dort reicht ein Klick auf „Jetzt aktualisieren“, der Befehl ist nur der Weg von Hand.')}</p>
        <h3 id="update-jahr">{t('Update-Jahr')}</h3>
        <p>{t('Im Kauf ist ein Jahr Updates enthalten, gerechnet ab dem Kauf. Danach läuft deine Version unbefristet weiter, nur neue Versionen gibt es nicht mehr. Plush bietet sie dann nicht mehr an, und sudo plush update bleibt auf deiner Version. Mit einem neuen Schlüssel gibt es ein weiteres Jahr.')}</p>
        <h3>{t('Daten und Sicherung')}</h3>
        <p>{t('Alles liegt auf deinem Server in /var/lib/plush. Eine Sicherung lädst du in Plush unter Einstellungen → Allgemein herunter. Zusätzlich lohnen sich die automatischen Backups deines Server-Anbieters.')}</p>
        <h3>{t('Sicherheit')}</h3>
        <p>{t('Nach außen offen sind nur die Ports 80 und 443 für HTTPS. Plush selbst hört nur auf dem Server. Hinein kommt nur, wen ein Admin einlädt.')}</p>
        <h3>{t('Häufige Probleme')}</h3>
        <ul className="doc-list">
          <li>{t('Die Seite lädt nicht oder das Zertifikat fehlt: Prüf, ob die Ports 80 und 443 beim Anbieter freigegeben sind und die Domain auf die richtige IP zeigt. Dann sudo plush restart.')}</li>
          <li>{t('Agenten antworten nicht: In Plush unter Einstellungen → KI prüfen, ob Claude verbunden ist.')}</li>
          <li>{t('Sprachnachrichten gehen nicht: Beim ersten Start lädt Plush das Sprachmodell (250 MB). Ein paar Minuten warten.')}</li>
        </ul>
      </section>
    </div></section>
  );
}

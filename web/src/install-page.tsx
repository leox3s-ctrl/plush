import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { t } from './i18n';
import { Cmd, INSTALL_CMD, INSTALL_CMD_MAC, Plushie } from './site';
import { HetznerSetup } from './hetzner';

/* /installieren: Anleitung zum Selbst-Hosten. Oben ein Terminal, das die Installation vorspielt, und „Lass deine KI das machen“
   (kopiert einen fertigen Prompt). Darunter der Weg in drei Schritten, die Wahl Hetzner/Server/Mac, Extras als Karten, Hilfe.
   Abschnitte blenden beim Scrollen ein (data-reveal); bei reduzierter Bewegung steht alles sofort da. */

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'calm';

/** Prompt für ChatGPT, Claude & Co.: genug Wissen, um durch die Installation zu führen, und klare Grenzen. */
function aiPrompt() {
  return [
    t('Hilf mir, Plush selbst zu hosten (Anleitung: https://useplush.com/installieren). Plush ist ein KI-Team, das auf meinem eigenen Server oder Mac läuft.'),
    '',
    t('Was du wissen musst:'),
    `- ${t('Server mit Ubuntu 24.04 oder Debian 12, mindestens 2 Kerne und 4 GB RAM:')} ${INSTALL_CMD}`,
    `- ${t('Mac mit Docker Desktop:')} ${INSTALL_CMD_MAC}`,
    `- ${t('Das Skript installiert Docker, fragt nach der Adresse (ohne eigene Domain gibt es eine <IP>.sslip.io-Adresse) und startet Plush mit HTTPS.')}`,
    `- ${t('Ohne Terminal geht es auch per Klick bei Hetzner direkt auf der Anleitungsseite, dafür reicht ein Hetzner-API-Token.')}`,
    `- ${t('Danach im Browser: erstes Konto anlegen (wird Admin), Lizenzschlüssel eintragen (kaufen auf https://useplush.com/lizenz), Claude verbinden mit dem Token aus „claude setup-token“ auf meinem eigenen Rechner oder mit einem API-Key von console.anthropic.com.')}`,
    `- ${t('Bedienen auf dem Server: sudo plush update | logs | restart | passwort <E-Mail>. Einstellungen stehen in /opt/plush/.env.')}`,
    `- ${t('Optional: COMPOSIO_API_KEY für Apps, RESEND_API_KEY + AGENT_MAIL_DOMAIN + RESEND_WEBHOOK_SECRET für Agenten-Mail. Twilio für Anrufe wird in Plush selbst eingetragen.')}`,
    '',
    t('So gehst du vor:'),
    `1. ${t('Frag mich zuerst, ob ich schon einen Server habe (und wie ich mich per SSH anmelde) oder einen Mac nutzen will. Wenn ich keinen Server habe, hilf mir, einen bei Hetzner anzulegen.')}`,
    `2. ${t('Führ mich Schritt für Schritt durch, ein Befehl nach dem anderen, und warte jeweils auf meine Rückmeldung. Wenn du selbst Befehle ausführen kannst, frag mich vor jedem Befehl auf meinem Server.')}`,
    `3. ${t('Frag mich nie nach Passwörtern. Lizenzschlüssel und Tokens trage ich selbst in Plush ein.')}`,
    `4. ${t('Wenn etwas hakt, lass dir die Ausgabe von „sudo plush logs“ zeigen.')}`,
  ].join('\n');
}

/** Knopf „Lass deine KI das machen“: kopiert den Prompt und sagt, wohin damit. */
function AiButton({ big }: { big?: boolean }) {
  const [ok, setOk] = useState(false);
  const copy = () => {
    const done = () => { setOk(true); setTimeout(() => setOk(false), 4000); };
    // Ohne Clipboard-API (alte Browser, kein HTTPS): über ein unsichtbares Textfeld kopieren.
    const legacy = () => { const ta = Object.assign(document.createElement('textarea'), { value: aiPrompt() }); ta.style.cssText = 'position:fixed;opacity:0'; document.body.append(ta); ta.select(); try { if (document.execCommand('copy')) done(); } finally { ta.remove(); } };
    if (navigator.clipboard) void navigator.clipboard.writeText(aiPrompt()).then(done, legacy); else legacy();
  };
  return (
    <span className="ip-ai-wrap">
      <button type="button" className={`btn dark ip-ai ${big ? 'big' : ''} ${ok ? 'ok' : ''}`} onClick={copy}>
        <span className="ip-spark" aria-hidden="true">✦</span>{ok ? t('Prompt kopiert') : t('Lass deine KI das machen')}
      </button>
      <span className={`ip-ai-hint ${ok ? 'show' : ''}`} role="status">{ok ? t('Jetzt in ChatGPT, Claude oder Gemini einfügen. Die KI führt dich Schritt für Schritt durch.') : ''}</span>
    </span>
  );
}

// ---------- Terminal, das die Installation vorspielt ----------
type Line = { at: number; text: string; kind?: 'ok' | 'dim' | 'done' };
function Terminal() {
  const lines: Line[] = [
    { at: 2600, text: t('Docker wird installiert …'), kind: 'dim' },
    { at: 3600, text: t('Adresse: 203-0-113-7.sslip.io'), kind: 'dim' },
    { at: 4600, text: t('Plush geladen'), kind: 'ok' },
    { at: 5400, text: t('HTTPS eingerichtet'), kind: 'ok' },
    { at: 6200, text: t('Sprachmodell lädt im Hintergrund'), kind: 'ok' },
    { at: 7200, text: t('Fertig. Plush läuft unter https://203-0-113-7.sslip.io'), kind: 'done' },
  ];
  const [now, setNow] = useState(() => (calm() ? 99999 : 0));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (calm()) return;
    let raf = 0, t0 = 0, visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    if (ref.current) io.observe(ref.current);
    const loop = (ts: number) => {
      if (!t0) t0 = ts;
      const age = ts - t0;
      if (age > 12500) t0 = ts; // von vorn
      if (visible) setNow(age);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
  }, []);
  const typed = INSTALL_CMD.slice(0, Math.max(0, Math.floor((now - 500) / 32)));
  const done = now >= 7200;
  return (
    <div className="ip-term-stage" ref={ref}>
      <Plushie color="amber" size={78} mood={done ? 'happy' : 'idle'} wave={done} className={`ip-term-plush ${done ? 'up' : ''}`} />
      <div className="ip-term" aria-label={t('Beispiel: Installation im Terminal')} role="img">
        <div className="ip-term-bar"><i /><i /><i /><span>ubuntu@server</span></div>
        <div className="ip-term-body">
          <p><span className="ip-prompt">$</span> {typed}<span className={`ip-caret ${typed.length < INSTALL_CMD.length ? 'on' : ''}`} /></p>
          {lines.filter((l) => now >= l.at).map((l) => (
            <p key={l.text} className={`ip-line ${l.kind ?? ''}`}>{l.kind === 'ok' ? <b>✓</b> : l.kind === 'done' ? <b>●</b> : <b>·</b>} {l.text}</p>
          ))}
          {done && <p className="ip-line dim"><span className="ip-prompt">$</span><span className="ip-caret on" /></p>}
        </div>
      </div>
    </div>
  );
}

// ---------- Bausteine ----------
const Reveal = ({ children, className = '', delay = 0, id }: { children: ReactNode; className?: string; delay?: number; id?: string }) => (
  <div className={`ip-reveal ${className}`} data-reveal id={id} style={{ '--d': `${delay}ms` } as CSSProperties}>{children}</div>
);

type Path = 'hetzner' | 'server' | 'mac';
const PATHS: { id: Path; title: string; sub: string; badge?: string; color: string }[] = [
  { id: 'hetzner', title: t('Per Klick bei Hetzner'), sub: t('Ohne Terminal. Plush legt den Server in deinem Konto an.'), badge: t('Am einfachsten'), color: 'sky' },
  { id: 'server', title: t('Eigener Server'), sub: t('Ein Befehl per SSH, auf jedem Ubuntu- oder Debian-Server.'), color: 'mint' },
  { id: 'mac', title: t('Auf dem Mac'), sub: t('Mit Docker Desktop. Läuft, solange der Mac an ist.'), color: 'rose' },
];

function Extra({ id, color, title, text, children }: { id: string; color: string; title: string; text: string; children: ReactNode }) {
  return (
    <details className="ip-extra" id={id}>
      <summary>
        <Plushie color={color} size={40} wave={false} />
        <span className="ip-extra-h"><b>{title}</b><small>{text}</small></span>
        <span className="ip-chev" aria-hidden="true" />
      </summary>
      <div className="ip-extra-body">{children}</div>
    </details>
  );
}

export function InstallPage() {
  const [path, setPath] = useState<Path>(() => (location.hash === '#mac' ? 'mac' : location.hash === '#server' ? 'server' : 'hetzner'));
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const els = root.current?.querySelectorAll<HTMLElement>('[data-reveal]') ?? [];
    if (calm() || !('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    els.forEach((e) => io.observe(e));
    // Alte Links (#mail, #apps, #anrufe, #update-jahr …): Karte aufklappen und hinscrollen.
    const target = location.hash ? document.getElementById(location.hash.slice(1)) : null;
    if (target) { target.classList.add('in'); if (target instanceof HTMLDetailsElement) target.open = true; setTimeout(() => target.scrollIntoView({ block: 'start' }), 60); }
    return () => io.disconnect();
  }, []);

  return (
    <div className="ip" ref={root}>
      {/* ---------- Hero ---------- */}
      <section className="band ip-hero"><div className="frame ip-hero-in">
        <div className="ip-hero-copy">
          <p className="kicker ip-rise" style={{ '--i': 0 } as CSSProperties}>{t('Anleitung')}</p>
          <h1 className="ip-rise" style={{ '--i': 1 } as CSSProperties}>{t('Plush installieren')}<br /><em>{t('in 15 Minuten.')}</em></h1>
          <p className="lede ip-rise" style={{ '--i': 2 } as CSSProperties}>{t('Plush läuft bei dir, nicht bei uns: auf einem eigenen Server, der rund um die Uhr läuft, oder auf deinem Mac. Deine Daten und dein Claude-Abo bleiben dort.')}</p>
          <div className="cta ip-rise" style={{ '--i': 3 } as CSSProperties}>
            <AiButton big />
            <a className="btn light" href="#wege">{t('Selbst Schritt für Schritt')}</a>
          </div>
        </div>
        <div className="ip-rise" style={{ '--i': 2 } as CSSProperties}><Terminal /></div>
      </div></section>

      {/* ---------- So läuft's ---------- */}
      <section className="band"><div className="frame ip-sec">
        <Reveal className="sec-head"><p className="kicker">{t('So läuft’s')}</p><h2>{t('Drei Schritte, dann arbeitet dein Team')}</h2></Reveal>
        <ol className="ip-flow">
          {[
            { c: 'amber', h: t('Lizenz holen'), p: t('Einmal 10 €, lebenslang. Der Schlüssel kommt sofort.'), a: <a href="/lizenz">{t('Zur Lizenz')}</a> },
            { c: 'sky', h: t('Installieren'), p: t('Per Klick bei Hetzner, mit einem Befehl auf deinem Server oder auf dem Mac.'), a: <a href="#wege">{t('Weg wählen')}</a> },
            { c: 'mint', h: t('Einrichten'), p: t('Konto anlegen, Schlüssel eintragen, Claude verbinden. Plush schlägt dir passende Agenten vor.'), a: <a href="#einrichten">{t('Was dich erwartet')}</a> },
          ].map((s, i) => (
            <li key={s.h}><Reveal delay={i * 120} className="ip-flow-card">
              <span className="ip-flow-n">{i + 1}</span>
              <Plushie color={s.c} size={56} wave={i === 0} />
              <h3>{s.h}</h3><p>{s.p}</p>{s.a}
            </Reveal></li>
          ))}
        </ol>
        <Reveal className="ip-need">
          <b>{t('Du brauchst:')}</b>
          <span>{t('einen Lizenzschlüssel')}</span><span>{t('ein Claude-Abo (Pro oder Max) oder einen API-Key')}</span><span>{t('einen Server ab etwa 5 € im Monat oder einen Mac')}</span><span>{t('keine eigene Domain')}</span>
        </Reveal>
      </div></section>

      {/* ---------- Wege ---------- */}
      <section className="band" id="wege"><div className="frame ip-sec">
        <Reveal className="sec-head"><p className="kicker">{t('Installieren')}</p><h2>{t('Wo soll Plush laufen?')}</h2></Reveal>
        <Reveal className="ip-paths" >
          <div role="tablist" aria-label={t('Wo soll Plush laufen?')} className="ip-path-tabs">
            {PATHS.map((p) => (
              <button key={p.id} role="tab" aria-selected={path === p.id} className={`ip-path ${path === p.id ? 'on' : ''}`} onClick={() => { setPath(p.id); history.replaceState(null, '', `#${p.id}`); }}>
                <Plushie color={p.color} size={44} wave={path === p.id} mood={path === p.id ? 'happy' : 'idle'} />
                <span><b>{p.title}</b>{p.badge && <em>{p.badge}</em>}<small>{p.sub}</small></span>
              </button>
            ))}
          </div>
          <div className="ip-path-panel" key={path} role="tabpanel" id={path === 'hetzner' ? 'hetzner' : undefined}>
            {path === 'hetzner' && <>
              <p>{t('Plush legt in deinem Hetzner-Konto einen Server an und richtet alles ein. Du brauchst nur einen API-Token von Hetzner.')}</p>
              <HetznerSetup />
            </>}
            {path === 'server' && <>
              <p>{t('Melde dich per SSH auf dem Server an und führ diesen Befehl aus:')}</p>
              <Cmd>{INSTALL_CMD}</Cmd>
              <ul className="ip-checks">
                <li>{t('Installiert Docker und startet Plush mit HTTPS.')}</li>
                <li>{t('Fragt nach der Adresse. Ohne Domain nimmst du einfach die Vorgabe (…sslip.io).')}</li>
                <li>{t('Eigene Domain wie plush.firma.de: vorher einen A-Eintrag auf die IP des Servers setzen.')}</li>
              </ul>
            </>}
            {path === 'mac' && <>
              <p>{t('Docker Desktop installieren und starten, dann im Terminal:')}</p>
              <Cmd>{INSTALL_CMD_MAC}</Cmd>
              <ul className="ip-checks">
                <li>{t('Plush läuft danach unter http://localhost:4321 und ist nur auf diesem Mac erreichbar.')}</li>
                <li>{t('Deine Agenten arbeiten nur, solange der Mac an ist. Anrufe gehen auf dem Mac nicht.')}</li>
              </ul>
            </>}
          </div>
        </Reveal>
      </div></section>

      {/* ---------- Einrichten + Claude ---------- */}
      <section className="band" id="einrichten"><div className="frame ip-sec">
        <Reveal className="sec-head"><p className="kicker">{t('Einrichten')}</p><h2>{t('Die ersten fünf Minuten in Plush')}</h2></Reveal>
        <ol className="ip-timeline">
          {[
            t('Die Adresse öffnen, die das Skript am Ende zeigt.'),
            t('Das erste Konto anlegen. Es bekommt Admin-Rechte. Weitere Leute lädst du später unter „Mitglieder“ ein.'),
            t('Den Lizenzschlüssel eintragen.'),
            t('Die Einrichtung beantworten: Was macht dein Business, wobei soll das Team helfen? Daraus schlägt Plush passende Agenten vor.'),
          ].map((s, i) => <li key={s}><Reveal delay={i * 90}><span className="ip-dot">{i + 1}</span><p>{s}</p></Reveal></li>)}
        </ol>
        <Reveal className="ip-claude" id="claude">
          <div>
            <h3>{t('Claude verbinden')}</h3>
            <p>{t('Mit Claude-Abo: Auf deinem eigenen Rechner Claude Code installieren und einen Token erzeugen. Den Token fügst du in Plush im Schritt „KI“ ein.')}</p>
            <Cmd>curl -fsSL https://claude.ai/install.sh | bash</Cmd>
            <Cmd>claude setup-token</Cmd>
            <p className="note">{t('Mit API-Key: einen Key unter console.anthropic.com anlegen und in Plush einfügen. Abgerechnet wird dann pro Nutzung.')}</p>
            <p className="note">{t('Der Token gehört zu deinem Abo und bleibt auf deinem Server. Nach den Regeln von Anthropic nutzt jede Person ihr eigenes Abo: Teil deinen Token nicht mit anderen.')}</p>
          </div>
          <Plushie color="teal" size={96} className="ip-claude-plush" />
        </Reveal>
      </div></section>

      {/* ---------- Extras ---------- */}
      <section className="band"><div className="frame ip-sec">
        <Reveal className="sec-head"><p className="kicker">{t('Optional')}</p><h2>{t('Mehr, wenn du willst')}</h2><p className="ip-sub">{t('Ausführlich, mit Telegram und Claude:')} <a href="/anleitungen">{t('alle Anleitungen')}</a></p></Reveal>
        <Reveal className="ip-extras">
          <Extra id="apps" color="lime" title={t('Apps verbinden')} text={t('Gmail, Notion, Slack und rund 170 weitere über Composio')}>
            <p>{t('Gmail, Google Kalender, Notion, Slack und rund 170 weitere Dienste verbindet Plush über Composio. Dafür brauchst du einen eigenen Key von composio.dev. Trag ihn auf dem Server ein und starte Plush neu:')}</p>
            <Cmd>sudo nano /opt/plush/.env</Cmd>
            <p>{t('Dort COMPOSIO_API_KEY= ausfüllen, speichern, dann:')}</p>
            <Cmd>sudo plush restart</Cmd>
            <p className="ip-guide-link"><a href="/anleitungen/apps-verbinden">{t('Ausführliche Anleitung')} →</a></p>
          </Extra>
          <Extra id="mail" color="sky" title={t('E-Mail für Agenten')} text={t('Eigene Adresse pro Agent über dein Resend-Konto')}>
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
            <p className="ip-guide-link"><a href="/anleitungen/agenten-mail">{t('Ausführliche Anleitung')} →</a></p>
          </Extra>
          <Extra id="anrufe" color="clay" title={t('Anrufe bei Freigaben')} text={t('Plush ruft dich an, über dein Twilio-Konto')}>
            <p>{t('Plush kann dich anrufen, wenn eine Freigabe wartet. Dafür brauchst du ein eigenes Konto bei twilio.com. Account SID, Auth Token und Nummer trägst du direkt in Plush in den Einstellungen bei „Bei Freigaben anrufen“ ein, auf dem Server ist nichts zu tun.')}</p>
            <p className="note">{t('Anrufe gehen nur, wenn Plush aus dem Internet erreichbar ist, also auf einem Server. Auf dem Mac (localhost) erreicht Twilio Plush nicht.')}</p>
            <p className="ip-guide-link"><a href="/anleitungen/anrufe">{t('Ausführliche Anleitung')} →</a></p>
          </Extra>
          <Extra id="apps-mobil" color="rose" title={t('Am Handy und am Mac')} text={t('Im Browser oder als App auf dem Home-Bildschirm')}>
            <p>{t('Plush läuft in jedem Browser. Auf dem iPhone kannst du es über „Teilen → Zum Home-Bildschirm“ wie eine App ablegen. Die Mac- und iPhone-App sind noch nicht öffentlich erhältlich.')}</p>
          </Extra>
        </Reveal>
      </div></section>

      {/* ---------- Updates und Hilfe ---------- */}
      <section className="band" id="bedienen"><div className="frame ip-sec">
        <Reveal className="sec-head"><p className="kicker">{t('Updates und Hilfe')}</p><h2>{t('Ein Befehl für alles')}</h2></Reveal>
        <Reveal><p className="ip-sub">{t('Auf dem Server gibt es den Befehl plush (auf dem Mac: ~/plush/plush):')}</p></Reveal>
        <div className="ip-cmds">
          {[
            ['sudo plush update', t('Neueste Version laden und neu starten')],
            ['sudo plush logs', t('Protokoll ansehen, wenn etwas hakt')],
            ['sudo plush passwort name@firma.de', t('Passwort zurücksetzen (Plush verschickt keine Mails)')],
            ['sudo plush restart', t('Neu starten, z. B. nach Änderungen an /opt/plush/.env')],
            ['sudo plush version <commit>', t('Auf eine bestimmte Version wechseln, z. B. zurück auf die letzte aus deinem Update-Jahr')],
          ].map(([c, d], i) => <Reveal key={c} delay={i * 60} className="ip-cmd-card"><code>{c}</code><span>{d}</span></Reveal>)}
        </div>
        <Reveal><p className="note ip-sub">{t('Gibt es eine neue Version, zeigt Plush Admins oben einen Hinweis. Dort reicht ein Klick auf „Jetzt aktualisieren“, der Befehl ist nur der Weg von Hand.')}</p></Reveal>
        <Reveal className="ip-faq">
          <details id="update-jahr"><summary>{t('Update-Jahr')}</summary><p>{t('Im Kauf ist ein Jahr Updates enthalten, gerechnet ab dem Kauf. Danach läuft deine Version unbefristet weiter, nur neue Versionen gibt es nicht mehr. Plush bietet sie dann nicht mehr an, und sudo plush update bleibt auf deiner Version. Mit einem neuen Schlüssel gibt es ein weiteres Jahr.')}</p></details>
          <details><summary>{t('Daten und Sicherung')}</summary><p>{t('Alles liegt auf deinem Server in /var/lib/plush. Eine Sicherung lädst du in Plush unter Einstellungen → Allgemein herunter. Zusätzlich lohnen sich die automatischen Backups deines Server-Anbieters.')}</p></details>
          <details><summary>{t('Sicherheit')}</summary><p>{t('Nach außen offen sind nur die Ports 80 und 443 für HTTPS. Plush selbst hört nur auf dem Server. Hinein kommt nur, wen ein Admin einlädt.')}</p></details>
          <details><summary>{t('Häufige Probleme')}</summary><ul className="doc-list">
            <li>{t('Die Seite lädt nicht oder das Zertifikat fehlt: Prüf, ob die Ports 80 und 443 beim Anbieter freigegeben sind und die Domain auf die richtige IP zeigt. Dann sudo plush restart.')}</li>
            <li>{t('Agenten antworten nicht: In Plush unter Einstellungen → KI prüfen, ob Claude verbunden ist.')}</li>
            <li>{t('Sprachnachrichten gehen nicht: Beim ersten Start lädt Plush das Sprachmodell (250 MB). Ein paar Minuten warten.')}</li>
          </ul></details>
        </Reveal>
        <Reveal className="ip-end">
          <Plushie color="sun" size={64} mood="happy" />
          <div><h3>{t('Hängst du irgendwo?')}</h3><p>{t('Gib den Prompt deiner KI, die führt dich durch. Oder schreib uns über „Hilfe nötig?“ unten rechts.')}</p></div>
          <AiButton />
        </Reveal>
      </div></section>
    </div>
  );
}

/**
 * Menüleisten-Fenster der Desktop-App unter /app/tray. Läuft versteckt weiter, solange die App offen ist:
 * Es hält die Live-Verbindung, setzt die Zahl neben dem Menüleisten-Symbol und schickt Mitteilungen.
 * Anmeldung teilt es mit dem Hauptfenster (gleiche Adresse, gleicher Speicher).
 */
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { boot, call, currentStep, useDenied, useOffline, useStore, type ApprovalT, type State } from './api';
import { authEnabled, useAuth } from './auth';
import { setToastSink } from './bus';
import { ApprovalCard } from './chat';
import { desk, inDesktop } from './desktop';
import { Bot, Icon } from './ui';
import './tray.css';

const KIND: Record<ApprovalT['kind'], string> = { tool: 'möchte ein Werkzeug benutzen', action: 'braucht dein Ja', question: 'hat eine Frage', hire: 'schlägt eine Einstellung vor' };
const openMain = (route?: string) => desk('open_main', { route: route ?? null });

/** Meldet der App die Höhe, damit das Fenster genau so groß ist wie der Inhalt. */
function useFit(ref: React.RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !inDesktop) return;
    let last = 0;
    const ro = new ResizeObserver(() => { const h = Math.ceil(el.scrollHeight) + 2; if (h !== last) { last = h; void desk('tray_resize', { height: h }); } });
    ro.observe(el);
    return () => ro.disconnect();
  });
}

function Shell({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useFit(ref);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') void desk('hide_tray'); };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, []);
  return <div className="tr" ref={ref}>{children}</div>;
}

export function TrayRoot() {
  const a = useAuth();
  const denied = useDenied();
  const signedIn = !authEnabled || !!a.session;
  useEffect(() => { if (signedIn) boot(); }, [signedIn]);
  // Die Anmeldung passiert im Hauptfenster. Danach liegt die Sitzung im gemeinsamen Speicher: beim nächsten Öffnen neu laden.
  useEffect(() => {
    if (signedIn) return;
    const f = () => location.reload();
    addEventListener('focus', f); return () => removeEventListener('focus', f);
  }, [signedIn]);

  if (authEnabled && !a.ready) return <Shell><section className="tr-msg"><Bot color="ember" shape="nut" status="running" size={34} /><span>Teamwerk startet …</span></section></Shell>;
  if (!signedIn) return (
    <Shell>
      <section className="tr-msg">
        <Bot color="ember" shape="nut" size={34} />
        <b>Noch nicht angemeldet</b>
        <span>Melde dich einmal im Hauptfenster an, dann siehst du hier, was dein Team tut.</span>
        <button className="btn relief small" onClick={() => openMain()}>Hauptfenster öffnen</button>
      </section>
    </Shell>
  );
  if (denied) return <Shell><section className="tr-msg"><Bot color="ember" shape="nut" size={34} /><b>Kein Zugang</b><span>{denied}</span><button className="btn ghost small" onClick={() => openMain()}>Hauptfenster öffnen</button></section></Shell>;
  return <Tray />;
}

/** Knöpfe in der Mitteilung, wie auf der Karte. Löscht oder überschreibt etwas, gibt es dort kein Ja: dann erst ansehen. */
function buttons(a: ApprovalT) {
  if (a.kind === 'question') return { options: (a.options ?? []).slice(0, 4), reply: true };
  const verb = a.verb?.trim() || (a.kind === 'hire' ? 'Einstellen' : 'Freigeben');
  return { approve: a.effect === 'destructive' ? undefined : verb, deny: true };
}

type DeskAction = { id: string; decision: 'approve' | 'deny'; answer?: string };

/** Zahl neben dem Symbol, Mitteilungen für neue Anfragen und Antworten aus deren Knöpfen. Beim ersten Laden gibt es keine Mitteilung für Altes. */
function useDesktopSync(s: State | null, offline: boolean) {
  const seen = useRef<Set<string> | null>(null);
  const shown = useRef<Set<string>>(new Set());
  const latest = useRef(s);
  latest.current = s;
  const approvals = s?.approvals;
  useEffect(() => {
    if (!s || !inDesktop) return;
    const open = s.approvals.filter((a) => a.status === 'open');
    void desk('set_badge', { count: open.length });
    const ids = new Set(open.map((a) => a.id));
    // Anderswo erledigt (Hauptfenster, Telegram …): Mitteilung wegräumen.
    const done = [...shown.current].filter((id) => !ids.has(id));
    if (done.length) { done.forEach((id) => shown.current.delete(id)); void desk('notify_clear', { ids: done }); }
    if (!seen.current) { seen.current = ids; return; }
    for (const a of open) {
      if (seen.current.has(a.id)) continue;
      seen.current.add(a.id);
      shown.current.add(a.id);
      const ag = s.agents.find((x) => x.id === a.agentId);
      void desk('notify', { title: `${ag?.name ?? 'Ein Agent'} ${KIND[a.kind]}`, body: a.title, id: a.id, buttons: buttons(a) });
    }
  }, [approvals]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void desk('set_online', { online: !offline }); }, [offline]);

  // Knopf in einer Mitteilung geklickt: Die App sammelt die Antworten, die Seite schickt sie mit ihrer Anmeldung.
  const ready = !!s;
  useEffect(() => {
    if (!inDesktop || !ready) return;
    let busy = false, again = false;
    const run = async (): Promise<void> => {
      if (busy) { again = true; return; }
      busy = true;
      try {
        const list = ((await desk('take_actions')) ?? []) as DeskAction[];
        for (const x of list) {
          const a = latest.current?.approvals.find((y) => y.id === x.id);
          if (!a || a.status !== 'open') continue;
          try { await call('POST', `/approvals/${a.id}`, { decision: x.decision, answer: x.answer || undefined }); }
          catch (e) { void desk('notify', { title: 'Antwort nicht angekommen', body: `${a.title}: ${(e as Error).message}` }); }
        }
      } finally { busy = false; }
      if (again) { again = false; return run(); }
    };
    void run();
    addEventListener('tw-desk-action', run);
    return () => removeEventListener('tw-desk-action', run);
  }, [ready]);
}

function Tray() {
  const s = useStore();
  const offline = useOffline();
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { setToastSink((t) => setNote(t.text)); }, []);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 4000); return () => clearTimeout(t); }, [note]);
  useDesktopSync(s, offline);

  if (!s) return <Shell><section className="tr-msg"><Bot color="ember" shape="nut" status="running" size={34} /><span>{offline ? 'Server nicht erreichbar. Neuer Versuch läuft …' : 'Verbinde …'}</span></section></Shell>;

  const open = s.approvals.filter((a) => a.status === 'open').reverse();
  const [first, ...rest] = open;
  const busy = s.agents.filter((a) => a.id in s.live);
  const today = s.runs.filter((r) => r.startedAt > Date.now() - 864e5).length;
  return (
    <Shell>
      <section>
        <div className="brand"><Bot color="ember" shape="nut" size={28} /><div className="grow"><b>{s.settings.workspace}</b><small className="tr-host" title={`Verbunden mit ${location.origin}`}>{location.host}</small></div>
          {offline ? <span className="pill waiting">getrennt</span> : <span className="pill idle">verbunden</span>}</div>
        <nav className="pulse-row">
          {open.length > 0 && <button className="pchip warn" onClick={() => openMain('inbox')}><b>{open.length}</b> {open.length === 1 ? 'Freigabe wartet' : 'Freigaben warten'}</button>}
          <button className="pchip" onClick={() => openMain('runs')}><b>{today}</b> {today === 1 ? 'Lauf' : 'Läufe'} heute</button>
        </nav>
      </section>

      {first && (
        <section>
          <div className="label sub">Wartet auf dich</div>
          <ApprovalCard key={first.id} s={s} a={first} compact />
          {rest.slice(0, 3).map((a) => {
            const ag = s.agents.find((x) => x.id === a.agentId);
            return (
              <button key={a.id} className="tr-row" onClick={() => openMain('inbox')}>
                {ag && <Bot color={ag.color} seed={ag.id} status="waiting" size={20} />}
                <span className="tr-who"><b>{ag?.name ?? 'Agent'}</b> {KIND[a.kind]}<small>{a.title}</small></span>
                <Icon n="chev" size={13} />
              </button>
            );
          })}
          {rest.length > 3 && <button className="tr-more" onClick={() => openMain('inbox')}>{rest.length - 3} weitere in der Inbox</button>}
        </section>
      )}

      <section>
        <div className="label sub">Arbeitet gerade</div>
        {busy.length ? busy.map((a) => (
          <button key={a.id} className="tr-agent" onClick={() => openMain('a/' + a.id)}>
            <Bot color={a.color} seed={a.id} status="running" size={26} />
            <span className="tr-who"><b>{a.name}</b><small>{currentStep(s, a.id) ?? s.live[a.id]?.slice(0, 80) ?? 'arbeitet …'}</small></span>
            <span className="pill running">läuft</span>
          </button>
        )) : <p className="tr-quiet">Gerade arbeitet niemand.</p>}
      </section>

      <section>
        <Ask s={s} onSent={setNote} />
        {note ? <p className="tr-note" role="status">{note}</p> : <p className="keys"><kbd>⌥</kbd><kbd>⌘</kbd><kbd>T</kbd> öffnet das hier von überall</p>}
      </section>

      <section className="tr-foot">
        <button className="btn ghost small" onClick={() => openMain()}>Teamwerk öffnen</button>
        <span className="grow" />
        <button className="mini" title="Einstellungen der App" aria-label="Einstellungen der App" onClick={() => void desk('open_settings')}><Icon n="gear" size={15} /></button>
        <button className="mini" title="Teamwerk beenden" aria-label="Teamwerk beenden" onClick={() => void desk('quit')}><Icon n="x" size={15} /></button>
      </section>
    </Shell>
  );
}

/** Auftrag an die Teamleitung, mit @Name an jemand anderen. */
function Ask({ s, onSent }: { s: State; onSent: (t: string) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const chief = s.agents.find((a) => a.isChief) ?? s.agents[0];
  const at = text.match(/^@(\S+)/)?.[1]?.toLowerCase();
  const target = (at && s.agents.find((a) => a.name.toLowerCase().startsWith(at))) || chief;
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || !target || busy) return;
    const body = target === chief ? text.trim() : text.replace(/^@\S+\s*/, '').trim() || text.trim();
    setBusy(true);
    try { await call('POST', `/agents/${target.id}/message`, { text: body }); setText(''); onSent(`Ist bei ${target.name}.`); }
    catch (err: any) { onSent(err.message); }
    finally { setBusy(false); }
  };
  if (!target) return null;
  return (
    <form className="ask" onSubmit={send}>
      <Bot color={target.color} seed={target.id} size={22} />
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Sag der ${chief?.name ?? 'Teamleitung'}, was du brauchst`} aria-label={`Auftrag an ${target.name}`} autoFocus />
      <button className="btn relief small" disabled={!text.trim() || busy}>{target !== chief ? `An ${target.name}` : 'Losschicken'}</button>
    </form>
  );
}

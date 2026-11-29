/** Eigene Seiten der Desktop-App: Verbinden, Einrichtung, Einstellungen, Server nicht erreichbar. */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/schibsted-grotesk';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '../../../web/src/styles.css';
import '../../../web/src/login.css';
import '../../../web/src/g2.css';
import './desktop.css';
import { Icon } from '../../../web/src/ui';

type Config = { server: string | null; servers: string[]; autostart: boolean; keepInTray: boolean };
type Status = Config & { online: boolean | null };
type ServerInfo = { url: string; auth: boolean };
type View = 'connecting' | 'setup' | 'settings' | 'offline';

/** Sprache wie das System (die Seite läuft lokal, ohne Einstellungen der App). */
const DE = /^de\b/i.test(navigator.language || 'de');
const L = (de: string, en: string) => (DE ? de : en);
document.documentElement.lang = DE ? 'de' : 'en';

const T = (window as unknown as { __TAURI__?: { core: { invoke: <R>(cmd: string, args?: Record<string, unknown>) => Promise<R> } } }).__TAURI__;
const invoke = <R = void,>(cmd: string, args?: Record<string, unknown>) =>
  T ? T.core.invoke<R>(cmd, args) : Promise.reject(new Error(L('Diese Seite läuft nur in der Teamwerk-App.', 'This page only runs in the Plush app.')));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const q = new URLSearchParams(location.search);
const startView = ((window as unknown as { __TW_VIEW__?: View }).__TW_VIEW__ ?? q.get('view') ?? 'connecting') as View;

function Shell({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-card">
        <div className="auth-brand"><span className="g2-mark dk-mark" aria-hidden="true" /><span>{L('Teamwerk', 'Plush')}</span></div>
        <div className="auth-head"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
        {children}
      </div>
    </main>
  );
}

function Switch({ on, set, title, hint }: { on: boolean; set: (v: boolean) => void; title: string; hint: string }) {
  return (
    <button type="button" className="switchrow" role="switch" aria-checked={on} onClick={() => set(!on)}>
      <span className="grow"><b>{title}</b><small>{hint}</small></span><i className={'switch' + (on ? ' on' : '')} />
    </button>
  );
}

const hostOf = (u: string) => { try { return new URL(u).host; } catch { return u; } };

/** Status und Liste kommen von der App. Kurz nachfragen, damit „verbindet …“ zu „verbunden“ wird. */
function useStatus() {
  const [st, setSt] = useState<Status | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => invoke<Status>('get_status').then(setSt, (e) => setErr(errText(e))), []);
  useEffect(() => { void load(); const t = setInterval(load, 1500); return () => clearInterval(t); }, [load]);
  return { st, load, err };
}

type Note = { kind: 'ok' | 'err' | 'busy'; text: string } | null;
function NoteLine({ note }: { note: Note }) {
  if (!note) return null;
  if (note.kind === 'busy') return <div className="dk-check"><i className="g2-spin" aria-hidden="true" />{note.text}</div>;
  return <div className={`auth-note ${note.kind}`} role={note.kind === 'err' ? 'alert' : 'status'}><Icon n={note.kind === 'ok' ? 'check' : 'x'} size={15} /><span>{note.text}</span></div>;
}

function StatusPill({ st }: { st: Status }) {
  if (!st.server) return <span className="pill">{L('nicht verbunden', 'not connected')}</span>;
  if (st.online === true) return <span className="pill idle">{L('verbunden', 'connected')}</span>;
  if (st.online === false) return <span className="pill waiting">{L('nicht erreichbar', 'unreachable')}</span>;
  return <span className="pill running">{L('verbindet', 'connecting')}</span>;
}

/** Verbindungen: aktueller Server mit Trennen, gespeicherte zum Wechseln, neuen hinzufügen. */
function Connections({ st, load, setup }: { st: Status; load: () => void; setup: boolean }) {
  const [url, setUrl] = useState('');
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const others = st.servers.filter((x) => x !== st.server);

  const go = async (u: string) => {
    if (busy) return;
    setBusy(u);
    setNote({ kind: 'busy', text: L(`Prüfe ${hostOf(u)} …`, `Checking ${hostOf(u)} …`) });
    try {
      const info = await invoke<ServerInfo>('connect_server', { url: u });
      setNote({ kind: 'ok', text: L(`Verbunden mit ${hostOf(info.url)}${info.auth ? ', Anmeldung ist an' : ''}.`, `Connected to ${hostOf(info.url)}${info.auth ? ', sign-in is on' : ''}.`) });
      setUrl('');
    } catch (e) { setNote({ kind: 'err', text: errText(e) }); }
    setBusy(null);
    load();
  };
  const off = async () => { try { await invoke('disconnect'); setNote(null); } catch (e) { setNote({ kind: 'err', text: errText(e) }); } load(); };
  const forget = async (u: string) => { try { await invoke('forget_server', { url: u }); } catch (e) { setNote({ kind: 'err', text: errText(e) }); } load(); };
  const add = (e: FormEvent) => { e.preventDefault(); if (url.trim()) void go(url.trim()); };

  return (
    <div className="dk-conns">
      {!setup && (
        <section className="dk-sec">
          <h2>{L('Verbindung', 'Connection')}</h2>
          <div className="dk-srv current">
            <StatusPill st={st} />
            <code className="grow" title={st.server ?? ''}>{st.server ? hostOf(st.server) : L('Kein Server aktiv', 'No active server')}</code>
            {st.server && <button type="button" className="btn ghost small" onClick={off}>{L('Trennen', 'Disconnect')}</button>}
          </div>
        </section>
      )}
      {others.length > 0 && (
        <section className="dk-sec">
          <h2>{setup ? L('Zuletzt verbunden', 'Recently connected') : L('Gespeicherte Server', 'Saved servers')}</h2>
          {others.map((u) => (
            <div key={u} className="dk-srv">
              <code className="grow" title={u}>{hostOf(u)}</code>
              <button type="button" className="btn ghost small" disabled={!!busy} onClick={() => void go(u)}>{busy === u ? L('Verbinde …', 'Connecting …') : L('Verbinden', 'Connect')}</button>
              <button type="button" className="mini danger" title={L('Aus der Liste entfernen', 'Remove from list')} aria-label={L(`${hostOf(u)} entfernen`, `Remove ${hostOf(u)}`)} onClick={() => void forget(u)}><Icon n="x" size={14} /></button>
            </div>
          ))}
        </section>
      )}
      <form className="dk-sec" onSubmit={add}>
        <h2>{setup ? (others.length ? L('Oder neuer Server', 'Or a new server') : L('Server-Adresse', 'Server address')) : L('Server hinzufügen', 'Add server')}</h2>
        <div className="dk-add">
          <input value={url} onChange={(e) => { setUrl(e.target.value); if (note?.kind !== 'busy') setNote(null); }} aria-label={L('Server-Adresse', 'Server address')}
            placeholder={L("https://teamwerk.deine-firma.de", "https://plush.your-company.com")} autoFocus={setup && !others.length} spellCheck={false} autoCapitalize="off" autoCorrect="off" />
          <button className="btn" disabled={!!busy || !url.trim()}>{busy === url.trim() ? L('Verbinde …', 'Connecting …') : L('Verbinden', 'Connect')}</button>
        </div>
      </form>
      <NoteLine note={note} />
    </div>
  );
}

function Prefs({ st, load }: { st: Status; load: () => void }) {
  const set = (p: Partial<Pick<Config, 'autostart' | 'keepInTray'>>) =>
    void invoke('save_prefs', { autostart: p.autostart ?? st.autostart, keepInTray: p.keepInTray ?? st.keepInTray }).then(load);
  return (
    <section className="dk-sec">
      <h2>App</h2>
      <Switch on={st.autostart} set={(v) => set({ autostart: v })} title={L('Beim Anmelden am Mac starten', 'Open at login')} hint={L('Freigaben kommen auch ohne offenes Fenster an', 'Approvals arrive even with no window open')} />
      <Switch on={st.keepInTray} set={(v) => set({ keepInTray: v })} title={L('In der Menüleiste bleiben', 'Stay in the menu bar')} hint={L('Fenster schließen versteckt es nur', 'Closing the window only hides it')} />
    </section>
  );
}

function Setup({ settings }: { settings: boolean }) {
  const { st, load, err } = useStatus();
  return (
    <Shell title={settings ? L('Einstellungen', 'Settings') : L('Mit deinem Team verbinden', 'Connect to your team')}
      sub={settings ? L('Für diese App auf diesem Mac. Alles andere stellst du in Teamwerk selbst ein.', 'For this app on this Mac. Everything else you set up in Plush itself.') : L('Deine Agenten laufen auf dem Server, auch wenn dieser Mac aus ist. Die App ist dein Fenster dorthin.', 'Your agents run on the server, even when this Mac is off. The app is your window to them.')}>
      {!st ? (err ? <NoteLine note={{ kind: 'err', text: err }} /> : <div className="dk-check"><i className="g2-spin" aria-hidden="true" />{L('Lädt …', 'Loading …')}</div>) : <>
        <Connections st={st} load={load} setup={!settings} />
        {settings && <Prefs st={st} load={load} />}
        {settings && <button type="button" className="btn ghost auth-wide" onClick={() => void invoke('close_settings')}>{L('Fertig', 'Done')}</button>}
      </>}
    </Shell>
  );
}

function Offline({ toSetup }: { toSetup: () => void }) {
  const server = q.get('server') ?? '';
  const reason = q.get('reason') ?? L('Server nicht erreichbar.', 'Server unreachable.');
  const [left, setLeft] = useState(8);
  const [trying, setTrying] = useState(false);
  const retry = () => { setTrying(true); void invoke('retry_connect'); };
  useEffect(() => {
    if (trying) return;
    const t = setInterval(() => setLeft((n) => { if (n <= 1) { retry(); return 0; } return n - 1; }), 1000);
    return () => clearInterval(t);
  }, [trying]);
  return (
    <Shell title={L('Server nicht erreichbar', 'Server unreachable')} sub={L('Deine Agenten laufen dort weiter. Sobald der Server antwortet, geht es hier weiter.', 'Your agents keep running there. As soon as the server responds, you can pick up here.')}>
      <div className="auth-note err" role="alert"><Icon n="cloud" size={15} /><span>{reason}</span></div>
      <p className="dk-server">{server}</p>
      <div className="dk-check">{trying ? <><i className="g2-spin" aria-hidden="true" />{L('Verbinde …', 'Connecting …')}</> : L(`Neuer Versuch in ${left} s`, `Retrying in ${left} s`)}</div>
      <div className="dk-row"><button className="btn ghost" onClick={toSetup}>{L('Adresse ändern', 'Change address')}</button><button className="btn" onClick={retry} disabled={trying}>{L('Jetzt versuchen', 'Try now')}</button></div>
    </Shell>
  );
}

function Root() {
  const [view, setView] = useState<View>(startView);
  if (view === 'setup' || view === 'settings') return <Setup settings={view === 'settings'} />;
  if (view === 'offline') return <Offline toSetup={() => setView('setup')} />;
  return <main className="auth"><div className="dk-wait"><i className="g2-spin dk-spin" aria-hidden="true" /><p>{L('Verbinde mit deinem Teamwerk …', 'Connecting to your Plush …')}</p></div></main>;
}

createRoot(document.getElementById('root')!).render(<Root />);

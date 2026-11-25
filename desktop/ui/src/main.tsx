/** Eigene Seiten der Desktop-App: Verbinden, Einrichtung, Einstellungen, Server nicht erreichbar. */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/schibsted-grotesk';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '../../../web/src/styles.css';
import '../../../web/src/login.css';
import './desktop.css';
import { Bot, Icon } from '../../../web/src/ui';

type Config = { server: string | null; servers: string[]; autostart: boolean; keepInTray: boolean };
type Status = Config & { online: boolean | null };
type ServerInfo = { url: string; auth: boolean };
type View = 'connecting' | 'setup' | 'settings' | 'offline';

const T = (window as unknown as { __TAURI__?: { core: { invoke: <R>(cmd: string, args?: Record<string, unknown>) => Promise<R> } } }).__TAURI__;
const invoke = <R = void,>(cmd: string, args?: Record<string, unknown>) =>
  T ? T.core.invoke<R>(cmd, args) : Promise.reject(new Error('Diese Seite läuft nur in der Teamwerk-App.'));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const q = new URLSearchParams(location.search);
const startView = ((window as unknown as { __TW_VIEW__?: View }).__TW_VIEW__ ?? q.get('view') ?? 'connecting') as View;

function Shell({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-card">
        <div className="auth-brand"><Bot color="ember" shape="nut" size={40} /><span>Teamwerk</span></div>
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
  if (note.kind === 'busy') return <div className="dk-check"><Bot color="ember" shape="nut" status="running" size={18} />{note.text}</div>;
  return <div className={`auth-note ${note.kind}`} role={note.kind === 'err' ? 'alert' : 'status'}><Icon n={note.kind === 'ok' ? 'check' : 'x'} size={15} /><span>{note.text}</span></div>;
}

function StatusPill({ st }: { st: Status }) {
  if (!st.server) return <span className="pill">nicht verbunden</span>;
  if (st.online === true) return <span className="pill idle">verbunden</span>;
  if (st.online === false) return <span className="pill waiting">nicht erreichbar</span>;
  return <span className="pill running">verbindet</span>;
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
    setNote({ kind: 'busy', text: `Prüfe ${hostOf(u)} …` });
    try {
      const info = await invoke<ServerInfo>('connect_server', { url: u });
      setNote({ kind: 'ok', text: `Verbunden mit ${hostOf(info.url)}${info.auth ? ', Anmeldung ist an' : ''}.` });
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
          <h2>Verbindung</h2>
          <div className="dk-srv current">
            <StatusPill st={st} />
            <code className="grow" title={st.server ?? ''}>{st.server ? hostOf(st.server) : 'Kein Server aktiv'}</code>
            {st.server && <button type="button" className="btn ghost small" onClick={off}>Trennen</button>}
          </div>
        </section>
      )}
      {others.length > 0 && (
        <section className="dk-sec">
          <h2>{setup ? 'Zuletzt verbunden' : 'Gespeicherte Server'}</h2>
          {others.map((u) => (
            <div key={u} className="dk-srv">
              <code className="grow" title={u}>{hostOf(u)}</code>
              <button type="button" className="btn ghost small" disabled={!!busy} onClick={() => void go(u)}>{busy === u ? 'Verbinde …' : 'Verbinden'}</button>
              <button type="button" className="mini danger" title="Aus der Liste entfernen" aria-label={`${hostOf(u)} entfernen`} onClick={() => void forget(u)}><Icon n="x" size={14} /></button>
            </div>
          ))}
        </section>
      )}
      <form className="dk-sec" onSubmit={add}>
        <h2>{setup ? (others.length ? 'Oder neuer Server' : 'Server-Adresse') : 'Server hinzufügen'}</h2>
        <div className="dk-add">
          <input value={url} onChange={(e) => { setUrl(e.target.value); if (note?.kind !== 'busy') setNote(null); }} aria-label="Server-Adresse"
            placeholder="https://teamwerk.deine-firma.de" autoFocus={setup && !others.length} spellCheck={false} autoCapitalize="off" autoCorrect="off" />
          <button className="btn relief" disabled={!!busy || !url.trim()}>{busy === url.trim() ? 'Verbinde …' : 'Verbinden'}</button>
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
      <Switch on={st.autostart} set={(v) => set({ autostart: v })} title="Beim Anmelden am Mac starten" hint="Freigaben kommen auch ohne offenes Fenster an" />
      <Switch on={st.keepInTray} set={(v) => set({ keepInTray: v })} title="In der Menüleiste bleiben" hint="Fenster schließen versteckt es nur" />
    </section>
  );
}

function Setup({ settings }: { settings: boolean }) {
  const { st, load, err } = useStatus();
  return (
    <Shell title={settings ? 'Einstellungen' : 'Mit deinem Team verbinden'}
      sub={settings ? 'Für diese App auf diesem Mac. Alles andere stellst du in Teamwerk selbst ein.' : 'Deine Agenten laufen auf dem Server, auch wenn dieser Mac aus ist. Die App ist dein Fenster dorthin.'}>
      {!st ? (err ? <NoteLine note={{ kind: 'err', text: err }} /> : <div className="dk-check"><Bot color="ember" shape="nut" status="running" size={18} />Lädt …</div>) : <>
        <Connections st={st} load={load} setup={!settings} />
        {settings && <Prefs st={st} load={load} />}
        {settings && <button type="button" className="btn ghost auth-wide" onClick={() => void invoke('close_settings')}>Fertig</button>}
      </>}
    </Shell>
  );
}

function Offline({ toSetup }: { toSetup: () => void }) {
  const server = q.get('server') ?? '';
  const reason = q.get('reason') ?? 'Server nicht erreichbar.';
  const [left, setLeft] = useState(8);
  const [trying, setTrying] = useState(false);
  const retry = () => { setTrying(true); void invoke('retry_connect'); };
  useEffect(() => {
    if (trying) return;
    const t = setInterval(() => setLeft((n) => { if (n <= 1) { retry(); return 0; } return n - 1; }), 1000);
    return () => clearInterval(t);
  }, [trying]);
  return (
    <Shell title="Server nicht erreichbar" sub={<>Deine Agenten laufen dort weiter. Sobald der Server antwortet, geht es hier weiter.</>}>
      <div className="auth-note err" role="alert"><Icon n="cloud" size={15} /><span>{reason}</span></div>
      <p className="dk-server">{server}</p>
      <div className="dk-check">{trying ? <><Bot color="ember" shape="nut" status="running" size={18} />Verbinde …</> : `Neuer Versuch in ${left} s`}</div>
      <div className="dk-row"><button className="btn ghost" onClick={toSetup}>Adresse ändern</button><button className="btn relief" onClick={retry} disabled={trying}>Jetzt versuchen</button></div>
    </Shell>
  );
}

function Root() {
  const [view, setView] = useState<View>(startView);
  if (view === 'setup' || view === 'settings') return <Setup settings={view === 'settings'} />;
  if (view === 'offline') return <Offline toSetup={() => setView('setup')} />;
  return <main className="auth"><div className="dk-wait"><Bot color="ember" shape="nut" status="running" size={52} /><p>Verbinde mit deinem Teamwerk …</p></div></main>;
}

createRoot(document.getElementById('root')!).render(<Root />);

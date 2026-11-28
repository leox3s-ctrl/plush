import { Fragment, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { useStore, useOffline, call, ago, clock, when, dur, cadence, everyOf, lastStarts, statusOf, currentStep, DAYS, type State, type AgentT, type MessageT, type ApprovalT, type RoutineT, type RunT, type Status, type ProviderT, threadsOf, openAsks } from './api';
import { Bot, BotLink, Icon, Md, TEMPLATES, Sheet, Fold, markToken, SearchField, matches } from './ui';
import { Chat, ApprovalCard } from './chat';
import { go, toast, act, agentName, modelOpts, modelShown, modelsOf, typing, setToastSink, useSeen, unreadOf, markSeen, seenNow, type ToastT } from './bus';
import { Select, type Opt } from './select';
import { usePrefs, setPrefs, getPrefs, nextTheme, useAlerts, confetti, calmNow } from './prefs';
import { Settings, WorkspaceMenu, Shortcuts, useGoKeys } from './settings';
import { AgentPanel } from './agent-setup';
// noVNC only loads when someone opens the screen tab.
const Screen = lazy(() => import('./screen').then((m) => ({ default: m.Screen })));
import { ThreadTree, newThread, rememberThread, agentPath } from './threads';
import { QuickSend } from './quick';
import { TaskHost, openTask } from './task';
import { ShareRun } from './runshare';
import { HireDialog } from './hire';
import './hire.css';
import './provider.css';
import './routines.css';
import { Vault, AgentVault } from './vault';
import { Activity } from './activity';
import { Connections } from './connections';
import { Freiraum, modeLabel } from './freiraum';
import { tokenNow } from './auth';
import { GroupNav, GroupSheet, GroupView, groupUnread } from './groups';
import './groups.css';
import { Members, Face, useMe } from './members';
import { inIOS } from './desktop';
import { useNativeSync } from './native-sync';
import { Setup, useSetupNeeded, restartSetup } from './onboarding';
import { Home, useNarrow, NARROW } from './home';
import { AgentsPage, TasksPage, ActivityPage, GroupsPage } from './dash';
import { softDelete, usePending } from './softdel';
import { G2Side, G2Home, G2AgentView, G2GroupView, G2Page, CommandPalette, Verwaltung } from './g2';
import { legacyRoute, VW_IDS, ARBEIT_IDS } from './g2-actions';

function useRoute() {
  const [h, setH] = useState(location.hash || '#/');
  useEffect(() => { const f = () => setH(location.hash || '#/'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h.replace(/^#\//, '').split('/');
}
function useStoredFlag(key: string, def: boolean): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(() => { try { const x = localStorage.getItem(key); return x === null ? def : x === '1'; } catch { return def; } });
  return [v, (n) => { setV(n); try { localStorage.setItem(key, n ? '1' : '0'); } catch {} }];
}
/** Seiten, die die App kennt; alles andere führt zu den Chats. */
const KNOWN = new Set(['verwaltung', 'arbeit', 'home', 'agents', 'tasks', 'activity', 'groups', 'a', 'g', 'chats', 'inbox', 'routines', 'mitglieder', 'brain', 'runs', 'connections', 'settings', 'provider', 'freiraum', 'autopilot', 'vault']);
const STATUS: Record<Status, string> = { running: 'arbeitet', waiting: 'wartet auf dich', idle: 'bereit' };
const COLORS = ['ember', 'amber', 'lime', 'mint', 'teal', 'sky', 'violet', 'rose', 'clay', 'slate'];

const cycleTheme = () => setPrefs({ theme: nextTheme(getPrefs().theme) });

/* Sidebar width: drag the edge, arrow keys when focused, double-click resets. Stored per browser. */
const SIDE = { def: 264, min: 200, max: 480 };
const clampW = (w: number) => Math.round(Math.min(SIDE.max, Math.max(SIDE.min, w)));
function useSideWidth(): [number, (w: number) => void] {
  const [w, setW] = useState(() => { try { const v = Number(localStorage.getItem('tw-side-w')); return v ? clampW(v) : SIDE.def; } catch { return SIDE.def; } });
  return [w, (n) => { const c = clampW(n); setW(c); try { localStorage.setItem('tw-side-w', String(c)); } catch {} }];
}
function Resizer({ width, set, app }: { width: number; set: (w: number) => void; app: RefObject<HTMLDivElement | null> }) {
  const drag = useRef(false);
  const live = (w: number) => app.current?.style.setProperty('--side-w', clampW(w) + 'px');
  const end = (e: React.PointerEvent) => {
    if (!drag.current) return;
    drag.current = false;
    document.body.classList.remove('resizing');
    set(e.clientX);
  };
  return (
    <div
      className="side-resize" role="separator" aria-orientation="vertical" aria-label="Seitenleiste verbreitern oder verschmälern"
      aria-valuenow={width} aria-valuemin={SIDE.min} aria-valuemax={SIDE.max} tabIndex={0} title="Ziehen zum Anpassen, Doppelklick setzt zurück"
      onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); document.body.classList.add('resizing'); }}
      onPointerMove={(e) => { if (drag.current) live(e.clientX); }}
      onPointerUp={end} onPointerCancel={end}
      onDoubleClick={() => set(SIDE.def)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 10;
        if (e.key === 'ArrowLeft') { e.preventDefault(); set(width - step); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); set(width + step); }
        else if (e.key === 'Home') { e.preventDefault(); set(SIDE.min); }
        else if (e.key === 'End') { e.preventDefault(); set(SIDE.max); }
      }}
    />
  );
}

export function App() {
  const appRef = useRef<HTMLDivElement>(null);
  const [sideW, setSideW] = useSideWidth();
  const s = useStore();
  const offline = useOffline();
  const hashRoute = useRoute();
  /* Schmal (iPhone): Startseite ist die Chatliste (home.tsx) statt der Seitenleiste, wie in der Rerun-App. */
  const narrow = useNarrow();
  const bare = !location.hash || location.hash === '#/';
  /* Ohne Adresse gleich den Chat mit der Koordination zeigen (schmal: die Chatliste), statt kurz eine leere Seite zu zeigen (die Adresse folgt per Effekt). */
  const raw = bare ? [narrow ? 'chats' : 'home'] : hashRoute;
  /* Breit: frühere Seiten (#/inbox, #/routines, #/settings/… ) öffnen die Verwaltung über dem Chat; die Adresse wird per Effekt ersetzt. */
  /* Frühere Adressen der Arbeit (auch #/verwaltung/aufgaben) führen auf die Arbeitsseiten (#/arbeit/<bereich>). */
  const old = !narrow ? (raw[0] === 'verwaltung' && ARBEIT_IDS.has(raw[1] ?? '') ? [raw[1]!, raw[2]] as [string, string?] : legacyRoute(raw[0], raw[1])) : null;
  const oldBase = old && ARBEIT_IDS.has(old[0]) ? 'arbeit' : 'verwaltung';
  const [route0, arg0, sub0] = (old ? [oldBase, old[0], old[1]] : raw) as (string | undefined)[] as [string, string?, string?];
  /* #/hire opens the hiring dialog over whatever page you were on. */
  const hiring = route0 === 'hire';
  /* #/g/new opens the group dialog the same way. */
  const grouping = route0 === 'g' && arg0 === 'new';
  /* #/verwaltung/<bereich> liegt als Fenster über dem, was vorher offen war (breit). */
  const managing = !narrow && route0 === 'verwaltung';
  const behind = useRef<string[]>([narrow ? 'chats' : 'home']);
  if (!hiring && !grouping && !managing) behind.current = raw;
  const [route, arg, sub] = hiring || grouping || managing ? behind.current : [route0, arg0, sub0];
  useEffect(() => { if (old) location.replace(`#/${oldBase}/${old[0]}${old[1] ? '/' + old[1] : ''}`); }, [old?.[0], old?.[1]]);
  // Die Hülle der breiten Ansicht setzt ihre Farben auf <html>, damit auch Dialoge außerhalb der App sie bekommen.
  useEffect(() => { document.documentElement.classList.toggle('g2', !narrow); }, [narrow]);
  const [nav, setNav] = useState(false);
  const [pal, setPal] = useState(false);
  const [msg, setMsg] = useState<ToastT | null>(null);
  const [keys, setKeys] = useState(false);
  const [wsm, setWsm] = useState(false);
  const [tm, setTm] = useState(false); // breit: Teamwerk-Menü oben am Logo
  // Breit: Seitenleiste einklappbar (⌘\\), pro Browser gemerkt.
  const [sideOn, setSideOnRaw] = useStoredFlag('tw-g2-side', true);
  const sideRef = useRef(sideOn); sideRef.current = sideOn;
  const setSideOn = (v: boolean | ((x: boolean) => boolean)) => setSideOnRaw(typeof v === 'function' ? v(sideRef.current) : v);
  useGoKeys(() => setKeys(true), cycleTheme);
  useEffect(() => { const k = () => setKeys(true), p = () => setPal(true); addEventListener('tw:keys', k); addEventListener('tw:palette', p); return () => { removeEventListener('tw:keys', k); removeEventListener('tw:palette', p); }; }, []);
  useEffect(() => { let t: any, n = 0; setToastSink((x) => { setMsg({ ...x, id: ++n }); clearTimeout(t); t = setTimeout(() => setMsg(null), x.undo ? 6000 : 3200); }); }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPal((p) => !p); }
      if (e.key === 'Escape') { setPal(false); setNav(false); }
      // Breit: ⌘\ klappt die Seitenleiste, ⌘, öffnet die Einstellungen in der Verwaltung.
      if ((e.metaKey || e.ctrlKey) && e.key === '\\' && !matchMedia(NARROW).matches) { e.preventDefault(); setSideOn((v) => !v); }
      if ((e.metaKey || e.ctrlKey) && e.key === ',' && !matchMedia(NARROW).matches) { e.preventDefault(); go('verwaltung/allgemein'); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, []);
  useEffect(() => setNav(false), [route, arg, sub]);
  // Schmal (iPhone): Tippen auf einen Chat in der Seitenleiste klappt sie ein, auch wenn es der schon offene Chat ist
  // (dann ändert sich die Adresse nicht). Gilt für Agenten, Gruppen, die Koordination und Gespräche im Baum.
  useEffect(() => {
    if (!nav) return;
    const f = (e: MouseEvent) => { if ((e.target as Element | null)?.closest?.('.side .agent, .side .cc-main, .side .thr-main')) setNav(false); };
    addEventListener('click', f);
    return () => removeEventListener('click', f);
  }, [nav]);
  // Schmal und mit Finger (iPhone): vom linken Rand nach rechts wischen öffnet die Seitenleiste, nach links wischen schließt sie.
  useEffect(() => {
    const narrow = matchMedia('(max-width: 860px) and (pointer: coarse)');
    let x0 = -1, y0 = 0, fromEdge = false;
    const start = (e: TouchEvent) => { if (!narrow.matches || e.touches.length !== 1) { x0 = -1; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; fromEdge = x0 < 28; };
    const move = (e: TouchEvent) => {
      if (x0 < 0) return;
      const dx = e.touches[0].clientX - x0, dy = Math.abs(e.touches[0].clientY - y0);
      if (dy > 40) { x0 = -1; return; }
      // Schmal gibt es keine Seitenleiste mehr: vom Rand wischen führt zurück zur Chatliste, wie „Zurück“ in iOS.
      if (fromEdge && dx > 50) { if (!/^#\/chats/.test(location.hash) && !document.querySelector('.home')) go('chats'); x0 = -1; }
    };
    addEventListener('touchstart', start, { passive: true });
    addEventListener('touchmove', move, { passive: true });
    return () => { removeEventListener('touchstart', start); removeEventListener('touchmove', move); };
  }, []);
  useEffect(() => { if (s) for (const a of s.agents) if (seenNow()[a.id] === undefined) markSeen(a.id, Math.max(0, ...s.messages.filter((m) => m.agentId === a.id).map((m) => m.ts))); }, [s?.agents.length]);
  const agent = s && route === 'a' ? s.agents.find((a) => a.id === arg) : undefined;
  const seenMap = seenNow();
  const newCount = !s ? 0 : s.agents.reduce((n, a) => n + (agent?.id === a.id ? 0 : unreadOf(s, seenMap, a.id)), 0) + (s.groups ?? []).reduce((n, g) => n + (route === 'g' && arg === g.id ? 0 : groupUnread(s, seenMap, g)), 0) + s.approvals.filter((a) => a.status === 'open').length;
  useAlerts(s, newCount);
  // iPhone-App (ios/): Mitteilungen, Zahl am Symbol und Dynamic Island. Auf dem Mac macht das die Menüleiste.
  useNativeSync(s, offline, inIOS);
  /* Wer sich neu registriert hat, richtet zuerst ein (onboarding.tsx): eigener Bildschirm vor der App. */
  const setup = useSetupNeeded(s);
  // Ohne Adresse öffnet Teamwerk den Chat mit der Koordination.
  useEffect(() => { if (s && (!location.hash || location.hash === '#/')) location.replace(matchMedia(NARROW).matches ? '#/chats' : '#/home'); }, [!!s]);
  // Unbekannte Adressen (auch die frühere Werkstatt, #/werkstatt) und gelöschte Agenten oder Gruppen führen zu den Chats.
  const lost = !!s && !bare && !hiring && !grouping && (!KNOWN.has(route) || (route === 'a' && !agent) || (route === 'g' && !s.groups?.some((g) => g.id === arg)) || (route === 'arbeit' && !ARBEIT_IDS.has(arg ?? '')) || (managing && !VW_IDS.has(arg0 ?? '')));
  useEffect(() => { if (lost) location.replace(managing ? '#/verwaltung/freigaben' : route === 'arbeit' ? '#/arbeit/freigaben' : '#/chats'); }, [lost]);
  // Die Chatliste gibt es nur schmal; im breiten Fenster führt #/chats zur Koordination (z. B. nach dem Drehen eines Tablets).
  useEffect(() => { if (s && !narrow && route === 'chats') location.replace('#/home'); }, [narrow, route, !!s]);
  if (!s) return <div className="boot"><Bot color="ember" shape="nut" status="running" size={52} /><p>{offline ? 'Der Server ist gerade nicht erreichbar. Teamwerk verbindet sich automatisch neu.' : 'Teamwerk startet …'}</p></div>;
  const toastEl = msg && <div className="toast" role="status" key={msg.id}><span>{msg.text}</span>{msg.undo && <button onClick={() => { msg.undo!(); setMsg(null); }}>Rückgängig</button>}</div>;
  if (setup) { document.title = 'Teamwerk einrichten'; return <><Setup s={s} />{toastEl}</>; }
  document.title = newCount ? `(${newCount}) Teamwerk` : 'Teamwerk';
  let view: ReactNode;
  // Schmal ist die Chatliste die Startseite, auch unter #/home (z. B. nach dem Verkleinern des Fensters).
  const home = narrow && (route === 'chats' || route === 'home');
  if (home) view = <Home s={s} menuOpen={wsm} onMenu={() => setWsm(!wsm)} />;
  else if (agent) view = <AgentView s={s} agent={agent} tab={sub === 'setup' ? 'setup' : sub === 'screen' && agent.tools.includes('computer') ? 'screen' : 'chat'} thread={sub && sub !== 'setup' && sub !== 'screen' ? sub : undefined} key={agent.id} />;
  else if (route === 'g' && s.groups?.some((g) => g.id === arg)) { const g = s.groups.find((x) => x.id === arg)!; view = <GroupView s={s} g={g} key={g.id} />; }
  else if (route === 'agents') view = <AgentsPage s={s} />;
  else if (route === 'tasks') view = <TasksPage s={s} />;
  else if (route === 'activity') view = <ActivityPage s={s} />;
  else if (route === 'groups') view = <GroupsPage s={s} />;
  else if (route === 'inbox') view = <Inbox s={s} />;
  else if (route === 'routines') view = <Routines s={s} />;
  else if (route === 'mitglieder') view = <Members s={s} />;
  else if (route === 'brain') view = <Brain s={s} />;
  else if (route === 'runs') view = <Runs s={s} id={arg} key={arg ?? 'list'} />;
  else if (route === 'connections') view = <Connections s={s} focus={arg} />;
  // Freiraum lebt in den Einstellungen; alte Adressen (#/freiraum, #/autopilot) führen dorthin.
  else if (route === 'settings' || route === 'provider' || route === 'freiraum' || route === 'autopilot') view = <Settings s={s} section={route === 'provider' ? 'modelle' : route === 'freiraum' || route === 'autopilot' ? 'freiraum' : arg} onKeys={() => setKeys(true)} models={<Provider s={s} />} freiraum={<Freiraum s={s} />} />;
  else if (route === 'vault') view = <Vault s={s} />;
  else if (route === 'arbeit') view = <VwPage s={s} sec={arg ?? 'freigaben'} arg={sub} onKeys={() => setKeys(true)} />;
  else view = <Home s={s} menuOpen={wsm} onMenu={() => setWsm(!wsm)} />;
  if (!narrow) {
    const close = () => go(behind.current.filter(Boolean).join('/') || 'home');
    const wide = agent ? <G2AgentView s={s} agent={agent} rest={managing || hiring || grouping ? behind.current : raw} key={agent.id} />
      : route === 'g' && s.groups?.some((g) => g.id === arg) ? <G2GroupView s={s} g={s.groups.find((x) => x.id === arg)!} key={arg} />
        : route === 'arbeit' ? <G2Page><VwPage s={s} sec={arg!} arg={sub} onKeys={() => setKeys(true)} key={arg} /></G2Page>
          : <G2Home s={s} />;
    return (
      <div className={'app g2' + (sideOn ? '' : ' g2-col')} ref={appRef} style={{ '--side-w': sideW + 'px' } as React.CSSProperties}>
        <G2Side s={s} route={route} arg={arg} sub={sub} collapsed={!sideOn} toggle={() => setSideOn(!sideOn)} onSearch={() => setPal(true)} menu={wsm} onMenu={() => { setTm(false); setWsm(!wsm); }} teamMenu={tm} onTeamMenu={() => { setWsm(false); setTm(!tm); }} />
        {sideOn && <Resizer width={sideW} set={setSideW} app={appRef} />}
        <main className="g2-main">
          {offline && <div className="banner">Die Verbindung zum Server ist unterbrochen. Sie wird automatisch wieder aufgebaut.</div>}
          {wide}
        </main>
        {wsm && <WorkspaceMenu s={s} part={sideOn ? 'me' : undefined} close={() => setWsm(false)} />}
        {tm && sideOn && <WorkspaceMenu s={s} part="team" close={() => setTm(false)} />}
        {managing && <Verwaltung s={s} sec={arg0!} arg={sub0} close={close} render={(sec, a) => <VwPage s={s} sec={sec} arg={a} onKeys={() => setKeys(true)} />} />}
        {keys && <Shortcuts close={() => setKeys(false)} />}
        {pal && <CommandPalette s={s} agent={agent} close={() => setPal(false)} />}
        {hiring && <HireDialog s={s} team={arg0 ? decodeURIComponent(arg0) : undefined} close={() => go(behind.current.filter(Boolean).join('/'))} />}
        {grouping && <GroupSheet s={s} close={() => go(behind.current.filter(Boolean).join('/'))} />}
        <TaskHost s={s} />
        {toastEl}
      </div>
    );
  }
  return (
    <div className={'app' + (nav ? ' nav-open' : '') + (narrow ? ' narrow' : '') + (home ? ' at-home' : '')} ref={appRef} style={{ '--side-w': sideW + 'px' } as React.CSSProperties}>
      {/* Schmal ersetzt die Chatliste die Seitenleiste. */}
      {!narrow && <Sidebar s={s} route={route} arg={arg} sub={sub} onSearch={() => setPal(true)} menu={wsm} onMenu={() => setWsm(!wsm)} />}
      {wsm && <WorkspaceMenu s={s} close={() => setWsm(false)} />}
      {keys && <Shortcuts close={() => setKeys(false)} />}
      {!narrow && <Resizer width={sideW} set={setSideW} app={appRef} />}
      <div className="veil" onClick={() => setNav(false)} />
      <main className="main">
        {narrow ? !home && <button className="menu back" aria-label="Zurück zu den Chats" onClick={() => go('chats')}><Icon n="chev" /></button>
          : <button className="menu" aria-label="Menü" onClick={() => setNav(true)}><Icon n="menu" /></button>}
        {offline && <div className="banner">Die Verbindung zum Server ist unterbrochen. Sie wird automatisch wieder aufgebaut.</div>}
        {view}
      </main>
      {pal && <Palette s={s} close={() => setPal(false)} />}
      {hiring && <HireDialog s={s} team={arg0 ? decodeURIComponent(arg0) : undefined} close={() => go(behind.current.filter(Boolean).join('/'))} />}
      {grouping && <GroupSheet s={s} close={() => go(behind.current.filter(Boolean).join('/'))} />}
      <TaskHost s={s} />
      {toastEl}
    </div>
  );
}

/** Ein Bereich der Verwaltung: bettet die bestehenden Seiten ein. */
const SET_SEC: Record<string, string> = { allgemein: 'team', profil: 'profil', darstellung: 'darstellung', modelle: 'modelle', freiraum: 'freiraum', benachrichtigungen: 'benachrichtigungen', daten: 'daten', desktop: 'desktop' };
function VwPage({ s, sec, arg, onKeys }: { s: State; sec: string; arg?: string; onKeys: () => void }) {
  switch (sec) {
    case 'freigaben': return <Inbox s={s} title="Freigaben & Fragen" />;
    case 'aufgaben': return <TasksPage s={s} />;
    case 'aktivitaet': return <ActivityPage s={s} />;
    case 'laeufe': return <Runs s={s} id={arg} key={arg ?? 'list'} />;
    case 'automationen': return <Routines s={s} />;
    case 'wissen': return <Brain s={s} id={arg} key={arg ?? 'list'} />;
    case 'agenten': return <AgentsPage s={s} />;
    case 'gruppen': return <GroupsPage s={s} />;
    case 'mitglieder': return <Members s={s} />;
    case 'verbindungen': return <Connections s={s} focus={arg} />;
    case 'tresor': return <Vault s={s} />;
    default: return <Settings s={s} bare section={SET_SEC[sec] ?? 'team'} onKeys={onKeys} models={<Provider s={s} />} freiraum={<Freiraum s={s} />} />;
  }
}

/* ---------------- sidebar ---------------- */
function Sidebar({ s, route, arg, sub, onSearch, menu, onMenu }: { s: State; route: string; arg?: string; sub?: string; onSearch: () => void; menu: boolean; onMenu: () => void }) {
  const seen = useSeen();
  const gone = usePending();
  const asks = openAsks(s).filter((x) => !x.groupId);
  const openThread = sub;
  const row = (a: AgentT) => {
    const st = statusOf(s, a.id);
    const last = [...s.messages].reverse().find((m) => m.agentId === a.id && m.from !== 'system' && !m.groupId);
    const sub = st === 'running' ? currentStep(s, a.id) ?? 'arbeitet …' : st === 'waiting' ? 'wartet auf dich' : last ? last.text.replace(/\[\[Antworten:[^\]]*\]\]/g, '').replace(/[#*`>\n]+/g, ' ').slice(0, 80) : a.role;
    const here = route === 'a' && arg === a.id;
    // Im Chat mit einem Agenten lenkt die Vorschau der anderen ab: dort nur Name und Zustand (arbeitet, wartet), kein Nachrichtentext.
    const quiet = route === 'a' && !here && st === 'idle';
    const unread = here ? 0 : unreadOf(s, seen, a.id);
    // Wartet hier eine Freigabe oder Frage, führt der Klick in das Gespräch, in dem sie steht.
    const mine = asks.filter((x) => x.a.agentId === a.id);
    const to = mine.length && !(s.threads ?? []).find((t) => t.id === mine[0].threadId)?.main ? `a/${a.id}/${mine[0].threadId}` : 'a/' + a.id;
    const label = mine.length ? `${a.name}, ${mine.length} ${mine.length === 1 ? 'wartet' : 'warten'} auf dich` : unread ? `${a.name}, ${unread} neu` : undefined;
    return (
      <Fragment key={a.id}>
      <div className={`agent-row tint c-${a.color}` + (a.isChief ? ' chief' : '')}>
        <button className={'agent' + (here ? ' on' : '') + (unread || mine.length ? ' unread' : '')} aria-current={here ? 'page' : undefined} onClick={() => go(to)} aria-label={label}>
          <span className="av-wrap"><Bot color={a.color} seed={a.id} status={st} size={32} />{mine.length ? <em key={'ask' + mine.length} className="av-badge ask" title="Braucht dein Ja oder eine Antwort">{mine.length}</em> : unread ? <em key={unread} className="av-badge">{unread}</em> : null}</span>
          <span className="agent-t"><b>{a.name}</b>{!quiet && <small className={st !== 'idle' ? 'live' : ''}>{sub}</small>}</span>
          {last && st === 'idle' ? <time>{ago(last.ts).replace('vor ', '')}</time> : null}
        </button>
        <span className="agent-acts">
          {!a.isChief && <button className={'mini' + (a.pinned ? ' on' : '')} title={a.pinned ? 'Lösen' : 'Anheften'} aria-label={`${a.name} ${a.pinned ? 'lösen' : 'anheften'}`} aria-pressed={!!a.pinned} onClick={() => act(call('PATCH', `/agents/${a.id}`, { pinned: !a.pinned }))}><Icon n="pin" size={15} /></button>}
          <button className="mini" title="Bearbeiten" aria-label={`${a.name} bearbeiten`} onClick={() => go(`a/${a.id}/setup`)}><Icon n="edit" size={15} /></button>
          {!a.isChief && <button className="mini danger" title="Löschen" aria-label={`${a.name} löschen`} onClick={() => { if (here) go(chief ? 'a/' + chief.id : 'chats'); softDelete(a.id, `/agents/${a.id}`, `„${a.name}“`); }}><Icon n="trash" size={15} /></button>}
        </span>
      </div>
      {/* Gespräche des offenen Agenten hängen als Baum direkt darunter. */}
      {here && <ThreadTree s={s} agent={a} current={threadsOf(s, a.id).find((t) => t.id === openThread)?.id ?? threadsOf(s, a.id)[0].id} />}
      </Fragment>
    );
  };
  const chief = s.agents.find((a) => a.isChief);
  const team = s.agents.filter((a) => !a.isChief && !gone(a.id));
  // Keine Abschnitte: Angeheftete oben, danach alle anderen. Der Name des Bots reicht als Beschriftung.
  const list = [...team.filter((a) => a.pinned), ...team.filter((a) => !a.pinned)];
  const connWarn = s.connectors.some((c) => (c.status ?? 'ready') !== 'ready');
  const activeRoutines = s.routines.filter((r) => r.enabled).length;
  const me = useMe(s);
  return (
    <aside className="side">
      {/* Ein Kopf: dein Profilbild öffnet das Menü mit Profil und Teamwerk, die Suche direkt darunter. */}
      <div className="side-top">
        <button className={'brand' + (menu ? ' on' : '')} onClick={onMenu} aria-haspopup="menu" aria-expanded={menu} title="Profil und Teamwerk"><span className="brand-mark"><Face m={me} size={28} /></span><b className="grow">{s.settings.workspace}</b>{connWarn && !menu ? <i className="dot warn" title="Eine Verbindung braucht eine Anmeldung" /> : null}<Icon n="chev" size={14} /></button>
        <button className="nav search" onClick={onSearch}><Icon n="search" /><span>Suchen …</span><kbd>⌘K</kbd></button>
        {/* Direktzugriff oben: drei kleine Kacheln unter der Suche. */}
        <nav className="side-tiles" aria-label="Direktzugriff">
          {([
            ['connections', 'plug', 'Verbindungen', connWarn ? <i className="dot warn" title="Eine Verbindung braucht eine Anmeldung" /> : null],
            ['routines', 'clock', 'Automationen', activeRoutines ? <em className="tile-n">{activeRoutines}</em> : null],
            ['settings', 'gear', 'Einstellungen', null],
          ] as [string, string, string, ReactNode][]).map(([to, icon, label, mark]) => (
            <button key={to} className={'side-tile' + (route === to ? ' on' : '')} title={label} aria-current={route === to ? 'page' : undefined} onClick={() => go(to)}>
              <Icon n={icon} size={14} /><span>{label}</span>{mark}
            </button>))}
        </nav>
      </div>
      {/* Darunter nur die Chats. Was dich braucht, zeigt ein Badge am Chat; Automationen, Mitglieder, Wissen und Aktivität stehen im Team-Menü. */}
      {chief && <ChiefCard s={s} chief={chief} here={route === 'a' && arg === chief.id} unread={route === 'a' && arg === chief.id ? 0 : unreadOf(s, seen, chief.id)} mine={asks.filter((x) => x.a.agentId === chief.id)} />}
      {chief && route === 'a' && arg === chief.id && <ThreadTree s={s} agent={chief} current={threadsOf(s, chief.id).find((t) => t.id === openThread)?.id ?? threadsOf(s, chief.id)[0].id} />}
      {/* Keine Überschriften: nur die Bots mit Namen, „Agent einstellen“ steht leise am Ende. */}
      <div className="team">
        {list.map(row)}
        <button className="side-add" onClick={() => go('hire')}><Icon n="plus" size={14} /><span>Agent einstellen</span></button>
      </div>
      <GroupNav s={s} route={route} arg={arg} />
    </aside>
  );
}

/* Die Koordination als feste Karte oben in der Seitenleiste: Tür zum Team, mit dem Zustand des ganzen Teams.
   Ersetzt den früheren Team-Puls unten. */
function ChiefCard({ s, chief, here, unread, mine }: { s: State; chief: AgentT; here: boolean; unread: number; mine: { a: ApprovalT; threadId: string }[] }) {
  const gone = usePending();
  const st = statusOf(s, chief.id);
  const open = s.approvals.filter((a) => a.status === 'open').length;
  const busy = s.agents.filter((a) => !gone(a.id) && statusOf(s, a.id) === 'running').length;
  const next = s.routines.filter((r) => r.enabled && r.nextAt && r.nextAt > Date.now()).sort((a, b) => a.nextAt! - b.nextAt!)[0];
  const tone = open ? 'warn' : busy ? 'live' : 'ok';
  const head = [open ? `${open} ${open === 1 ? 'wartet' : 'warten'} auf dich` : '', busy ? `${busy} ${busy === 1 ? 'arbeitet' : 'arbeiten'}` : ''].filter(Boolean).join(' · ') || 'Alle bereit';
  const to = mine.length && !(s.threads ?? []).find((t) => t.id === mine[0].threadId)?.main ? `a/${chief.id}/${mine[0].threadId}` : 'a/' + chief.id;
  // Öffnet die Schnell-Eingabe: der Text geht in den Chat, in den du zuletzt geschrieben hast.
  const [quick, setQuick] = useState(false);
  return (
    <div className={'chief-card ' + tone + (here ? ' on' : '')}>
      {quick && <QuickSend s={s} close={() => setQuick(false)} />}
      <button className="cc-main" onClick={() => go(to)} aria-current={here ? 'page' : undefined} aria-label={`${chief.name}: ${head}`}>
        <span className="av-wrap"><Bot color={chief.color} seed={chief.id} status={st} size={38} />{mine.length ? <em className="av-badge ask" title="Braucht dein Ja oder eine Antwort">{mine.length}</em> : unread ? <em className="av-badge">{unread}</em> : null}</span>
        <span className="cc-t"><b>{chief.name}</b><small><i className="dot" aria-hidden="true" />{head}</small>{next && !open && !busy ? <small className="cc-next">Nächster Lauf {when(next.nextAt!).replace('heute ', '')}</small> : null}</span>
      </button>
      <div className="cc-row">
        <button className="cc-ask" onClick={() => setQuick(true)} aria-haspopup="dialog"><Icon n="send" size={14} /><span>Sag’s dem Team …</span></button>
        <button className="cc-task" onClick={openTask} aria-haspopup="dialog" title="Neue Aufgabe: Endergebnis beschreiben, der Agent plant den Weg"><Icon n="target" size={14} /><span>Aufgabe</span></button>
      </div>
    </div>
  );
}

function Palette({ s, close }: { s: State; close: () => void }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const gone = usePending();
  const all = [
    ...s.agents.filter((a) => !gone(a.id)).map((a) => ({ to: 'a/' + a.id, label: a.name, sub: a.role, bot: a })),
    ...(s.groups ?? []).map((g) => ({ to: 'g/' + g.id, label: g.title, sub: 'Gruppenchat · ' + g.members.map((m) => s.agents.find((a) => a.id === m.agentId)?.name).filter(Boolean).join(', ') })),
    { to: 'task', label: 'Neue Aufgabe', sub: 'Endergebnis beschreiben, der Agent plant den Weg und fragt nach' },
    { to: 'g/new', label: 'Gruppenchat starten', sub: 'Agenten mit Rollen miteinander reden lassen' },
    { to: 'start', label: 'Einrichtung', sub: 'Business, Vorschläge und Einstellungen noch einmal durchgehen' },
    { to: 'inbox', label: 'Inbox', sub: 'Ja, Nein und Fragen deiner Agenten' },
    { to: 'routines', label: 'Automationen', sub: 'Zeitpläne und Webhooks' }, { to: 'brain', label: 'Wissen', sub: 'Was jeder Agent über deinen Betrieb weiß' },
    { to: 'runs', label: 'Aktivität', sub: 'Was gelaufen ist' }, { to: 'hire', label: 'Agent einstellen', sub: 'Vorlage oder eigene Stelle' },
    { to: 'settings/modelle', label: 'Modelle', sub: 'Einstellungen · Abo, Token, API-Key, eigener Endpunkt' }, { to: 'settings/freiraum', label: 'Freiraum', sub: 'Einstellungen · Wie viel Agenten ohne dich dürfen' },
    { to: 'settings', label: 'Einstellungen', sub: 'Team, Modelle, Darstellung, Benachrichtigungen, Ruhezeiten' },
    { to: 'vault', label: 'Tresor', sub: 'Passwörter, Logins und Schlüssel für Agenten' },
    { to: 'connections', label: 'Verbindungen', sub: 'Gmail, Kalender und weitere Dienste anbinden' },
    { to: 'mitglieder', label: 'Mitglieder', sub: 'Menschen in dein Teamwerk einladen' },
  ] as { to: string; label: string; sub: string; bot?: AgentT }[];
  const hits = all.filter((x) => !q || (x.label + ' ' + x.sub).toLowerCase().includes(q.toLowerCase())).slice(0, 9);
  const pick = (x?: { to: string }) => { if (!x) return; close(); if (x.to === 'start') restartSetup(s); else if (x.to === 'task') openTask(); else go(x.to); };
  return (
    <div className="pal" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="pal-box" role="dialog" aria-modal="true" aria-label="Suche">
        <input autoFocus placeholder="Agent oder Seite suchen …" aria-label="Agent oder Seite suchen" value={q} onChange={(e) => { setQ(e.target.value); setI(0); }}
          onKeyDown={(e) => { const n = hits.length; if (!n) return; if (e.key === 'ArrowDown') { e.preventDefault(); setI((i + 1) % n); } else if (e.key === 'ArrowUp') { e.preventDefault(); setI((i - 1 + n) % n); } else if (e.key === 'Enter') { e.preventDefault(); pick(hits[i]); } }} />
        <div className="pal-list">{hits.map((x, j) => (
          <button key={x.to} className={j === i ? 'on' : ''} onMouseEnter={() => setI(j)} onClick={() => pick(x)}>
            {x.bot ? <Bot color={x.bot.color} seed={x.bot.id} size={24} /> : <span className="pal-ic"><Icon n="arrow" size={15} /></span>}<b>{x.label}</b><small>{x.sub}</small>
          </button>))}
          {!hits.length && <p className="mut pad">Nichts gefunden.</p>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- agent ---------------- */
function AgentView({ s, agent, tab, thread }: { s: State; agent: AgentT; tab: 'chat' | 'setup' | 'screen'; thread?: string }) {
  const setTab = (t: 'chat' | 'setup' | 'screen') => go(`a/${agent.id}${t === 'chat' ? '' : '/' + t}`);
  const threads = threadsOf(s, agent.id);
  const th = threads.find((t) => t.id === thread) ?? threads[0];
  useEffect(() => { if (thread && s.threads && !s.threads.some((t) => t.id === thread)) go('a/' + agent.id); }, [thread, s.threads?.length]);
  const st = statusOf(s, agent.id);
  // Schmal (iPhone) gibt es keine Seitenleiste mit dem Gesprächsbaum: ein Knopf im Kopf öffnet die Gespräche und „Neues Gespräch“.
  const narrow = useNarrow();
  const [convos, setConvos] = useState(false);
  useEffect(() => { setConvos(false); rememberThread(agent.id, th.id); }, [th.id]);
  return (
    <div className={`agent-view c-${agent.isChief ? 'chief' : agent.color}` + (agent.isChief ? ' is-chief' : '')}>
      <header className="agent-head">
        <BotLink agent={agent} status={st} size={38} />
        <div className="grow"><h1>{agent.name}</h1><p>{narrow && !th.main ? th.title : agent.role}</p></div>
        {narrow && <button className="convo-btn" onClick={() => setConvos(true)} aria-haspopup="dialog" aria-label={`Gespräche mit ${agent.name}, neues Gespräch`}><Icon n="edit" size={17} /></button>}
        <span key={st} className={'pill ' + st} role="status">{STATUS[st]}</span>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'chat'} aria-label="Gespräch" onClick={() => setTab('chat')}><Icon n="chat" size={15} /><span>Gespräch</span></button>
          {agent.tools.includes('computer') && <button role="tab" aria-selected={tab === 'screen'} aria-label="Bildschirm" onClick={() => setTab('screen')}><Icon n="laptop" size={15} /><span>Bildschirm</span></button>}
          <button role="tab" aria-selected={tab === 'setup'} aria-label="Einstellungen" onClick={() => setTab('setup')}><Icon n="gear" size={15} /><span>Einstellungen</span></button>
        </div>
        <Crew s={s} here={agent} />
      </header>
      {convos && (
        <div className="convo-veil" onClick={(e) => e.target === e.currentTarget && setConvos(false)}>
          <div className="convo-sheet" role="dialog" aria-modal="true" aria-label={`Gespräche mit ${agent.name}`}>
            <i className="convo-grip" aria-hidden="true" />
            <button className="btn convo-new" onClick={() => { setConvos(false); void newThread(agent.id); }}><Icon n="plus" size={15} />Neues Gespräch</button>
            <ThreadTree s={s} agent={agent} current={th.id} />
          </div>
        </div>
      )}
      {/* Details öffnen sich als Panel rechts neben dem Chat; die Gespräche stehen links unter dem Agenten. */}
      {tab === 'screen' ? <Suspense fallback={null}><Screen s={s} agent={agent} /></Suspense>
        : <div className={'agent-body' + (tab === 'setup' ? ' with-panel' : '')}><div className="agent-chat"><Chat s={s} agent={agent} threadId={th.id} key={th.id} /></div>{tab === 'setup' && <AgentPanel s={s} agent={agent} close={() => setTab('chat')} key={agent.id} />}</div>}
    </div>
  );
}

/** Leitstand im Kopf jedes Agenten-Chats: das Team mit Zustand, ein Tipp wechselt zum jeweiligen Chat.
 *  Bei der Koordination stehen die anderen Agenten, bei allen anderen das ganze Team mit der Koordination vorn; der offene Agent ist markiert. */
function Crew({ s, here }: { s: State; here: AgentT }) {
  const gone = usePending();
  const cur = useRef<HTMLButtonElement>(null);
  const team = s.agents.filter((a) => !gone(a.id) && !(here.isChief && a.isChief)).sort((a, b) => Number(b.isChief) - Number(a.isChief));
  // Auf schmalen Bildschirmen scrollt die Leiste seitlich: den offenen Agenten sichtbar machen.
  useEffect(() => { cur.current?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [here.id]);
  if (team.length < (here.isChief ? 1 : 2)) return null;
  return (
    <nav className="crew" aria-label="Dein Team">
      <span>{here.isChief ? 'Dein Team' : 'Team'}</span>
      {team.map((a) => {
        const st = statusOf(s, a.id);
        const on = a.id === here.id;
        return <button key={a.id} ref={on ? cur : undefined} className={'crew-m s-' + st + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} onClick={() => !on && go(agentPath(s, a.id))} title={`${a.name}: ${STATUS[st]}`}><Bot color={a.color} seed={a.id} status={st} size={20} />{a.name}</button>;
      })}
    </nav>
  );
}

/* ---------------- inbox ---------------- */
const DONE: Record<string, { label: string; icon: string; tone: string }> = {
  approved: { label: 'Freigegeben', icon: 'check', tone: 'ok' },
  answered: { label: 'Beantwortet', icon: 'chat', tone: 'ok' },
  denied: { label: 'Abgelehnt', icon: 'x', tone: 'bad' },
  expired: { label: 'Verfallen', icon: 'clock', tone: 'dim' },
};
const SKIPPED = { label: 'Übersprungen', icon: 'arrow', tone: 'dim' };
const FILTERS = [['all', 'Alle'], ['yes', 'Freigegeben'], ['no', 'Abgelehnt'], ['old', 'Verfallen']] as const;
type FilterK = (typeof FILTERS)[number][0];
const inFilter = (f: FilterK, st: ApprovalT['status']) =>
  f === 'all' || (f === 'yes' && (st === 'approved' || st === 'answered')) || (f === 'no' && st === 'denied') || (f === 'old' && st === 'expired');
const decidedTs = (a: ApprovalT) => a.decidedAt ?? a.ts;
function dayLabel(t: number) {
  const d0 = new Date().setHours(0, 0, 0, 0);
  const d = new Date(t).setHours(0, 0, 0, 0);
  const diff = Math.round((d0 - d) / 864e5);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Gestern';
  return new Date(t).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
}
const cssVars = (v: Record<string, string | number>) => v as React.CSSProperties;

/** Empty inbox: the team stands on the shelf and waits. Hops once when you clear the last request. */
function InboxCalm({ s, cleared, boxRef }: { s: State; cleared: boolean; boxRef: RefObject<HTMLDivElement> }) {
  const crew = [...s.agents].sort((a, b) => Number(b.isChief) - Number(a.isChief)).slice(0, 7);
  const mode = s.settings.mode;
  const auto = mode === 'auto' || mode === 'full';
  return (
    <div ref={boxRef} className={'ib-calm' + (cleared ? ' cleared' : '')}>
      <div className="ib-dots" aria-hidden="true" />
      <div className="ib-crew">
        {crew.map((a, i) => (
          <span key={a.id} title={a.name} style={cssVars({ '--i': i })}><Bot color={a.color} seed={a.id} size={34} /></span>
        ))}
      </div>
      <b className="ib-head">
        <span className="ib-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} /></svg></span>
        {cleared ? 'Alles frei.' : 'Nichts offen'}
      </b>
      <p>{cleared ? 'Dein Team arbeitet weiter.' : 'Neue Anfragen erscheinen hier, sobald ein Agent ein Ja oder eine Antwort braucht.'}</p>
      <button className="ib-auto" onClick={() => go('settings/freiraum')}>
        <span className={'dot' + (auto ? ' ok' : '')} />Freiraum: {modeLabel(mode)}
        <span className="faint">· {mode === 'full' ? 'dein Team arbeitet ohne Rückfrage' : mode === 'auto' ? 'der Prüfer entscheidet nach deinen Regeln' : 'jeder Schritt nach außen landet hier'}</span>
        <Icon n="chev" size={12} />
      </button>
    </div>
  );
}

function Inbox({ s, title = 'Inbox' }: { s: State; title?: string }) {
  const [q, setQ] = useState('');
  const hit = (a: ApprovalT) => matches(q, a.title, a.detail, agentName(s, a.agentId), a.answer, a.reason, a.note, a.draft, a.about, a.decidedBy, a.channel);
  const open = s.approvals.filter((a) => a.status === 'open').reverse();
  // Mit Suche zeigen wir nur Treffer. `open` bleibt ungefiltert, damit Zähler und „Alles frei“ nicht auf die Suche reagieren.
  const openShown = q ? open.filter(hit) : open;
  const decided = s.approvals.filter((a) => a.status !== 'open').sort((a, b) => decidedTs(b) - decidedTs(a));
  const doneAll = q ? decided.filter(hit) : decided.slice(0, 40);
  const [filter, setFilter] = useState<FilterK>('all');
  const done = doneAll.filter((a) => inFilter(filter, a.status));
  const born = useRef(Date.now());
  const today0 = new Date().setHours(0, 0, 0, 0);
  const todayN = decided.filter((a) => decidedTs(a) >= today0).length;
  const groups: { label: string; items: ApprovalT[] }[] = [];
  for (const a of done) {
    const label = dayLabel(decidedTs(a));
    const g = groups[groups.length - 1];
    if (g?.label === label) g.items.push(a); else groups.push({ label, items: [a] });
  }
  let n = 0;
  const [cur, setCur] = useState<string | undefined>();
  // Ist die markierte Anfrage erledigt, bleibt die Markierung an derselben Stelle statt nach oben zu springen.
  const lastIdx = useRef(0);
  const found = openShown.findIndex((a) => a.id === cur);
  const idx = found >= 0 ? found : Math.min(lastIdx.current, Math.max(0, openShown.length - 1));
  lastIdx.current = idx;
  // Die Markierung an die nachgerückte Anfrage binden, sonst verschiebt eine neu oben einlaufende Anfrage sie.
  useEffect(() => { if (cur && found < 0 && openShown[idx]) setCur(openShown[idx].id); }, [cur, found, idx, openShown.length]);
  const had = useRef(open.length);
  const [cleared, setCleared] = useState(false);
  const blankRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (had.current > 0 && open.length === 0) { setCleared(true); if (getPrefs().confetti) requestAnimationFrame(() => confetti(blankRef.current)); } if (open.length) setCleared(false); had.current = open.length; }, [open.length]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || !openShown.length) return;
      const k = e.key;
      if (k === 'j' || k === 'ArrowDown') { e.preventDefault(); setCur(openShown[Math.min(idx + 1, openShown.length - 1)].id); }
      else if (k === 'k' || k === 'ArrowUp') { e.preventDefault(); setCur(openShown[Math.max(idx - 1, 0)].id); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
  return (
    <div className={'page narrow inbox' + (open.length ? ' has-open' : '')}>
      <div className="ib-glow" aria-hidden="true" />
      <header className="title ib-title">
        <div className="grow"><h1>{title}</h1><p>Was deine Agenten von dir brauchen, bevor etwas nach außen geht.</p></div>
        <div className="ib-stats">
          <span className={open.length ? 'warn' : ''}><b key={open.length}>{open.length}</b>offen</span>
          <span><b key={todayN}>{todayN}</b>heute entschieden</span>
        </div>
      </header>
      {s.approvals.length > 0 && <div className="ib-search"><SearchField q={q} setQ={setQ} label="Freigaben und Fragen durchsuchen" hint="/" /></div>}
      {openShown.length > 0 && <p className="keys"><kbd>J</kbd><kbd>K</kbd> wechseln · <kbd>A</kbd> freigeben · <kbd>R</kbd> ablehnen · <kbd>N</kbd> Hinweis schreiben</p>}
      {openShown.length ? openShown.map((a, i) => <div className="ib-open" key={a.id} style={cssVars({ '--i': i })}><ApprovalCard s={s} a={a} active={i === idx} onPick={() => setCur(a.id)} /></div>)
        : open.length ? <p className="ib-none">{open.length === 1 ? 'Die offene Anfrage passt nicht' : `Keine der ${open.length} offenen Anfragen passt`} zu „{q.trim()}“.</p>
        : <InboxCalm s={s} cleared={cleared} boxRef={blankRef} />}
      {decided.length > 0 && (
        <section className="ib-log">
          <header className="ib-log-head">
            <h3>Entschieden</h3>
            <div className="seg" style={cssVars({ '--n': FILTERS.length, '--k': FILTERS.findIndex((f) => f[0] === filter) })}>
              <i className="seg-thumb" aria-hidden="true" />
              {FILTERS.map(([k, l]) => (
                <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}<em>{doneAll.filter((a) => inFilter(k, a.status)).length}</em></button>
              ))}
            </div>
          </header>
          <div key={filter}>
            {groups.map((g) => (
              <div className="ib-day" key={g.label}>
                <div className="ib-day-l">{g.label}</div>
                <ol>
                  {g.items.map((a) => {
                    const d = a.kind === 'question' && a.status === 'denied' ? SKIPPED : DONE[a.status], t = decidedTs(a), ag = s.agents.find((x) => x.id === a.agentId);
                    const extra = a.answer || a.reason;
                    return (
                      <li key={a.id} className={'ib-row t-' + d.tone + (t > born.current ? ' fresh' : '')} style={cssVars({ '--i': n++ })}>
                        <span className="ib-node"><Icon n={d.icon} size={12} /></span>
                        {ag ? <Bot color={ag.color} seed={ag.id} size={22} /> : <span />}
                        <div className="ib-txt">
                          <span><b>{agentName(s, a.agentId)}</b>{a.title}</span>
                          {extra && <small>{a.answer ? `„${a.answer}“` : a.reason}</small>}
                        </div>
                        <span className={'ib-pill t-' + d.tone}>{d.label}{a.decidedBy === 'Autopilot' ? ' · Prüfer' : a.decidedBy === 'Freie Hand' ? ' · Freie Hand' : a.decidedBy && a.decidedBy !== 'Du' && a.decidedBy !== s.me?.name ? ` · ${a.decidedBy}` : ''}</span>
                        <time title={new Date(t).toLocaleString('de-DE')}>{clock(t)}</time>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
            {!done.length && <p className="ib-none">{q ? `Nichts gefunden für „${q.trim()}“.` : 'Nichts in dieser Ansicht.'}</p>}
          </div>
        </section>
      )}
    </div>
  );
}
const Title = ({ h, p, children }: { h: string; p?: string; children?: ReactNode }) => (<header className="title"><div className="grow"><h1>{h}</h1>{p && <p>{p}</p>}</div>{children}</header>);

/* ---------------- routines ---------------- */
const KINDS: Opt[] = [
  { value: 'weekdays', label: 'Werktags' }, { value: 'daily', label: 'Täglich' }, { value: 'weekly', label: 'Einmal pro Woche' },
  { value: 'monthly', label: 'Am Monatsletzten' }, { value: 'hourly', label: 'Mehrmals am Tag' }, { value: 'webhook', label: 'Wenn eine App Bescheid gibt', hint: 'Webhook' },
];
type RoutineForm = { name: string; agentId: string; kind: string; weekday: string; time: string; prompt: string; every?: string; until?: string };
/** Auswahl „Letzter Lauf“: rund um die Uhr oder einer der Starts der Reihe. */
const untilOpts = (time: string, every: number): Opt[] => [{ value: '', label: 'Rund um die Uhr' }, ...lastStarts(time, every).map((t) => ({ value: t, label: `bis ${t} Uhr` }))];
/** Liegt ein Start im Zeitfenster der Automation? */
const inWindow = (r: RoutineT, t: number) => { if (r.kind !== 'hourly' || !r.until) return true; const d = new Date(t), m = d.getHours() * 60 + d.getMinutes(); const [a, b] = r.time.split(':').map(Number); const [c, e] = r.until.split(':').map(Number); return m >= a * 60 + b && m <= c * 60 + e; };
const EVERY: Opt[] = [1, 2, 3, 4, 6, 8, 12].map((n) => ({ value: String(n), label: n === 1 ? 'Jede volle Stunde' : `Alle ${n} Stunden` }));
/** Ready-made routines for the empty page. `tool` picks a fitting agent if there is one. */
const ROUTINE_TPL: (RoutineForm & { tool?: string; chief?: boolean; connect?: string })[] = [
  { name: 'Branchen-News am Morgen', agentId: '', kind: 'weekdays', weekday: '1', time: '07:00', tool: 'web', prompt: 'Fasse die wichtigsten Branchen-News seit gestern in höchstens fünf Punkten zusammen, jeweils mit Quelle.' },
  { name: 'Wettbewerber-Check', agentId: '', kind: 'weekly', weekday: '1', time: '08:00', tool: 'web', prompt: 'Prüfe die Websites unserer Wettbewerber auf Änderungen bei Angebot, Preisen und Stellenanzeigen. Melde nur, was neu ist.' },
  { name: 'Wochenrückblick', agentId: '', kind: 'weekly', weekday: '5', time: '16:00', chief: true, prompt: 'Fasse zusammen, was das Team diese Woche erledigt hat, was offen ist und was nächste Woche ansteht.' },
  // Only shown once Mandatswerk is connected.
  { name: 'Pipeline-Check', agentId: '', kind: 'weekdays', weekday: '1', time: '08:00', connect: 'mandatswerk', prompt: 'Geh in Mandatswerk alle Aufträge durch, die gerade laufen oder Ergebnisse haben. Melde je Auftrag: neue Kandidaten mit Score ab 8, die noch niemand bewertet hat, und Kandidaten in „Angesprochen“ oder „Im Gespräch“ ohne Notiz. Nur Auftrag, Name und was zu tun ist. Ändere nichts.' },
  { name: 'Kundenbericht', agentId: '', kind: 'weekly', weekday: '5', time: '14:00', connect: 'mandatswerk', prompt: 'Schreib für jeden Auftrag mit Ergebnissen in Mandatswerk einen kurzen Statusbericht an den Kunden: wie viele Kandidaten in welcher Stufe sind, wer beim Kunden vorgestellt ist und was nächste Woche ansteht. Als Entwurf im Chat, ohne Kontaktdaten der Kandidaten. Verschick nichts.' },
];
const WEEK = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const PERIOD: Record<string, number> = { hourly: 36e5, daily: 864e5, weekdays: 864e5, weekly: 7 * 864e5, monthly: 30 * 864e5 };
const periodOf = (r: RoutineT) => (r.kind === 'hourly' ? everyOf(r) * 36e5 : PERIOD[r.kind] ?? 864e5);
/** Days (0 = Monday) a routine runs on, or null when it doesn't follow the week. */
const daysOf = (r: RoutineT) => (r.kind === 'weekdays' ? [0, 1, 2, 3, 4] : r.kind === 'daily' || r.kind === 'hourly' ? [0, 1, 2, 3, 4, 5, 6] : r.kind === 'weekly' ? [(r.weekday + 6) % 7] : null);
const shortCadence = (r: RoutineT) => (r.kind === 'weekly' ? `jeden ${DAYS[r.weekday % 7]}` : r.kind === 'monthly' ? 'Monatsletzter' : r.kind === 'hourly' ? (r.until ? `${r.time}–${r.until}` : everyOf(r) > 1 ? `ab ${r.time}` : 'jede volle Stunde') : r.kind === 'daily' ? 'täglich' : 'werktags');
const until = (ms: number) => {
  if (ms < 6e4) return 'gleich';
  const m = Math.round(ms / 6e4);
  if (m < 60) return `in ${m} Min.`;
  const h = Math.floor(m / 60), mm = m % 60;
  if (h < 24) return `in ${h} Std.${mm ? ` ${mm} Min.` : ''}`;
  const d = Math.round(h / 24);
  return `in ${d} ${d === 1 ? 'Tag' : 'Tagen'}`;
};
function useTick(ms: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}
function Routines({ s }: { s: State }) {
  const gone = usePending();
  const agents = s.agents.filter((a) => !gone(a.id));
  const agentOpts: Opt[] = [...agents].sort((x, y) => Number(!!y.isChief) - Number(!!x.isChief)).map((a) => ({ value: a.id, label: a.name }));
  const blank: RoutineForm = { name: '', agentId: agents[0]?.id ?? '', kind: 'weekdays', weekday: '1', time: '07:00', prompt: '' };
  const [f, setF] = useState<RoutineForm | null>(null);
  const set = (k: keyof RoutineForm) => (v: string) => setF((x) => x && { ...x, [k]: v });
  // Gegen Doppelklicks: Anlegen und „Jetzt ausführen“ schicken jeweils nur eine Anfrage.
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!f || saving) return;
    if (!f.name.trim() || !f.prompt.trim()) return toast('Name und Auftrag fehlen noch.');
    if (!agents.some((a) => a.id === f.agentId)) return toast('Wähl einen Agenten aus.');
    setSaving(true);
    act(call('POST', '/routines', { ...f, weekday: Number(f.weekday), every: Number(f.every ?? 1), until: f.kind === 'hourly' && f.until ? f.until : undefined })).then((r) => { if (r) { setF(null); toast('Automation angelegt.'); } }).finally(() => setSaving(false));
  };
  const runNow = (r: RoutineT) => {
    if (starting) return;
    setStarting(r.id);
    act(call('POST', `/routines/${r.id}/run`)).then((x) => x && go('a/' + r.agentId)).finally(() => setStarting(null));
  };
  const copyHook = (url: string) => (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('Adresse kopiert.'), () => toast(url));
  const fromTpl = (t: (typeof ROUTINE_TPL)[number]) => {
    const viaCon = t.connect ? new Set(s.connectors.filter((c) => c.catalogId === t.connect).map((c) => c.id)) : null;
    const pickAgent = (t.chief && agents.find((a) => a.isChief)) || (viaCon && agents.find((a) => a.connectors.some((id) => viaCon.has(id))))
      || (t.tool && agents.find((a) => !a.isChief && a.tools.includes(t.tool!))) || agents[0];
    const { tool, chief, connect, ...rest } = t;
    setF({ ...rest, agentId: pickAgent?.id ?? '' });
  };
  const list = s.routines.filter((r) => !gone(r.id));
  const tpls = ROUTINE_TPL.filter((t) => !t.connect || s.connectors.some((c) => c.catalogId === t.connect));
  const now = useTick(list.some((r) => r.enabled && r.nextAt && r.nextAt - Date.now() < 36e5) ? 1000 : 30000);
  const busyOf = (r: RoutineT) => {
    const th = new Set(s.threads.filter((t) => t.routineId === r.id).map((t) => t.id));
    return s.runs.some((x) => (x.status === 'running' || x.status === 'waiting') && !!x.threadId && th.has(x.threadId));
  };
  const today = (new Date(now).getDay() + 6) % 7;
  const card = (r: RoutineT, i: number) => {
    const a = s.agents.find((x) => x.id === r.agentId);
    const url = `${location.origin}/api/hooks/${r.token}`;
    const busy = busyOf(r);
    const days = daysOf(r);
    const next = r.enabled && r.nextAt ? r.nextAt : undefined;
    const nextDay = next ? (new Date(next).getDay() + 6) % 7 : -1;
    const from = next ? Math.max(r.lastRunAt ?? 0, next - periodOf(r)) : 0;
    const frac = next ? Math.min(1, Math.max(0, (now - from) / (next - from))) : 0;
    const state = busy ? 'läuft gerade' : !r.enabled ? 'pausiert' : r.kind === 'webhook' ? 'lauscht' : 'aktiv';
    return (
      <section className={`card rt c-${a?.color ?? 'slate'}` + (r.enabled ? '' : ' off') + (busy ? ' busy' : '')} key={r.id} style={{ '--i': i } as CSSProperties}>
        <header className="rt-head">
          {a ? <Bot color={a.color} seed={a.id} size={34} status={busy ? 'running' : 'idle'} /> : <span className="rt-noagent"><Icon n="user" size={16} /></span>}
          <div className="rt-name"><b title={r.name}>{r.name}</b><small>{a?.name ?? 'Agent fehlt'}</small></div>
          <button className={'rt-toggle' + (r.enabled ? ' on' : '')} role="switch" aria-checked={r.enabled} aria-label={`„${r.name}“ ${r.enabled ? 'pausieren' : 'fortsetzen'}`} title={r.enabled ? 'Pausieren' : 'Fortsetzen'}
            onClick={() => act(call('PATCH', `/routines/${r.id}`, { enabled: !r.enabled }))}>
            <span className="rt-state" key={state}>{state}</span><i className={'switch sm' + (r.enabled ? ' on' : '')} />
          </button>
        </header>
        {r.kind === 'webhook' ? (
          <div className="rt-when hook-when">
            <span className="rt-radar"><Icon n="plug" size={16} /></span>
            <div className="rt-time"><b className="rt-hook-t">Webhook</b><small>Startet, sobald eine App die Adresse aufruft.</small></div>
          </div>
        ) : (
          <div className="rt-when">
            <div className="rt-time"><b>{r.kind === 'hourly' ? (everyOf(r) > 1 ? `${everyOf(r)} h` : 'xx:00') : r.time}</b><small>{shortCadence(r)}</small></div>
            {days ? (
              <ol className="rt-week" aria-label={cadence(r)}>
                {WEEK.map((d, k) => <li key={d} style={{ '--k': k } as CSSProperties} className={[days.includes(k) && 'on', k === today && 'today', k === nextDay && 'next'].filter(Boolean).join(' ')}>{d}</li>)}
              </ol>
            ) : <span className="rt-month"><Icon n="clock" size={14} />letzter Tag im Monat</span>}
          </div>
        )}
        {r.kind !== 'webhook' && (
          <div className="rt-next">
            <div className="rt-next-row">
              <span>{busy ? 'Läuft gerade …' : next ? <>Nächster Start <b>{when(next)}</b></> : 'Pausiert, startet nicht von selbst'}</span>
              {next && !busy && <span className="rt-in">{until(next - now)}</span>}
            </div>
            <div className="rt-bar"><i style={{ width: `${(busy ? 1 : frac) * 100}%` }} /></div>
          </div>
        )}
        {r.kind === 'hourly' && (
          <div className="rt-window">
            <Icon n="clock" size={13} /><span>Zeitfenster</span>
            {everyOf(r) === 1 && r.until ? <span className="mut">ab {r.time}</span> : null}
            <Select label="Letzter Lauf am Tag" value={r.until ?? ''} options={untilOpts(r.until || everyOf(r) > 1 ? r.time : '07:00', everyOf(r))}
              onChange={(v) => act(call('PATCH', `/routines/${r.id}`, v ? { until: v, ...(everyOf(r) === 1 && !r.until ? { time: '07:00' } : {}) } : { until: null }))} />
          </div>
        )}
        <blockquote className="rt-prompt clamp2" title={r.prompt}>{r.prompt}</blockquote>
        {r.kind === 'webhook' && <button className="hook" title="Adresse kopieren" onClick={() => copyHook(url)}><code>POST {url}</code><Icon n="copy" size={14} /></button>}
        <footer className="rt-foot">
          <button className="btn small rt-run" disabled={busy || !a || starting === r.id} title={a ? undefined : 'Der Agent dieser Automation fehlt.'} onClick={() => runNow(r)}>{starting === r.id ? <i className="spin" /> : <Icon n="play" size={12} />}Jetzt ausführen</button>
          <span className="rt-last">{r.lastRunAt ? `zuletzt ${ago(r.lastRunAt)}` : 'noch nie gelaufen'}</span>
          <button className="mini" title="Löschen" aria-label={`„${r.name}“ löschen`} onClick={() => softDelete(r.id, `/routines/${r.id}`, `„${r.name}“`)}><Icon n="trash" size={15} /></button>
        </footer>
      </section>
    );
  };
  /* Next 24 hours as one axis: every scheduled start is a dot. */
  const H = 864e5;
  const marks = list
    .filter((r) => r.enabled && r.nextAt && r.kind !== 'webhook')
    .flatMap((r) => (r.kind === 'hourly' ? Array.from({ length: Math.ceil(24 / everyOf(r)) + 24 }, (_, k) => ({ r, t: r.nextAt! + k * everyOf(r) * 36e5, small: true })).filter((m) => inWindow(r, m.t)) : [{ r, t: r.nextAt!, small: false }]))
    .filter((m) => m.t >= now && m.t - now <= H)
    .sort((x, y) => x.t - y.t);
  const ticks: number[] = [];
  { const h0 = new Date(now); h0.setMinutes(0, 0, 0); for (let k = 1; k <= 24; k++) { const t = h0.getTime() + k * 36e5; if (t - now < H - 18e5 && new Date(t).getHours() % 6 === 0) ticks.push(t); } }
  let lastLabel = -100;
  const pct = (t: number) => ((t - now) / H) * 100;
  const active = list.filter((r) => r.enabled).length;
  return (
    <div className="page rt-page">
      <Title h="Automationen" p="Agenten, die nach Zeitplan oder per Webhook von selbst starten.">
        {list.length > 0 && <button className="btn shine" onClick={() => setF(blank)}><Icon n="plus" size={15} />Neue Automation</button>}
      </Title>
      {list.length > 0 && (
        <section className="card rt-day">
          <div className="rt-day-head">
            <h2>Nächste 24 Stunden</h2>
            <div className="rt-stats">
              <span><b key={active}>{active}</b> aktiv</span>
              {list.length - active > 0 && <span><b key={list.length - active}>{list.length - active}</b> pausiert</span>}
              <span><b key={marks.length}>{marks.length}</b> {marks.length === 1 ? 'Start' : 'Starts'}</span>
            </div>
          </div>
          <div className="rt-axis">
            <span className="rt-now"><em>jetzt</em></span>
            {ticks.map((t) => <span key={t} className="rt-tick" style={{ left: `${pct(t)}%` }}>{clock(t)}</span>)}
            {marks.map((m, k) => {
              const p = pct(m.t);
              const show = !m.small && p - lastLabel > 16;
              if (show) lastLabel = p;
              const a = s.agents.find((x) => x.id === m.r.agentId);
              return (
                <span key={m.r.id + m.t} className={`rt-mark c-${a?.color ?? 'slate'}` + (m.small ? ' small' : '') + (show ? ' named' : '')} style={{ left: `${p}%`, '--k': k } as CSSProperties} tabIndex={0} aria-label={`${m.r.name}, ${when(m.t)}`}>
                  <em>{m.r.name} · {clock(m.t)}</em>
                </span>
              );
            })}
            {marks.length === 0 && <span className="rt-quiet">In den nächsten 24 Stunden startet nichts.</span>}
          </div>
        </section>
      )}
      {list.length ? (
        <div className="rt-grid">
          {list.map(card)}
          <button className="rt-add" style={{ '--i': list.length } as CSSProperties} onClick={() => setF(blank)}><span><Icon n="plus" size={18} /></span><b>Neue Automation</b><small>Zeitplan oder Webhook</small></button>
        </div>
      ) : (
        <div className="rt-empty">
          <span className="rt-clock" aria-hidden="true"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="14" /><line className="h" x1="20" y1="20" x2="20" y2="12" /><line className="m" x1="20" y1="20" x2="27" y2="20" /><circle className="c" cx="20" cy="20" r="1.8" /></svg></span>
          <b>Noch keine Automation</b>
          <p>Nimm eine Vorlage oder leg selbst fest, wer wann von selbst anfängt.</p>
          <div className="rt-tpls">
            {tpls.map((t, i) => (
              <button key={t.name} className="rt-tpl" style={{ '--i': i } as CSSProperties} onClick={() => fromTpl(t)}>
                <small className="mono">{KINDS.find((k) => k.value === t.kind)?.label}{t.kind === 'weekly' ? ` · ${DAYS[Number(t.weekday) % 7]}` : ''} · {t.time}</small>
                <b>{t.name}</b>
                <span className="clamp2">{t.prompt}</span>
                <em>Übernehmen <Icon n="arrow" size={13} /></em>
              </button>
            ))}
            <button className="rt-tpl ghost" style={{ '--i': tpls.length } as CSSProperties} onClick={() => setF(blank)}><span className="rt-plus"><Icon n="plus" size={16} /></span><b>Eigene Automation</b><span>leer anfangen</span></button>
          </div>
        </div>
      )}
      {f && (
        <Sheet title="Neue Automation" close={() => setF(null)}>
          <form className="form sheet-form" onSubmit={submit}>
            {!f.name && !f.prompt && tpls.length > 0 && (
              <div className="wide rt-chips"><span className="mut small">Vorlage</span>{tpls.map((t) => <button key={t.name} type="button" className="btn ghost small" onClick={() => fromTpl(t)}>{t.name}</button>)}</div>
            )}
            <label className="wide">Name<input value={f.name} onChange={(e) => set('name')(e.target.value)} placeholder="z. B. Branchen-News am Morgen" /></label>
            <div className="field wide"><span>Agent</span><Select label="Agent" value={f.agentId} options={agentOpts} onChange={set('agentId')} /></div>
            <div className="field"><span>Wann</span><Select label="Wann" value={f.kind} options={KINDS} onChange={set('kind')} /></div>
            {f.kind === 'weekly' && <div className="field"><span>Wochentag</span><Select label="Wochentag" value={f.weekday} options={[1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: String(d), label: DAYS[d % 7] }))} onChange={set('weekday')} /></div>}
            {f.kind === 'hourly' && <div className="field"><span>Abstand</span><Select label="Abstand" value={f.every ?? '1'} options={EVERY} onChange={(v) => setF((x) => x && { ...x, every: v, until: '' })} /></div>}
            {f.kind !== 'webhook' && (f.kind !== 'hourly' || Number(f.every ?? 1) > 1 || !!f.until) && <label>{f.kind === 'hourly' ? 'Erster Lauf am Tag' : 'Uhrzeit'}<input type="time" value={f.time} onChange={(e) => setF((x) => x && { ...x, time: e.target.value, until: x.until && x.until <= e.target.value ? '' : x.until })} /></label>}
            {f.kind === 'hourly' && <div className="field"><span>Letzter Lauf am Tag</span><Select label="Letzter Lauf am Tag" value={f.until ?? ''} options={untilOpts(f.time, Number(f.every ?? 1))} onChange={set('until')} /></div>}
            <label className="wide">Auftrag<textarea rows={5} value={f.prompt} onChange={(e) => set('prompt')(e.target.value)} placeholder="Was soll der Agent jedes Mal tun?" /></label>
            <p className="wide mut small">{f.kind === 'webhook' ? 'Nach dem Anlegen bekommst du eine Adresse, die eine App aufrufen kann.' : `Zeitzone ${tz}. Läuft, solange der Server läuft.`}</p>
            <div className="wide actions"><button className="btn" disabled={saving}>{saving ? <i className="spin" /> : null}Anlegen</button><button type="button" className="btn ghost" onClick={() => setF(null)}>Abbrechen</button></div>
          </form>
        </Sheet>
      )}
    </div>
  );
}

/* ---------------- brain ---------------- */
type BrainKind = { icon: string; color: string; hint?: string; starts?: string[] };
const BRAIN: Record<string, BrainKind> = {
  Angebot: { icon: 'tag', color: 'amber', hint: 'Was verkaufst du, zu welchem Preis, was ist enthalten?', starts: ['Leistung', 'Preis', 'Enthalten', 'Nicht enthalten'] },
  Zielgruppe: { icon: 'user', color: 'sky', hint: 'Wer kauft bei dir, mit welchem Problem?', starts: ['Wer kauft', 'Problem', 'Branche / Größe', 'Woran wir sie erkennen'] },
  Ton: { icon: 'chat', color: 'violet', hint: 'Du oder Sie? Kurze Sätze? Welche Wörter nie?', starts: ['Anrede', 'Satzlänge', 'Lieblingswörter', 'Wörter, die nie vorkommen'] },
  Regeln: { icon: 'shield', color: 'rose', hint: 'Was darf ein Agent nie tun, wofür braucht er immer ein Ja?', starts: ['Nie', 'Nur mit meinem Ja', 'Immer'] },
};
const SPARE = ['mint', 'teal', 'ember', 'lime', 'clay', 'slate'];
const brainKind = (title: string, id: string): BrainKind => BRAIN[title] ?? { icon: 'book', color: SPARE[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % SPARE.length] };
// Erste Zeile mit echtem Inhalt; leere Gerüstzeilen wie „Preis:“ zählen nicht.
const snippet = (t: string) => t.split('\n').map((l) => l.trim().replace(/^[-*•]\s*/, '')).find((l) => l && !/^[^:]{1,40}:$/.test(l)) ?? '';

/** Wissen im G2-Stil: erst die Seiten als ruhige Liste, ein Klick öffnet die Seite (#/arbeit/wissen/<id>). */
function Brain({ s, id }: { s: State; id?: string }) {
  const gone = usePending();
  const pages = s.pages.filter((x) => !gone(x.id));
  const [adding, setAdding] = useState(false);
  const p = id ? pages.find((x) => x.id === id) : undefined;
  // Unbekannte oder gerade gelöschte Seite: zurück zur Liste.
  useEffect(() => { if (id && !p) location.replace('#/arbeit/wissen'); }, [id, !p]);
  const open = (pid: string) => go('arbeit/wissen/' + pid);
  const add = () => { setAdding(true); act(call('POST', '/pages', { title: 'Neue Seite' })).then((r: any) => r && open(r.id)).finally(() => setAdding(false)); };
  if (p) return (
    <div className="page wk">
      <BrainDoc key={p.id} p={p} agents={s.agents} canDelete={pages.length > 1} onDelete={() => { softDelete(p.id, `/pages/${p.id}`, `„${p.title}“`); go('arbeit/wissen'); }} />
    </div>
  );
  const filled = pages.filter((x) => snippet(x.body)).length;
  const readers = s.agents.length === 1 ? s.agents[0].name : 'das ganze Team';
  return (
    <div className="page wk">
      <Title h="Wissen" p="Was jeder Agent vor jedem Auftrag über deinen Betrieb liest. Agenten schlagen Ergänzungen vor, du entscheidest.">
        <button className="g2-btn" disabled={adding} onClick={add}><Icon n="plus" size={14} />Neue Seite</button>
      </Title>
      <div className="wk-list" role="list">
        {pages.map((x) => {
          const sn = snippet(x.body);
          const k = brainKind(x.title, x.id);
          const n = x.notes.length;
          return (
            <button key={x.id} role="listitem" className={'wk-row' + (sn ? '' : ' is-empty')} onClick={() => open(x.id)}>
              <span className="wk-ic"><Icon n={k.icon} size={16} /></span>
              <span className="wk-tx"><b>{x.title}</b><small>{sn || k.hint || 'Noch leer'}</small></span>
              {n > 0 ? <span className="wk-pill acc" title="Vorschläge von Agenten">{n === 1 ? '1 Vorschlag' : `${n} Vorschläge`}</span>
                : sn ? <time>{ago(x.updatedAt)}</time> : <span className="wk-pill">leer</span>}
              <Icon n="chev" size={14} />
            </button>
          );
        })}
      </div>
      <p className="wk-foot">{filled} von {pages.length} {pages.length === 1 ? 'Seite' : 'Seiten'} ausgefüllt · liest {readers}, vor jedem Auftrag</p>
    </div>
  );
}
function BrainDoc({ p, agents, canDelete, onDelete }: { p: State['pages'][number]; agents: State['agents']; canDelete: boolean; onDelete: () => void }) {
  const k = brainKind(p.title, p.id);
  const [body, setBody] = useState(p.body);
  const [st, setSt] = useState<'saved' | 'dirty' | 'saving'>('saved');
  // Wie eine Notion-Seite: formatiert lesen, ein Klick macht den Text bearbeitbar.
  const [edit, setEdit] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const openEdit = () => { setEdit(true); requestAnimationFrame(() => { const el = ta.current; if (!el) return; el.focus(); el.setSelectionRange(el.value.length, el.value.length); }); };
  const timer = useRef<number>();
  const latest = useRef(body);
  const saved = useRef(p.body);
  latest.current = body;
  // Text von außen (z. B. ein übernommener Vorschlag) nur einspielen, solange hier nichts Ungespeichertes steht.
  useEffect(() => { if (st === 'saved') { saved.current = p.body; setBody(p.body); } }, [p.body]);
  useLayoutEffect(() => { const el = ta.current; if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } }, [body, edit]);
  const save = () => {
    window.clearTimeout(timer.current);
    const v = latest.current;
    if (v === saved.current) { setSt('saved'); return; }
    setSt('saving');
    act(call('PATCH', `/pages/${p.id}`, { body: v })).then((r) => { if (r === undefined) return setSt('dirty'); saved.current = v; setSt(latest.current === v ? 'saved' : 'dirty'); });
  };
  useEffect(() => () => { window.clearTimeout(timer.current); if (latest.current !== saved.current) call('PATCH', `/pages/${p.id}`, { body: latest.current }).catch(() => {}); }, []);
  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  // Gliedern: ein Agent macht aus dem Fließtext Überschriften und Stichpunkte. Gilt sofort, rückgängig über die Meldung.
  const [tidying, setTidying] = useState(false);
  const tidy = () => {
    if (tidying) return;
    save();
    const before = latest.current;
    setTidying(true);
    act(call<{ body: string }>('POST', `/pages/${p.id}/tidy`)).then((r) => {
      setTidying(false);
      if (!r?.body || latest.current !== before) return;
      setBody(r.body); latest.current = r.body; save();
      toast('Neu gegliedert, der Inhalt ist derselbe.', () => { setBody(before); latest.current = before; save(); });
    });
  };
  // Steckbrief: ein Satz statt Eigenschaften-Tabelle.
  const byAgent = p.updatedBy && p.updatedBy !== 'human' ? agents.find((a) => a.name === p.updatedBy) : undefined;
  const status = st === 'saving' ? 'Speichert …' : st === 'dirty' ? 'Nicht gespeichert' : !body.trim() ? 'Noch leer'
    : `${p.updatedBy === 'human' ? 'Von dir geändert' : p.updatedBy ? `Von ${p.updatedBy} ergänzt` : 'Geändert'}, ${ago(p.updatedAt)}`;
  // Vorschläge mit Textstelle sitzen im Text, alle anderen hängen als neuer Absatz unten an.
  const placed: typeof p.notes = [];
  let shown = body;
  for (const n of p.notes) {
    if (n.replaces && !n.replaces.includes('\n') && shown.includes(n.replaces)) { shown = shown.replace(n.replaces, () => markToken(n.id)); placed.push(n); }
  }
  const extra = p.notes.filter((n) => !placed.includes(n));
  const decide = (n: typeof p.notes[number], how: 'accept' | 'discard' | 'edit') =>
    act(call('PATCH', `/pages/${p.id}`, how === 'discard' ? { discardNote: n.id } : { acceptNote: n.id })).then((r) => { if (r !== undefined && how === 'edit') openEdit(); });
  const sug = (n: typeof p.notes[number]) => {
    const a = agents.find((x) => x.name === n.by);
    return (
      <span className="kb-sug" key={n.id} onClick={(e) => e.stopPropagation()}>
        {n.replaces && <del>{n.replaces}</del>}
        <ins tabIndex={0}>{a && <Bot color={a.color} seed={a.id} size={15} />}{n.text}</ins>
        <span className="kb-sug-pop" role="group" aria-label={`Vorschlag von ${n.by}`}>
          <small>{n.by} {n.replaces ? 'korrigiert' : 'ergänzt'}{n.section ? ` unter „${n.section}“` : ''}</small>
          <button onClick={() => decide(n, 'accept')}><Icon n="check" size={14} />Stimmt</button>
          <button onClick={() => decide(n, 'discard')}><Icon n="x" size={14} />Stimmt nicht</button>
          <button onClick={() => decide(n, 'edit')}><Icon n="edit" size={14} />Ändern</button>
        </span>
      </span>
    );
  };
  return (
    <article className="wk-doc">
      <nav className="wk-crumb">
        <button className="wk-back" onClick={() => go('arbeit/wissen')}><Icon n="chev" size={14} />Wissen</button>
        <span className="grow" />
        {!edit && words >= 30 && <button className="wk-back wk-tidy" onClick={tidy} disabled={tidying} title="Macht aus dem Text Überschriften und Stichpunkte. Der Inhalt bleibt gleich, rückgängig jederzeit."><Icon n={tidying ? 'hourglass' : 'menu'} size={14} />{tidying ? 'Gliedert …' : 'Gliedern'}</button>}
        {canDelete && <button className="g2-ib wk-del" title="Seite löschen" aria-label={`Seite „${p.title}“ löschen`} onClick={onDelete}><Icon n="trash" size={16} /></button>}
      </nav>
      <input className="wk-title" defaultValue={p.title} aria-label="Titel" spellCheck={false}
        onFocus={(e) => { if (p.title === 'Neue Seite') e.target.select(); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); openEdit(); } }}
        onBlur={(e) => { const v = e.target.value.trim(); if (!v) e.target.value = p.title; else if (v !== p.title) act(call('PATCH', `/pages/${p.id}`, { title: v })); }} />
      <p className="wk-brief">
        <span className={'kb-dot ' + (st === 'saved' && !body.trim() ? 'is-empty' : st)} />
        {byAgent && st === 'saved' && <Bot color={byAgent.color} seed={byAgent.id} size={16} />}
        <span>{status}</span>
        {words > 0 && <><span className="sep">·</span><span className="num">{words} {words === 1 ? 'Wort' : 'Wörter'}</span></>}
        {agents.length > 0 && <><span className="sep">·</span><span className="wk-readers" title={'Liest jeder Agent: ' + agents.map((a) => a.name).join(', ')}>liest {agents.length === 1 ? agents[0].name : 'das ganze Team'}<span className="kb-stack">{agents.slice(0, 5).map((a) => <Bot key={a.id} color={a.color} seed={a.id} size={16} />)}</span></span></>}
        {p.notes.length > 0 && <><span className="sep">·</span><span className="wk-open">{p.notes.length === 1 ? '1 Vorschlag' : `${p.notes.length} Vorschläge`} im Text</span></>}
      </p>
      {!body.trim() && k.hint && (
        <div className="kb-empty">
          <p className="kb-q">{k.hint}</p>
          {k.starts && <div className="kb-starts"><span>Gerüst einfügen:</span>{k.starts.map((x) => <button key={x} className="kb-chip" onClick={() => { const v = k.starts!.map((y) => `${y}: `).join('\n'); setBody(v); setSt('dirty'); setEdit(true); requestAnimationFrame(() => { const el = ta.current; if (!el) return; el.focus(); const at = v.indexOf(`${x}: `) + x.length + 2; el.setSelectionRange(at, at); }); }}>{x}</button>)}</div>}
        </div>
      )}
      {!edit && body.trim() ? (
        <div className="kb-read" tabIndex={0} aria-label="Inhalt, zum Bearbeiten klicken"
          onClick={(e) => { if (!(e.target as HTMLElement).closest('a') && !window.getSelection()?.toString()) openEdit(); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); openEdit(); } }}>
          <Md text={shown} marks={Object.fromEntries(placed.map((n) => [n.id, sug(n)]))} />
          {extra.length > 0 && <div className="kb-adds">{extra.map((n) => <p key={n.id}>{sug(n)}</p>)}</div>}
        </div>
      ) : (
        <textarea ref={ta} className="kb-body" value={body} aria-label="Inhalt" rows={8}
          placeholder={k.hint ? 'Oder einfach losschreiben. # für Überschriften, - für Listen.' : 'Schreib auf, was jeder Agent wissen muss. # für Überschriften, - für Listen.'}
          onChange={(e) => { setBody(e.target.value); setSt('dirty'); window.clearTimeout(timer.current); timer.current = window.setTimeout(save, 1200); }}
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } if (e.key === 'Escape') ta.current?.blur(); }}
          onBlur={() => { save(); setEdit(false); }} />
      )}
      {edit && p.notes.length > 0 && <p className="kb-hint">{p.notes.length === 1 ? 'Ein Vorschlag wartet' : `${p.notes.length} Vorschläge warten`}, du siehst sie wieder, wenn du fertig bist.</p>}
      {!edit && !body.trim() && extra.length > 0 && <div className="kb-adds">{extra.map((n) => <p key={n.id}>{sug(n)}</p>)}</div>}
    </article>
  );
}

/* ---------------- runs ---------------- */
const TRIGGER = { chat: 'Chat', routine: 'Automation', webhook: 'Webhook', handoff: 'Übergabe', group: 'Gruppenchat' };
const RUNST = { running: 'läuft', waiting: 'wartet auf dich', done: 'fertig', error: 'Fehler', stopped: 'angehalten' };
const runPill = (st: string) => 'pill ' + (st === 'done' ? 'ok' : st === 'error' ? 'bad' : st === 'waiting' ? 'waiting' : st === 'running' ? 'running' : '');
const money = (c?: number) => (c == null ? '–' : `${c < 0.1 ? c.toFixed(3) : c.toFixed(2)} $`.replace('.', ','));
const compact = (n?: number) => (n == null ? '–' : n.toLocaleString('de-DE', { notation: 'compact', maximumFractionDigits: 1 }));
const plus = (ms: number) => (ms < 1000 ? '+0 s' : '+' + dur(ms));

function Runs({ s, id }: { s: State; id?: string }) {
  const one = id && s.runs.find((r) => r.id === id);
  if (one) return <RunView s={s} r={one} />;
  return <Activity s={s} view={id === 'statistik' ? 'stats' : 'live'} />;
}

function RunView({ s, r }: { s: State; r: RunT }) {
  const a = s.agents.find((x) => x.id === r.agentId);
  const [sharing, setSharing] = useState(false);
  const sub = s.settings.provider !== 'apikey';
  const end = r.endedAt ?? Date.now();
  type Ev = { ts: number; kind: string; node: ReactNode };
  const ev: Ev[] = [];
  for (const m of s.messages.filter((m) => m.runId === r.id)) {
    if (m.from === 'user') ev.push({ ts: m.ts, kind: 'in', node: <><b>Auftrag von dir</b><p>{m.text}</p></> });
    else if (m.from === 'handoff') ev.push({ ts: m.ts, kind: 'in', node: <><b>{m.by?.startsWith('Übergabe') ? m.by : `Ausgelöst von ${m.by ?? 'Automation'}`}</b><p>{m.text}</p></> });
    else if (m.from === 'system') ev.push({ ts: m.ts, kind: m.error ? 'err' : 'sys', node: <p>{m.text}</p> });
    else if (m.text) ev.push({ ts: m.ts, kind: 'out', node: <><b>Ergebnis</b><div className="bub"><Md text={m.text} /></div></> });
  }
  for (const st of r.steps) ev.push({ ts: st.ts, kind: 'step', node: <span className="mono">{st.label}</span> });
  for (const ap of s.approvals.filter((x) => x.runId === r.id)) ev.push({ ts: ap.ts, kind: 'ap', node: <><b>{ap.kind === 'question' ? 'Frage' : 'Freigabe'}: {ap.title}</b><p>{ap.status === 'open' ? <a href="#/inbox">wartet auf dich</a> : `${{ approved: 'Freigegeben', denied: ap.kind === 'question' ? 'Übersprungen' : 'Abgelehnt', answered: 'Beantwortet', expired: 'Verfallen' }[ap.status]}${ap.decidedBy ? ` · ${ap.decidedBy === 'Autopilot' ? 'Prüfer' : ap.decidedBy}` : ''}${ap.answer ? ` · ${ap.answer}` : ''}`}</p></> });
  if (r.error) ev.push({ ts: end, kind: 'err', node: <p>{r.error}</p> });
  ev.sort((x, y) => x.ts - y.ts);
  return (
    <div className="page narrow">
      <a className="back" href="#/runs"><Icon n="chev" size={14} />Aktivität</a>
      <header className="run-head">
        {a && <Bot color={a.color} seed={a.id} size={38} status={r.status === 'running' ? 'running' : r.status === 'waiting' ? 'waiting' : 'idle'} />}
        <div className="grow"><h1>{r.title}</h1><p className="mut">{a ? <a href={'#/a/' + a.id}>{a.name}</a> : 'Agent entfernt'} · {TRIGGER[r.trigger]} · {new Date(r.startedAt).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p></div>
        <span className={runPill(r.status)}>{RUNST[r.status]}</span>
        <button className="btn ghost small" onClick={() => setSharing(true)} aria-haspopup="dialog" title="Auftrag, Schritte und Ergebnis als Kontext an einen Agenten geben"><Icon n="send" size={13} />An Agent geben</button>
      </header>
      {sharing && <ShareRun s={s} r={r} close={() => setSharing(false)} />}
      <div className="stats facts">
        <div className="stat"><b>{dur(end - r.startedAt)}</b><span>Dauer{r.endedAt ? '' : ' bisher'}</span></div>
        <div className="stat"><b>{r.steps.length}</b><span>Schritte</span></div>
        <div className="stat"><b>{compact(r.tokens)}</b><span>Tokens</span></div>
        <div className="stat" title={sub ? 'Was der Lauf über die API gekostet hätte. Mit Abo zahlst du nichts extra.' : 'Abgerechnet über deinen API-Key.'}><b>{money(r.costUsd)}</b><span>{sub ? 'API-Wert, im Abo enthalten' : 'Kosten'}</span></div>
      </div>
      <ol className="trace">
        {ev.map((e, i) => <li key={i} className={'ev-' + e.kind}><time>{plus(e.ts - r.startedAt)}</time><div className="ev">{e.node}</div></li>)}
        {(r.status === 'running' || r.status === 'waiting') && <li className="ev-live"><time>{plus(Date.now() - r.startedAt)}</time><div className="ev"><span className="by live"><i className="spin" />{r.status === 'waiting' ? 'wartet auf dich' : 'arbeitet …'}</span></div></li>}
      </ol>
      {a && <div className="actions"><button className="btn ghost" onClick={() => go('a/' + a.id)}>Zum Gespräch mit {a.name}</button></div>}
    </div>
  );
}

/* ---------------- provider ---------------- */
/** Eigener Endpunkt: Adresse, Modelle und Schlüssel. use: noch nicht gewählt, Speichern schaltet ihn gleich ein. */
function CustomEndpoint({ s, use, onDone, urlRef, keyRef }: { s: State; use: boolean; onDone: () => void; urlRef?: RefObject<HTMLInputElement>; keyRef?: RefObject<HTMLInputElement> }) {
  const c = s.settings.custom ?? { baseUrl: '', models: [], auth: 'x-api-key' as const };
  const [url, setUrl] = useState(c.baseUrl);
  const [models, setModels] = useState(c.models.join(', '));
  const [auth, setAuth] = useState<string>(c.auth);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return toast('Trag die Adresse deines Endpunkts ein.');
    setBusy(true);
    call('PATCH', '/settings', { custom: { baseUrl: url, models, auth }, ...(key.trim() ? { customKey: key } : {}), ...(use ? { provider: 'custom' } : {}) })
      .then(() => { setKey(''); toast(use ? 'Eigener Endpunkt ist jetzt aktiv.' : 'Gespeichert.'); onDone(); }, (er) => toast(er.message))
      .finally(() => setBusy(false));
  };
  return (
    <form className="form pv-custom" onSubmit={save}>
      <label className="wide">Adresse<input ref={urlRef} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://llm.example.com" inputMode="url" autoComplete="off" spellCheck={false} /></label>
      <label className="wide">Modelle<input value={models} onChange={(e) => setModels(e.target.value)} placeholder="z. B. deepseek-chat, glm-4.6" autoComplete="off" spellCheck={false} /></label>
      <label>Schlüssel<input ref={keyRef} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={s.settings.hasCustomKey ? `Gespeichert ${s.settings.customKeyTail} · neu einfügen` : 'Schlüssel einfügen'} /></label>
      <div className="field"><span>Senden als</span><Select label="Senden als" value={auth} options={[{ value: 'x-api-key', label: 'x-api-key', hint: 'Standard' }, { value: 'bearer', label: 'Bearer-Token' }]} onChange={setAuth} /></div>
      <p className="wide mut small">Claude Code hängt /v1/messages selbst an die Adresse an. Das erste Modell ist der Standard, beim Agenten kannst du ein anderes wählen. Alles, was deine Agenten lesen, geht an diesen Anbieter: Prüf vorher, wie er mit Daten umgeht.</p>
      <div className="wide row"><button className="btn small" disabled={busy || !url.trim()}>{busy ? <i className="spin" /> : null}{use ? 'Speichern und verwenden' : 'Speichern'}</button></div>
    </form>
  );
}

type ProviderStatusT = { ok: boolean; source: string; model: string; error: string; auth?: boolean; at?: number };

function Provider({ s }: { s: State }) {
  const p = s.settings;
  const [test, setTest] = useState<ProviderStatusT | 'run' | null>('run');
  const tokRef = useRef<HTMLInputElement>(null), keyRef = useRef<HTMLInputElement>(null);
  const curlRef = useRef<HTMLInputElement>(null), ckeyRef = useRef<HTMLInputElement>(null);
  const [key, setKey] = useState('');
  const [tok, setTok] = useState('');
  const set = (b: any) => act(call('PATCH', '/settings', b));
  /* Aufgeklappt, aber noch nicht gewählt: der eigene Endpunkt braucht erst eine Adresse. */
  const [pick, setPick] = useState<ProviderT | null>(null);
  const SRC: Record<string, string> = { none: 'Anmeldung von Claude Code (dein Abo)', user: 'API-Key', project: 'API-Key', org: 'API-Key', temporary: 'API-Key', oauth: 'Abo-Token',
    ANTHROPIC_API_KEY: p.provider === 'custom' ? 'deinen Schlüssel' : 'API-Key', ANTHROPIC_AUTH_TOKEN: 'Bearer-Token', CLAUDE_CODE_OAUTH_TOKEN: 'Abo-Token' };
  const NAME = { subscription: 'Claude-Abo', token: 'Abo-Token', apikey: 'API-Key', custom: 'Eigener Endpunkt' } as const;
  const shown = modelShown(s);
  const model = modelsOf(s).find((m) => m.id === shown)?.label ?? shown;
  const choose = (id: ProviderT) => {
    if (id === 'custom' && !p.custom?.baseUrl) { setPick('custom'); return; }
    setPick(null);
    set({ provider: id });
  };
  /* Gespeicherte Anbindung entfernen. War sie aktiv, laufen die Agenten danach wieder über das Abo dieses Rechners. */
  const [rm, setRm] = useState<ProviderT | null>(null);
  const remove = (id: ProviderT) => {
    const back = p.provider === id ? { provider: 'subscription' } : {};
    const body = id === 'token' ? { oauthToken: '' } : id === 'apikey' ? { apiKey: '' } : { custom: { baseUrl: '', models: [] }, customKey: '' };
    setRm(null); setPick(null);
    void set({ ...body, ...back }).then((r) => r && toast(`${NAME[id as keyof typeof NAME]} entfernt.`));
  };
  const saved: Partial<Record<ProviderT, string>> = {
    ...(p.hasToken ? { token: `Token ${p.tokenTail ?? ''}` } : {}),
    ...(p.hasApiKey ? { apikey: `Key ${p.apiKeyTail ?? ''}` } : {}),
    ...(p.custom?.baseUrl ? { custom: (() => { try { return new URL(p.custom!.baseUrl).host; } catch { return p.custom!.baseUrl; } })() } : {}),
  };
  const opt = (id: ProviderT, tag: string, title: string, sub: string, body?: ReactNode) => (
    <div className={'pv' + (p.provider === id ? ' on' : '')}>
      <button className="pv-head" aria-pressed={p.provider === id} onClick={() => choose(id)}>
        <i className="radio" aria-hidden="true" />
        <span className="grow pv-t"><b>{title}</b><small>{sub}</small></span>
        <em className="pv-tag">{tag}</em>
      </button>
      {saved[id] && (
        <div className="pv-saved">
          <Icon n="lock" size={13} /><span className="grow mono">Gespeichert · {saved[id]}</span>
          {rm === id
            ? <><button className="btn danger small" onClick={() => remove(id)}>Entfernen</button><button className="btn ghost small" onClick={() => setRm(null)}>Abbrechen</button></>
            : <button className="mini danger" title="Anbindung entfernen" aria-label={`${title} entfernen`} onClick={() => setRm(id)}><Icon n="trash" size={14} /></button>}
        </div>
      )}
      {(p.provider === id || pick === id) && body}
    </div>
  );
  /* Echter Stand statt „bereit“: beim Öffnen und nach jeder Änderung am Anbieter. Der Server merkt sich das Ergebnis
     (auch aus echten Läufen), deshalb kostet nicht jedes Öffnen einen Modell-Aufruf. fresh erzwingt einen neuen Test. */
  const seq = useRef(0);
  const check = (fresh = false) => {
    const n = ++seq.current;
    setTest('run');
    call<ProviderStatusT>('GET', '/provider/status' + (fresh ? '?fresh=1' : ''))
      .then((r) => { if (n === seq.current) setTest(r); }, (e) => { if (n === seq.current) setTest({ ok: false, source: '', model: '', error: e.message }); });
  };
  const fp = [p.provider, p.hasToken, p.tokenTail, p.hasApiKey, p.apiKeyTail, p.hasCustomKey, p.customKeyTail, JSON.stringify(p.custom ?? null), shown].join('|');
  useEffect(() => { check(); }, [fp]); // eslint-disable-line react-hooks/exhaustive-deps
  const runTest = () => check(true);
  const state = test === 'run' ? 'run' : test ? (test.ok ? 'ok' : 'bad') : 'idle';
  const bad = test && test !== 'run' && !test.ok ? test : null;
  const focus = (r: RefObject<HTMLInputElement | null>) => setTimeout(() => { r.current?.scrollIntoView({ block: 'center', behavior: calmNow() ? 'auto' : 'smooth' }); r.current?.focus(); }, 120);
  /* Was bei einem Fehler hilft, je nach Anbieter. null: kein Anmeldeproblem (z. B. Limit erreicht), dann nur die Meldung. */
  const help: { title: string; text: string; steps?: ReactNode[]; act: string; run: () => void } | null = !bad ? null
    : p.provider === 'custom' ? { title: bad.auth ? 'Der Endpunkt nimmt die Anmeldung nicht an.' : 'Der Endpunkt antwortet nicht wie erwartet.',
        text: bad.auth ? 'Prüf den Schlüssel und ob er als x-api-key oder Bearer-Token gehen muss.' : 'Prüf die Adresse (ohne /v1/messages), ob der Dienst läuft und ob es die Modell-ID dort gibt.',
        act: bad.auth ? 'Schlüssel prüfen' : 'Adresse prüfen', run: () => focus(bad.auth ? ckeyRef : curlRef) }
    : !bad.auth ? null
    : p.provider === 'subscription' ? { title: 'Claude Code ist auf diesem Rechner nicht angemeldet.',
        text: '„Dieser Rechner“ ist der, auf dem Teamwerk läuft. Auf einem Server ist dafür das Abo-Token da: Es nutzt dein Abo, ohne dass Claude Code dort angemeldet sein muss.',
        steps: [<>Auf deinem Mac im Terminal <code>claude setup-token</code> ausführen.</>, <>Den Token bei „Abo-Token für einen Server“ einfügen.</>],
        act: 'Zum Abo-Token wechseln', run: () => { setPick(null); void set({ provider: 'token' }).then(() => focus(tokRef)); } }
    : p.provider === 'token' ? { title: p.hasToken ? 'Der Abo-Token wird nicht angenommen.' : 'Es ist noch kein Abo-Token gespeichert.',
        text: p.hasToken ? 'Wahrscheinlich ist er abgelaufen oder wurde widerrufen. Ein neuer Token gilt wieder rund ein Jahr.' : 'Ohne Token versucht Teamwerk die Anmeldung des Rechners, und die fehlt hier.',
        steps: [<>Auf deinem Mac im Terminal <code>claude setup-token</code> ausführen.</>, <>Den neuen Token unten einfügen und speichern.</>],
        act: 'Neuen Token eintragen', run: () => focus(tokRef) }
    : { title: p.hasApiKey ? 'Der API-Key wird nicht angenommen.' : 'Es ist noch kein API-Key gespeichert.',
        text: p.hasApiKey ? 'Prüf in der Anthropic Console, ob der Key noch gilt und Guthaben da ist.' : 'Einen Key legst du in der Anthropic Console an.',
        act: 'Neuen Key eintragen', run: () => focus(keyRef) };
  return (
    <div className="pv-embed">
      <section className={'card pv-now s-' + state}>
        <div className="pv-now-row">
          <span className="grow pv-now-t">
            <small>Deine Agenten laufen über</small>
            <b>{NAME[p.provider as keyof typeof NAME] ?? p.provider}<span className="pv-sep">·</span><span className="pv-model">{model}</span></b>
          </span>
          <span className="pv-light"><i />{state === 'run' ? 'prüft …' : state === 'ok' ? 'verbunden' : state === 'bad' ? 'keine Verbindung' : 'nicht geprüft'}</span>
          {help
            ? <button className="btn small" onClick={help.run}>Neu verbinden</button>
            : <button className="btn ghost small" disabled={test === 'run'} onClick={runTest}>{test === 'run' ? <i className="spin" /> : null}{test === 'run' ? 'Prüft …' : bad ? 'Erneut prüfen' : 'Verbindung testen'}</button>}
        </div>
        {test && test !== 'run' && (test.ok
          ? <p className="pv-result ok"><Icon n="check" size={14} />{test.source ? <>Verbunden über {SRC[test.source] ?? test.source}</> : 'Verbunden'}{test.model ? ` · ${test.model}` : ''}{test.at && Date.now() - test.at > 60_000 ? <span className="faint"> · geprüft {ago(test.at)}</span> : null}</p>
          : <p className="pv-result bad"><Icon n="x" size={14} />{test.error || 'Keine Antwort erhalten.'}</p>)}
        {help && (
          <div className="pv-help" role="status">
            <b>{help.title}</b>
            <p>{help.text}</p>
            {help.steps && <ol>{help.steps.map((x, i) => <li key={i}>{x}</li>)}</ol>}
            <div className="row"><button className="btn small" onClick={help.run}>{help.act}</button><button className="btn ghost small" onClick={runTest}>Erneut prüfen</button></div>
          </div>
        )}
      </section>
      <section className="card">
        <h3>Anbieter<small className="faint" title="Schlüssel und Token werden nie an die Oberfläche zurückgegeben.">Schlüssel bleiben auf dem Server</small></h3>
        <div className="pv-list">
          {p.apiKeyOnly && <p className="hint">Dein Team läuft mit deinem eigenen API-Key von Anthropic. Ein Claude-Abo geht auf diesem Server nicht. Den Key bekommst du unter console.anthropic.com → API Keys.</p>}
          {!p.apiKeyOnly && opt('subscription', 'ohne Zusatzkosten', 'Claude-Abo auf diesem Rechner', 'Anmeldung von Claude Code (Pro oder Max). Nichts einzutragen.')}
          {!p.apiKeyOnly && opt('token', 'für Server', 'Abo-Token für einen Server', 'Token im Terminal mit „claude setup-token“ erzeugen.',
            <form className="keyrow" onSubmit={(e) => { e.preventDefault(); if (tok.trim()) set({ oauthToken: tok }).then(() => { setTok(''); toast('Token gespeichert.'); }); }}>
              <input ref={tokRef} type="password" autoComplete="off" value={tok} onChange={(e) => setTok(e.target.value)} placeholder={p.hasToken ? 'Neuen Token einfügen' : 'Token einfügen'} aria-label="Abo-Token" /><button className="btn small" disabled={!tok.trim()}>Speichern</button>
            </form>)}
          {opt('apikey', 'pro Token', 'Anthropic API-Key', 'Abrechnung pro Token über die Anthropic Console.',
            <form className="keyrow" onSubmit={(e) => { e.preventDefault(); if (key.trim()) set({ apiKey: key }).then(() => { setKey(''); toast('API-Key gespeichert.'); }); }}>
              <input ref={keyRef} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={p.hasApiKey ? 'Neuen Key einfügen' : 'sk-ant-…'} aria-label="API-Key" /><button className="btn small" disabled={!key.trim()}>Speichern</button>
            </form>)}
          {opt('custom', 'Anthropic-kompatibel', 'Eigener Endpunkt', 'Andere Modelle über eine Schnittstelle mit /v1/messages, z. B. LiteLLM.',
            <CustomEndpoint s={s} use={p.provider !== 'custom'} urlRef={curlRef} keyRef={ckeyRef} onDone={() => { setPick(null); check(true); }} />)}
        </div>
      </section>
      <section className="card">
        <h3>Standard-Modell</h3>
        <div className="prow"><div className="prow-main static pv-default">
          <span className="grow"><b>Modell</b><small>Gilt für neue Agenten, Entwürfe und den Prüfer. Pro Agent änderbar.</small></span>
          <Select label="Standard-Modell" value={shown} options={modelOpts(s, true)} onChange={(v) => set({ defaultModel: v })} />
        </div></div>
      </section>
    </div>
  );
}


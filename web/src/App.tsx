import { Fragment, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { UpdateBanner } from './update';
import { useStore, useOffline, call, ago, agoShort, clock, when, dur, cadence, everyOf, lastStarts, statusOf, currentStep, DAYS, type State, type AgentT, type MessageT, type ApprovalT, type RoutineT, type RunT, type Status, type ProviderT, type EndpointT, threadsOf, openAsks } from './api';
import { PRESETS, presetOf, ownName, type Preset } from './providers';
import { ProviderLogo } from './provider-logo';
import { Bot, BotLink, Icon, Md, TEMPLATES, Sheet, Fold, markToken, matches, AppMark } from './ui';
import { Chat } from './chat';
import { go, toast, act, agentName, modelOpts, modelShown, modelsOf, typing, setToastSink, useSeen, unreadOf, markSeen, seenNow, type ToastT } from './bus';
import { Select, type Opt } from './select';
import { usePrefs, setPrefs, getPrefs, nextTheme, useAlerts, calmNow } from './prefs';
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
import { Freiraum } from './freiraum';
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
import { MHome, MTeam, MAgentView, MGroupView, MPage, MTabs, tabOf, backOf, navKind, useSwipeBack, takeQuiet } from './g2-mobile';
import { flushSync } from 'react-dom';
import { G2Side, G2Home, G2AgentView, G2GroupView, G2Page, CommandPalette, Verwaltung } from './g2';
import { legacyRoute, VW_IDS, ARBEIT_IDS } from './g2-actions';
import { Postfach, PostfachPop } from './postfach';
import { t, tn, locale, lang } from './i18n';

const parts = (h: string) => h.replace(/^#\//, '').split('/');
function useRoute() {
  const [h, setH] = useState(location.hash || '#/');
  const cur = useRef(h);
  useEffect(() => {
    const f = () => {
      const n = location.hash || '#/', p = cur.current;
      cur.current = n;
      // iPhone (schmal): Seitenwechsel schieben wie in iOS (View Transitions, g2-mobile.css). Breit und ohne Unterstützung sofort.
      const html = document.documentElement;
      const vt = (document as unknown as { startViewTransition?: (cb: () => void) => { finished: Promise<void> } }).startViewTransition;
      const kind = !takeQuiet() && html.classList.contains('g2m') && vt && !matchMedia('(prefers-reduced-motion: reduce)').matches ? navKind(parts(p), parts(n)) : null;
      if (!kind) { setH(n); return; }
      html.dataset.nav = kind;
      vt!.call(document, () => flushSync(() => setH(n))).finished.finally(() => { if (cur.current === n) delete html.dataset.nav; });
    };
    addEventListener('hashchange', f); return () => removeEventListener('hashchange', f);
  }, []);
  return parts(h);
}
function useStoredFlag(key: string, def: boolean): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(() => { try { const x = localStorage.getItem(key); return x === null ? def : x === '1'; } catch { return def; } });
  return [v, (n) => { setV(n); try { localStorage.setItem(key, n ? '1' : '0'); } catch {} }];
}
/** Seiten, die die App kennt; alles andere führt zu den Chats. */
const KNOWN = new Set(['team', 'verwaltung', 'arbeit', 'home', 'agents', 'tasks', 'activity', 'groups', 'a', 'g', 'chats', 'inbox', 'routines', 'mitglieder', 'brain', 'runs', 'connections', 'settings', 'provider', 'freiraum', 'autopilot', 'vault']);
const STATUS: Record<Status, string> = { running: t('arbeitet'), waiting: t('wartet auf dich'), idle: t('bereit') };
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
      className="side-resize" role="separator" aria-orientation="vertical" aria-label={t('Seitenleiste verbreitern oder verschmälern')}
      aria-valuenow={width} aria-valuemin={SIDE.min} aria-valuemax={SIDE.max} tabIndex={0} title={t('Ziehen zum Anpassen, Doppelklick setzt zurück')}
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
  /* Vorherige Seite (schmal: Ziel des Zurück-Pfeils eines Laufs, der aus Chat, Aufgaben oder Aktivität geöffnet wurde). */
  const here = useRef(''); const prevRoute = useRef('');
  { const cur = [route, arg, sub].filter(Boolean).join('/'); if (cur !== here.current) { prevRoute.current = here.current; here.current = cur; } }
  useEffect(() => { if (old) location.replace(`#/${oldBase}/${old[0]}${old[1] ? '/' + old[1] : ''}`); }, [old?.[0], old?.[1]]);
  // Die Hülle der breiten Ansicht setzt ihre Farben auf <html>, damit auch Dialoge außerhalb der App sie bekommen.
  // Seit dem g2-Umbau fürs iPhone tragen beide Ansichten die g2-Farben; schmal kommt .g2m dazu (g2-mobile.css).
  useEffect(() => { const h = document.documentElement.classList; h.add('g2'); h.toggle('g2m', narrow); }, [narrow]);
  const [nav, setNav] = useState(false);
  const [pal, setPal] = useState(false);
  const [msg, setMsg] = useState<ToastT | null>(null);
  const [keys, setKeys] = useState(false);
  const [wsm, setWsm] = useState(false);
  const [tm, setTm] = useState(false); // breit: Plush-Menü oben am Logo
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
  useEffect(() => { if (s) for (const a of s.agents) if (seenNow()[a.id] === undefined) markSeen(a.id, Math.max(0, ...s.messages.filter((m) => m.agentId === a.id).map((m) => m.ts))); }, [s?.agents.length]);
  const agent = s && route === 'a' ? s.agents.find((a) => a.id === arg) : undefined;
  const seenMap = seenNow();
  const newCount = !s ? 0 : s.agents.reduce((n, a) => n + (agent?.id === a.id ? 0 : unreadOf(s, seenMap, a.id)), 0) + (s.groups ?? []).reduce((n, g) => n + (route === 'g' && arg === g.id ? 0 : groupUnread(s, seenMap, g)), 0) + s.approvals.filter((a) => a.status === 'open').length;
  useAlerts(s, newCount);
  // iPhone-App (ios/): Mitteilungen, Zahl am Symbol und Dynamic Island. Auf dem Mac macht das die Menüleiste.
  useNativeSync(s, offline, inIOS);
  // iPhone: vom linken Rand zurückwischen, die vorige Seite liegt dabei schon darunter (g2-mobile.tsx).
  const swipeTab = tabOf(route, arg);
  const swipe = useSwipeBack(narrow && !swipeTab && !hiring && !grouping && !!s, backOf(route, arg, sub, prevRoute.current), route + '/' + (arg ?? ''));
  /* Wer sich neu registriert hat, richtet zuerst ein (onboarding.tsx): eigener Bildschirm vor der App. */
  const setup = useSetupNeeded(s);
  // Ohne Adresse öffnet Plush den Chat mit der Koordination.
  useEffect(() => { if (s && (!location.hash || location.hash === '#/')) location.replace(matchMedia(NARROW).matches ? '#/chats' : '#/home'); }, [!!s]);
  // Unbekannte Adressen (auch die frühere Werkstatt, #/werkstatt) und gelöschte Agenten oder Gruppen führen zu den Chats.
  const lost = !!s && !bare && !hiring && !grouping && (!KNOWN.has(route) || (route === 'a' && !agent) || (route === 'g' && !s.groups?.some((g) => g.id === arg)) || (route === 'arbeit' && !ARBEIT_IDS.has(arg ?? '')) || (managing && !VW_IDS.has(arg0 ?? '')));
  useEffect(() => { if (lost) location.replace(managing ? '#/verwaltung/agenten' : route === 'arbeit' ? '#/arbeit/postfach' : '#/chats'); }, [lost]);
  // Die Chatliste gibt es nur schmal; im breiten Fenster führt #/chats zur Koordination (z. B. nach dem Drehen eines Tablets).
  useEffect(() => { if (s && !narrow && route === 'chats') location.replace('#/home'); }, [narrow, route, !!s]);
  if (!s) return <div className="boot"><AppMark size={52} /><p>{offline ? t('Der Server ist gerade nicht erreichbar. Plush verbindet sich automatisch neu.') : t('Plush startet …')}</p></div>;
  const toastEl = msg && <div className="toast" role="status" key={msg.id}><span>{msg.text}</span>{msg.undo && <button onClick={() => { msg.undo!(); setMsg(null); }}>{t('Rückgängig')}</button>}</div>;
  if (setup) { document.title = t('Plush einrichten'); return <><Setup s={s} />{toastEl}</>; }
  document.title = newCount ? t('({n}) Plush', { n: newCount }) : t('Plush');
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
  else if (route === 'inbox') view = <Postfach s={s} />;
  else if (route === 'routines') view = <Routines s={s} />;
  else if (route === 'mitglieder') view = <Members s={s} />;
  else if (route === 'brain') view = <Brain s={s} />;
  else if (route === 'runs') view = <Runs s={s} id={arg} key={arg ?? 'list'} />;
  else if (route === 'connections') view = <Connections s={s} focus={arg} />;
  // Freiraum lebt in den Einstellungen; alte Adressen (#/freiraum, #/autopilot) führen dorthin.
  else if (route === 'settings' || route === 'provider' || route === 'freiraum' || route === 'autopilot') view = <Settings s={s} section={route === 'provider' ? 'modelle' : route === 'freiraum' || route === 'autopilot' ? 'freiraum' : arg} onKeys={() => setKeys(true)} models={<Provider s={s} />} freiraum={<Freiraum s={s} />} />;
  else if (route === 'vault') view = <Vault s={s} />;
  else if (route === 'arbeit') view = <VwPage s={s} sec={arg ?? 'postfach'} arg={sub} onKeys={() => setKeys(true)} />;
  // Schmal gibt es kein Verwaltungsfenster: #/verwaltung/<bereich> zeigt den Bereich als eigene Seite.
  else if (route === 'verwaltung') view = <VwPage s={s} sec={arg ?? 'allgemein'} arg={sub} onKeys={() => setKeys(true)} />;
  else view = <MHome s={s} menu={wsm} onMenu={() => setWsm(!wsm)} />;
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
          {offline && <div className="banner" role="status"><span className="bn-dot" />{t('Verbindung unterbrochen · verbinde neu …')}</div>}
          <UpdateBanner s={s} />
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
        <PostfachPop s={s} />
        {toastEl}
      </div>
    );
  }
  /* Schmal (iPhone): g2-Hülle mit drei Reitern unten (g2-mobile.tsx). */
  const tab = tabOf(route, arg);
  const onMenu = () => setWsm(!wsm);
  /*
   * Reiter-Seite (Chats, Team) als feste Unterlage: Sie bleibt gebaut, solange du in einem Chat darüber bist,
   * und ist nach dem Zurückwischen einfach wieder die Seite. Vorher lag beim Wischen eine Kopie darunter, die
   * danach weggeworfen und neu gebaut wurde (mit allen Einblend-Animationen): kurzer Stillstand mit Ruckeln.
   */
  const backTo = backOf(route, arg, sub, prevRoute.current);
  const onBase = home || route === 'team';
  const baseTab: 'chats' | 'team' | null = home ? 'chats' : route === 'team' ? 'team' : !tab && (backTo === 'chats' || backTo === 'team') ? backTo : null;
  const mview = onBase ? null
    : agent ? <MAgentView s={s} agent={agent} rest={hiring || grouping ? behind.current : raw} key={agent.id} />
      : route === 'g' && s.groups?.some((g) => g.id === arg) ? <MGroupView s={s} g={s.groups.find((x) => x.id === arg)!} key={arg} />
        : <MPage s={s} tab={tab} back={backTo} menu={wsm} onMenu={onMenu} key={route + '/' + (arg ?? '')}>{view}</MPage>;
  return (
    <div className={'app g2 g2m' + (tab ? ' with-tabs' : '')} ref={appRef}>
      <main className="m-main">
        {offline && <div className="banner" role="status"><span className="bn-dot" />{t('Verbindung unterbrochen · verbinde neu …')}</div>}
        <UpdateBanner s={s} />
        {baseTab ? (
          <div className={'m-base' + (onBase ? '' : ' m-under')} ref={onBase ? undefined : swipe.under} aria-hidden={onBase ? undefined : true} key="base">
            {baseTab === 'team' ? <MTeam s={s} menu={onBase && wsm} onMenu={onMenu} /> : <MHome s={s} menu={onBase && wsm} onMenu={onMenu} />}
            <MTabs s={s} tab={baseTab} />
            {!onBase && <div className="m-shade" ref={swipe.shade} />}
          </div>
        ) : (
          // Andere Ziele (Liste, Einstellungen): beim Wischen nur eine leere, abgedunkelte Unterlage statt einer falschen Seite.
          <div className="m-under" ref={swipe.under} aria-hidden="true" key="base"><div className="m-shade" ref={swipe.shade} /></div>
        )}
        {mview && <div className="m-top" ref={swipe.top}>{mview}</div>}
      </main>
      {tab && !baseTab && <MTabs s={s} tab={tab} />}
      {wsm && <WorkspaceMenu s={s} close={() => setWsm(false)} />}
      {keys && <Shortcuts close={() => setKeys(false)} />}
      {pal && <CommandPalette s={s} agent={agent} close={() => setPal(false)} />}
      {hiring && <HireDialog s={s} team={arg0 ? decodeURIComponent(arg0) : undefined} close={() => go(behind.current.filter(Boolean).join('/'))} />}
      {grouping && <GroupSheet s={s} close={() => go(behind.current.filter(Boolean).join('/'))} />}
      <TaskHost s={s} />
      <PostfachPop s={s} />
      {toastEl}
    </div>
  );
}

/** Ein Bereich der Verwaltung: bettet die bestehenden Seiten ein. */
const SET_SEC: Record<string, string> = { allgemein: 'team', profil: 'profil', darstellung: 'darstellung', modelle: 'modelle', freiraum: 'freiraum', benachrichtigungen: 'benachrichtigungen', daten: 'daten', desktop: 'desktop', handy: 'handy', claude: 'claude' };
function VwPage({ s, sec, arg, onKeys }: { s: State; sec: string; arg?: string; onKeys: () => void }) {
  switch (sec) {
    case 'postfach': case 'freigaben': return <Postfach s={s} id={arg} />;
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
    const sub = st === 'running' ? currentStep(s, a.id) ?? t('arbeitet …') : st === 'waiting' ? t('wartet auf dich') : last ? last.text.replace(/\[\[Antworten:[^\]]*\]\]/g, '').replace(/[#*`>\n]+/g, ' ').slice(0, 80) : a.role;
    const here = route === 'a' && arg === a.id;
    // Im Chat mit einem Agenten lenkt die Vorschau der anderen ab: dort nur Name und Zustand (arbeitet, wartet), kein Nachrichtentext.
    const quiet = route === 'a' && !here && st === 'idle';
    const unread = here ? 0 : unreadOf(s, seen, a.id);
    // Wartet hier eine Freigabe oder Frage, führt der Klick in das Gespräch, in dem sie steht.
    const mine = asks.filter((x) => x.a.agentId === a.id);
    const to = mine.length && !(s.threads ?? []).find((t) => t.id === mine[0].threadId)?.main ? `a/${a.id}/${mine[0].threadId}` : 'a/' + a.id;
    const label = mine.length ? tn(mine.length, '{name}, {n} wartet auf dich', '{name}, {n} warten auf dich', { name: a.name }) : unread ? t('{name}, {n} neu', { name: a.name, n: unread }) : undefined;
    return (
      <Fragment key={a.id}>
      <div className={`agent-row tint c-${a.color}` + (a.isChief ? ' chief' : '')}>
        <button className={'agent' + (here ? ' on' : '') + (unread || mine.length ? ' unread' : '')} aria-current={here ? 'page' : undefined} onClick={() => go(to)} aria-label={label}>
          <span className="av-wrap"><Bot color={a.color} seed={a.id} status={st} size={32} />{mine.length ? <em key={'ask' + mine.length} className="av-badge ask" title={t('Braucht dein Ja oder eine Antwort')}>{mine.length}</em> : unread ? <em key={unread} className="av-badge">{unread}</em> : null}</span>
          <span className="agent-t"><b>{a.name}</b>{!quiet && <small className={st !== 'idle' ? 'live' : ''}>{sub}</small>}</span>
          {last && st === 'idle' ? <time>{agoShort(last.ts)}</time> : null}
        </button>
        <span className="agent-acts">
          {!a.isChief && <button className={'mini' + (a.pinned ? ' on' : '')} title={a.pinned ? t('Lösen') : t('Anheften')} aria-label={a.pinned ? t('{name} lösen', { name: a.name }) : t('{name} anheften', { name: a.name })} aria-pressed={!!a.pinned} onClick={() => act(call('PATCH', `/agents/${a.id}`, { pinned: !a.pinned }))}><Icon n="pin" size={15} /></button>}
          <button className="mini" title={t('Bearbeiten')} aria-label={t('{name} bearbeiten', { name: a.name })} onClick={() => go(`a/${a.id}/setup`)}><Icon n="edit" size={15} /></button>
          {!a.isChief && <button className="mini danger" title={t('Löschen')} aria-label={t('{name} löschen', { name: a.name })} onClick={() => { if (here) go(chief ? 'a/' + chief.id : 'chats'); softDelete(a.id, `/agents/${a.id}`, `„${a.name}“`); }}><Icon n="trash" size={15} /></button>}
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
      {/* Ein Kopf: dein Profilbild öffnet das Menü mit Profil und Plush, die Suche direkt darunter. */}
      <div className="side-top">
        <button className={'brand' + (menu ? ' on' : '')} onClick={onMenu} aria-haspopup="menu" aria-expanded={menu} title={t('Profil und Plush')}><span className="brand-mark"><Face m={me} size={28} /></span><b className="grow">{s.settings.workspace}</b>{connWarn && !menu ? <i className="dot warn" title={t('Eine Verbindung braucht eine Anmeldung')} /> : null}<Icon n="chev" size={14} /></button>
        <button className="nav search" onClick={onSearch}><Icon n="search" /><span>{t('Suchen …')}</span><kbd>⌘K</kbd></button>
        {/* Direktzugriff oben: drei kleine Kacheln unter der Suche. */}
        <nav className="side-tiles" aria-label={t('Direktzugriff')}>
          {([
            ['connections', 'plug', t('Verbindungen'), connWarn ? <i className="dot warn" title={t('Eine Verbindung braucht eine Anmeldung')} /> : null],
            ['routines', 'clock', t('Automationen'), activeRoutines ? <em className="tile-n">{activeRoutines}</em> : null],
            ['settings', 'gear', t('Einstellungen'), null],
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
        <button className="side-add" onClick={() => go('hire')}><Icon n="plus" size={14} /><span>{t('Agent einstellen')}</span></button>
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
  const head = [open ? tn(open, '{n} wartet auf dich', '{n} warten auf dich') : '', busy ? tn(busy, '{n} arbeitet', '{n} arbeiten') : ''].filter(Boolean).join(' · ') || t('Alle bereit');
  const to = mine.length && !(s.threads ?? []).find((t) => t.id === mine[0].threadId)?.main ? `a/${chief.id}/${mine[0].threadId}` : 'a/' + chief.id;
  // Öffnet die Schnell-Eingabe: der Text geht in den Chat, in den du zuletzt geschrieben hast.
  const [quick, setQuick] = useState(false);
  return (
    <div className={'chief-card ' + tone + (here ? ' on' : '')}>
      {quick && <QuickSend s={s} close={() => setQuick(false)} />}
      <button className="cc-main" onClick={() => go(to)} aria-current={here ? 'page' : undefined} aria-label={`${chief.name}: ${head}`}>
        <span className="av-wrap"><Bot color={chief.color} seed={chief.id} status={st} size={38} />{mine.length ? <em className="av-badge ask" title={t('Braucht dein Ja oder eine Antwort')}>{mine.length}</em> : unread ? <em className="av-badge">{unread}</em> : null}</span>
        <span className="cc-t"><b>{chief.name}</b><small><i className="dot" aria-hidden="true" />{head}</small>{next && !open && !busy ? <small className="cc-next">{t('Nächster Lauf {t}', { t: when(next.nextAt!).replace(/^(heute|today) /i, '') })}</small> : null}</span>
      </button>
      <div className="cc-row">
        <button className="cc-ask" onClick={() => setQuick(true)} aria-haspopup="dialog"><Icon n="send" size={14} /><span>{t('Sag’s dem Team …')}</span></button>
        <button className="cc-task" onClick={openTask} aria-haspopup="dialog" title={t('Neue Aufgabe: Endergebnis beschreiben, der Agent plant den Weg')}><Icon n="target" size={14} /><span>{t('Aufgabe')}</span></button>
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
    ...(s.groups ?? []).map((g) => ({ to: 'g/' + g.id, label: g.title, sub: t('Gruppenchat') + ' · ' + g.members.map((m) => s.agents.find((a) => a.id === m.agentId)?.name).filter(Boolean).join(', ') })),
    { to: 'task', label: t('Neue Aufgabe'), sub: t('Endergebnis beschreiben, der Agent plant den Weg und fragt nach') },
    { to: 'g/new', label: t('Gruppenchat starten'), sub: t('Agenten mit Rollen miteinander reden lassen') },
    { to: 'start', label: t('Einrichtung'), sub: t('Business, Vorschläge und Einstellungen noch einmal durchgehen') },
    { to: 'arbeit/postfach', label: t('Postfach'), sub: t('Freigaben und Fragen deiner Agenten') },
    { to: 'routines', label: t('Automationen'), sub: t('Zeitpläne und Webhooks') }, { to: 'brain', label: t('Wissen'), sub: t('Was jeder Agent über deinen Betrieb weiß') },
    { to: 'runs', label: t('Aktivität'), sub: t('Was gelaufen ist') }, { to: 'hire', label: t('Agent einstellen'), sub: t('Vorlage oder eigene Stelle') },
    { to: 'settings/modelle', label: t('Modelle'), sub: t('Einstellungen · Abo, Token, API-Key, eigener Endpunkt') }, { to: 'settings/freiraum', label: t('Freiraum'), sub: t('Einstellungen · Wie viel Agenten ohne dich dürfen') },
    { to: 'settings', label: t('Einstellungen'), sub: t('Team, Modelle, Darstellung, Benachrichtigungen, Ruhezeiten') },
    { to: 'vault', label: t('Tresor'), sub: t('Passwörter, Logins und Schlüssel für Agenten') },
    { to: 'connections', label: t('Verbindungen'), sub: t('Gmail, Kalender und weitere Dienste anbinden') },
    { to: 'mitglieder', label: t('Mitglieder'), sub: t('Menschen in dein Plush einladen') },
  ] as { to: string; label: string; sub: string; bot?: AgentT }[];
  const hits = all.filter((x) => !q || (x.label + ' ' + x.sub).toLowerCase().includes(q.toLowerCase())).slice(0, 9);
  const pick = (x?: { to: string }) => { if (!x) return; close(); if (x.to === 'start') restartSetup(s); else if (x.to === 'task') openTask(); else go(x.to); };
  return (
    <div className="pal" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="pal-box" role="dialog" aria-modal="true" aria-label={t('Suche')}>
        <input autoFocus placeholder={t('Agent oder Seite suchen …')} aria-label={t('Agent oder Seite suchen')} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }}
          onKeyDown={(e) => { const n = hits.length; if (!n) return; if (e.key === 'ArrowDown') { e.preventDefault(); setI((i + 1) % n); } else if (e.key === 'ArrowUp') { e.preventDefault(); setI((i - 1 + n) % n); } else if (e.key === 'Enter') { e.preventDefault(); pick(hits[i]); } }} />
        <div className="pal-list">{hits.map((x, j) => (
          <button key={x.to} className={j === i ? 'on' : ''} onMouseEnter={() => setI(j)} onClick={() => pick(x)}>
            {x.bot ? <Bot color={x.bot.color} seed={x.bot.id} size={24} /> : <span className="pal-ic"><Icon n="arrow" size={15} /></span>}<b>{x.label}</b><small>{x.sub}</small>
          </button>))}
          {!hits.length && <p className="mut pad">{t('Nichts gefunden.')}</p>}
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
        {narrow && <button className="convo-btn" onClick={() => setConvos(true)} aria-haspopup="dialog" aria-label={t('Gespräche mit {name}, neues Gespräch', { name: agent.name })}><Icon n="edit" size={17} /></button>}
        <span key={st} className={'pill ' + st} role="status">{STATUS[st]}</span>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'chat'} aria-label={t('Gespräch')} onClick={() => setTab('chat')}><Icon n="chat" size={15} /><span>{t('Gespräch')}</span></button>
          {agent.tools.includes('computer') && <button role="tab" aria-selected={tab === 'screen'} aria-label={t('Bildschirm')} onClick={() => setTab('screen')}><Icon n="laptop" size={15} /><span>{t('Bildschirm')}</span></button>}
          <button role="tab" aria-selected={tab === 'setup'} aria-label={t('Einstellungen')} onClick={() => setTab('setup')}><Icon n="gear" size={15} /><span>{t('Einstellungen')}</span></button>
        </div>
        <Crew s={s} here={agent} />
      </header>
      {convos && (
        <div className="convo-veil" onClick={(e) => e.target === e.currentTarget && setConvos(false)}>
          <div className="convo-sheet" role="dialog" aria-modal="true" aria-label={t('Gespräche mit {name}', { name: agent.name })}>
            <i className="convo-grip" aria-hidden="true" />
            <button className="btn convo-new" onClick={() => { setConvos(false); void newThread(agent.id); }}><Icon n="plus" size={15} />{t('Neues Gespräch')}</button>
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
    <nav className="crew" aria-label={t('Dein Team')}>
      <span>{here.isChief ? t('Dein Team') : t('Team')}</span>
      {team.map((a) => {
        const st = statusOf(s, a.id);
        const on = a.id === here.id;
        return <button key={a.id} ref={on ? cur : undefined} className={'crew-m s-' + st + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} onClick={() => !on && go(agentPath(s, a.id))} title={`${a.name}: ${STATUS[st]}`}><Bot color={a.color} seed={a.id} status={st} size={20} />{a.name}</button>;
      })}
    </nav>
  );
}

const Title = ({ h, p, children }: { h: string; p?: string; children?: ReactNode }) => (<header className="title"><div className="grow"><h1>{h}</h1>{p && <p>{p}</p>}</div>{children}</header>);

/* ---------------- routines ---------------- */
const KINDS: Opt[] = [
  { value: 'weekdays', label: t('Werktags') }, { value: 'daily', label: t('Täglich') }, { value: 'weekly', label: t('Einmal pro Woche') },
  { value: 'monthly', label: t('Am Monatsletzten') }, { value: 'hourly', label: t('Mehrmals am Tag') }, { value: 'webhook', label: t('Wenn eine App Bescheid gibt'), hint: 'Webhook' },
];
type RoutineForm = { name: string; agentId: string; kind: string; weekday: string; time: string; prompt: string; every?: string; until?: string };
/** Auswahl „Letzter Lauf“: rund um die Uhr oder einer der Starts der Reihe. */
const untilOpts = (time: string, every: number): Opt[] => [{ value: '', label: t('Rund um die Uhr') }, ...lastStarts(time, every).map((x) => ({ value: x, label: t('bis {t} Uhr', { t: x }) }))];
/** Liegt ein Start im Zeitfenster der Automation? */
const inWindow = (r: RoutineT, t: number) => { if (r.kind !== 'hourly' || !r.until) return true; const d = new Date(t), m = d.getHours() * 60 + d.getMinutes(); const [a, b] = r.time.split(':').map(Number); const [c, e] = r.until.split(':').map(Number); return m >= a * 60 + b && m <= c * 60 + e; };
const EVERY: Opt[] = [1, 2, 3, 4, 6, 8, 12].map((n) => ({ value: String(n), label: n === 1 ? t('Jede volle Stunde') : t('Alle {n} Stunden', { n }) }));
/** Ready-made routines for the empty page. `tool` picks a fitting agent if there is one. */
const ROUTINE_TPL: (RoutineForm & { tool?: string; chief?: boolean; connect?: string })[] = [
  { name: t('Branchen-News am Morgen'), agentId: '', kind: 'weekdays', weekday: '1', time: '07:00', tool: 'web', prompt: t('Fasse die wichtigsten Branchen-News seit gestern in höchstens fünf Punkten zusammen, jeweils mit Quelle.') },
  { name: t('Wettbewerber-Check'), agentId: '', kind: 'weekly', weekday: '1', time: '08:00', tool: 'web', prompt: t('Prüfe die Websites unserer Wettbewerber auf Änderungen bei Angebot, Preisen und Stellenanzeigen. Melde nur, was neu ist.') },
  { name: t('Wochenrückblick'), agentId: '', kind: 'weekly', weekday: '5', time: '16:00', chief: true, prompt: t('Fasse zusammen, was das Team diese Woche erledigt hat, was offen ist und was nächste Woche ansteht.') },
  // Only shown once Mandatswerk is connected.
  { name: 'Pipeline-Check', agentId: '', kind: 'weekdays', weekday: '1', time: '08:00', connect: 'mandatswerk', prompt: t('Geh in Mandatswerk alle Aufträge durch, die gerade laufen oder Ergebnisse haben. Melde je Auftrag: neue Kandidaten mit Score ab 8, die noch niemand bewertet hat, und Kandidaten in „Angesprochen“ oder „Im Gespräch“ ohne Notiz. Nur Auftrag, Name und was zu tun ist. Ändere nichts.') },
  { name: t('Kundenbericht'), agentId: '', kind: 'weekly', weekday: '5', time: '14:00', connect: 'mandatswerk', prompt: t('Schreib für jeden Auftrag mit Ergebnissen in Mandatswerk einen kurzen Statusbericht an den Kunden: wie viele Kandidaten in welcher Stufe sind, wer beim Kunden vorgestellt ist und was nächste Woche ansteht. Als Entwurf im Chat, ohne Kontaktdaten der Kandidaten. Verschick nichts.') },
];
const WEEK = [t('Mo'), t('Di'), t('Mi'), t('Do'), t('Fr'), t('Sa'), t('So')];
const PERIOD: Record<string, number> = { hourly: 36e5, daily: 864e5, weekdays: 864e5, weekly: 7 * 864e5, monthly: 30 * 864e5 };
const periodOf = (r: RoutineT) => (r.kind === 'hourly' ? everyOf(r) * 36e5 : PERIOD[r.kind] ?? 864e5);
/** Days (0 = Monday) a routine runs on, or null when it doesn't follow the week. */
const daysOf = (r: RoutineT) => (r.kind === 'weekdays' ? [0, 1, 2, 3, 4] : r.kind === 'daily' || r.kind === 'hourly' ? [0, 1, 2, 3, 4, 5, 6] : r.kind === 'weekly' ? [(r.weekday + 6) % 7] : null);
const shortCadence = (r: RoutineT) => (r.kind === 'weekly' ? t('jeden {day}', { day: DAYS[r.weekday % 7] }) : r.kind === 'monthly' ? t('Monatsletzter') : r.kind === 'hourly' ? (r.until ? `${r.time}–${r.until}` : everyOf(r) > 1 ? t('ab {t}', { t: r.time }) : t('jede volle Stunde')) : r.kind === 'daily' ? t('täglich') : t('werktags'));
const until = (ms: number) => {
  if (ms < 6e4) return t('gleich');
  const m = Math.round(ms / 6e4);
  if (m < 60) return t('in {m} Min.', { m });
  const h = Math.floor(m / 60), mm = m % 60;
  if (h < 24) return mm ? t('in {h} Std. {m} Min.', { h, m: mm }) : t('in {h} Std.', { h });
  const d = Math.round(h / 24);
  return tn(d, 'in {n} Tag', 'in {n} Tagen');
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
    if (!f.name.trim() || !f.prompt.trim()) return toast(t('Name und Auftrag fehlen noch.'));
    if (!agents.some((a) => a.id === f.agentId)) return toast(t('Wähl einen Agenten aus.'));
    setSaving(true);
    act(call('POST', '/routines', { ...f, weekday: Number(f.weekday), every: Number(f.every ?? 1), until: f.kind === 'hourly' && f.until ? f.until : undefined })).then((r) => { if (r) { setF(null); toast(t('Automation angelegt.')); } }).finally(() => setSaving(false));
  };
  const runNow = (r: RoutineT) => {
    if (starting) return;
    setStarting(r.id);
    act(call('POST', `/routines/${r.id}/run`)).then((x) => x && go('a/' + r.agentId)).finally(() => setStarting(null));
  };
  const copyHook = (url: string) => (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast(t('Adresse kopiert.')), () => toast(url));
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
  // Kompakte Karte im Grid, alles Weitere im Panel rechts (Klick auf die Karte).
  const [openId, setOpenId] = useState<string | null>(null);
  const toggle = (r: RoutineT) => act(call('PATCH', `/routines/${r.id}`, { enabled: !r.enabled }));
  const info = (r: RoutineT) => {
    const a = s.agents.find((x) => x.id === r.agentId);
    const busy = busyOf(r);
    const next = r.enabled && r.nextAt ? r.nextAt : undefined;
    const from = next ? Math.max(r.lastRunAt ?? 0, next - periodOf(r)) : 0;
    const frac = next ? Math.min(1, Math.max(0, (now - from) / (next - from))) : 0;
    const state = busy ? t('läuft gerade') : !r.enabled ? t('pausiert') : r.kind === 'webhook' ? t('lauscht') : t('aktiv');
    return { a, busy, next, frac, state };
  };
  const switchBtn = (r: RoutineT, state: string, quiet?: boolean) => (
    <button className={'rt-toggle' + (r.enabled ? ' on' : '') + (quiet && !busyOf(r) ? ' quiet' : '')} role="switch" aria-checked={r.enabled} aria-label={r.enabled ? t('„{name}“ pausieren', { name: r.name }) : t('„{name}“ fortsetzen', { name: r.name })} title={r.enabled ? t('Pausieren') : t('Fortsetzen')}
      onClick={(e) => { e.stopPropagation(); toggle(r); }} onKeyDown={(e) => e.stopPropagation()}>
      <span className="rt-state" key={state}>{state}</span><i className={'switch sm' + (r.enabled ? ' on' : '')} />
    </button>
  );
  const card = (r: RoutineT, i: number) => {
    const { a, busy, next, frac, state } = info(r);
    const sched = r.kind === 'webhook' ? t('per Webhook') : r.kind === 'hourly' && everyOf(r) > 1 ? t('alle {n} Std.', { n: everyOf(r) }) : r.kind === 'monthly' ? t('Monatsletzter') : shortCadence(r);
    return (
      <section className={`card rt rt-mini c-${a?.color ?? 'slate'}` + (r.enabled ? '' : ' off') + (busy ? ' busy' : '')} key={r.id} style={{ '--i': i } as CSSProperties}
        role="button" tabIndex={0} aria-haspopup="dialog" aria-label={t('{name}, Details öffnen', { name: r.name })} onClick={() => setOpenId(r.id)}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setOpenId(r.id); } }}>
        <header className="rt-head">
          {a ? <Bot color={a.color} seed={a.id} size={28} status={busy ? 'running' : 'idle'} /> : <span className="rt-noagent"><Icon n="user" size={14} /></span>}
          <div className="rt-name"><b title={r.name}>{r.name}</b><small>{a?.name ?? t('Agent fehlt')}</small></div>
          {switchBtn(r, state, true)}
        </header>
        <div className="rt-next">
          <div className="rt-next-row">
            <span><i className="rt-sched">{sched}</i>{' · '}{busy ? t('läuft gerade …') : r.kind === 'webhook' ? (r.enabled ? t('wartet auf eine App') : t('pausiert')) : next ? <b>{when(next)}</b> : t('pausiert')}</span>
            {next && !busy && <span className="rt-in">{until(next - now).replace(/ \d+ (Min\.|min)$/, '')}</span>}
          </div>
          {r.kind !== 'webhook' && <div className="rt-bar"><i style={{ width: `${(busy ? 1 : frac) * 100}%` }} /></div>}
        </div>
      </section>
    );
  };
  const detail = (r: RoutineT) => {
    const { a, busy, next, frac, state } = info(r);
    const url = `${location.origin}/api/hooks/${r.token}`;
    const days = daysOf(r);
    const nextDay = next ? (new Date(next).getDay() + 6) % 7 : -1;
    return (
      <Sheet title={r.name} close={() => setOpenId(null)} actions={<button className="btn small shine rt-run" disabled={busy || !a || starting === r.id} title={a ? undefined : t('Der Agent dieser Automation fehlt.')} onClick={() => runNow(r)}>{starting === r.id ? <i className="spin" /> : <Icon n="play" size={12} />}{t('Ausführen')}</button>}>
        <div className={`rt-detail c-${a?.color ?? 'slate'}` + (r.enabled ? '' : ' off') + (busy ? ' busy' : '')}>
          <div className="rt-head">
            {a ? <Bot color={a.color} seed={a.id} size={34} status={busy ? 'running' : 'idle'} /> : <span className="rt-noagent"><Icon n="user" size={16} /></span>}
            <div className="rt-name">{a ? <button className="rt-agent" onClick={() => go('a/' + a.id)}>{a.name}</button> : <b>{t('Agent fehlt')}</b>}<small>{r.kind === 'webhook' ? 'Webhook' : cadence(r)}</small></div>
            {switchBtn(r, state)}
          </div>
          {r.kind === 'webhook' ? (
            <div className="rt-when hook-when">
              <span className="rt-radar"><Icon n="plug" size={16} /></span>
              <div className="rt-time"><b className="rt-hook-t">Webhook</b><small>{t('Startet, sobald eine App die Adresse aufruft.')}</small></div>
            </div>
          ) : (
            <div className="rt-when">
              <div className="rt-time"><b>{r.kind === 'hourly' ? (everyOf(r) > 1 ? `${everyOf(r)} h` : 'xx:00') : r.time}</b><small>{shortCadence(r)}</small></div>
              {days ? (
                <ol className="rt-week" aria-label={cadence(r)}>
                  {WEEK.map((d, k) => <li key={d} style={{ '--k': k } as CSSProperties} className={[days.includes(k) && 'on', k === today && 'today', k === nextDay && 'next'].filter(Boolean).join(' ')}>{d}</li>)}
                </ol>
              ) : <span className="rt-month"><Icon n="clock" size={14} />{t('letzter Tag im Monat')}</span>}
            </div>
          )}
          {r.kind !== 'webhook' && (
            <div className="rt-next">
              <div className="rt-next-row">
                <span>{busy ? t('Läuft gerade …') : next ? <>{t('Nächster Start')} <b>{when(next)}</b></> : t('Pausiert, startet nicht von selbst')}</span>
                {next && !busy && <span className="rt-in">{until(next - now)}</span>}
              </div>
              <div className="rt-bar"><i style={{ width: `${(busy ? 1 : frac) * 100}%` }} /></div>
            </div>
          )}
          {r.kind === 'hourly' && (
            <div className="rt-window">
              <Icon n="clock" size={13} /><span>{t('Zeitfenster')}</span>
              {everyOf(r) === 1 && r.until ? <span className="mut">{t('ab {t}', { t: r.time })}</span> : null}
              <Select label={t('Letzter Lauf am Tag')} value={r.until ?? ''} options={untilOpts(r.until || everyOf(r) > 1 ? r.time : '07:00', everyOf(r))}
                onChange={(v) => act(call('PATCH', `/routines/${r.id}`, v ? { until: v, ...(everyOf(r) === 1 && !r.until ? { time: '07:00' } : {}) } : { until: null }))} />
            </div>
          )}
          <div className="rt-sec"><span>{t('Auftrag')}</span><blockquote className="rt-prompt">{r.prompt}</blockquote></div>
          {r.kind === 'webhook' && <div className="rt-sec"><span>{t('Adresse')}</span><button className="hook" title={t('Adresse kopieren')} onClick={() => copyHook(url)}><code>POST {url}</code><Icon n="copy" size={14} /></button></div>}
          <footer className="rt-foot">
            <span className="rt-last">{r.lastRunAt ? t('zuletzt {ago}', { ago: ago(r.lastRunAt) }) : t('noch nie gelaufen')}</span>
            <button className="btn ghost small rt-del" onClick={() => { setOpenId(null); softDelete(r.id, `/routines/${r.id}`, `„${r.name}“`); }}><Icon n="trash" size={13} />{t('Löschen')}</button>
          </footer>
        </div>
      </Sheet>
    );
  };
  const openR = openId ? list.find((r) => r.id === openId) : undefined;
  useEffect(() => { if (openId && !openR) setOpenId(null); }, [openId, !openR]);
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
      <Title h={t('Automationen')} p={t('Agenten, die nach Zeitplan oder per Webhook von selbst starten.')}>
        {list.length > 0 && <button className="btn shine" onClick={() => setF(blank)}><Icon n="plus" size={15} />{t('Neue Automation')}</button>}
      </Title>
      {list.length > 0 && (
        <section className="card rt-day">
          <div className="rt-day-head">
            <h2>{t('Nächste 24 Stunden')}</h2>
            <div className="rt-stats">
              <span><b key={active}>{active}</b> {t('aktiv')}</span>
              {list.length - active > 0 && <span><b key={list.length - active}>{list.length - active}</b> {t('pausiert')}</span>}
              <span><b key={marks.length}>{marks.length}</b> {marks.length === 1 ? t('Start') : t('Starts')}</span>
            </div>
          </div>
          <div className="rt-axis">
            <span className="rt-now"><em>{t('jetzt')}</em></span>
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
            {marks.length === 0 && <span className="rt-quiet">{t('In den nächsten 24 Stunden startet nichts.')}</span>}
          </div>
        </section>
      )}
      {list.length ? (
        <div className="rt-grid">
          {list.map(card)}
          <button className="rt-add rt-add-mini" style={{ '--i': list.length } as CSSProperties} onClick={() => setF(blank)}><span><Icon n="plus" size={16} /></span><b>{t('Neue Automation')}</b></button>
        </div>
      ) : (
        <div className="rt-empty">
          <span className="rt-clock" aria-hidden="true"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="14" /><line className="h" x1="20" y1="20" x2="20" y2="12" /><line className="m" x1="20" y1="20" x2="27" y2="20" /><circle className="c" cx="20" cy="20" r="1.8" /></svg></span>
          <b>{t('Noch keine Automation')}</b>
          <p>{t('Nimm eine Vorlage oder leg selbst fest, wer wann von selbst anfängt.')}</p>
          <div className="rt-tpls">
            {tpls.map((tp, i) => (
              <button key={tp.name} className="rt-tpl" style={{ '--i': i } as CSSProperties} onClick={() => fromTpl(tp)}>
                <small className="mono">{KINDS.find((k) => k.value === tp.kind)?.label}{tp.kind === 'weekly' ? ` · ${DAYS[Number(tp.weekday) % 7]}` : ''} · {tp.time}</small>
                <b>{tp.name}</b>
                <span className="clamp2">{tp.prompt}</span>
                <em>{t('Übernehmen')} <Icon n="arrow" size={13} /></em>
              </button>
            ))}
            <button className="rt-tpl ghost" style={{ '--i': tpls.length } as CSSProperties} onClick={() => setF(blank)}><span className="rt-plus"><Icon n="plus" size={16} /></span><b>{t('Eigene Automation')}</b><span>{t('leer anfangen')}</span></button>
          </div>
        </div>
      )}
      {openR && detail(openR)}
      {f && (
        <Sheet title={t('Neue Automation')} close={() => setF(null)}>
          <form className="form sheet-form" onSubmit={submit}>
            {!f.name && !f.prompt && tpls.length > 0 && (
              <div className="wide rt-chips"><span className="mut small">{t('Vorlage')}</span>{tpls.map((t) => <button key={t.name} type="button" className="btn ghost small" onClick={() => fromTpl(t)}>{t.name}</button>)}</div>
            )}
            <label className="wide">Name<input value={f.name} onChange={(e) => set('name')(e.target.value)} placeholder={t('z. B. Branchen-News am Morgen')} /></label>
            <div className="field wide"><span>Agent</span><Select label="Agent" value={f.agentId} options={agentOpts} onChange={set('agentId')} /></div>
            <div className="field"><span>{t('Wann')}</span><Select label={t('Wann')} value={f.kind} options={KINDS} onChange={set('kind')} /></div>
            {f.kind === 'weekly' && <div className="field"><span>{t('Wochentag')}</span><Select label={t('Wochentag')} value={f.weekday} options={[1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: String(d), label: DAYS[d % 7] }))} onChange={set('weekday')} /></div>}
            {f.kind === 'hourly' && <div className="field"><span>{t('Abstand')}</span><Select label={t('Abstand')} value={f.every ?? '1'} options={EVERY} onChange={(v) => setF((x) => x && { ...x, every: v, until: '' })} /></div>}
            {f.kind !== 'webhook' && (f.kind !== 'hourly' || Number(f.every ?? 1) > 1 || !!f.until) && <label>{f.kind === 'hourly' ? t('Erster Lauf am Tag') : t('Uhrzeit')}<input type="time" value={f.time} onChange={(e) => setF((x) => x && { ...x, time: e.target.value, until: x.until && x.until <= e.target.value ? '' : x.until })} /></label>}
            {f.kind === 'hourly' && <div className="field"><span>{t('Letzter Lauf am Tag')}</span><Select label={t('Letzter Lauf am Tag')} value={f.until ?? ''} options={untilOpts(f.time, Number(f.every ?? 1))} onChange={set('until')} /></div>}
            <label className="wide">{t('Auftrag')}<textarea rows={5} value={f.prompt} onChange={(e) => set('prompt')(e.target.value)} placeholder={t('Was soll der Agent jedes Mal tun?')} /></label>
            <p className="wide mut small">{f.kind === 'webhook' ? t('Nach dem Anlegen bekommst du eine Adresse, die eine App aufrufen kann.') : t('Zeitzone {tz}. Läuft, solange der Server läuft.', { tz })}</p>
            <div className="wide actions"><button className="btn" disabled={saving}>{saving ? <i className="spin" /> : null}{t('Anlegen')}</button><button type="button" className="btn ghost" onClick={() => setF(null)}>{t('Abbrechen')}</button></div>
          </form>
        </Sheet>
      )}
    </div>
  );
}

/* ---------------- brain ---------------- */
type BrainKind = { icon: string; color: string; hint?: string; starts?: string[] };
const BRAIN: Record<string, BrainKind> = {
  Angebot: { icon: 'tag', color: 'amber', hint: t('Was verkaufst du, zu welchem Preis, was ist enthalten?'), starts: [t('Leistung'), t('Preis'), t('Enthalten'), t('Nicht enthalten')] },
  Zielgruppe: { icon: 'user', color: 'sky', hint: t('Wer kauft bei dir, mit welchem Problem?'), starts: [t('Wer kauft'), t('Problem'), t('Branche / Größe'), t('Woran wir sie erkennen')] },
  Ton: { icon: 'chat', color: 'violet', hint: t('Du oder Sie? Kurze Sätze? Welche Wörter nie?'), starts: [t('Anrede'), t('Satzlänge'), t('Lieblingswörter'), t('Wörter, die nie vorkommen')] },
  Regeln: { icon: 'shield', color: 'rose', hint: t('Was darf ein Agent nie tun, wofür braucht er immer ein Ja?'), starts: [t('Nie'), t('Nur mit meinem Ja'), t('Immer')] },
};
const SPARE = ['mint', 'teal', 'ember', 'lime', 'clay', 'slate'];
// Die Grundseiten heißen je nach Sprache anders (Angebot / Offer …): beide Namen finden dieselbe Art.
const brainKind = (title: string, id: string): BrainKind => BRAIN[title] ?? BRAIN[Object.keys(BRAIN).find((k) => t(k) === title) ?? ''] ?? { icon: 'book', color: SPARE[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % SPARE.length] };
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
  const add = () => { setAdding(true); act(call('POST', '/pages', { title: t('Neue Seite') })).then((r: any) => r && open(r.id)).finally(() => setAdding(false)); };
  if (p) return (
    <div className="page wk">
      <BrainDoc key={p.id} p={p} agents={s.agents} canDelete={pages.length > 1} onDelete={() => { softDelete(p.id, `/pages/${p.id}`, `„${p.title}“`); go('arbeit/wissen'); }} />
    </div>
  );
  const filled = pages.filter((x) => snippet(x.body)).length;
  const readers = s.agents.length === 1 ? s.agents[0].name : t('das ganze Team');
  return (
    <div className="page wk">
      <Title h={t('Wissen')} p={t('Was jeder Agent vor jedem Auftrag über deinen Betrieb liest. Agenten schlagen Ergänzungen vor, du entscheidest.')}>
        <button className="g2-btn" disabled={adding} onClick={add}><Icon n="plus" size={14} />{t('Neue Seite')}</button>
      </Title>
      <div className="wk-list" role="list">
        {pages.map((x) => {
          const sn = snippet(x.body);
          const k = brainKind(x.title, x.id);
          const n = x.notes.length;
          return (
            <button key={x.id} role="listitem" className={'wk-row' + (sn ? '' : ' is-empty')} onClick={() => open(x.id)}>
              <span className="wk-ic"><Icon n={k.icon} size={16} /></span>
              <span className="wk-tx"><b>{x.title}</b><small>{sn || k.hint || t('Noch leer')}</small></span>
              {n > 0 ? <span className="wk-pill acc" title={t('Vorschläge von Agenten')}>{tn(n, '{n} Vorschlag', '{n} Vorschläge')}</span>
                : sn ? <time>{ago(x.updatedAt)}</time> : <span className="wk-pill">{t('leer')}</span>}
              <Icon n="chev" size={14} />
            </button>
          );
        })}
      </div>
      <p className="wk-foot">{tn(pages.length, '{f} von {n} Seite ausgefüllt · liest {r}, vor jedem Auftrag', '{f} von {n} Seiten ausgefüllt · liest {r}, vor jedem Auftrag', { f: filled, r: readers })}</p>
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
      toast(t('Neu gegliedert, der Inhalt ist derselbe.'), () => { setBody(before); latest.current = before; save(); });
    });
  };
  // Steckbrief: ein Satz statt Eigenschaften-Tabelle.
  const byAgent = p.updatedBy && p.updatedBy !== 'human' ? agents.find((a) => a.name === p.updatedBy) : undefined;
  const status = st === 'saving' ? t('Speichert …') : st === 'dirty' ? t('Nicht gespeichert') : !body.trim() ? t('Noch leer')
    : `${p.updatedBy === 'human' ? t('Von dir geändert') : p.updatedBy ? t('Von {name} ergänzt', { name: p.updatedBy }) : t('Geändert')}, ${ago(p.updatedAt)}`;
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
        <span className="kb-sug-pop" role="group" aria-label={t('Vorschlag von {name}', { name: n.by })}>
          <small>{n.replaces ? t('{name} korrigiert', { name: n.by }) : t('{name} ergänzt', { name: n.by })}{n.section ? t(' unter „{section}“', { section: n.section }) : ''}</small>
          <button onClick={() => decide(n, 'accept')}><Icon n="check" size={14} />{t('Stimmt')}</button>
          <button onClick={() => decide(n, 'discard')}><Icon n="x" size={14} />{t('Stimmt nicht')}</button>
          <button onClick={() => decide(n, 'edit')}><Icon n="edit" size={14} />{t('Ändern')}</button>
        </span>
      </span>
    );
  };
  return (
    <article className="wk-doc">
      <nav className="wk-crumb">
        <button className="wk-back" onClick={() => go('arbeit/wissen')}><Icon n="chev" size={14} />{t('Wissen')}</button>
        <span className="grow" />
        {!edit && words >= 30 && <button className="wk-back wk-tidy" onClick={tidy} disabled={tidying} title={t('Macht aus dem Text Überschriften und Stichpunkte. Der Inhalt bleibt gleich, rückgängig jederzeit.')}><Icon n={tidying ? 'hourglass' : 'menu'} size={14} />{tidying ? t('Gliedert …') : t('Gliedern')}</button>}
        {canDelete && <button className="g2-ib wk-del" title={t('Seite löschen')} aria-label={t('Seite „{title}“ löschen', { title: p.title })} onClick={onDelete}><Icon n="trash" size={16} /></button>}
      </nav>
      <input className="wk-title" defaultValue={p.title} aria-label={t('Titel')} spellCheck={false}
        onFocus={(e) => { if (p.title === t('Neue Seite') || p.title === 'Neue Seite') e.target.select(); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); openEdit(); } }}
        onBlur={(e) => { const v = e.target.value.trim(); if (!v) e.target.value = p.title; else if (v !== p.title) act(call('PATCH', `/pages/${p.id}`, { title: v })); }} />
      <p className="wk-brief">
        <span className={'kb-dot ' + (st === 'saved' && !body.trim() ? 'is-empty' : st)} />
        {byAgent && st === 'saved' && <Bot color={byAgent.color} seed={byAgent.id} size={16} />}
        <span>{status}</span>
        {words > 0 && <><span className="sep">·</span><span className="num">{tn(words, '{n} Wort', '{n} Wörter')}</span></>}
        {agents.length > 0 && <><span className="sep">·</span><span className="wk-readers" title={t('Liest jeder Agent: {names}', { names: agents.map((a) => a.name).join(', ') })}>{t('liest {who}', { who: agents.length === 1 ? agents[0].name : t('das ganze Team') })}<span className="kb-stack">{agents.slice(0, 5).map((a) => <Bot key={a.id} color={a.color} seed={a.id} size={16} />)}</span></span></>}
        {p.notes.length > 0 && <><span className="sep">·</span><span className="wk-open">{tn(p.notes.length, '{n} Vorschlag im Text', '{n} Vorschläge im Text')}</span></>}
      </p>
      {!body.trim() && k.hint && (
        <div className="kb-empty">
          <p className="kb-q">{k.hint}</p>
          {k.starts && <div className="kb-starts"><span>{t('Gerüst einfügen:')}</span>{k.starts.map((x) => <button key={x} className="kb-chip" onClick={() => { const v = k.starts!.map((y) => `${y}: `).join('\n'); setBody(v); setSt('dirty'); setEdit(true); requestAnimationFrame(() => { const el = ta.current; if (!el) return; el.focus(); const at = v.indexOf(`${x}: `) + x.length + 2; el.setSelectionRange(at, at); }); }}>{x}</button>)}</div>}
        </div>
      )}
      {!edit && body.trim() ? (
        <div className="kb-read" tabIndex={0} aria-label={t('Inhalt, zum Bearbeiten klicken')}
          onClick={(e) => { if (!(e.target as HTMLElement).closest('a') && !window.getSelection()?.toString()) openEdit(); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); openEdit(); } }}>
          <Md text={shown} marks={Object.fromEntries(placed.map((n) => [n.id, sug(n)]))} />
          {extra.length > 0 && <div className="kb-adds">{extra.map((n) => <p key={n.id}>{sug(n)}</p>)}</div>}
        </div>
      ) : (
        <textarea ref={ta} className="kb-body" value={body} aria-label={t('Inhalt')} rows={8}
          placeholder={k.hint ? t('Oder einfach losschreiben. # für Überschriften, - für Listen.') : t('Schreib auf, was jeder Agent wissen muss. # für Überschriften, - für Listen.')}
          onChange={(e) => { setBody(e.target.value); setSt('dirty'); window.clearTimeout(timer.current); timer.current = window.setTimeout(save, 1200); }}
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } if (e.key === 'Escape') ta.current?.blur(); }}
          onBlur={() => { save(); setEdit(false); }} />
      )}
      {edit && p.notes.length > 0 && <p className="kb-hint">{tn(p.notes.length, 'Ein Vorschlag wartet, du siehst sie wieder, wenn du fertig bist.', '{n} Vorschläge warten, du siehst sie wieder, wenn du fertig bist.')}</p>}
      {!edit && !body.trim() && extra.length > 0 && <div className="kb-adds">{extra.map((n) => <p key={n.id}>{sug(n)}</p>)}</div>}
    </article>
  );
}

/* ---------------- runs ---------------- */
const TRIGGER = { chat: 'Chat', routine: t('Automation'), webhook: 'Webhook', handoff: t('Übergabe'), group: t('Gruppenchat') };
const RUNST = { running: t('läuft'), waiting: t('wartet auf dich'), done: t('fertig'), error: t('Fehler'), stopped: t('angehalten') };
const runPill = (st: string) => 'pill ' + (st === 'done' ? 'ok' : st === 'error' ? 'bad' : st === 'waiting' ? 'waiting' : st === 'running' ? 'running' : '');
const money = (c?: number) => (c == null ? '–' : lang === 'en' ? `$${c < 0.1 ? c.toFixed(3) : c.toFixed(2)}` : `${c < 0.1 ? c.toFixed(3) : c.toFixed(2)} $`.replace('.', ','));
const compact = (n?: number) => (n == null ? '–' : n.toLocaleString(locale, { notation: 'compact', maximumFractionDigits: 1 }));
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
    if (m.from === 'user') ev.push({ ts: m.ts, kind: 'in', node: <><b>{t('Auftrag von dir')}</b><p>{m.text}</p></> });
    else if (m.from === 'handoff') ev.push({ ts: m.ts, kind: 'in', node: <><b>{m.by?.startsWith('Übergabe') || m.by?.startsWith(t('Übergabe')) ? m.by : t('Ausgelöst von {by}', { by: m.by ?? t('Automation') })}</b><p>{m.text}</p></> });
    else if (m.from === 'system') ev.push({ ts: m.ts, kind: m.error ? 'err' : 'sys', node: <p>{m.text}</p> });
    else if (m.text) ev.push({ ts: m.ts, kind: 'out', node: <><b>{t('Ergebnis')}</b><div className="bub"><Md text={m.text} /></div></> });
  }
  for (const st of r.steps) ev.push({ ts: st.ts, kind: 'step', node: <span className="mono">{st.label}</span> });
  for (const ap of s.approvals.filter((x) => x.runId === r.id)) ev.push({ ts: ap.ts, kind: 'ap', node: <><b>{ap.kind === 'question' ? t('Frage') : t('Freigabe')}: {ap.title}</b><p>{ap.status === 'open' ? <a href="#/inbox">{t('wartet auf dich')}</a> : `${{ approved: t('Freigegeben'), denied: ap.kind === 'question' ? t('Übersprungen') : t('Abgelehnt'), answered: t('Beantwortet'), expired: t('Verfallen') }[ap.status]}${ap.decidedBy ? ` · ${ap.decidedBy === 'Autopilot' ? t('Prüfer') : ap.decidedBy}` : ''}${ap.answer ? ` · ${ap.answer}` : ''}`}</p></> });
  if (r.error) ev.push({ ts: end, kind: 'err', node: <p>{r.error}</p> });
  ev.sort((x, y) => x.ts - y.ts);
  return (
    <div className="page narrow">
      <a className="back" href="#/runs"><Icon n="chev" size={14} />{t('Aktivität')}</a>
      <header className="run-head">
        {a && <Bot color={a.color} seed={a.id} size={38} status={r.status === 'running' ? 'running' : r.status === 'waiting' ? 'waiting' : 'idle'} />}
        <div className="grow"><h1>{r.title}</h1><p className="mut">{a ? <a href={'#/a/' + a.id}>{a.name}</a> : t('Agent entfernt')} · {TRIGGER[r.trigger]} · {new Date(r.startedAt).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p></div>
        <span className={runPill(r.status)}>{RUNST[r.status]}</span>
        <button className="btn ghost small" onClick={() => setSharing(true)} aria-haspopup="dialog" title={t('Auftrag, Schritte und Ergebnis als Kontext an einen Agenten geben')}><Icon n="send" size={13} />{t('An Agent geben')}</button>
      </header>
      {sharing && <ShareRun s={s} r={r} close={() => setSharing(false)} />}
      <div className="stats facts">
        <div className="stat"><b>{dur(end - r.startedAt)}</b><span>{r.endedAt ? t('Dauer') : t('Dauer bisher')}</span></div>
        <div className="stat"><b>{r.steps.length}</b><span>{t('Schritte')}</span></div>
        <div className="stat"><b>{compact(r.tokens)}</b><span>Tokens</span></div>
        <div className="stat" title={sub ? t('Was der Lauf über die API gekostet hätte. Mit Abo zahlst du nichts extra.') : t('Abgerechnet über deinen API-Key.')}><b>{money(r.costUsd)}</b><span>{sub ? t('API-Wert, im Abo enthalten') : t('Kosten')}</span></div>
      </div>
      <ol className="trace">
        {ev.map((e, i) => <li key={i} className={'ev-' + e.kind}><time>{plus(e.ts - r.startedAt)}</time><div className="ev">{e.node}</div></li>)}
        {(r.status === 'running' || r.status === 'waiting') && <li className="ev-live"><time>{plus(Date.now() - r.startedAt)}</time><div className="ev"><span className="by live"><i className="spin" />{r.status === 'waiting' ? t('wartet auf dich') : t('arbeitet …')}</span></div></li>}
      </ol>
      {a && <div className="actions"><button className="btn ghost" onClick={() => go('a/' + a.id)}>{t('Zum Gespräch mit {name}', { name: a.name })}</button></div>}
    </div>
  );
}

/* ---------------- provider ---------------- */
/** Weitere Anbieter: verbundene Liste mit Prüfen/Bearbeiten/Entfernen, darunter der Katalog zum Hinzufügen. */
function EndpointForm({ s, preset, ep, onDone, onCancel }: { s: State; preset: Preset; ep?: EndpointT; onDone: (e: EndpointT) => void; onCancel: () => void }) {
  const api = ep?.api ?? preset.api ?? 'anthropic';
  const [name, setName] = useState(ep?.name ?? (ownName(preset) ? '' : preset.name));
  const [url, setUrl] = useState(ep?.baseUrl ?? preset.baseUrl);
  const [models, setModels] = useState((ep?.models ?? preset.models).join(', '));
  const [auth, setAuth] = useState<string>(ep?.auth ?? preset.auth);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  /* Modelle des Anbieters zum Anklicken (OpenCode-Liste oder GET /models). */
  const [avail, setAvail] = useState<{ id: string; name?: string; free?: boolean }[] | 'run' | null>(null);
  const [filter, setFilter] = useState('');
  const tail = ep ? s.settings.endpointKeys?.[ep.id] : '';
  const picked = models.split(/[\s,]+/).filter(Boolean);
  const toggle = (id: string) => setModels((picked.includes(id) ? picked.filter((m) => m !== id) : [...picked, id]).join(', '));
  const load = () => {
    if (api === 'openai' && !url.trim()) return toast(t('Trag die Adresse des Anbieters ein.'));
    setAvail('run');
    call<{ models: { id: string; name?: string; free?: boolean }[] }>('POST', '/provider/models', { api, baseUrl: url, key, id: ep?.id })
      .then((r) => setAvail(r.models), (er) => { setAvail(null); toast(er.message); });
  };
  useEffect(() => { if (api === 'opencode') load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return toast(t('Trag die Adresse des Anbieters ein.'));
    setBusy(true);
    const body = { name, baseUrl: url, models, auth: api === 'anthropic' ? auth : 'bearer', api, ...(key.trim() ? { key } : !ep && preset.noKey ? { key: 'ollama' } : {}), ...(ep ? {} : { preset: preset.id }) };
    call<EndpointT>(ep ? 'PATCH' : 'POST', ep ? `/provider/endpoints/${ep.id}` : '/provider/endpoints', body)
      .then((r) => { setKey(''); onDone(r); }, (er) => toast(er.message))
      .finally(() => setBusy(false));
  };
  const shownList = avail && avail !== 'run' ? avail.filter((m) => !filter || m.id.toLowerCase().includes(filter.toLowerCase()) || m.name?.toLowerCase().includes(filter.toLowerCase())) : [];
  return (
    <form className="form pv-custom pv-epform" onSubmit={save}>
      {preset.note && <p className="wide mut small">{t(preset.note)}</p>}
      <label>{t('Name')}<input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('z. B. LiteLLM im Büro')} autoComplete="off" /></label>
      <label>{t('Schlüssel')}{preset.keyUrl && !ep && <a className="pv-keylink" href={preset.keyUrl} target="_blank" rel="noreferrer">{t('Schlüssel holen')} ↗</a>}
        <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} autoFocus={!!preset.baseUrl && !preset.noKey}
          placeholder={tail ? t('Gespeichert {tail} · neu einfügen', { tail }) : preset.noKey ? t('nicht nötig') : t('Schlüssel einfügen')} /></label>
      {api !== 'opencode' && <label className="wide">{t('Adresse')}<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={api === 'openai' ? 'https://api.example.com/v1' : 'https://llm.example.com'} inputMode="url" autoComplete="off" spellCheck={false} autoFocus={!preset.baseUrl} /></label>}
      <label className="wide">{t('Modelle')}
        <span className="pv-models-row">
          <input value={models} onChange={(e) => setModels(e.target.value)} placeholder={t('z. B. deepseek-chat, glm-4.6')} autoComplete="off" spellCheck={false} />
          {api !== 'anthropic' && <button type="button" className="btn ghost small" disabled={avail === 'run'} onClick={load}>{avail === 'run' ? <i className="spin" /> : null}{t('Modelle laden')}</button>}
        </span>
      </label>
      {avail && avail !== 'run' && (
        <div className="wide pv-avail">
          {avail.length > 12 && <input className="pv-avail-q" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('Modelle durchsuchen')} aria-label={t('Modelle durchsuchen')} />}
          <div className="pv-chips">
            {shownList.slice(0, 80).map((m) => (
              <button type="button" key={m.id} className={'pv-chip' + (picked.includes(m.id) ? ' on' : '')} aria-pressed={picked.includes(m.id)} title={m.name ?? m.id} onClick={() => toggle(m.id)}>
                {picked.includes(m.id) && <Icon n="check" size={12} />}<span className="mono">{m.id}</span>{m.free && <em>{t('kostenlos')}</em>}
              </button>
            ))}
            {!shownList.length && <span className="mut small">{t('Keine Modelle gefunden.')}</span>}
          </div>
        </div>
      )}
      {api === 'anthropic' && <div className="field"><span>{t('Senden als')}</span><Select label={t('Senden als')} value={auth} options={[{ value: 'x-api-key', label: 'x-api-key' }, { value: 'bearer', label: t('Bearer-Token') }]} onChange={setAuth} /></div>}
      <p className="wide mut small">{api === 'anthropic'
        ? t('Modell-IDs mit Komma trennen. Bei jedem Agenten wählst du, welches Modell er nutzt. Alles, was ein Agent liest, geht an diesen Anbieter: Prüf vorher, wie er mit Daten umgeht.')
        : t('Plush übersetzt zwischen Claude Code und diesem Anbieter, deine Agenten behalten ihre Werkzeuge. Wie gut ein Modell mit Werkzeugen umgeht, ist sehr unterschiedlich. Alles, was ein Agent liest, geht an diesen Anbieter.')}</p>
      <div className="wide row"><button className="btn small" disabled={busy || !url.trim() || !models.trim()}>{busy ? <i className="spin" /> : null}{ep ? t('Speichern') : t('Hinzufügen und prüfen')}</button><button type="button" className="btn ghost small" onClick={onCancel}>{t('Abbrechen')}</button></div>
    </form>
  );
}

/** Claude verbinden oder ändern: Abo dieses Rechners, Abo-Token oder API-Key. Weitere Teams nur API-Key. */
type ClaudeMode = 'subscription' | 'token' | 'apikey';
function ClaudeForm({ s, mode: start, onDone, onCancel }: { s: State; mode?: ClaudeMode; onDone: () => void; onCancel: () => void }) {
  const p = s.settings;
  const modes: { id: ClaudeMode; title: string; sub: string }[] = [
    ...(p.apiKeyOnly ? [] : [
      { id: 'subscription' as const, title: t('Claude-Abo auf diesem Rechner'), sub: t('Anmeldung von Claude Code (Pro oder Max). Nichts einzutragen.') },
      { id: 'token' as const, title: t('Abo-Token für einen Server'), sub: t('Token im Terminal mit „claude setup-token“ erzeugen.') }]),
    { id: 'apikey', title: t('Anthropic API-Key'), sub: t('Abrechnung pro Token über die Anthropic Console.') },
  ];
  const cur = p.provider === 'custom' ? undefined : p.provider as ClaudeMode;
  const [mode, setMode] = useState<ClaudeMode>(start ?? cur ?? (p.apiKeyOnly ? 'apikey' : 'subscription'));
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const has = mode === 'token' ? p.hasToken : mode === 'apikey' ? p.hasApiKey : true;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!val.trim() && !has) return toast(mode === 'token' ? t('Füg zuerst deinen Abo-Token ein.') : t('Füg zuerst deinen API-Key ein.'));
    setBusy(true);
    const body = val.trim() ? (mode === 'token' ? { oauthToken: val } : { apiKey: val }) : { provider: mode };
    call('PATCH', '/settings', body).then(() => { setVal(''); onDone(); }, (er) => toast(er.message)).finally(() => setBusy(false));
  };
  return (
    <form className="pv-claudeform" onSubmit={save}>
      {p.apiKeyOnly && <p className="mut small">{t('Dein Team läuft mit deinem eigenen API-Key von Anthropic. Ein Claude-Abo geht auf diesem Server nicht. Den Key bekommst du unter console.anthropic.com → API Keys.')}</p>}
      <div className="pv-modes" role="radiogroup" aria-label={t('Art der Anmeldung')}>
        {modes.map((m) => (
          <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className={'pv-mode' + (mode === m.id ? ' on' : '')} onClick={() => { setMode(m.id); setVal(''); }}>
            <i className="radio" aria-hidden="true" /><span className="pv-t"><b>{m.title}</b><small>{m.sub}</small></span>
          </button>
        ))}
      </div>
      {mode !== 'subscription' && (
        <input type="password" autoComplete="off" autoFocus value={val} onChange={(e) => setVal(e.target.value)} aria-label={mode === 'token' ? t('Abo-Token') : t('API-Key')}
          placeholder={mode === 'token' ? (p.hasToken ? t('Gespeichert {tail} · neu einfügen', { tail: p.tokenTail }) : t('Token einfügen')) : (p.hasApiKey ? t('Gespeichert {tail} · neu einfügen', { tail: p.apiKeyTail }) : 'sk-ant-…')} />
      )}
      <div className="row"><button className="btn small" disabled={busy}>{busy ? <i className="spin" /> : null}{cur ? t('Speichern') : t('Hinzufügen und prüfen')}</button><button type="button" className="btn ghost small" onClick={onCancel}>{t('Abbrechen')}</button></div>
    </form>
  );
}

/** Alle Anbieter in einer Liste: Claude steht neben OpenRouter & Co., darunter der Katalog zum Hinzufügen. */
function Endpoints({ s }: { s: State }) {
  const p = s.settings;
  const list = p.endpoints ?? [];
  const claudeOn = p.provider !== 'custom';
  const [adding, setAdding] = useState<Preset | 'claude' | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const [claudeMode, setClaudeMode] = useState<ClaudeMode | undefined>();
  const [rm, setRm] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, ProviderStatusT | 'run'>>({});
  const test = (id: string) => {
    setTests((x) => ({ ...x, [id]: 'run' }));
    call<ProviderStatusT>('POST', id === 'claude' ? '/provider/claude/test' : `/provider/endpoints/${id}/test`)
      .then((r) => setTests((x) => ({ ...x, [id]: r })), (e) => setTests((x) => ({ ...x, [id]: { ok: false, source: '', model: '', error: e.message } })));
  };
  /* „Neu verbinden“ oben in der Statuskarte öffnet Claude hier zum Bearbeiten. */
  useEffect(() => {
    const on = (e: Event) => { const m = (e as CustomEvent<ClaudeMode | undefined>).detail; setClaudeMode(m); if (claudeOn) setEdit('claude'); else setAdding('claude');
      setTimeout(() => document.querySelector('.pv-claudeform')?.scrollIntoView({ block: 'center', behavior: calmNow() ? 'auto' : 'smooth' }), 80); };
    window.addEventListener('pv-claude', on);
    return () => window.removeEventListener('pv-claude', on);
  }, [claudeOn]);
  const removeEp = (e: EndpointT) => { setRm(null); void act(call('DELETE', `/provider/endpoints/${e.id}`)).then((r) => r && toast(t('{name} entfernt.', { name: e.name }))); };
  const removeClaude = () => { setRm(null); void act(call('PATCH', '/settings', { provider: 'custom', oauthToken: '', apiKey: '' })).then((r) => r && toast(t('{name} entfernt.', { name: 'Claude' }))); };
  const host = (u: string) => { try { return new URL(u).host; } catch { return u; } };
  const presets = PRESETS.filter((x) => !(x.local && p.apiKeyOnly));
  const claudeSub = p.provider === 'token' ? `${t('Abo-Token')}${p.tokenTail ? ' ' + p.tokenTail : ''}` : p.provider === 'apikey' ? `${t('API-Key')}${p.apiKeyTail ? ' ' + p.apiKeyTail : ''}` : t('Claude-Abo auf diesem Rechner');
  const row = (id: string, logo: string, name: string, sub: string, onEdit: () => void, onRemove: () => void, form: ReactNode) => {
    const r = tests[id], st = r === 'run' ? 'run' : r ? (r.ok ? 'ok' : 'bad') : 'idle';
    return (
      <div key={id} className={'pv-ep s-' + st}>
        <div className="pv-ep-row">
          <ProviderLogo id={logo} size={22} />
          <span className="grow pv-t"><b>{name}</b><small className="mono">{sub}</small></span>
          {st !== 'idle' && <span className="pv-light"><i />{st === 'run' ? t('prüft …') : st === 'ok' ? t('verbunden') : t('keine Verbindung')}</span>}
          {rm === id
            ? <><button className="btn danger small" onClick={onRemove}>{t('Entfernen')}</button><button className="btn ghost small" onClick={() => setRm(null)}>{t('Abbrechen')}</button></>
            : <>
              <button className="btn ghost small" disabled={st === 'run'} onClick={() => test(id)}>{t('Prüfen')}</button>
              <button className="mini" title={t('Bearbeiten')} aria-label={t('{name} bearbeiten', { name })} onClick={onEdit}><Icon n="edit" size={14} /></button>
              <button className="mini danger" title={t('Anbieter entfernen')} aria-label={t('{name} entfernen', { name })} onClick={() => setRm(id)}><Icon n="trash" size={14} /></button>
            </>}
        </div>
        {r && r !== 'run' && !r.ok && <p className="pv-result bad"><Icon n="x" size={14} />{r.error || t('Keine Antwort erhalten.')}</p>}
        {r && r !== 'run' && r.ok && <p className="pv-result ok"><Icon n="check" size={14} />{t('Antwortet')}{r.model ? ` · ${r.model}` : ''}</p>}
        {edit === id && form}
      </div>
    );
  };
  const any = claudeOn || list.length > 0;
  return (
    <section className="card">
      <h3>{t('Anbieter')}<small className="faint" title={t('Schlüssel und Token werden nie an die Oberfläche zurückgegeben.')}>{t('Mehrere gleichzeitig · Schlüssel bleiben auf dem Server')}</small></h3>
      {any && (
        <div className="pv-eps">
          {claudeOn && row('claude', 'claude', 'Claude', claudeSub, () => { setClaudeMode(undefined); setEdit(edit === 'claude' ? null : 'claude'); }, removeClaude,
            <ClaudeForm s={s} mode={claudeMode} onCancel={() => setEdit(null)} onDone={() => { setEdit(null); toast(t('Gespeichert.')); test('claude'); }} />)}
          {list.map((e) => row(e.id, e.preset, e.name, `${host(e.baseUrl)} · ${e.models.join(', ')}${p.endpointKeys?.[e.id] ? ` · ${t('Schlüssel')} ${p.endpointKeys[e.id]}` : ''}`,
            () => setEdit(edit === e.id ? null : e.id), () => removeEp(e),
            <EndpointForm s={s} preset={presetOf(e.preset)} ep={e} onCancel={() => setEdit(null)} onDone={() => { setEdit(null); toast(t('Gespeichert.')); test(e.id); }} />))}
        </div>
      )}
      {adding === 'claude'
        ? <div className="pv-adding"><b className="pv-adding-t"><ProviderLogo id="claude" size={20} />{t('{name} hinzufügen', { name: 'Claude' })}</b>
            <ClaudeForm s={s} mode={claudeMode} onCancel={() => setAdding(null)} onDone={() => { setAdding(null); toast(t('{name} ist verbunden. Wähle das Modell beim Agenten.', { name: 'Claude' })); test('claude'); }} /></div>
        : adding
        ? <div className="pv-adding"><b className="pv-adding-t"><ProviderLogo id={adding.id} size={20} />{t('{name} hinzufügen', { name: ownName(adding) ? t(adding.name) : adding.name })}</b>
            <EndpointForm s={s} preset={adding} onCancel={() => setAdding(null)} onDone={(e) => { setAdding(null); toast(t('{name} ist verbunden. Wähle das Modell beim Agenten.', { name: e.name })); test(e.id); }} /></div>
        : <>
          {!any && <p className="mut small pv-eps-empty">{t('Claude, GPT, Gemini, DeepSeek, GLM, Kimi, lokale Modelle über Ollama und alles mit einer Claude-kompatiblen Schnittstelle. Deine Agenten behalten ihre Werkzeuge.')}</p>}
          <div className="pv-cat">
            {!claudeOn && (
              <button className="pv-cat-i" onClick={() => { setClaudeMode(undefined); setAdding('claude'); }}>
                <ProviderLogo id="claude" size={22} />
                <span className="pv-cat-t"><b>Claude</b><small>{p.apiKeyOnly ? t('API-Key') : t('Abo oder API-Key')}</small></span>
              </button>
            )}
            {presets.map((x) => (
              <button key={x.id} className="pv-cat-i" onClick={() => setAdding(x)}>
                <ProviderLogo id={x.id} size={22} />
                <span className="pv-cat-t"><b>{ownName(x) ? t(x.name) : x.name}</b><small>{t(x.tag)}</small></span>
              </button>
            ))}
          </div>
        </>}
    </section>
  );
}

type ProviderStatusT = { ok: boolean; source: string; model: string; error: string; auth?: boolean; at?: number };

function Provider({ s }: { s: State }) {
  const p = s.settings;
  const [test, setTest] = useState<ProviderStatusT | 'run' | null>('run');
  const set = (b: any) => act(call('PATCH', '/settings', b));
  const SRC: Record<string, string> = { none: t('Anmeldung von Claude Code (dein Abo)'), user: t('API-Key'), project: t('API-Key'), org: t('API-Key'), temporary: t('API-Key'), oauth: t('Abo-Token'),
    ANTHROPIC_API_KEY: t('deinen Schlüssel'), ANTHROPIC_AUTH_TOKEN: t('Bearer-Token'), CLAUDE_CODE_OAUTH_TOKEN: t('Abo-Token') };
  const shown = modelShown(s);
  const model = modelsOf(s).find((m) => m.id === shown)?.label ?? shown;
  /* Oben steht der Anbieter des Standard-Modells: Claude oder einer der weiteren. */
  const epOf = shown.startsWith('@') ? (p.endpoints ?? []).find((e) => shown.startsWith(`@${e.id}:`)) : undefined;
  const providerName = epOf ? epOf.name : 'Claude';
  const openClaude = (mode?: ClaudeMode) => window.dispatchEvent(new CustomEvent('pv-claude', { detail: mode }));
  /* Echter Stand statt „bereit“: beim Öffnen und nach jeder Änderung am Anbieter. Der Server merkt sich das Ergebnis
     (auch aus echten Läufen), deshalb kostet nicht jedes Öffnen einen Modell-Aufruf. fresh erzwingt einen neuen Test. */
  const seq = useRef(0);
  const check = (fresh = false) => {
    const n = ++seq.current;
    setTest('run');
    call<ProviderStatusT>('GET', '/provider/status' + (fresh ? '?fresh=1' : ''))
      .then((r) => { if (n === seq.current) setTest(r); }, (e) => { if (n === seq.current) setTest({ ok: false, source: '', model: '', error: e.message }); });
  };
  const fp = [p.provider, p.hasToken, p.tokenTail, p.hasApiKey, p.apiKeyTail, JSON.stringify(p.endpoints ?? null), JSON.stringify(p.endpointKeys ?? null), shown].join('|');
  useEffect(() => { check(); }, [fp]); // eslint-disable-line react-hooks/exhaustive-deps
  const runTest = () => check(true);
  const state = test === 'run' ? 'run' : test ? (test.ok ? 'ok' : 'bad') : 'idle';
  const bad = test && test !== 'run' && !test.ok ? test : null;
  /* Was bei einem Fehler hilft, je nach Anbieter. null: kein Anmeldeproblem (z. B. Limit erreicht), dann nur die Meldung. */
  const help: { title: string; text: string; steps?: ReactNode[]; act: string; run: () => void } | null = !bad ? null
    : modelShown(s).startsWith('@') ? { title: bad.auth ? t('Der Anbieter nimmt die Anmeldung nicht an.') : t('Der Anbieter antwortet nicht wie erwartet.'),
        text: bad.auth ? t('Prüf den Schlüssel und ob er als x-api-key oder Bearer-Token gehen muss.') : t('Prüf die Adresse (ohne /v1/messages), ob der Dienst läuft und ob es die Modell-ID dort gibt.'),
        act: t('Anbieter bearbeiten'), run: () => document.querySelector('.pv-eps')?.scrollIntoView({ block: 'center', behavior: calmNow() ? 'auto' : 'smooth' }) }
    : !bad.auth ? null
    : p.provider === 'subscription' ? { title: t('Claude Code ist auf diesem Rechner nicht angemeldet.'),
        text: t('„Dieser Rechner“ ist der, auf dem Plush läuft. Auf einem Server ist dafür das Abo-Token da: Es nutzt dein Abo, ohne dass Claude Code dort angemeldet sein muss.'),
        steps: [<>{t('Auf deinem Mac im Terminal ausführen:')} <code>claude setup-token</code></>, <>{t('Bei Claude „Abo-Token für einen Server“ wählen und den Token einfügen.')}</>],
        act: t('Zum Abo-Token wechseln'), run: () => openClaude('token') }
    : p.provider === 'token' ? { title: p.hasToken ? t('Der Abo-Token wird nicht angenommen.') : t('Es ist noch kein Abo-Token gespeichert.'),
        text: p.hasToken ? t('Wahrscheinlich ist er abgelaufen oder wurde widerrufen. Ein neuer Token gilt wieder rund ein Jahr.') : t('Ohne Token versucht Plush die Anmeldung des Rechners, und die fehlt hier.'),
        steps: [<>{t('Auf deinem Mac im Terminal ausführen:')} <code>claude setup-token</code></>, <>{t('Den neuen Token unten einfügen und speichern.')}</>],
        act: t('Neuen Token eintragen'), run: () => openClaude('token') }
    : { title: p.hasApiKey ? t('Der API-Key wird nicht angenommen.') : t('Es ist noch kein API-Key gespeichert.'),
        text: p.hasApiKey ? t('Prüf in der Anthropic Console, ob der Key noch gilt und Guthaben da ist.') : t('Einen Key legst du in der Anthropic Console an.'),
        act: t('Neuen Key eintragen'), run: () => openClaude('apikey') };
  return (
    <div className="pv-embed">
      <section className={'card pv-now s-' + state}>
        <div className="pv-now-row">
          <span className="grow pv-now-t">
            <small>{t('Deine Agenten laufen über')}</small>
            <b><ProviderLogo id={epOf ? epOf.preset : 'claude'} size={16} />{providerName}<span className="pv-sep">·</span><span className="pv-model">{model}</span></b>
          </span>
          <span className="pv-light"><i />{state === 'run' ? t('prüft …') : state === 'ok' ? t('verbunden') : state === 'bad' ? t('keine Verbindung') : t('nicht geprüft')}</span>
          {help
            ? <button className="btn small" onClick={help.run}>{t('Neu verbinden')}</button>
            : <button className="btn ghost small" disabled={test === 'run'} onClick={runTest}>{test === 'run' ? <i className="spin" /> : null}{test === 'run' ? t('Prüft …') : bad ? t('Erneut prüfen') : t('Verbindung testen')}</button>}
        </div>
        {test && test !== 'run' && (test.ok
          ? <p className="pv-result ok"><Icon n="check" size={14} />{test.source ? t('Verbunden über {src}', { src: SRC[test.source] ?? test.source }) : t('Verbunden')}{test.model ? ` · ${test.model}` : ''}{test.at && Date.now() - test.at > 60_000 ? <span className="faint"> · {t('geprüft {ago}', { ago: ago(test.at) })}</span> : null}</p>
          : <p className="pv-result bad"><Icon n="x" size={14} />{test.error || t('Keine Antwort erhalten.')}</p>)}
        {help && (
          <div className="pv-help" role="status">
            <b>{help.title}</b>
            <p>{help.text}</p>
            {help.steps && <ol>{help.steps.map((x, i) => <li key={i}>{x}</li>)}</ol>}
            <div className="row"><button className="btn small" onClick={help.run}>{help.act}</button><button className="btn ghost small" onClick={runTest}>{t('Erneut prüfen')}</button></div>
          </div>
        )}
      </section>
      <Endpoints s={s} />
      <section className="card">
        <h3>{t('Standard-Modell')}</h3>
        <div className="prow"><div className="prow-main static pv-default">
          <span className="grow"><b>{t('Modell')}</b><small>{t('Gilt für neue Agenten, Entwürfe und den Prüfer. Pro Agent änderbar.')}</small></span>
          <Select label={t('Standard-Modell')} value={shown} options={modelOpts(s, true)} onChange={(v) => set({ defaultModel: v })} />
        </div></div>
      </section>
    </div>
  );
}


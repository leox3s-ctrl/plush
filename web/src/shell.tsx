import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { call, clock, statusOf, currentStep, openAsks, threadsOf, type State, type AgentT, type RunT } from './api';
import { Bot, Icon } from './ui';
import { go, act, modelShown, modelsOf, unreadOf, useSeen } from './bus';
import { getPrefs, setPrefs, usePrefs } from './prefs';
import { openTask } from './task';
import { ThreadTree } from './threads';
import { Face, useMe } from './members';
import { modeLabel } from './freiraum';

/* Aurora-Hülle: Kopfzeile, Navigation links, Tabs über dem Inhalt, Agenten-Panel rechts, Statusleiste unten.
   Die Seiten selbst (Start, Agenten, Aufgaben, Aktivität) liegen in dash.tsx. */

/* ---------------- Zustand eines Agenten, wie ihn die Hülle zeigt ---------------- */
export type Look = 'running' | 'waiting' | 'idle' | 'error' | 'done';
export const LOOK: Record<Look, string> = { running: 'Arbeitet', waiting: 'Braucht dich', idle: 'Bereit', error: 'Blockiert', done: 'Fertig' };
const lastRun = (s: State, id: string) => { for (let i = s.runs.length - 1; i >= 0; i--) if (s.runs[i].agentId === id) return s.runs[i]; return undefined; };
export function lookOf(s: State, a: AgentT): Look {
  const st = statusOf(s, a.id);
  if (st !== 'idle') return st;
  const r = lastRun(s, a.id);
  if (r?.status === 'error' && Date.now() - (r.endedAt ?? r.startedAt) < 6 * 36e5) return 'error';
  if (r?.status === 'done' && Date.now() - (r.endedAt ?? 0) < 3 * 6e4) return 'done';
  return 'idle';
}
/** Was der Agent gerade tut, in einer Zeile. */
export function nowOf(s: State, a: AgentT, look = lookOf(s, a)) {
  if (look === 'running') return currentStep(s, a.id) ?? (a.isChief ? 'Koordiniert das Team' : 'Arbeitet …');
  if (look === 'waiting') { const ap = s.approvals.find((x) => x.agentId === a.id && x.status === 'open'); return ap ? `Wartet auf dich · ${ap.title}` : 'Wartet auf dich'; }
  if (look === 'error') return 'Blockiert · ' + (lastRun(s, a.id)?.error ?? 'Lauf mit Fehler beendet').replace(/\s+/g, ' ').slice(0, 90);
  if (look === 'done') return 'Fertig · ' + (lastRun(s, a.id)?.title ?? '');
  return a.isChief ? 'Bereit, Aufträge zu verteilen' : shortRole(a);
}
export const shortRole = (a: AgentT) => a.role.split(/[.,:;]| und /)[0].trim();
export function StateTag({ look, short }: { look: Look; short?: boolean }) {
  return (
    <span className={'au-state l-' + look}>
      {look === 'error' ? <Icon n="alert" size={13} /> : look === 'done' ? <Icon n="check" size={13} /> : look === 'running' ? <i className="au-dot" /> : <i className="au-dot" />}
      {!short && LOOK[look]}
    </span>
  );
}
/** Lesbarer Modellname („Opus 5.5“) statt der ID. */
export const modelName = (s: State, id?: string) => { const m = modelShown(s, id); return modelsOf(s).find((x) => x.id === m)?.label ?? m; };
/** Laufnummer wie „#218“: Position im Verlauf, stabil solange nichts gelöscht wird. */
export const runNo = (s: State, r: RunT) => s.runs.indexOf(r) + 1;
export const compactN = (n: number) => n >= 1000 ? (n / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + 'k' : String(n);
export const clockS = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), p2 = (n: number) => String(n).padStart(2, '0'); return h ? `${h}:${p2(m)}:${p2(t % 60)}` : `${m}:${p2(t % 60)}`; };
export const TOOL_NAMES: Record<string, string> = { web: 'Web', files: 'Dateien', computer: 'Rechner', code: 'Code', mail: 'Mail', memory: 'Wissen', terminal: 'Terminal' };
export const toolsOf = (s: State, a: AgentT) => [...a.tools.map((t) => TOOL_NAMES[t] ?? t), ...a.connectors.map((c) => s.connectors.find((x) => x.id === c)?.name ?? c)];

/* ---------------- Tabs: zuletzt geöffnete Seiten wie im Browser ---------------- */
const TKEY = 'tw-tabs';
let tabs: string[] = (() => { try { const v = JSON.parse(localStorage.getItem(TKEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } })();
if (!tabs.length) tabs = ['home'];
const tabSubs = new Set<() => void>();
const saveTabs = (t: string[]) => { tabs = t; try { localStorage.setItem(TKEY, JSON.stringify(t)); } catch {} tabSubs.forEach((f) => f()); };
const useTabs = () => useSyncExternalStore((f) => { tabSubs.add(f); return () => tabSubs.delete(f); }, () => tabs);
/** Letzter vollständiger Pfad je Tab, damit ein Klick ins richtige Gespräch zurückführt. */
const lastPath: Record<string, string> = {};
/** Ein Tab je Agent, Lauf, Gruppe oder Seite. Einstellungen bleiben ein Tab, egal welcher Abschnitt. */
export const tabKey = (route: string, arg?: string) => (['a', 'g'].includes(route) && arg ? `${route}/${arg}` : route === 'runs' && arg && arg !== 'statistik' ? `runs/${arg}` : route === 'settings' || route === 'provider' || route === 'freiraum' ? 'settings' : route || 'home');
export function useOpenTab(key: string, path: string) {
  useEffect(() => {
    lastPath[key] = path;
    if (!tabs.includes(key)) saveTabs([...tabs, key].slice(-9));
  }, [key, path]);
}
type TabInfo = { label: string; icon?: string; agent?: AgentT; dot?: boolean };
function tabInfo(s: State, key: string, seen: Record<string, number>): TabInfo | null {
  const [r, id] = key.split('/');
  if (r === 'a') { const a = s.agents.find((x) => x.id === id); return a ? { label: a.name, agent: a, dot: unreadOf(s, seen, a.id) > 0 || statusOf(s, a.id) === 'waiting' } : null; }
  if (r === 'g') { const g = s.groups?.find((x) => x.id === id); return g ? { label: g.title, icon: 'chat' } : null; }
  if (r === 'runs' && id) { const run = s.runs.find((x) => x.id === id); return run ? { label: run.title || 'Lauf', icon: 'play' } : null; }
  const PAGES: Record<string, [string, string]> = {
    home: ['Start', 'home'], agents: ['Agenten', 'smile'], tasks: ['Aufgaben', 'task'], routines: ['Automationen', 'flow'], groups: ['Gruppenchats', 'folder'],
    brain: ['Wissen', 'doc'], connections: ['Verbindungen', 'plug'], runs: ['Läufe', 'play'], activity: ['Aktivität', 'pulse'], settings: ['Einstellungen', 'gear'],
    inbox: ['Freigaben', 'inbox'], vault: ['Tresor', 'lock'], mitglieder: ['Mitglieder', 'user'],
  };
  const p = PAGES[r];
  return p ? { label: p[0], icon: p[1] } : null;
}
export function TabStrip({ s, current }: { s: State; current: string }) {
  const list = useTabs();
  const seen = useSeen();
  const on = useRef<HTMLButtonElement>(null);
  useEffect(() => { on.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }, [current]);
  const shown = list.map((k) => [k, tabInfo(s, k, seen)] as const).filter((x): x is readonly [string, TabInfo] => !!x[1]);
  const close = (k: string) => {
    const rest = tabs.filter((x) => x !== k);
    saveTabs(rest.length ? rest : ['home']);
    if (k === current) { const i = list.indexOf(k); const next = rest[Math.min(i, rest.length - 1)] ?? 'home'; go(lastPath[next] ?? next); }
  };
  return (
    <div className="au-tabs" role="tablist" aria-label="Offene Seiten">
      {shown.map(([k, t]) => (
        <div key={k} className={'au-tab' + (k === current ? ' on' : '')}>
          <button ref={k === current ? on : undefined} role="tab" aria-selected={k === current} onClick={() => go(lastPath[k] ?? k)} onAuxClick={(e) => { if (e.button === 1) close(k); }}>
            {t.agent ? <Bot color={t.agent.color} seed={t.agent.id} size={15} /> : <Icon n={t.icon!} size={14} />}
            <span>{t.label}</span>
            {t.dot && k !== current && <i className="au-tab-dot" aria-label="neu" />}
          </button>
          <button className="au-tab-x" aria-label={`${t.label} schließen`} onClick={() => close(k)}><Icon n="x" size={12} /></button>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Kopf des Inhaltsbereichs ---------------- */
export function MainHead({ s, crumbs, onMenu, menu, side, setSide, panel, setPanel }: { s: State; crumbs: string[]; onMenu: () => void; menu: boolean; side: boolean; setSide: (v: boolean) => void; panel: boolean; setPanel: (v: boolean) => void }) {
  const me = useMe(s);
  return (
    <header className="au-mhead">
      {!side && <button className="au-ib" onClick={() => setSide(true)} aria-label="Seitenleiste einblenden" title="Seitenleiste"><Icon n="panel" size={16} /></button>}
      <nav className="au-crumbs" aria-label="Pfad">
        {crumbs.map((c, i) => <span key={i} className={i === crumbs.length - 1 ? 'here' : ''}>{i > 0 && <em>/</em>}{c}</span>)}
      </nav>
      <span className="grow" />
      <button className="au-model" onClick={() => go('settings/modelle')} title="Standardmodell"><Icon n="spark" size={14} />{modelName(s, s.settings.defaultModel)}<Icon n="chev" size={12} /></button>
      <button className={'au-ib' + (panel ? '' : ' off')} onClick={() => setPanel(!panel)} aria-label={panel ? 'Agenten-Panel ausblenden' : 'Agenten-Panel einblenden'} title="Agenten-Panel"><Icon n="panelr" size={16} /></button>
      <button className={'au-me' + (menu ? ' on' : '')} onClick={onMenu} aria-haspopup="menu" aria-expanded={menu} title="Profil und Teamwerk"><Face m={me} size={26} /></button>
    </header>
  );
}

/* ---------------- Seitenleiste: Suche, drei Zeilen, Kacheln, dann Agenten und Gruppenchats ---------------- */
const SHORT: Partial<Record<Look, string>> = { running: 'arbeitet', waiting: 'braucht dich', error: 'blockiert', done: 'fertig' };
export function NavSide({ s, route, arg, onSearch, onHide, onMenu }: { s: State; route: string; arg?: string; onSearch: () => void; onHide: () => void; onMenu: () => void }) {
  const asks = s.approvals.filter((a) => a.status === 'open').length;
  const live = s.runs.filter((r) => r.status === 'running').length;
  const today0 = new Date().setHours(0, 0, 0, 0);
  const todayRuns = s.runs.filter((r) => r.startedAt >= today0).length;
  const connWarn = s.connectors.some((c) => (c.status ?? 'ready') !== 'ready');
  const connOk = s.connectors.some((c) => (c.status ?? 'ready') === 'ready');
  const autos = s.routines.filter((r) => r.enabled).length;
  const chief = s.agents.find((a) => a.isChief);
  const agents = [...(chief ? [chief] : []), ...s.agents.filter((a) => !a.isChief && a.pinned), ...s.agents.filter((a) => !a.isChief && !a.pinned)];
  const busy = s.agents.filter((a) => statusOf(s, a.id) === 'running').length;
  const groups = [...(s.groups ?? [])].sort((x, y) => y.updatedAt - x.updatedAt).slice(0, 6);
  const row = (to: string, icon: string, label: string, right: ReactNode, on = route === to) => (
    <button className={'au-row' + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} onClick={() => go(to)}><Icon n={icon} size={16} /><span>{label}</span>{right}</button>
  );
  const tile = (to: string, icon: string, label: string, dot: '' | 'ok' | 'warn') => (
    <button className={'au-tile' + (route === to ? ' on' : '')} onClick={() => go(to)} title={label} aria-label={label} aria-current={route === to ? 'page' : undefined}>
      <Icon n={icon} size={17} />{dot && <i className={'au-tile-dot ' + dot} />}
    </button>
  );
  return (
    <aside className="au-side">
      <div className="au-side-top">
        <button className="au-ws" onClick={onMenu} title="Profil und Teamwerk"><span className="au-logo" aria-hidden="true"><i /></span><b>{s.settings.workspace}</b></button>
        <button className="au-ib" onClick={onHide} aria-label="Seitenleiste ausblenden" title="Seitenleiste ausblenden"><Icon n="panel" size={16} /></button>
      </div>
      <button className="au-find" onClick={onSearch}><Icon n="search" size={15} /><span>Suchen</span><kbd>⌘K</kbd></button>
      <div className="au-rows">
        {row('home', 'home', 'Start', busy ? <small>{busy} live</small> : null)}
        {row('tasks', 'task', 'Aufgaben', asks ? <small className="warn">{asks} {asks === 1 ? 'braucht' : 'brauchen'} dich</small> : live ? <small>{live} laufen</small> : null, route === 'tasks' || route === 'inbox')}
        {row('activity', 'pulse', 'Aktivität', todayRuns ? <small>{todayRuns} heute</small> : null, route === 'activity' || route === 'runs')}
      </div>
      <div className="au-tiles">
        {tile('connections', 'plug', 'Verbindungen', connWarn ? 'warn' : connOk ? 'ok' : '')}
        {tile('routines', 'flow', `Automationen${autos ? ` · ${autos} an` : ''}`, autos ? 'ok' : '')}
        {tile('brain', 'doc', 'Wissen', s.pages.length ? 'ok' : '')}
      </div>
      <div className="au-group">
        <div className="au-gh"><button onClick={() => go('agents')}>Agenten</button><button className="au-gh-add" onClick={() => go('hire')} aria-label="Agent einstellen" title="Agent einstellen"><Icon n="plus" size={14} /></button></div>
        {agents.map((a) => {
          const look = lookOf(s, a);
          const on = route === 'a' && arg === a.id;
          return (
            <button key={a.id} className={'au-item' + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} onClick={() => go('a/' + a.id)} title={`${a.name}: ${LOOK[look]}`}>
              <Bot color={a.color} seed={a.id} status={look === 'running' ? 'running' : look === 'waiting' ? 'waiting' : 'idle'} size={18} />
              <span>{a.name}</span>
              {SHORT[look] && <small className={'l-' + look}>{SHORT[look]}</small>}
            </button>
          );
        })}
      </div>
      <div className="au-group">
        <div className="au-gh"><button onClick={() => go('groups')}>Gruppenchats</button><button className="au-gh-add" onClick={() => go('g/new')} aria-label="Gruppenchat starten" title="Gruppenchat starten"><Icon n="plus" size={14} /></button></div>
        {groups.map((g) => {
          const on = route === 'g' && arg === g.id;
          return (
            <button key={g.id} className={'au-item' + (on ? ' on' : '')} onClick={() => go('g/' + g.id)}>
              <span className="au-item-ic"><Icon n="chat" size={13} /></span><span>{g.title}</span>{g.live?.speaker ? <small className="l-running">läuft</small> : <small className="num">{g.members.length}</small>}
            </button>
          );
        })}
        {!groups.length && <button className="au-item ghost" onClick={() => go('g/new')}><span className="au-item-ic"><Icon n="plus" size={12} /></span><span>Agenten miteinander reden lassen</span></button>}
      </div>
      <div className="au-side-foot">
        <button className={'au-row' + (route === 'settings' ? ' on' : '')} onClick={() => go('settings')}><Icon n="gear" size={16} /><span>Einstellungen</span></button>
      </div>
    </aside>
  );
}

/* ---------------- Agentenkarte (Popover) ---------------- */
let card: { id: string; top: number } | null = null;
const cardSubs = new Set<() => void>();
export const openCard = (id: string, from?: Element | null) => { const r = from?.getBoundingClientRect(); card = card?.id === id ? null : { id, top: r ? r.top : 70 }; cardSubs.forEach((f) => f()); };
const closeCard = () => { card = null; cardSubs.forEach((f) => f()); };
const useCard = () => useSyncExternalStore((f) => { cardSubs.add(f); return () => cardSubs.delete(f); }, () => card);
export function AgentCardHost({ s }: { s: State }) {
  const c = useCard();
  const a = c && s.agents.find((x) => x.id === c.id);
  useEffect(() => { if (!c) return; const f = (e: KeyboardEvent) => { if (e.key === 'Escape') closeCard(); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, [!!c]);
  // Beim Seitenwechsel schließt die Karte, sonst bleibt sie über der neuen Seite stehen.
  useEffect(() => { addEventListener('hashchange', closeCard); return () => removeEventListener('hashchange', closeCard); }, []);
  if (!c || !a) return null;
  return <AgentCard s={s} a={a} top={c.top} />;
}
function AgentCard({ s, a, top }: { s: State; a: AgentT; top: number }) {
  const look = lookOf(s, a);
  const box = useRef<HTMLDivElement>(null);
  const [y, setY] = useState(top);
  useLayoutEffect(() => { const h = box.current?.offsetHeight ?? 500; setY(Math.max(56, Math.min(top - 24, innerHeight - h - 40))); }, [top, a.id]);
  useEffect(() => {
    const f = (e: PointerEvent) => { const t = e.target as Element; if (!box.current?.contains(t) && !t.closest('.au-rp-row, .au-ag-open')) closeCard(); };
    addEventListener('pointerdown', f); return () => removeEventListener('pointerdown', f);
  }, []);
  const week = s.runs.filter((r) => r.agentId === a.id && r.startedAt > Date.now() - 7 * 864e5).length;
  const recent = s.runs.filter((r) => r.agentId === a.id).flatMap((r) => r.steps.map((st) => ({ ts: st.ts, text: st.label }))).concat(
    s.messages.filter((m) => m.agentId === a.id && m.from === 'handoff').map((m) => ({ ts: m.ts, text: m.by ?? 'Übergabe' }))).sort((x, y) => y.ts - x.ts).slice(0, 4);
  const mode = a.mode ?? s.settings.mode;
  return (
    <div className="au-card" ref={box} style={{ top: y }} role="dialog" aria-label={a.name}>
      <button className="au-card-x" onClick={closeCard} aria-label="Schließen"><Icon n="x" size={14} /></button>
      <div className="au-card-head">
        <Bot color={a.color} seed={a.id} status={look === 'running' ? 'running' : look === 'waiting' ? 'waiting' : 'idle'} size={58} />
        <div><b>{a.name}</b><small>{a.isChief ? 'Koordiniert das Team' : a.role}</small><StateTag look={look} /></div>
      </div>
      <div className="au-card-sec"><span className="au-k">Jetzt</span><p>{nowOf(s, a, look)}</p></div>
      <dl className="au-card-sec au-kv">
        <dt>Modell</dt><dd>{modelName(s, a.model)}</dd>
        <dt>Werkzeuge</dt><dd>{toolsOf(s, a).join(' · ') || '–'}</dd>
        <dt>Freiraum</dt><dd>{a.isChief ? 'Kann jedem Agenten Arbeit geben' : modeLabel(mode)}</dd>
        <dt>Diese Woche</dt><dd>{week} {week === 1 ? 'Lauf' : 'Läufe'}</dd>
      </dl>
      <div className="au-card-sec">
        <span className="au-k">Zuletzt</span>
        {recent.length ? <ul className="au-recent">{recent.map((r, i) => <li key={i}><time>{clock(r.ts)}</time><span>{r.text}</span></li>)}</ul> : <p className="au-faint">Noch nichts gelaufen.</p>}
      </div>
      <div className="au-card-acts">
        <button className="au-btn" onClick={() => { closeCard(); go('a/' + a.id); }}><Icon n="chat" size={14} />Nachricht</button>
        <button className="au-btn primary" onClick={() => { closeCard(); openTask(); }}><Icon n="plus" size={14} />Aufgabe geben</button>
      </div>
    </div>
  );
}

/* ---------------- Panel rechts: Agenten und Kontext ---------------- */
export function RightPanel({ s, route, arg, sub }: { s: State; route: string; arg?: string; sub?: string }) {
  const [tab, setTab] = useState<'agents' | 'context'>(route === 'a' ? 'context' : 'agents');
  // Im Chat zeigt das Panel zuerst die Gespräche des Agenten, sonst das Team.
  useEffect(() => setTab(route === 'a' ? 'context' : 'agents'), [route]);
  const groups: [string, Look[]][] = [['Aktiv', ['running', 'waiting', 'error']], ['Bereit', ['idle', 'done']]];
  const looks = new Map(s.agents.map((a) => [a.id, lookOf(s, a)]));
  const run = [...s.runs].reverse().find((r) => r.status === 'running' || r.status === 'waiting') ?? [...s.runs].sort((x, y) => x.startedAt - y.startedAt).at(-1);
  const now = useTick(!!run && (run.status === 'running' || run.status === 'waiting'));
  return (
    <aside className="au-rp">
      <div className="au-rp-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'agents'} onClick={() => setTab('agents')}>Agenten</button>
        <button role="tab" aria-selected={tab === 'context'} onClick={() => setTab('context')}>Kontext</button>
      </div>
      {tab === 'agents' ? (
        <div className="au-rp-body">
          {groups.map(([label, ls]) => {
            const list = s.agents.filter((a) => ls.includes(looks.get(a.id)!)).sort((x, y) => Number(!!y.isChief) - Number(!!x.isChief));
            if (!list.length) return null;
            return (
              <section key={label} className="au-rp-sec">
                <div className="au-rp-h"><span>{label}</span><small>{list.length}</small></div>
                {list.map((a) => {
                  const look = looks.get(a.id)!;
                  const live = look === 'running' || look === 'waiting' || look === 'error';
                  return (
                    <button key={a.id} className={'au-rp-row l-' + look} onClick={(e) => openCard(a.id, e.currentTarget)}>
                      <Bot color={a.color} seed={a.id} status={look === 'running' ? 'running' : look === 'waiting' ? 'waiting' : 'idle'} size={22} />
                      <span className="au-rp-t"><b>{a.name}</b><small>{nowOf(s, a, look)}</small></span>
                      <StateTag look={look} />
                      {live && <i className="au-bar" aria-hidden="true"><i /></i>}
                    </button>
                  );
                })}
              </section>
            );
          })}
        </div>
      ) : <Context s={s} route={route} arg={arg} sub={sub} />}
      {run && (
        <dl className="au-rp-stats">
          <div><dt>Lauf</dt><dd>#{runNo(s, run)}</dd></div>
          <div><dt>Dauer</dt><dd>{clockS((run.endedAt ?? now) - run.startedAt)}</dd></div>
          <div><dt>Tokens</dt><dd>{compactN(run.tokens ?? 0)}</dd></div>
        </dl>
      )}
    </aside>
  );
}
function useTick(on: boolean) {
  const [n, setN] = useState(Date.now());
  useEffect(() => { if (!on) return; const t = setInterval(() => setN(Date.now()), 1000); return () => clearInterval(t); }, [on]);
  return on ? n : Date.now();
}
/** Kontext: im Chat die Gespräche und Fakten zum Agenten, sonst der Zustand des Teams. */
function Context({ s, route, arg, sub }: { s: State; route: string; arg?: string; sub?: string }) {
  const a = route === 'a' ? s.agents.find((x) => x.id === arg) : undefined;
  if (a) {
    const ths = threadsOf(s, a.id);
    const cur = ths.find((t) => t.id === sub)?.id ?? ths[0].id;
    return (
      <div className="au-rp-body">
        <section className="au-rp-sec au-threads"><ThreadTree s={s} agent={a} current={cur} /></section>
        <section className="au-rp-sec">
          <div className="au-rp-h"><span>Agent</span></div>
          <dl className="au-kv pad">
            <dt>Modell</dt><dd>{modelName(s, a.model)}</dd>
            <dt>Werkzeuge</dt><dd>{toolsOf(s, a).join(' · ') || '–'}</dd>
            <dt>Freiraum</dt><dd>{modeLabel(a.mode ?? s.settings.mode)}</dd>
          </dl>
          <button className="au-mini wide" onClick={() => go(`a/${a.id}/setup`)}><Icon n="gear" size={13} />Einstellungen öffnen</button>
        </section>
      </div>
    );
  }
  const next = s.routines.filter((r) => r.enabled && r.nextAt && r.nextAt > Date.now()).sort((x, y) => x.nextAt! - y.nextAt!)[0];
  const conns = s.connectors.filter((c) => (c.status ?? 'ready') === 'ready').length;
  return (
    <div className="au-rp-body">
      <section className="au-rp-sec">
        <div className="au-rp-h"><span>Team</span></div>
        <dl className="au-kv pad">
          <dt>Freiraum</dt><dd>{modeLabel(s.settings.mode)}</dd>
          <dt>Verbindungen</dt><dd>{conns} aktiv</dd>
          <dt>Automationen</dt><dd>{s.routines.filter((r) => r.enabled).length} an</dd>
          <dt>Nächster Lauf</dt><dd>{next ? `${next.name} · ${clock(next.nextAt!)}` : '–'}</dd>
          <dt>Offen</dt><dd>{openAsks(s).length} Freigaben</dd>
        </dl>
      </section>
    </div>
  );
}

/* ---------------- Hinweis unten rechts, wenn jemand dich braucht ---------------- */
const dismissed = new Set<string>();
export function NeedsToast({ s }: { s: State }) {
  const [, force] = useState(0);
  const ask = openAsks(s).filter((x) => !dismissed.has(x.a.id) && Date.now() - x.a.ts < 30 * 6e4).at(-1);
  if (!ask) return null;
  const a = s.agents.find((x) => x.id === ask.a.agentId);
  if (!a) return null;
  const to = ask.groupId ? 'g/' + ask.groupId : `a/${a.id}/${ask.threadId}`;
  return (
    <div className="au-toast" role="status">
      <Bot color={a.color} seed={a.id} status="waiting" size={26} />
      <div><b>{a.name} braucht dich</b><small>{ask.a.title}</small></div>
      <button className="au-btn warn" onClick={() => { dismissed.add(ask.a.id); force((n) => n + 1); go(to); }}>Ansehen</button>
      <button className="au-ib" aria-label="Ausblenden" onClick={() => { dismissed.add(ask.a.id); force((n) => n + 1); }}><Icon n="x" size={13} /></button>
    </div>
  );
}

/* ---------------- Statusleiste ---------------- */
export function StatusBar({ s, offline, onKeys }: { s: State; offline: boolean; onKeys: () => void }) {
  const p = usePrefs();
  const run = [...s.runs].reverse().find((r) => r.status === 'running' || r.status === 'waiting');
  const chief = s.agents.find((a) => a.isChief);
  const today0 = new Date().setHours(0, 0, 0, 0);
  const tok = s.runs.filter((r) => r.startedAt >= today0).reduce((n, r) => n + (r.tokens ?? 0), 0);
  const busy = s.agents.filter((a) => statusOf(s, a.id) === 'running');
  return (
    <footer className="au-status">
      <span className={offline ? 'bad' : ''}><i className={'au-dot' + (offline ? ' bad' : ' ok')} />{offline ? 'Getrennt' : 'Verbunden'}</span>
      <span><Icon n="branch" size={12} />Freiraum: {modeLabel(s.settings.mode)}</span>
      {run && <button onClick={() => go('runs/' + run.id)}><Icon n="play" size={11} />Lauf #{runNo(s, run)}</button>}
      {chief && <span>{busy.length ? <><Bot color={chief.color} seed={chief.id} status="running" size={13} />{busy.length === 1 ? `${busy[0].name} arbeitet` : `${busy.length} Agenten arbeiten`}</> : <><Bot color={chief.color} seed={chief.id} size={13} />Alle bereit</>}</span>}
      <span className="grow" />
      <button onClick={onKeys}><Icon n="term" size={12} />Tastenkürzel</button>
      <button onClick={() => setPrefs({ motion: getPrefs().motion === 'calm' ? 'auto' : 'calm' })}><Icon n="wave" size={12} />Bewegung: {p.motion === 'calm' ? 'Ruhig' : 'Voll'}</button>
      <span>{compactN(tok)} tok</span>
    </footer>
  );
}

/* ---------------- Aktion „Freigeben“ ohne Umweg über den Chat ---------------- */
export const approveNow = (id: string) => act(call('POST', `/approvals/${id}`, { decision: 'approve' }));

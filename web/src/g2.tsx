import { Fragment, lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { call, openAsks, when, threadsOf, threadOf, type State, type AgentT, type GroupT, type ThreadT, type MessageT } from './api';
import { Bot, Icon, SearchField, matches } from './ui';
import { go, act, useSeen, unreadOf, hasPanelView } from './bus';
import { usePrefs } from './prefs';
import { Chat, type ComposerApi } from './chat';
import { G2Composer } from './g2-composer';
import { AgentPanel } from './agent-setup';
import { rememberThread, agentPath, startThread } from './threads';
import { GroupView, GroupSheet, Stack } from './groups';
import { Face, useMe } from './members';
import { lookOf, shortRole, type Look } from './shell';
import { softDelete, usePending } from './softdel';
import { useUpdateDot } from './update';
import { authEnabled, signOut } from './auth';
import { t, tn } from './i18n';
import { VW, VW_MORE, VW_EXTRA, VW_WORDS, actionGroups, filterGroups, flat, ActionList, toggleTheme, isLight, vw, type Act } from './g2-actions';

// noVNC only loads when someone opens an agent's computer.
const Screen = lazy(() => import('./screen').then((m) => ({ default: m.Screen })));

/* Shell of the wide view, slim version: agents on the left (coordinator as a tile, the rest as a list with a preview),
   the chat in the middle with a floating pill on top, details in a drawer on the right. Everything else through ⌘K or the menus. */

const STL: Record<Look, string> = { running: t('arbeitet'), waiting: t('braucht dich'), error: t('blockiert'), done: t('fertig'), idle: t('bereit') };
/** Dot on the face: working, needs you, blocked. */
const dotOf = (l: Look) => (l === 'running' ? 'running' : l === 'waiting' ? 'waiting' : l === 'error' ? 'error' : undefined);
function Av({ a, look, size = 22 }: { a: AgentT; look?: Look; size?: number }) {
  return <span className="g2-av" data-st={look ? dotOf(look) : undefined}><Bot color={a.color} seed={a.id} size={size} status={look === 'running' || look === 'waiting' ? look : 'idle'} /></span>;
}

/** Light/dark at the top right (group chat, work pages). */
export function ThemeBtn() {
  usePrefs();
  const light = isLight();
  return <button className="g2-ib" onClick={toggleTheme} title={light ? t('Dunkel') : t('Hell')} aria-label={light ? t('Dunkle Darstellung') : t('Helle Darstellung')}><Icon n={light ? 'moon' : 'sun'} size={17} /></button>;
}

/** Small floating menu: closes on a click outside (except on `ignore`, its own trigger), on Esc and after picking an item. */
function Pop({ close, className, style, ignore, label, children }: { close: () => void; className?: string; style?: CSSProperties; ignore?: string; label?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = (e: MouseEvent) => { const el = e.target as Element | null; if (box.current?.contains(el) || (ignore && el?.closest?.(ignore))) return; close(); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const tm = setTimeout(() => addEventListener('mousedown', f), 0);
    addEventListener('keydown', k);
    return () => { clearTimeout(tm); removeEventListener('mousedown', f); removeEventListener('keydown', k); };
  }, []);
  return <div ref={box} className={'g2-menu ' + (className ?? '')} role="menu" aria-label={label} style={style} onClick={close}>{children}</div>;
}

/** One line of a message for the sidebar preview: without Markdown, code blocks and line breaks. */
const lineOf = (x: string) => x.replace(/```[\s\S]*?```/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);

/* ---------------- Sidebar ---------------- */
export function G2Side({ s, route, arg, onSearch }: { s: State; route: string; arg?: string; onSearch: () => void }) {
  const seen = useSeen();
  const gone = usePending();
  const me = useMe(s);
  const upd = useUpdateDot(s);
  const [menu, setMenu] = useState(false);
  const [ctx, setCtx] = useState<{ id: string; x: number; y: number } | null>(null);
  const asks = openAsks(s);
  const admin = s.me?.role !== 'member';
  const chief = s.agents.find((a) => a.isChief && !gone(a.id));
  const team = s.agents.filter((a) => !a.isChief && !gone(a.id));
  const agents = [...team.filter((a) => a.pinned), ...team.filter((a) => !a.pinned)];
  const conWarn = s.connectors.some((c) => (c.status ?? 'ready') !== 'ready');
  // Latest message per agent (outside group chats) for the one-line preview.
  const last: Record<string, MessageT> = {};
  for (const m of s.messages) if (!m.groupId && m.from !== 'system' && (!last[m.agentId] || m.ts >= last[m.agentId].ts)) last[m.agentId] = m;
  const here = (a: AgentT) => (route === 'a' && arg === a.id) || (!!a.isChief && route === 'home');
  const asksOf = (a: AgentT) => asks.filter((x) => x.a.agentId === a.id && !x.groupId);
  /** Something for you: an open request or unread messages. */
  const hot = (a: AgentT) => asksOf(a).length > 0 || (!here(a) && unreadOf(s, seen, a.id) > 0);
  // If a request is waiting, the click leads into the conversation it is in.
  const toOf = (a: AgentT) => {
    const mine = asksOf(a);
    if (!mine.length) return agentPath(s, a.id);
    return (s.threads ?? []).find((x) => x.id === mine[0].threadId)?.main || mine[0].threadId === 't_' + a.id ? 'a/' + a.id : `a/${a.id}/${mine[0].threadId}`;
  };
  const onCtx = (a: AgentT) => (e: { preventDefault(): void; clientX: number; clientY: number }) => { e.preventDefault(); setMenu(false); setCtx({ id: a.id, x: e.clientX, y: Math.min(e.clientY, innerHeight - 150) }); };
  const label = (a: AgentT) => {
    const n = asksOf(a).length;
    const unread = here(a) ? 0 : unreadOf(s, seen, a.id);
    return n ? tn(n, '{name}, {n} wartet auf dich', '{name}, {n} warten auf dich', { name: a.name }) : unread ? t('{name}, {n} neu', { name: a.name, n: unread }) : `${a.name}, ${STL[lookOf(s, a)]}`;
  };
  const preview = (a: AgentT, look: Look) => {
    if (look === 'running') return t('arbeitet …');
    const m = last[a.id];
    if (!m) return shortRole(a);
    const txt = lineOf(m.text) || (m.attachments?.length ? t('Datei') : '');
    return m.from === 'user' ? t('Du: {text}', { text: txt }) : txt;
  };
  const ctxAgent = ctx ? s.agents.find((a) => a.id === ctx.id) : undefined;

  const agentRow = (a: AgentT) => {
    const look = lookOf(s, a);
    const on = here(a);
    const h = hot(a);
    return (
      <button key={a.id} className={'sl-agent' + (on ? ' on' : '') + (h ? ' hot' : '') + (look === 'running' ? ' run' : '')} aria-current={on ? 'page' : undefined} aria-label={label(a)} onClick={() => go(toOf(a))} onContextMenu={onCtx(a)}>
        <Av a={a} look={look} size={40} />
        <span className="sl-agent-t"><b>{a.name}</b><small>{preview(a, look)}</small></span>
        {h && <i className="sl-dot" aria-hidden="true" />}
      </button>
    );
  };

  return (
    <aside className="g2-side sl-side" aria-label={t('Agenten')}>
      <div className="sl-side-top" data-tauri-drag-region>
        <span className="grow" data-tauri-drag-region />
        <button className="sl-rb" onClick={onSearch} title={t('Suchen (⌘K)')} aria-label={t('Suchen')}><Icon n="search" size={16} /></button>
        <button className="sl-rb" onClick={() => go('hire')} title={t('Agent einstellen')} aria-label={t('Agent einstellen')}><Icon n="plus" size={17} /></button>
      </div>
      <nav className="sl-list" aria-label={t('Agenten')}>
        {chief && (() => {
          const look = lookOf(s, chief);
          const on = here(chief);
          const h = hot(chief);
          return (
            <div className="sl-chief-wrap">
              <button className={'sl-chief' + (on ? ' on' : '') + (h ? ' hot' : '')} aria-current={on ? 'page' : undefined} aria-label={label(chief)} onClick={() => go(toOf(chief))} onContextMenu={onCtx(chief)}>
                <span className="sl-chief-av">
                  <Bot color={chief.color} seed={chief.id} size={64} status={look === 'running' || look === 'waiting' ? look : 'idle'} />
                  <span className="sl-star" aria-hidden="true"><Icon n="star" size={11} /></span>
                  {h && <i className="sl-dot" aria-hidden="true" />}
                </span>
                <b>{chief.name}</b>
              </button>
            </div>
          );
        })()}
        {agents.map(agentRow)}
      </nav>
      <div className="sl-side-foot">
        <div className="sl-me-wrap">
          <button className={'sl-me' + (menu ? ' on' : '')} onClick={() => setMenu(!menu)} aria-haspopup="menu" aria-expanded={menu} title={t('Nutzung, Einstellungen, Abmelden')}>
            <Face m={me} size={28} />
            <b>{me.name}</b>
            {upd && <i className="g2-upd" title={t('Neue Plush-Version verfügbar')} />}
          </button>
          {menu && (
            <Pop close={() => setMenu(false)} className="sl-menu" ignore=".sl-me" label={t('Profil')}>
              <button className="g2-mi" role="menuitem" onClick={() => vw('laeufe')}><Icon n="runs" size={15} />{t('Nutzung')}</button>
              <button className="g2-mi" role="menuitem" onClick={() => vw('mitglieder')}><Icon n="user" size={15} />{t('Teamkollegen einladen')}</button>
              <button className="g2-mi" role="menuitem" onClick={() => vw('handy')}><Icon n="phone" size={15} />{t('Handy verbinden')}</button>
              <div className="g2-msep" />
              <button className="g2-mi" role="menuitem" onClick={() => vw('allgemein')}><Icon n="gear" size={15} /><span className="grow">{t('Einstellungen')}</span>{upd && <i className="sl-dot" title={t('Neue Plush-Version verfügbar')} />}</button>
              <button className="g2-mi" role="menuitem" onClick={() => vw('darstellung')}><Icon n="sun" size={15} />{t('Darstellung')}</button>
              {authEnabled && <><div className="g2-msep" /><button className="g2-mi" role="menuitem" onClick={() => void signOut()}><Icon n="arrow" size={15} />{t('Abmelden')}</button></>}
            </Pop>
          )}
        </div>
        <button className="sl-rb" onClick={() => vw('verbindungen')} title={t('Verbindungen')} aria-label={t('Verbindungen')}><Icon n="grid" size={16} />{conWarn && <i className="sl-dot" title={t('Eine Verbindung braucht eine Anmeldung')} />}</button>
      </div>
      {ctx && ctxAgent && (
        <Pop key={ctx.id + ctx.x + ctx.y} close={() => setCtx(null)} className="sl-ctx" style={{ position: 'fixed', left: ctx.x, top: ctx.y, bottom: 'auto' }} label={ctxAgent.name}>
          <button className="g2-mi" role="menuitem" onClick={() => go(`a/${ctxAgent.id}/setup`)}><Icon n="user" size={15} />{t('Details')}</button>
          {!ctxAgent.isChief && <button className="g2-mi" role="menuitem" onClick={() => act(call('PATCH', `/agents/${ctxAgent.id}`, { pinned: !ctxAgent.pinned }))}><Icon n="pin" size={15} />{ctxAgent.pinned ? t('Lösen') : t('Anheften')}</button>}
          {!ctxAgent.isChief && admin && (
            <><div className="g2-msep" /><button className="g2-mi bad" role="menuitem" onClick={() => { if (here(ctxAgent)) go(chief ? 'a/' + chief.id : 'home'); softDelete(ctxAgent.id, `/agents/${ctxAgent.id}`, t('„{name}“', { name: ctxAgent.name })); }}><Icon n="trash" size={15} />{t('Entlassen')}</button></>
          )}
        </Pop>
      )}
    </aside>
  );
}

/* ---------------- No agent yet ---------------- */
const hello = () => { const h = new Date().getHours(); return h >= 5 && h < 11 ? t('Guten Morgen') : h >= 11 && h < 18 ? t('Guten Tag') : t('Guten Abend'); };
export function G2Empty({ s }: { s: State }) {
  const me = useMe(s);
  const first = me.name && me.name !== 'Du' && me.name !== t('Du') ? me.name.split(/\s+/)[0] : '';
  return (
    <div className="g2-view">
      <div className="g2-col-main">
        <div className="sl-strip" data-tauri-drag-region />
        <div className="g2-empty sl-empty"><h1>{hello()}{first ? `, ${first}` : ''}.</h1><p className="g2-greet-sub">{t('Noch kein Agent da.')} <button onClick={() => go('hire')}>{t('Agent einstellen')}</button></p></div>
      </div>
    </div>
  );
}

/* ---------------- Chat with an agent ---------------- */
/** The agent's conversations under the pill: pick one, start a new one, or open the details. */
function ThreadPop({ s, agent, current, close, details }: { s: State; agent: AgentT; current: string; close: () => void; details: () => void }) {
  const gone = usePending();
  const used = new Set<string>();
  for (const m of s.messages) if (m.agentId === agent.id && m.from !== 'system' && !m.groupId) used.add(threadOf(m));
  // Empty side conversations stay hidden (like in the former tree); „Neues Gespräch“ reuses them.
  const list = threadsOf(s, agent.id).filter((x) => !gone(x.id) && (x.main || x.id === current || x.routineId || x.hasSession || used.has(x.id)));
  const mine = list.filter((x) => !x.routineId).sort((a, b) => b.updatedAt - a.updatedAt);
  const auto = list.filter((x) => x.routineId);
  const item = (x: ThreadT) => {
    const on = x.id === current;
    return (
      <button key={x.id} className={'g2-mi' + (on ? ' sel' : '')} role="menuitem" aria-current={on ? 'page' : undefined} onClick={() => go(`a/${agent.id}${x.main ? '' : '/' + x.id}`)}>
        <Icon n={x.routineId ? 'clock' : 'chat'} size={14} /><span className="grow">{x.title}</span>{on && <Icon n="check" size={14} />}
      </button>
    );
  };
  return (
    <Pop close={close} className="below sl-threads" ignore=".sl-pill" label={t('Gespräche mit {name}', { name: agent.name })}>
      <div className="sl-threads-list">
        {mine.map(item)}
        {auto.length > 0 && <div className="g2-msep" />}
        {auto.map(item)}
      </div>
      <div className="g2-msep" />
      <button className="g2-mi" role="menuitem" onClick={() => startThread(s, agent.id)}><Icon n="plus" size={14} />{t('Neues Gespräch')}</button>
      <div className="g2-msep" />
      <button className="g2-mi" role="menuitem" onClick={details}><Icon n="panelr" size={14} />{t('Details')}</button>
    </Pop>
  );
}

type Pc = 'none' | 'stopped' | 'running' | 'unavailable' | 'starting';

/** Drawer on the right: overview (activity) or the full settings (AgentPanel). */
function AgentDrawer({ s, agent, close, fill, screenPath }: { s: State; agent: AgentT; close: () => void; fill: (x: string) => boolean; screenPath: string }) {
  // A sub-view requested from elsewhere (e.g. „Verbindungen ansehen“ in the chat) opens the settings right away.
  const [mode, setMode] = useState<'over' | 'set'>(() => (hasPanelView(agent.id) ? 'set' : 'over'));
  useEffect(() => {
    const f = (e: Event) => { if ((e as CustomEvent).detail?.id === agent.id) setMode('set'); };
    addEventListener('tw-panel-view', f); return () => removeEventListener('tw-panel-view', f);
  }, [agent.id]);
  const computer = agent.tools.includes('computer');
  const [pc, setPc] = useState<Pc | null>(null);
  useEffect(() => {
    if (!computer) return;
    let live = true;
    call<{ state: Pc }>('GET', `/agents/${agent.id}/computer`).then((r) => live && setPc(r.state)).catch(() => live && setPc('unavailable'));
    return () => { live = false; };
  }, [agent.id, computer]);
  const PC: Record<Pc, string> = { running: t('läuft'), starting: t('startet …'), stopped: t('aus'), none: t('aus'), unavailable: t('nicht erreichbar') };
  const runs = s.runs.filter((r) => r.agentId === agent.id && !r.parentRunId).sort((a, b) => b.startedAt - a.startedAt).slice(0, 5);
  const look = lookOf(s, agent);
  return (
    <aside className="sl-dr" aria-label={t('Details zu {name}', { name: agent.name })}>
      <div className="sl-dr-top">
        <button className={'sl-rb' + (mode === 'set' ? ' on' : '')} onClick={() => setMode(mode === 'set' ? 'over' : 'set')} title={t('Einstellungen')} aria-label={t('Einstellungen von {name}', { name: agent.name })} aria-pressed={mode === 'set'}><Icon n="gear" size={16} /></button>
        <span className="grow" />
        <button className="sl-rb" onClick={close} title={t('Schließen')} aria-label={t('Details schließen')}><Icon n="x" size={16} /></button>
      </div>
      {mode === 'over' && (
        <header className="sl-dr-hero">
          <Bot color={agent.color} seed={agent.id} size={84} status={look === 'running' || look === 'waiting' ? look : 'idle'} />
          <b>{agent.name}</b>
          <small>{shortRole(agent)}</small>
        </header>
      )}
      <div className="sl-seg" role="tablist" aria-label={t('Ansicht')}>
        <button role="tab" aria-selected={mode === 'over'} className={mode === 'over' ? 'on' : ''} onClick={() => setMode('over')}>{t('Aktivität')}</button>
        <button role="tab" aria-selected={mode === 'set'} className={mode === 'set' ? 'on' : ''} onClick={() => setMode('set')}>{t('Einstellungen')}</button>
      </div>
      {mode === 'set' ? <div className="sl-dr-set"><AgentPanel s={s} agent={agent} close={close} /></div> : (
        <div className="sl-dr-body">
          <section>
            <h3>{t('Vorschläge')}</h3>
            <div className="sl-card">
              <button className="sl-crow" onClick={() => { if (!fill(t('Richte eine Automation ein: '))) vw('automationen'); }}><Icon n="clock" size={15} /><span className="grow">{t('Automation erstellen')}</span><Icon n="chev" size={14} /></button>
              <button className="sl-crow" onClick={() => startThread(s, agent.id)}><Icon n="chat" size={15} /><span className="grow">{t('Neues Gespräch')}</span><Icon n="chev" size={14} /></button>
            </div>
          </section>
          {computer && (
            <section>
              <h3>{t('Computer')}</h3>
              <div className="sl-card">
                <button className="sl-crow" onClick={() => go(screenPath)}><Icon n="laptop" size={15} /><span className="grow">{t('Computer von {name}', { name: agent.name })}</span><small className={pc === 'running' ? 'on' : ''}>{pc ? PC[pc] : t('Öffnen')}</small><Icon n="chev" size={14} /></button>
              </div>
            </section>
          )}
          <section>
            <h3>{t('Zuletzt')}</h3>
            {runs.length ? (
              <div className="sl-card">
                {runs.map((r) => (
                  <button key={r.id} className="sl-crow" onClick={() => vw('laeufe/' + r.id)} title={r.title}>
                    <i className={'sl-rst ' + r.status} aria-hidden="true" /><span className="grow">{r.title || t('Lauf')}</span><small>{when(r.startedAt)}</small>
                  </button>
                ))}
              </div>
            ) : <p className="sl-none">{t('Noch nichts gelaufen.')}</p>}
          </section>
        </div>
      )}
    </aside>
  );
}

/** rest: the address in parts, a/<id>[/<conversation>][/setup] or a/<id>/setup or a/<id>/screen[/setup]. */
export function G2AgentView({ s, agent, rest }: { s: State; agent: AgentT; rest: string[] }) {
  const [, , sub, sub2] = rest;
  const screen = sub === 'screen' && agent.tools.includes('computer');
  const threadId = sub && sub !== 'setup' && sub !== 'screen' ? sub : undefined;
  const panel = sub === 'setup' || sub2 === 'setup';
  const threads = threadsOf(s, agent.id);
  const th = threads.find((t) => t.id === threadId) ?? threads[0];
  useEffect(() => { if (threadId && s.threads && !s.threads.some((t) => t.id === threadId)) go('a/' + agent.id); }, [threadId, s.threads?.length]);
  useEffect(() => { rememberThread(agent.id, th.id); }, [th.id]);
  const base = `a/${agent.id}${th.main ? '' : '/' + th.id}`;
  const screenPath = `a/${agent.id}/screen`;
  const here = screen ? screenPath : base;
  const togglePanel = () => go(panel ? here : here === `a/${agent.id}` ? `a/${agent.id}/setup` : `${here}/setup`);
  const [pick, setPick] = useState(false);
  useEffect(() => setPick(false), [th.id, screen]);
  // The chat hands its input field to the composer; the drawer can put a prompt into it.
  const composer = useRef<RefObject<ComposerApi | null> | null>(null);
  const fill = (x: string) => { const c = composer.current?.current; if (screen || !c) return false; c.fill(x); return true; };
  const look = lookOf(s, agent);
  return (
    <div className="g2-view">
      <div className="g2-col-main sl-col">
        <div className="sl-strip" data-tauri-drag-region>
          <span className="sl-strip-side" data-tauri-drag-region />
          <div className="sl-pill-wrap">
            <button className={'sl-pill' + (pick ? ' on' : '')} onClick={() => setPick(!pick)} aria-haspopup="menu" aria-expanded={pick} title={`${agent.name} · ${STL[look]}`}>
              <Av a={agent} look={look} size={26} />
              <span className="sl-pill-t"><b>{agent.name}</b>{!th.main && !screen && <span> · {th.title}</span>}{screen && <span> · {t('Computer')}</span>}</span>
              <Icon n="chev" size={12} />
            </button>
            {pick && <ThreadPop s={s} agent={agent} current={th.id} close={() => setPick(false)} details={() => { if (!panel) togglePanel(); }} />}
          </div>
          <span className="sl-strip-side r" data-tauri-drag-region>
            {screen && <button className="g2-btn ghost" onClick={() => go(panel ? (th.main ? `a/${agent.id}/setup` : `${base}/setup`) : base)}><Icon n="chat" size={14} />{t('Zurück zum Chat')}</button>}
            <button className={'sl-rb' + (panel ? ' on' : '')} onClick={togglePanel} title={t('Details')} aria-label={t('Details zu {name}', { name: agent.name })} aria-expanded={panel}><Icon n="panelr" size={16} /></button>
          </span>
        </div>
        {screen ? <div className="g2-screen"><Suspense fallback={null}><Screen s={s} agent={agent} /></Suspense></div>
          : <div className={`g2-chatbox c-${agent.isChief ? 'chief' : agent.color}`}><Chat s={s} agent={agent} threadId={th.id} key={th.id} g2={(c) => { composer.current = c.api; return <G2Composer s={s} agent={agent} mode="chat" {...c} />; }} /></div>}
      </div>
      {panel && <div className="g2-drawer sl-drawer"><AgentDrawer s={s} agent={agent} close={togglePanel} fill={fill} screenPath={screenPath + '/setup'} key={agent.id} /></div>}
    </div>
  );
}

/* ---------------- Group chat (no longer in the sidebar, still reachable through ⌘K and old links) ---------------- */
export function G2GroupView({ s, g }: { s: State; g: GroupT }) {
  const [edit, setEdit] = useState(false);
  const n = g.members.filter((m) => s.agents.some((a) => a.id === m.agentId)).length;
  const sp = g.live?.speaker ? s.agents.find((a) => a.id === g.live!.speaker) : undefined;
  return (
    <div className="g2-view">
      <div className="g2-col-main">
        <header className="g2-top">
          <button className="g2-who" onClick={() => setEdit(true)} title={t('Gruppenchat bearbeiten')}>
            <span className="g2-av"><Stack s={s} g={g} size={20} speaker={g.live?.speaker} /></span>
            <span className="g2-who-t"><b>{g.title}</b> <small>· {tn(n, 'Gruppenchat, {n} Agent', 'Gruppenchat, {n} Agenten')}{sp ? ' · ' + t('{name} schreibt', { name: sp.name }) : g.live ? ' · ' + t('Runde läuft') : ''}</small></span>
            <Icon n="chev" size={13} />
          </button>
          <span className="grow" />
          <button className="g2-ib" onClick={() => setEdit(true)} title={t('Mitglieder, Rollen und Thema')} aria-label={t('Gruppenchat bearbeiten')}><Icon n="gear" size={17} /></button>
          <ThemeBtn />
        </header>
        <div className="g2-chatbox g2-group"><GroupView s={s} g={g} key={g.id} /></div>
      </div>
      {edit && <GroupSheet s={s} g={g} close={() => setEdit(false)} />}
    </div>
  );
}

/* ---------------- ⌘K: the same list as „/“, plus the chats ---------------- */
export function CommandPalette({ s, agent, close }: { s: State; agent?: AgentT; close: () => void }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const groups = filterGroups(actionGroups(s, { agent, chats: true }), q);
  const items = flat(groups);
  const pick = (x?: Act) => { if (!x) return; close(); x.run(); };
  return (
    <div className="g2-veil" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="g2-palette" role="dialog" aria-modal="true" aria-label={t('Chats und Aktionen')}>
        <div className="g2-pal-in"><Icon n="search" size={17} />
          <input autoFocus value={q} placeholder={t('Chat oder Aktion suchen …')} aria-label={t('Chat oder Aktion suchen')} onChange={(e) => { setQ(e.target.value); setI(0); }}
            onKeyDown={(e) => {
              const n = items.length;
              if (e.key === 'Escape') { e.preventDefault(); close(); return; }
              if (!n) return;
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((i + 1) % n); } else if (e.key === 'ArrowUp') { e.preventDefault(); setI((i - 1 + n) % n); } else if (e.key === 'Enter') { e.preventDefault(); pick(items[Math.min(i, n - 1)]); }
            }} />
          <kbd>Esc</kbd>
        </div>
        <div className="g2-pal-list"><ActionList groups={groups} idx={Math.min(i, items.length - 1)} setIdx={setI} pick={pick} /></div>
        <div className="g2-pfoot"><span>{t('↑↓ wählen')}</span><span>{t('Enter öffnen')}</span><span>{t('Im Eingabefeld zeigt „/“ dieselben Aktionen')}</span></div>
      </div>
    </div>
  );
}

/* ---------------- Work: an existing page to the right of the sidebar ---------------- */
export function G2Page({ children }: { children: ReactNode }) {
  return (
    <div className="g2-view">
      <div className="g2-col-main">
        <header className="g2-top" data-tauri-drag-region><span className="grow" data-tauri-drag-region /><ThemeBtn /></header>
        <div className="g2-vw-main g2-page"><div className="g2-page-in">{children}</div></div>
      </div>
    </div>
  );
}

/* ---------------- Management: one window instead of many pages ---------------- */
export function Verwaltung({ s, sec, arg, close, render }: { s: State; sec: string; arg?: string; close: () => void; render: (sec: string, arg?: string) => ReactNode }) {
  const open = openAsks(s).length;
  const conWarn = s.connectors.some((c) => (c.status ?? 'ready') !== 'ready');
  const upd = useUpdateDot(s);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      // Esc first closes dialogs that are open inside a section.
      if (e.key !== 'Escape' || document.querySelector('.sheet-veil, .hd-veil, .g2-palette, .sel-menu, .wsm')) return;
      // Only a field in the window itself loses focus first; the input field behind it doesn't hold up Esc.
      if ((e.target as HTMLElement | null)?.closest?.('.g2-vw input, .g2-vw textarea')) { (e.target as HTMLElement).blur(); return; }
      close();
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, []);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { body.current?.scrollTo(0, 0); }, [sec]);
  /* One flat list without title, search or headings (VW_NAV in g2-actions.tsx). Members open through the button at the bottom. */
  const nav = VW.flatMap((g) => g.items);
  const title = nav.find((x) => x[0] === sec)?.[2] ?? VW_MORE.find((x) => x[0] === sec)?.[2] ?? (sec === 'mitglieder' ? t('Mitglieder') : sec === 'gruppen' ? t('Gruppenchats') : t('Einstellungen'));
  return (
    <div className="g2-veil vw" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="g2-vw" role="dialog" aria-modal="true" aria-label={t('Einstellungen')}>
        <nav className="g2-vw-nav" aria-label={t('Bereiche')}>
          <div className="g2-vw-list">
            {nav.map(([id, ic, label]) => (
              <button key={id} className={sec === id ? 'on' : ''} aria-current={sec === id ? 'page' : undefined} onClick={() => vw(id)}>
                <Icon n={ic} size={16} /><span>{label}</span>
                {id === 'freigaben' && open > 0 && <span className="g2-rt">{open}</span>}
                {id === 'verbindungen' && conWarn && <i className="g2-warn" title={t('Eine Verbindung braucht eine Anmeldung')} />}
                {id === 'updates' && upd && <i className="g2-warn" title={t('Neue Plush-Version verfügbar')} />}
              </button>
            ))}
          </div>
          <button className={'g2-vw-invite' + (sec === 'mitglieder' ? ' on' : '')} aria-current={sec === 'mitglieder' ? 'page' : undefined} onClick={() => vw('mitglieder')}>
            <Icon n="plus" size={16} /><span>{t('Teamkollegen einladen')}</span>
          </button>
        </nav>
        <div className="g2-vw-content">
          {/* Title and X stay put; only the section below scrolls. */}
          <header className="g2-vw-head">
            <h1>{title}</h1>
            <button className="g2-ib" onClick={close} title={t('Schließen (Esc)')} aria-label={t('Einstellungen schließen')}><Icon n="x" size={17} /></button>
          </header>
          <div className="g2-vw-main" ref={body} key={sec}>
            {render(sec, arg)}
          </div>
        </div>
      </div>
    </div>
  );
}

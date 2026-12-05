import { Fragment, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { call, openAsks, when, threadsOf, type State, type AgentT, type GroupT, type ThreadT } from './api';
import { Bot, Icon, SearchField, matches } from './ui';
import { go, act, useSeen, unreadOf, markSeen, seenNow } from './bus';
import { notesOf } from './postfach';
import { usePrefs } from './prefs';
import { Chat, type ComposerApi, type Voice } from './chat';
import { G2Composer } from './g2-composer';
import { AgentPanel } from './agent-setup';
import { ThreadTree, rememberThread, agentPath, newThread, startThread } from './threads';
import { GroupView, GroupSheet, Stack, groupUnread, seenKey } from './groups';
import { Face, useMe } from './members';
import { lookOf, shortRole, type Look } from './shell';
import { softDelete, usePending } from './softdel';
import { useUpdateDot } from './update';
import { t, tn, locale } from './i18n';
import { VW, VW_EXTRA, VW_WORDS, ARBEIT, actionGroups, filterGroups, flat, ActionList, toggleTheme, isLight, vw, type Act } from './g2-actions';

// noVNC only loads when someone opens an agent's computer.
const Screen = lazy(() => import('./screen').then((m) => ({ default: m.Screen })));

/* Shell of the wide view (draft G2 · „Eingabefeld als Zentrale“): only chats on the left, a slim header on top,
   everything else through the input field (@, /, paper clip), ⌘K, a face (details on the right) or management. */

const STL: Record<Look, string> = { running: t('arbeitet'), waiting: t('braucht dich'), error: t('blockiert'), done: t('fertig'), idle: t('bereit') };
/** Dot on the face: working, needs you, blocked. */
const dotOf = (l: Look) => (l === 'running' ? 'running' : l === 'waiting' ? 'waiting' : l === 'error' ? 'error' : undefined);
function Av({ a, look, size = 22 }: { a: AgentT; look?: Look; size?: number }) {
  return <span className="g2-av" data-st={look ? dotOf(look) : undefined}><Bot color={a.color} seed={a.id} size={size} status={look === 'running' || look === 'waiting' ? look : 'idle'} /></span>;
}

/** Light/dark at the top right. */
export function ThemeBtn() {
  usePrefs();
  const light = isLight();
  return <button className="g2-ib" onClick={toggleTheme} title={light ? t('Dunkel') : t('Hell')} aria-label={light ? t('Dunkle Darstellung') : t('Helle Darstellung')}><Icon n={light ? 'moon' : 'sun'} size={17} /></button>;
}

/** Agents as tabs across the top (like browser tabs). In the Mac app the strip is the title bar: empty space drags the window. */
export function AgentTabs({ s, route, arg }: { s: State; route: string; arg?: string }) {
  const seen = useSeen();
  const gone = usePending();
  const asks = openAsks(s);
  const chief = s.agents.find((a) => a.isChief);
  const team = s.agents.filter((a) => !a.isChief && !gone(a.id));
  const agents = [...(chief && !gone(chief.id) ? [chief] : []), ...team.filter((a) => a.pinned), ...team.filter((a) => !a.pinned)];
  return (
    <div className="g2-tabs" role="tablist" aria-label={t('Agenten')} data-tauri-drag-region>
      {agents.map((a) => {
        const look = lookOf(s, a);
        const on = route === 'a' && arg === a.id;
        const n = asks.filter((x) => x.a.agentId === a.id && !x.groupId).length;
        const unread = on ? 0 : unreadOf(s, seen, a.id);
        return (
          <button key={a.id} role="tab" aria-selected={on} className={'g2-tab' + (on ? ' on' : '') + (n || unread ? ' unread' : '')} title={`${a.name} · ${STL[look]}`} onClick={() => go(on ? 'a/' + a.id : agentPath(s, a.id))}>
            <Av a={a} look={look} size={18} />
            <span className="t">{a.name}</span>
            {n ? <span className="g2-badge">{n}</span> : unread ? <span className="g2-n">{unread}</span> : null}
          </button>
        );
      })}
      <button className="g2-tab-add" title={t('Agent einstellen')} aria-label={t('Agent einstellen')} onClick={() => go('hire')}><Icon n="plus" size={14} /></button>
      <span className="g2-tabs-fill" data-tauri-drag-region />
    </div>
  );
}

/* ---------------- Sidebar ---------------- */
/** Drop-down menu on a chat row (…): pin, details, new conversation, delete with undo. */
function RowMenu({ close, children }: { close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) close(); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    setTimeout(() => addEventListener('mousedown', f), 0); addEventListener('keydown', k);
    return () => { removeEventListener('mousedown', f); removeEventListener('keydown', k); };
  }, []);
  return <div ref={box} className="g2-menu g2-rowmenu" role="menu" onClick={close}>{children}</div>;
}

export function G2Side({ s, route, arg, sub, collapsed, toggle, onSearch, menu, onMenu, teamMenu, onTeamMenu }: { s: State; route: string; arg?: string; sub?: string; collapsed: boolean; toggle: () => void; onSearch: () => void; menu: boolean; onMenu: () => void; teamMenu: boolean; onTeamMenu: () => void }) {
  const seen = useSeen();
  const gone = usePending();
  const me = useMe(s);
  const [more, setMore] = useState<string | null>(null);
  const upd = useUpdateDot(s);
  const asks = openAsks(s);
  const running = s.runs.filter((r) => !r.parentRunId && r.status === 'running').length;
  const admin = s.me?.role !== 'member';
  const chief = s.agents.find((a) => a.isChief);
  const team = s.agents.filter((a) => !a.isChief && !gone(a.id));
  const agents = [...(chief && !gone(chief.id) ? [chief] : []), ...team.filter((a) => a.pinned), ...team.filter((a) => !a.pinned)];
  const groups = [...(s.groups ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  // Groups this browser has never seen count as read (otherwise everything old would be „neu“).
  useEffect(() => { for (const g of s.groups ?? []) if (seenNow()[seenKey(g)] === undefined) markSeen(seenKey(g), Math.max(0, ...s.messages.filter((m) => m.groupId === g.id).map((m) => m.ts))); }, [s.groups?.length]);
  const role = s.members.length ? (s.me.role === 'admin' ? t('Admin') : t('Mitglied')) : '';

  const agentRow = (a: AgentT) => {
    const look = lookOf(s, a);
    const here = route === 'a' && arg === a.id;
    const unread = here ? 0 : unreadOf(s, seen, a.id);
    const mine = asks.filter((x) => x.a.agentId === a.id && !x.groupId);
    // If a request is waiting, the click leads into the conversation it is in.
    const to = mine.length ? ((s.threads ?? []).find((t) => t.id === mine[0].threadId)?.main || mine[0].threadId === 't_' + a.id ? 'a/' + a.id : `a/${a.id}/${mine[0].threadId}`) : agentPath(s, a.id);
    const right = mine.length ? <span className="g2-badge" title={t('Braucht dein Ja oder eine Antwort')}>{mine.length}</span>
      : look === 'running' ? <span className="g2-meta">{t('arbeitet')}</span>
        : look === 'error' ? <span className="g2-meta bad">{t('blockiert')}</span>
          : unread ? <span className="g2-n">{unread}</span> : null;
    const label = mine.length ? tn(mine.length, '{name}, {n} wartet auf dich', '{name}, {n} warten auf dich', { name: a.name }) : unread ? t('{name}, {n} neu', { name: a.name, n: unread }) : `${a.name}, ${STL[look]}`;
    return (
      <Fragment key={a.id}>
        <div className={'g2-rowwrap' + (here && !collapsed ? ' open' : '')}>
          <button className={'g2-chat' + (here ? ' on' : '') + (mine.length || unread ? ' unread' : '')} aria-current={here ? 'page' : undefined} aria-label={label} onClick={() => go(to)}>
            <Av a={a} look={look} size={34} />
            <span className="t">{a.name}</span>
            {a.pinned && !right && <Icon n="pin" size={12} />}
            {right}
          </button>
          {here && !collapsed && <button className="g2-plus" title={t('Neues Gespräch')} aria-label={t('Neues Gespräch mit {name}', { name: a.name })} onClick={() => startThread(s, a.id)}><Icon n="plus" size={14} /></button>}
          <button className={'g2-more' + (more === a.id ? ' on' : '')} title={t('Details, anheften, entlassen')} aria-label={t('Mehr zu {name}', { name: a.name })} aria-haspopup="menu" onClick={() => setMore(more === a.id ? null : a.id)}><Icon n="dots" size={15} /></button>
          {more === a.id && (
            <RowMenu close={() => setMore(null)}>
              <button className="g2-mi" onClick={() => go(`a/${a.id}/setup`)}><Icon n="user" size={15} />{t('Details und Einstellungen')}</button>
              {!a.isChief && <button className="g2-mi" onClick={() => act(call('PATCH', `/agents/${a.id}`, { pinned: !a.pinned }))}><Icon n="pin" size={15} />{a.pinned ? t('Lösen') : t('Anheften')}</button>}
              {admin && agents.length > 1 && <><div className="g2-msep" /><button className="g2-mi bad" onClick={() => { if (here) go(chief && chief.id !== a.id ? 'a/' + chief.id : 'home'); softDelete(a.id, `/agents/${a.id}`, t('„{name}“', { name: a.name })); }}><Icon n="trash" size={15} />{t('Entlassen')}</button></>}
            </RowMenu>
          )}
        </div>
        {/* The open agent's conversations hang below it as a tree. */}
        {here && !collapsed && <div className="g2-tree"><ThreadTree quiet s={s} agent={a} current={threadsOf(s, a.id).find((t) => t.id === sub)?.id ?? threadsOf(s, a.id)[0].id} /></div>}
      </Fragment>
    );
  };
  const groupRow = (g: GroupT) => {
    const here = route === 'g' && arg === g.id;
    const unread = here ? 0 : groupUnread(s, seen, g);
    const n = asks.filter((x) => x.groupId === g.id).length;
    const right = n ? <span className="g2-badge">{n}</span> : g.live?.speaker ? <span className="g2-meta">{t('läuft')}</span> : unread ? <span className="g2-n">{unread}</span> : null;
    return (
      <div key={g.id} className="g2-rowwrap">
        <button className={'g2-chat' + (here ? ' on' : '') + (n || unread ? ' unread' : '')} aria-current={here ? 'page' : undefined} onClick={() => go('g/' + g.id)}>
          <span className="g2-av"><Stack s={s} g={g} size={22} speaker={g.live?.speaker} /></span><span className="t">{g.title}</span>{right}
        </button>
      </div>
    );
  };
  return (
    <aside className={'g2-side' + (collapsed ? ' col' : '')} aria-label="Chats">
      <div className="g2-side-top">
        <button className={'g2-brand' + (teamMenu ? ' on' : '')} onClick={onTeamMenu} aria-haspopup="menu" aria-expanded={teamMenu} title={t('{name}: Einstellungen, Mitglieder, Verbindungen …', { name: s.settings.workspace || 'Plush' })}><span className="g2-mark" aria-hidden="true" /><span className="hide-col g2-brand-t">{s.settings.workspace || 'Plush'}</span>{upd && <i className="g2-upd" title={t('Neue Plush-Version verfügbar')} aria-label={t('Neue Plush-Version verfügbar')} />}<Icon n="chev" size={13} /></button>
        <span className="grow hide-col" />
        <button className="g2-ib" onClick={toggle} title={collapsed ? t('Seitenleiste ausklappen (⌘\\)') : t('Seitenleiste einklappen (⌘\\)')} aria-label={collapsed ? t('Seitenleiste ausklappen') : t('Seitenleiste einklappen')}><Icon n="panel" size={17} /></button>
      </div>
      <button className={'g2-srow' + (route === 'home' ? ' on' : '')} onClick={() => { go('home'); requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.g2-composer textarea')?.focus()); }} title={t('Neuer Chat')}><Icon n="edit" size={17} /><span className="hide-col">{t('Neuer Chat')}</span></button>
      <button className="g2-srow" onClick={onSearch} title={t('Chats durchsuchen (⌘K)')}><Icon n="search" size={17} /><span className="hide-col">{t('Chats durchsuchen')}</span><kbd className="hide-col">⌘K</kbd></button>
      {/* Work: the daily stuff, as separate pages on the right. */}
      <nav className="g2-work" aria-label={t('Arbeit')}>
        {ARBEIT.map(([id, ic, label]) => {
          const on = route === 'arbeit' && arg === id;
          const n = id === 'postfach' ? asks.length + notesOf(s, seen).filter((x) => x.unread).length : id === 'aufgaben' ? running : 0;
          return (
            <button key={id} className={'g2-srow' + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} onClick={() => vw(id)} title={label}>
              <Icon n={ic} size={17} /><span className="hide-col">{label}</span>
              {n > 0 && (id === 'postfach' ? <span className="g2-badge" title={t('Neu im Postfach: offene Anfragen und ungelesene Nachrichten')}>{n}</span> : <span className="g2-meta hide-col">{tn(n, '{n} läuft', '{n} laufen')}</span>)}
            </button>
          );
        })}
      </nav>
      <nav className="g2-chats">
        {agents.map(agentRow)}
        {groups.length > 0 && <div className="g2-day">{t('Gruppenchats')}</div>}
        {groups.map(groupRow)}
      </nav>
      <div className="g2-side-foot">
        <button className={'g2-me' + (menu ? ' on' : '')} onClick={onMenu} aria-haspopup="menu" aria-expanded={menu} title={collapsed ? t('Profil, Einstellungen, Abmelden') : t('Profil, Darstellung, Abmelden')}>
          <Face m={me} size={28} />
          <span className="hide-col grow"><b>{me.name}</b><small>{[s.settings.workspace, role].filter(Boolean).join(' · ')}</small></span>
          <Icon n="dots" size={15} />
        </button>
      </div>
    </aside>
  );
}

/* ---------------- Start page ---------------- */
const hello = () => { const h = new Date().getHours(); return h >= 5 && h < 11 ? t('Guten Morgen') : h >= 11 && h < 18 ? t('Guten Tag') : t('Guten Abend'); };
const IDEAS: [string, string][] = [['cal', t('Plan die Woche mit dem Team und sag mir, wer was übernimmt')], ['globe', t('Recherchier die Preise unserer drei wichtigsten Wettbewerber')], ['doc', t('Entwirf einen kurzen Newsletter für diesen Monat')]];

/** One line of team status: who is waiting, who is working, who is blocked. Each piece leads into the chat. */
function TeamLine({ s }: { s: State }) {
  const asks = openAsks(s);
  const parts: [string, string, string][] = [];
  const seen = new Set<string>();
  for (const x of asks) {
    if (seen.has(x.a.agentId)) continue;
    seen.add(x.a.agentId);
    const a = s.agents.find((y) => y.id === x.a.agentId);
    if (!a) continue;
    const to = x.groupId ? 'g/' + x.groupId : (s.threads ?? []).find((t) => t.id === x.threadId)?.main || x.threadId === 't_' + a.id ? 'a/' + a.id : `a/${a.id}/${x.threadId}`;
    parts.push([a.id, x.a.kind === 'question' ? t('{name} hat eine Frage', { name: a.name }) : t('{name} wartet auf dein Ja', { name: a.name }), to]);
  }
  for (const a of s.agents) {
    if (seen.has(a.id)) continue;
    const l = lookOf(s, a);
    if (l === 'running') parts.push([a.id, t('{name} arbeitet', { name: a.name }), agentPath(s, a.id)]);
    else if (l === 'error') parts.push([a.id, t('{name} ist blockiert', { name: a.name }), agentPath(s, a.id)]);
  }
  const next = s.routines.filter((r) => r.enabled && r.nextAt && r.nextAt > Date.now()).sort((x, y) => x.nextAt! - y.nextAt!)[0];
  if (!parts.length) return (
    <>
      <p className="g2-greet-sub">{s.agents.length > 1 ? t('Alle sind bereit.') : t('Dein Team ist bereit.')}</p>
      {next && (
        <button className="g2-next" onClick={() => vw('automationen')} title={t('Nächste Automation: {name}', { name: next.name })}>
          <Icon n="clock" size={13} />
          <span className="g2-next-k">{t('Als Nächstes')}</span>
          <span className="g2-next-n">{next.name}</span>
          <time>{when(next.nextAt!)}</time>
          <Icon n="chev" size={12} />
        </button>
      )}
    </>
  );
  const shown = parts.slice(0, 3);
  return (
    <p className="g2-greet-sub">
      {shown.map(([id, t, to], i) => <Fragment key={id}>{i > 0 && ' · '}<button onClick={() => go(to)}>{t}</button></Fragment>)}
      {parts.length > 3 && <> · <button onClick={() => vw('aufgaben')}>+{parts.length - 3}</button></>}
    </p>
  );
}

export function G2Home({ s }: { s: State }) {
  const me = useMe(s);
  const chief = s.agents.find((a) => a.isChief) ?? s.agents[0];
  const [to, setTo] = useState<string | null>(null);
  const target = s.agents.find((a) => a.id === to) ?? chief;
  const [panel, setPanel] = useState(false);
  const [group, setGroup] = useState<{ agents: string[]; topic: string } | null>(null);
  const api = useRef<ComposerApi | null>(null);
  const first = me.name && me.name !== 'Du' && me.name !== t('Du') ? me.name.split(/\s+/)[0] : '';
  if (!target) return <div className="g2-view"><div className="g2-col-main"><div className="g2-empty"><h1>{hello()}{first ? `, ${first}` : ''}.</h1><p className="g2-greet-sub">{t('Noch kein Agent da.')} <button onClick={() => go('hire')}>{t('Agent einstellen')}</button></p></div></div></div>;
  /* A new chat: create a new conversation with the recipient, put the message in, then go there. */
  const send = async (text: string, files: string[], voice?: Voice) => {
    const t = await act(call<ThreadT>('POST', `/agents/${target.id}/threads`, {}));
    if (!t) return undefined;
    const r = await act(call('POST', `/agents/${target.id}/message`, { text, threadId: t.id, ...(files.length ? { files } : {}), ...(voice ? { voice } : {}) }));
    if (r !== undefined) go(`a/${target.id}/${t.id}`);
    return r;
  };
  const ideas: [string, string][] = chief?.starters?.length ? chief.starters.slice(0, 3).map((t, i) => [IDEAS[i % IDEAS.length][0], t]) : IDEAS;
  const tbusy = s.live[target.id] !== undefined;
  return (
    <div className="g2-view">
      <div className="g2-col-main">
        <header className="g2-top">
          <button className={'g2-who' + (panel ? ' on' : '')} onClick={() => setPanel(!panel)} title={t('Details zu {name}', { name: target.name })}>
            <Av a={target} look={lookOf(s, target)} size={30} />
            <span className="g2-who-t"><b>{t('Neuer Chat')}</b> <small>· {t('geht an {name}', { name: target.name })}</small></span>
          </button>
          <span className="grow" />
          <button className={'g2-ib' + (panel ? ' on' : '')} onClick={() => setPanel(!panel)} title={t('Agenten-Details')} aria-label={t('Agenten-Details')}><Icon n="panelr" size={17} /></button>
          <ThemeBtn />
        </header>
        <section className="g2-stage start">
          <div className="g2-empty">
            <TeamStage s={s} />
            <h1>{hello()}{first ? `, ${first}` : ''}.</h1>
            <TeamLine s={s} />
          </div>
          <G2Composer s={s} agent={target} mode="home" busy={tbusy} api={api} onSend={send} onTarget={setTo} onGroup={(ids, text) => setGroup({ agents: ids, topic: text })} />
          <div className="g2-sugs">
            {ideas.map(([, txt]) => (
              <button key={txt} className="g2-sug" onClick={() => api.current?.fill(txt.replace(/…\s*$/, ''))} title={t('In das Eingabefeld übernehmen')}>
                <span className="g2-sug-t">{txt}</span>
                <span className="g2-sug-go"><Icon n="arrow" size={12} />{t('Einsetzen')}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
      {panel && <div className="g2-drawer"><AgentPanel s={s} agent={target} close={() => setPanel(false)} key={target.id} /></div>}
      {group && <GroupSheet s={s} preset={group} close={() => setGroup(null)} />}
    </div>
  );
}

/** Your team shown large above the greeting so the plush figures are actually visible. A click opens the chat, waiting ones first. */
function TeamStage({ s }: { s: State }) {
  const rank = (l: Look) => (l === 'waiting' ? 0 : l === 'running' ? 1 : 2);
  const team = s.agents.map((a) => ({ a, l: lookOf(s, a) })).sort((x, y) => rank(x.l) - rank(y.l) || Number(!x.a.isChief) - Number(!y.a.isChief)).slice(0, 7);
  if (team.length < 2) return null;
  return (
    <div className="g2-team" aria-label={t('Dein Team')}>
      {team.map(({ a, l }) => (
        <button key={a.id} className="g2-team-m" onClick={() => go(agentPath(s, a.id))} title={`${a.name}, ${STL[l]}`}>
          <Bot color={a.color} seed={a.id} size={team.length > 5 ? 54 : 64} status={l === 'running' || l === 'waiting' ? l : 'idle'} />
          <span>{a.name}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------------- Chat with an agent ---------------- */
/** rest: the address in parts, a/<id>[/<conversation>][/setup] or a/<id>/setup or /screen. */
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
  const togglePanel = () => go(panel ? base : th.main ? `a/${agent.id}/setup` : `${base}/setup`);
  const look = lookOf(s, agent);
  return (
    <div className="g2-view">
      <div className="g2-col-main">
        <header className="g2-top">
          <button className={'g2-who' + (panel ? ' on' : '')} onClick={togglePanel} title={t('Details zu {name}', { name: agent.name })} aria-expanded={panel}>
            <Av a={agent} look={look} size={30} />
            <span className="g2-who-t"><b>{agent.name}</b> <small>· {th.main ? (agent.isChief ? t('Hauptgespräch') : shortRole(agent)) : th.title} · {STL[look]}</small></span>
            <Icon n="chev" size={13} />
          </button>
          <span className="grow" />
          {screen && <button className="g2-btn ghost" onClick={() => go(base)}><Icon n="chat" size={14} />{t('Zurück zum Chat')}</button>}
          {agent.tools.includes('computer') && !screen && <button className="g2-ib" onClick={() => go(`a/${agent.id}/screen`)} title={t('Rechner von {name}', { name: agent.name })} aria-label={t('Rechner von {name}', { name: agent.name })}><Icon n="laptop" size={17} /></button>}
          <button className={'g2-ib' + (panel ? ' on' : '')} onClick={togglePanel} title={t('Agenten-Details')} aria-label={t('Agenten-Details')}><Icon n="panelr" size={17} /></button>
          <ThemeBtn />
        </header>
        {screen ? <div className="g2-screen"><Suspense fallback={null}><Screen s={s} agent={agent} /></Suspense></div>
          : <div className={`g2-chatbox c-${agent.isChief ? 'chief' : agent.color}`}><Chat s={s} agent={agent} threadId={th.id} key={th.id} g2={(c) => <G2Composer s={s} agent={agent} mode="chat" {...c} />} /></div>}
      </div>
      {panel && <div className="g2-drawer"><AgentPanel s={s} agent={agent} close={togglePanel} key={agent.id} /></div>}
    </div>
  );
}

/* ---------------- Group chat ---------------- */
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
        <header className="g2-top"><span className="grow" /><ThemeBtn /></header>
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
  /* Search: filters the sub-bar by names and search words (VW_WORDS); menu sections only show up as hits. Enter opens the first one. */
  const [q, setQ] = useState('');
  const hit = ([id, , label]: [string, string, string]) => matches(q, label, VW_WORDS[id]);
  const groups = q.trim() ? [...VW.map((g) => ({ g: g.g, items: g.items.filter(hit) })), { g: t('Plush-Menü'), items: VW_EXTRA.filter(hit) }].filter((g) => g.items.length) : VW;
  const first = groups[0]?.items[0]?.[0];
  return (
    <div className="g2-veil vw" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="g2-vw" role="dialog" aria-modal="true" aria-label={t('Einstellungen')}>
        <nav className="g2-vw-nav" aria-label={t('Bereiche')}>
          <div className="g2-vw-title">{t('Einstellungen')}</div>
          <form className="g2-vw-search" role="search" onSubmit={(e) => { e.preventDefault(); if (first) { vw(first); setQ(''); } }}>
            <SearchField q={q} setQ={setQ} label={t('Einstellungen durchsuchen')} />
          </form>
          {q.trim() && !groups.length && <p className="g2-vw-none">{t('Nichts gefunden.')}</p>}
          {groups.map((g) => (
            <Fragment key={g.g}>
              <div className="g2-vw-g">{g.g}</div>
              {g.items.map(([id, ic, label]) => (
                <button key={id} className={sec === id ? 'on' : ''} aria-current={sec === id ? 'page' : undefined} onClick={() => vw(id)}>
                  <Icon n={ic} size={15} /><span>{label}</span>
                  {id === 'freigaben' && open > 0 && <span className="g2-rt">{open}</span>}
                  {id === 'verbindungen' && conWarn && <i className="g2-warn" title={t('Eine Verbindung braucht eine Anmeldung')} />}
                  {id === 'allgemein' && upd && <i className="g2-warn" title={t('Neue Plush-Version verfügbar')} />}
                </button>
              ))}
            </Fragment>
          ))}
        </nav>
        <div className="g2-vw-main" ref={body} key={sec}>
          {render(sec, arg)}
        </div>
        {/* Own column so the X never sits over the scrolling content. */}
        <div className="g2-vw-xcol"><button className="g2-ib" onClick={close} title={t('Schließen (Esc)')} aria-label={t('Einstellungen schließen')}><Icon n="x" size={17} /></button></div>
      </div>
    </div>
  );
}

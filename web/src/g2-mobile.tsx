/**
 * Plush auf dem iPhone (und in jedem schmalen Fenster) im g2-Stil, nach dem Mockup „Plush iPhone · g2“.
 * Am Mac zeigt die Seitenleiste alles auf einmal; dafür fehlt hier der Platz. Darum drei Reiter unten:
 * Chats (Start), Postfach, Team. Profil und Einstellungen liegen hinter dem Bild oben links.
 * Chat, Eingabefeld (mit @, /, Büroklammer, Freigabe im Feld) und Agent-Details sind dieselben Bausteine wie breit.
 */
import { useUpdateDot } from './update';
import { Fragment, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { call, openAsks, threadsOf, type State, type AgentT, type GroupT, type ThreadT } from './api';
import { Bot, Icon } from './ui';
import { go, act, useSeen, unreadOf } from './bus';
import { Chat, type ComposerApi, type Voice } from './chat';
import { G2Composer } from './g2-composer';
import { AgentPanel } from './agent-setup';
import { ThreadTree, rememberThread, agentPath, newThread } from './threads';
import { GroupView, GroupSheet, Stack, groupUnread, plain } from './groups';
import { Face, useMe } from './members';
import { lookOf, nowOf, shortRole, type Look } from './shell';
import { chatOf, notesOf } from './postfach';
import { usePending, softDelete } from './softdel';
import { ARBEIT } from './g2-actions';
import { t, tn, locale } from './i18n';
import './g2-mobile.css';

const Screen = lazy(() => import('./screen').then((m) => ({ default: m.Screen })));

const STL: Record<Look, string> = { running: t('arbeitet'), waiting: t('wartet auf dich'), error: t('blockiert'), done: t('fertig'), idle: t('bereit') };
const dotOf = (l: Look) => (l === 'running' ? 'running' : l === 'waiting' ? 'waiting' : l === 'error' ? 'error' : undefined);
function Av({ a, look, size }: { a: AgentT; look?: Look; size: number }) {
  return <span className="g2-av" data-st={look ? dotOf(look) : undefined}><Bot color={a.color} seed={a.id} size={size} status={look === 'running' || look === 'waiting' ? look : 'idle'} /></span>;
}
const hello = () => { const h = new Date().getHours(); return h >= 5 && h < 11 ? t('Guten Morgen') : h >= 11 && h < 18 ? t('Guten Tag') : t('Guten Abend'); };
const short = (x: string) => plain(x).replace(/\[\[Antworten:[^\]]*\]\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100);
/** Uhrzeit heute, sonst Wochentag oder Datum, wie in Nachrichten-Apps. */
function when(ts: number) {
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (now.getTime() - ts < 6 * 864e5) return d.toLocaleDateString(locale, { weekday: 'short' });
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}
function dayOf(ts: number) {
  const d = new Date(ts); d.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const n = Math.round((today.getTime() - d.getTime()) / 864e5);
  return n <= 0 ? t('Heute') : n === 1 ? t('Gestern') : n < 7 ? t('Diese Woche') : t('Früher');
}

/* ---------------- Reiter unten ---------------- */
export type MTab = 'chats' | 'postfach' | 'team';
export function MTabs({ s, tab }: { s: State; tab: MTab }) {
  const seen = useSeen();
  const n = openAsks(s).length + notesOf(s, seen).filter((x) => x.unread).length;
  const item = (id: MTab, to: string, ic: string, label: string, badge?: number) => (
    <button key={id} className={'m-tab' + (tab === id ? ' on' : '')} aria-current={tab === id ? 'page' : undefined} onClick={() => go(to)} aria-label={badge ? t('{label}, {n} offen', { label, n: badge }) : label}>
      <span className="m-tab-ic"><Icon n={ic} size={23} />{badge ? <em className="m-tab-n">{badge}</em> : null}</span>
      <span>{label}</span>
    </button>
  );
  return (
    <nav className="m-tabs" aria-label={t('Bereiche')}>
      {item('chats', 'chats', 'chat', t('Chats'))}
      {item('postfach', 'arbeit/postfach', 'inbox', t('Postfach'), n)}
      {item('team', 'team', 'team', t('Team'))}
    </nav>
  );
}

/** Kopf der Reiter-Seiten: dein Bild (Profil, Einstellungen) links, Knöpfe rechts, großer Titel darunter. */
function MHead({ s, onMenu, menu, title, sub, right }: { s: State; onMenu: () => void; menu: boolean; title: string; sub?: ReactNode; right?: ReactNode }) {
  const me = useMe(s);
  const upd = useUpdateDot(s);
  return (
    <header className="m-head">
      <div className="m-head-bar">
        <button className={'m-me brand' + (menu ? ' on' : '')} onClick={onMenu} aria-haspopup="menu" aria-expanded={menu} aria-label={t('Profil und Einstellungen')}><Face m={me} size={34} />{upd && <i className="m-upd" aria-label={t('Neue Plush-Version verfügbar')} />}</button>
        <span className="grow" />
        {right}
      </div>
      <h1 className="m-title">{title}</h1>
      {sub && <p className="m-sub">{sub}</p>}
    </header>
  );
}

/* ---------------- Start: Chats ---------------- */
type Row = { key: string; to: string; title: string; preview: string; ts: number; av: ReactNode; asks: number; unread: number; live: boolean; acts: SwipeAct[] };

function chatRows(s: State, seen: Record<string, number>, gone: (id: string) => boolean, admin: boolean): Row[] {
  const asks = openAsks(s);
  const rows: Row[] = [];
  // Ein Eintrag pro Agent, wie die Seitenleiste am Mac. Seine Gespräche erreicht man im Chat über den Stift oben rechts.
  for (const a of s.agents) {
    if (gone(a.id)) continue;
    const look = lookOf(s, a);
    const threads = threadsOf(s, a.id).filter((t) => !gone(t.id));
    const tid = (m: { threadId?: string }) => m.threadId ?? 't_' + a.id;
    const last = [...s.messages].reverse().find((m) => m.agentId === a.id && !m.groupId && m.from !== 'system' && threads.some((t) => t.id === tid(m)));
    const lastThread = last ? threads.find((t) => t.id === tid(last)) : undefined;
    const mine = asks.filter((x) => !x.groupId && x.a.agentId === a.id);
    // Wartet eine Anfrage, führt der Tipp in das Gespräch, in dem sie steht, sonst ins zuletzt offene.
    const askThread = mine.length ? threads.find((t) => t.id === mine[0].threadId) : undefined;
    const to = askThread ? (askThread.main ? 'a/' + a.id : `a/${a.id}/${askThread.id}`) : agentPath(s, a.id);
    const running = look === 'running';
    const text = last ? (last.from === 'user' ? t('Du') + ': ' : '') + short(last.text) : shortRole(a) || a.role;
    rows.push({
      key: a.id, to, title: a.name,
      preview: running ? nowOf(s, a, look) : mine.length ? (mine[0].a.kind === 'question' ? t('Hat eine Frage an dich') : `${t('Wartet auf dein Ja')} · ${mine[0].a.title}`)
        : lastThread && !lastThread.main ? `${lastThread.title}: ${text}` : text,
      ts: Math.max(last?.ts ?? 0, mine[0]?.a.ts ?? 0) || a.createdAt,
      av: <Av a={a} look={look} size={52} />,
      asks: mine.length, unread: unreadOf(s, seen, a.id), live: running, acts: agentActs(a, admin),
    });
  }
  for (const g of s.groups ?? []) {
    const last = [...s.messages].reverse().find((m) => m.groupId === g.id && (m.from === 'agent' || m.from === 'user'));
    const sp = g.live?.speaker ? s.agents.find((a) => a.id === g.live!.speaker) : undefined;
    const who = last && (last.from === 'user' ? t('Du') : s.agents.find((a) => a.id === last.agentId)?.name ?? t('Agent'));
    rows.push({
      key: g.id, to: 'g/' + g.id, title: g.title,
      preview: sp ? t('{name} schreibt …', { name: sp.name }) : last ? `${who}: ${short(last.text)}` : t('Gruppenchat'),
      ts: Math.max(last?.ts ?? 0, g.updatedAt), av: <span className="m-stack"><Stack s={s} g={g} size={26} speaker={g.live?.speaker} /></span>,
      asks: asks.filter((x) => x.groupId === g.id).length, unread: groupUnread(s, seen, g), live: !!sp, acts: [],
    });
  }
  return rows.sort((x, y) => y.ts - x.ts);
}

export function MHome({ s, menu, onMenu }: { s: State; menu: boolean; onMenu: () => void }) {
  const seen = useSeen();
  const gone = usePending();
  const me = useMe(s);
  const [q, setQ] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [group, setGroup] = useState<{ agents: string[]; topic: string } | null>(null);
  const api = useRef<ComposerApi | null>(null);
  const chief = s.agents.find((a) => a.isChief) ?? s.agents[0];
  const target = s.agents.find((a) => a.id === to) ?? chief;
  const asks = openAsks(s);
  const working = s.agents.filter((a) => !gone(a.id) && lookOf(s, a) === 'running');
  const first = me.name && me.name !== 'Du' && me.name !== t('Du') ? me.name.split(/\s+/)[0] : '';
  const admin = s.me?.role !== 'member';
  const rows = chatRows(s, seen, gone, admin);
  const needle = q?.trim().toLowerCase();
  const shown = needle ? rows.filter((r) => (r.title + ' ' + r.preview).toLowerCase().includes(needle)) : rows;
  const days: [string, Row[]][] = [];
  for (const r of shown) { const d = needle ? t('Treffer') : dayOf(r.ts); const last = days[days.length - 1]; if (last && last[0] === d) last[1].push(r); else days.push([d, [r]]); }

  // Begrüßung sagt in einem Satz, was los ist.
  const bits: string[] = [];
  if (working.length) bits.push(working.length === 1 ? t('{name} arbeitet', { name: working[0].name }) : t('{n} Agenten arbeiten', { n: working.length }));
  if (asks.length) bits.push(asks.length === 1 ? t('eine Sache wartet auf dich') : t('{n} Sachen warten auf dich', { n: asks.length === 2 ? t('zwei') : asks.length === 3 ? t('drei') : asks.length }));
  const joined = bits.join(', ');
  const sub = bits.length ? joined[0].toUpperCase() + joined.slice(1) + '.' : s.agents.length > 1 ? t('Alle sind bereit.') : t('Dein Team ist bereit.');

  const send = async (text: string, files: string[], voice?: Voice) => {
    if (!target) return undefined;
    const th = await act(call<ThreadT>('POST', `/agents/${target.id}/threads`, {}));
    if (!th) return undefined;
    const r = await act(call('POST', `/agents/${target.id}/message`, { text, threadId: th.id, ...(files.length ? { files } : {}), ...(voice ? { voice } : {}) }));
    if (r !== undefined) go(`a/${target.id}/${th.id}`);
    return r;
  };

  return (
    <div className="m-screen m-home">
      <div className="m-scroll">
        <MHead s={s} menu={menu} onMenu={onMenu} title={`${hello()}${first ? `, ${first}` : ''}.`} sub={sub}
          right={<>
            <button className="m-ib" onClick={() => setQ(q === null ? '' : null)} aria-label={t('Chats durchsuchen')} aria-pressed={q !== null}><Icon n="search" size={20} /></button>
            <button className="m-ib" onClick={() => api.current?.fill('')} aria-label={t('Neuer Chat')}><Icon n="edit" size={20} /></button>
          </>} />
        {q !== null && (
          <label className="m-search">
            <Icon n="search" size={16} />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Chats durchsuchen')} aria-label={t('Chats durchsuchen')} enterKeyHint="search" />
            <button onClick={() => setQ(null)} aria-label={t('Suche schließen')}><Icon n="x" size={14} /></button>
          </label>
        )}

        {!needle && asks.length > 0 && (
          <section className="m-wait" aria-label={t('Wartet auf dich')}>
            <div className="m-wait-h"><i aria-hidden="true" /><b>{t('Wartet auf dich')}</b><span className="grow" /><button onClick={() => go('arbeit/postfach')}>{t('Postfach')}</button></div>
            {asks.slice(0, 3).map((x) => {
              const a = s.agents.find((y) => y.id === x.a.agentId);
              return (
                <button key={x.a.id} className="m-wait-row" onClick={() => go(chatOf(s, x.a))}>
                  {a ? <Bot color={a.color} seed={a.id} size={32} /> : <span className="m-dot" />}
                  <span className="m-wait-t"><b>{x.a.title}</b><small>{a?.name ?? t('Agent')} · {x.a.kind === 'question' ? t('Frage') : t('Freigabe')}</small></span>
                  <Icon n="chev" size={14} />
                </button>
              );
            })}
            {asks.length > 3 && <button className="m-wait-more" onClick={() => go('arbeit/postfach')}>{t('{n} weitere im Postfach', { n: asks.length - 3 })}</button>}
          </section>
        )}

        {!needle && working.map((a) => (
          <button key={a.id} className="m-live" onClick={() => go(agentPath(s, a.id))}>
            <Av a={a} look="running" size={38} />
            <span className="m-live-t"><span><b>{a.name}</b> {nowOf(s, a, 'running')}</span><i className="m-live-bar" aria-hidden="true" /></span>
          </button>
        ))}

        <div className="m-list">
          {days.map(([d, list]) => (
            <Fragment key={d}>
              <div className="m-day">{d}</div>
              {list.map((r) => (
                <SwipeRow key={r.key} acts={r.acts}><button className={'m-row' + (r.asks || r.unread ? ' unread' : '')} onClick={() => go(r.to)}>
                  {r.av}
                  <span className="m-row-t">
                    <span className="m-row-l1"><b>{r.title}</b><time>{when(r.ts)}</time></span>
                    <span className="m-row-l2"><small className={r.live ? 'live' : r.asks ? 'warn' : ''}>{r.preview}</small>{r.asks ? <em className="m-badge acc">!</em> : r.unread ? <em className="m-badge">{r.unread}</em> : null}</span>
                  </span>
                </button></SwipeRow>
              ))}
            </Fragment>
          ))}
          {!shown.length && <p className="m-empty">{needle ? t('Nichts gefunden für „{q}“.', { q }) : t('Noch keine Chats.')}</p>}
        </div>
      </div>
      {target && (
        <div className="m-dock">
          <G2Composer s={s} agent={target} mode="home" busy={s.live[target.id] !== undefined} api={api} onSend={send} onTarget={setTo} onGroup={(ids, text) => setGroup({ agents: ids, topic: text })} />
        </div>
      )}
      {group && <GroupSheet s={s} preset={group} close={() => setGroup(null)} />}
    </div>
  );
}

/* ---------------- Team und Arbeit ---------------- */
export function MTeam({ s, menu, onMenu }: { s: State; menu: boolean; onMenu: () => void }) {
  const gone = usePending();
  const chief = s.agents.find((a) => a.isChief);
  const team = s.agents.filter((a) => !a.isChief && !gone(a.id));
  const agents = [...(chief ? [chief] : []), ...team.filter((a) => a.pinned), ...team.filter((a) => !a.pinned)];
  const looks = agents.map((a) => lookOf(s, a));
  const nWork = looks.filter((l) => l === 'running').length, nWait = looks.filter((l) => l === 'waiting').length;
  const groups = [...(s.groups ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  const admin = s.me?.role !== 'member';
  const running = s.runs.filter((r) => !r.parentRunId && r.status === 'running').length;
  const today = s.runs.filter((r) => r.startedAt > Date.now() - 864e5).length;
  const meta: Record<string, string> = {
    aufgaben: running ? tn(running, '{n} läuft', '{n} laufen') : '',
    laeufe: today ? t('heute {n}', { n: today }) : '',
    automationen: s.routines.some((r) => r.enabled) ? t('{n} aktiv', { n: s.routines.filter((r) => r.enabled).length }) : '',
    wissen: s.pages?.length ? tn(s.pages.length, '{n} Seite', '{n} Seiten') : '',
  };
  const parts = [tn(agents.length, '{n} Agent', '{n} Agenten')];
  if (nWork) parts.push(nWork === 1 ? t('einer arbeitet') : t('{n} arbeiten', { n: nWork }));
  if (nWait) parts.push(nWait === 1 ? t('einer wartet') : t('{n} warten', { n: nWait }));
  return (
    <div className="m-screen">
      <div className="m-scroll">
        <MHead s={s} menu={menu} onMenu={onMenu} title={t('Team')} sub={parts.join(' · ')}
          right={<button className="m-ib" onClick={() => go('hire')} aria-label={t('Agent einstellen')}><Icon n="plus" size={21} /></button>} />
        <div className="m-group">
          {agents.map((a, i) => {
            const l = looks[i];
            return (
              <SwipeRow key={a.id} acts={agentActs(a, admin)}><button className="m-grow" onClick={() => go(agentPath(s, a.id))}>
                <Av a={a} look={l} size={46} />
                <span className="m-grow-t"><b>{a.name}</b><small className={l === 'running' ? 'live' : l === 'waiting' ? 'warn' : l === 'error' ? 'bad' : ''}>{l === 'idle' ? (a.isChief ? t('bereit, verteilt deine Aufträge') : shortRole(a) ? `${t('bereit')} · ${shortRole(a)}` : t('bereit')) : nowOf(s, a, l)}</small></span>
                <Icon n="chev" size={14} />
              </button></SwipeRow>
            );
          })}
        </div>
        {groups.length > 0 && <>
          <div className="m-gh">{t('Gruppenchats')}</div>
          <div className="m-group">
            {groups.map((g) => (
              <button key={g.id} className="m-grow" onClick={() => go('g/' + g.id)}>
                <span className="m-stack"><Stack s={s} g={g} size={22} speaker={g.live?.speaker} /></span>
                <span className="m-grow-t"><b>{g.title}</b><small>{tn(g.members.length, '{n} Agent', '{n} Agenten')}{g.live ? ' · ' + t('Runde läuft') : ''}</small></span>
                <Icon n="chev" size={14} />
              </button>
            ))}
          </div>
        </>}
        <div className="m-gh">{t('Arbeit')}</div>
        <div className="m-group">
          {ARBEIT.filter(([id]) => id !== 'postfach').map(([id, ic, label]) => (
            <button key={id} className="m-grow plain" onClick={() => go('arbeit/' + id)}>
              <span className="m-grow-ic"><Icon n={ic} size={19} /></span>
              <span className="m-grow-t"><b>{label}</b></span>
              {meta[id] && <span className="m-grow-meta">{meta[id]}</span>}
              <Icon n="chev" size={14} />
            </button>
          ))}
        </div>
        <div className="m-group m-group-solo">
          <button className="m-grow plain acc" onClick={() => go('g/new')}><span className="m-grow-ic"><Icon n="chat" size={19} /></span><span className="m-grow-t"><b>{t('Gruppenchat starten')}</b></span></button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Chat mit einem Agenten ---------------- */
function Back({ to = 'chats', label = t('Zurück') }: { to?: string; label?: string }) {
  return <button className="m-back" onClick={() => go(to)} aria-label={label}><Icon n="chevl" size={22} /></button>;
}

export function MAgentView({ s, agent, rest }: { s: State; agent: AgentT; rest: string[] }) {
  const [, , sub, sub2] = rest;
  const screen = sub === 'screen' && agent.tools.includes('computer');
  const threadId = sub && sub !== 'setup' && sub !== 'screen' ? sub : undefined;
  const panel = sub === 'setup' || sub2 === 'setup';
  const threads = threadsOf(s, agent.id);
  const th = threads.find((t) => t.id === threadId) ?? threads[0];
  const [convos, setConvos] = useState(false);
  useEffect(() => { if (threadId && s.threads && !s.threads.some((t) => t.id === threadId)) go('a/' + agent.id); }, [threadId, s.threads?.length]);
  useEffect(() => { setConvos(false); rememberThread(agent.id, th.id); }, [th.id]);
  const base = `a/${agent.id}${th.main ? '' : '/' + th.id}`;
  const togglePanel = () => go(panel ? base : th.main ? `a/${agent.id}/setup` : `${base}/setup`);
  const convoRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useModal(convoRef, convos, () => setConvos(false));
  useModal(panelRef, panel, togglePanel);
  const look = lookOf(s, agent);
  return (
    <div className="m-screen m-chat">
      <header className="m-bar">
        <Back label={t('Zurück zu den Chats')} />
        <button className="m-who" onClick={togglePanel} aria-label={t('Details zu {name}', { name: agent.name })} aria-expanded={panel}>
          <Av a={agent} look={look} size={40} />
          <span className="m-who-t"><b>{agent.name}</b><small className={look === 'waiting' ? 'warn' : ''}>{th.main ? '' : th.title + ' · '}{STL[look]}</small></span>
        </button>
        {agent.tools.includes('computer') && <button className="m-ib" onClick={() => go(screen ? base : `a/${agent.id}/screen`)} aria-label={screen ? t('Zurück zum Chat') : t('Rechner von {name}', { name: agent.name })}><Icon n={screen ? 'chat' : 'laptop'} size={19} /></button>}
        <button className="m-ib" onClick={() => setConvos(true)} aria-haspopup="dialog" aria-label={t('Gespräche mit {name}, neues Gespräch', { name: agent.name })}><Icon n="edit" size={19} /></button>
      </header>
      {screen ? <div className="g2-screen m-fill"><Suspense fallback={null}><Screen s={s} agent={agent} /></Suspense></div>
        : <div className={`g2-chatbox m-fill c-${agent.isChief ? 'chief' : agent.color}`}><Chat s={s} agent={agent} threadId={th.id} key={th.id} g2={(c) => <G2Composer s={s} agent={agent} mode="chat" {...c} />} /></div>}
      {convos && (
        <div className="convo-veil" onClick={(e) => e.target === e.currentTarget && setConvos(false)}>
          <div className="convo-sheet" role="dialog" aria-modal="true" aria-label={t('Gespräche mit {name}', { name: agent.name })} ref={convoRef} tabIndex={-1}>
            <i className="convo-grip" aria-hidden="true" />
            <button className="btn convo-new" onClick={() => { setConvos(false); void newThread(agent.id); }}><Icon n="plus" size={15} />{t('Neues Gespräch')}</button>
            <ThreadTree s={s} agent={agent} current={th.id} />
          </div>
        </div>
      )}
      {panel && (
        <div className="m-sheet-veil" onClick={(e) => e.target === e.currentTarget && togglePanel()}>
          <div className="m-sheet" role="dialog" aria-modal="true" aria-label={t('Details zu {name}', { name: agent.name })} ref={panelRef} tabIndex={-1}>
            <div className="m-sheet-top"><i className="m-grip" aria-hidden="true" /><button className="m-done" onClick={togglePanel}>{t('Fertig')}</button></div>
            <div className="m-sheet-body g2-drawer"><AgentPanel s={s} agent={agent} close={togglePanel} key={agent.id} /></div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Blatt als echtes Modal: Fokus hinein, alles dahinter inert (auch für VoiceOver nicht erreichbar),
 * Escape schließt, danach Fokus zurück auf den Auslöser.
 */
function useModal(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const back = document.activeElement as HTMLElement | null;
    const off: Element[] = [];
    for (let n: Element | null = el.parentElement ?? el; n && n !== document.body; n = n.parentElement) {
      for (const sib of Array.from(n.parentElement?.children ?? [])) {
        if (sib !== n && !sib.hasAttribute('inert') && sib.tagName !== 'SCRIPT') { sib.setAttribute('inert', ''); off.push(sib); }
      }
    }
    el.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    addEventListener('keydown', key);
    return () => { removeEventListener('keydown', key); off.forEach((x) => x.removeAttribute('inert')); back?.focus?.({ preventScroll: true }); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
}

/* ---------------- Gruppenchat ---------------- */
export function MGroupView({ s, g }: { s: State; g: GroupT }) {
  const [edit, setEdit] = useState(false);
  const n = g.members.filter((m) => s.agents.some((a) => a.id === m.agentId)).length;
  const sp = g.live?.speaker ? s.agents.find((a) => a.id === g.live!.speaker) : undefined;
  return (
    <div className="m-screen m-chat">
      <header className="m-bar">
        <Back label={t('Zurück zu den Chats')} />
        <button className="m-who" onClick={() => setEdit(true)} aria-label={t('Gruppenchat bearbeiten')}>
          <span className="m-stack"><Stack s={s} g={g} size={22} speaker={g.live?.speaker} /></span>
          <span className="m-who-t"><b>{g.title}</b><small>{sp ? t('{name} schreibt', { name: sp.name }) : g.live ? t('Runde läuft') : tn(n, '{n} Agent', '{n} Agenten')}</small></span>
        </button>
        <button className="m-ib" onClick={() => setEdit(true)} aria-label={t('Mitglieder, Rollen und Thema')}><Icon n="gear" size={19} /></button>
      </header>
      <div className="g2-chatbox g2-group m-fill"><GroupView s={s} g={g} key={g.id} /></div>
      {edit && <GroupSheet s={s} g={g} close={() => setEdit(false)} />}
    </div>
  );
}

/* ---------------- Alle übrigen Seiten (Postfach, Arbeit, Einstellungen …) ---------------- */
/** Bettet eine bestehende Seite ein. Mit Reiter (Postfach) ohne Zurück, sonst mit Zurück-Pfeil oben links. */
export function MPage({ s, tab, back, menu, onMenu, children }: { s: State; tab?: MTab; back?: string; menu: boolean; onMenu: () => void; children: ReactNode }) {
  const me = useMe(s);
  const upd = useUpdateDot(s);
  return (
    <div className={'m-screen m-page' + (tab ? ' has-tab' : '')}>
      <div className="m-scroll">
        {tab ? <button className={'m-me m-float brand' + (menu ? ' on' : '')} onClick={onMenu} aria-haspopup="menu" aria-expanded={menu} aria-label={t('Profil und Einstellungen')}><Face m={me} size={34} />{upd && <i className="m-upd" aria-label={t('Neue Plush-Version verfügbar')} />}</button>
          : <span className="m-float"><Back to={back} /></span>}
        {children}
      </div>
    </div>
  );
}

/** Zurück-Ziel einer schmalen Seite. Ein Lauf geht dahin zurück, woher man kam (Aufgaben, Chat, Aktivität …);
 *  Unterseiten (eine Wissensseite, ein Einstellungsbereich) zu ihrer Liste; Arbeit gehört zum Team, der Rest zu den Chats. */
export const backOf = (route: string, arg?: string, sub?: string, prev?: string) => {
  if (route === 'runs') return arg && arg !== 'statistik' ? (prev && !prev.startsWith('runs') ? prev : 'arbeit/laeufe') : 'team';
  if (route === 'arbeit') return arg === 'postfach' ? 'chats' : sub ? 'arbeit/' + arg : 'team';
  if (route === 'settings') return arg ? 'settings' : 'chats';
  if (route === 'verwaltung') return arg && !['mitglieder', 'verbindungen', 'tresor'].includes(arg) ? 'settings' : 'chats';
  return 'chats';
};
export const tabOf = (route: string, arg?: string): MTab | undefined => (route === 'chats' || route === 'home' ? 'chats' : route === 'team' ? 'team' : route === 'arbeit' && (arg === 'postfach' || arg === 'freigaben') ? 'postfach' : undefined);

/* ---------------- Übergänge zwischen Seiten (wie in iOS) ---------------- */
/** Art des Seitenwechsels: tiefer hinein schiebt von rechts, zurück schiebt nach rechts weg, zwischen Reitern blendet über. */
export type NavKind = 'push' | 'pop' | 'fade' | null;
const isTab = (r: string[]) => !r[0] || r[0] === 'chats' || r[0] === 'home' || r[0] === 'team' || (r[0] === 'arbeit' && (r[1] === 'postfach' || r[1] === 'freigaben'));
/** Seite ohne Blätter und Dialoge: a/<id>/setup ist das Agent-Blatt über demselben Chat. */
const screenOf = (r: string[]) => (r[0] === 'a' ? ['a', r[1], r[2] === 'setup' || r[2] === 'screen' ? '' : r[2] ?? ''].join('/') : r.slice(0, 3).join('/'));
export function navKind(prev: string[], next: string[]): NavKind {
  // Dialoge (Agent einstellen, Gruppenchat anlegen) haben eigene Animationen; der erste Sprung von „#/“ auch nicht.
  if (!prev[0] || next[0] === 'hire' || prev[0] === 'hire' || (next[0] === 'g' && next[1] === 'new') || (prev[0] === 'g' && prev[1] === 'new')) return null;
  if (screenOf(prev) === screenOf(next)) return null;
  const dp = isTab(prev) ? 0 : 1, dn = isTab(next) ? 0 : 1;
  if (dn > dp) return 'push';
  if (dn < dp) return 'pop';
  // Gleiche Ebene: anderes Gespräch, anderer Agent oder anderer Reiter.
  return 'fade';
}

/* ---------------- Vom linken Rand zurückwischen (wie in iOS) ---------------- */
/** Nächster Seitenwechsel ohne View Transition: Das Wischen hat die Seite schon selbst weggeschoben. */
let quiet = false;
export const takeQuiet = () => { const q = quiet; quiet = false; return q; };

/**
 * Wisch vom linken Rand: Die Seite folgt dem Finger, darunter liegt schon die vorige Seite (leicht versetzt und abgedunkelt,
 * wird beim Ziehen heller). Loslassen nach gut einem Drittel oder mit Schwung führt zurück, sonst federt sie zurück.
 * Die Bewegung läuft direkt am DOM (Refs), damit beim Ziehen nichts neu gerendert wird. Nur transform und opacity
 * ändern sich, das schafft der Compositor ohne Neuzeichnen (filter würde jedes Bild neu malen).
 * routeKey: aktuelle Adresse. Nach dem Zurückwischen bleibt die alte Seite draußen liegen, bis die neue gerendert ist,
 * sonst springt der Chat für einen Moment zurück ins Bild.
 */
export function useSwipeBack(enabled: boolean, back: string, routeKey: string) {
  const top = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const live = useRef({ enabled, back });
  live.current = { enabled, back };
  const leaving = useRef(false);
  // Zeigen und Verstecken der Unterlage läuft direkt über Klassen, nicht über React-State: Sonst zeichnete schon
  // das Aufsetzen des Fingers die ganze App neu.
  const setShown = (on: boolean) => {
    if (on) nodes.current = [top.current, under.current, shade.current];
    const [t, u] = on ? [top.current, under.current] : nodes.current;
    t?.classList.toggle('dragging', on); u?.classList.toggle('show', on);
  };
  const clear = (el: HTMLElement | null) => { if (el) { el.style.transition = ''; el.style.transform = ''; el.style.opacity = ''; } };
  // Die Knoten vom Beginn der Geste merken: Nach dem Zurückwischen ist die Unterlage die Seite selbst und hängt nicht mehr an under.
  const nodes = useRef<(HTMLElement | null)[]>([]);
  const clearTop = () => { for (const el of [top.current, under.current, shade.current, ...nodes.current]) clear(el); };
  // Neue Seite ist da: alte Verschiebung weg und die Unterlage abbauen, noch bevor der Browser malt.
  useLayoutEffect(() => {
    if (!leaving.current) return;
    leaving.current = false;
    clearTop();
    setShown(false);
  }, [routeKey]);
  useEffect(() => {
    let x0 = -1, y0 = 0, dx = 0, on = false, lastX = 0, lastT = 0, v = 0, busy = false, raf = 0;
    const W = () => window.innerWidth || 375;
    const ease = (anim: boolean, prop: string) => (anim ? `${prop} 0.3s cubic-bezier(0.32, 0.72, 0, 1)` : 'none');
    const paint = (x: number, anim: boolean) => {
      const p = Math.min(1, Math.max(0, x / W()));
      if (top.current) { top.current.style.transition = ease(anim, 'transform'); top.current.style.transform = `translate3d(${x}px, 0, 0)`; }
      if (under.current) { under.current.style.transition = ease(anim, 'transform'); under.current.style.transform = `translate3d(${-28 * (1 - p)}%, 0, 0)`; }
      if (shade.current) { shade.current.style.transition = ease(anim, 'opacity'); shade.current.style.opacity = String(1 - p); }
    };
    const start = (e: TouchEvent) => {
      x0 = -1;
      if (busy || !live.current.enabled || e.touches.length !== 1) return;
      // Offene Blätter und Dialoge haben Vorrang.
      if (document.querySelector('.m-sheet-veil, .convo-veil, .sheet-veil, .hd-veil, .g2-palette, .wsm')) return;
      const t = e.touches[0];
      if (t.clientX > 24) return;
      x0 = t.clientX; y0 = t.clientY; dx = 0; on = false; lastX = x0; lastT = e.timeStamp; v = 0;
      // Die Seite darunter schon beim Aufsetzen bauen, nicht erst beim ersten Ziehen: Das Rendern kostet sonst die ersten Bilder.
      setShown(true);
    };
    const move = (e: TouchEvent) => {
      if (x0 < 0) return;
      const t = e.touches[0];
      dx = Math.max(0, t.clientX - x0);
      if (!on) {
        if (Math.abs(t.clientY - y0) > 12 && Math.abs(t.clientY - y0) > dx) { x0 = -1; setShown(false); return; }
        if (dx < 8) return;
        on = true;
      }
      e.preventDefault();
      const dt = e.timeStamp - lastT;
      if (dt > 0) v = (t.clientX - lastX) / dt;
      lastX = t.clientX; lastT = e.timeStamp;
      // Ein Bild pro Frame, egal wie viele Touch-Ereignisse kommen.
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(dx, false); });
    };
    const end = () => {
      if (x0 < 0) return;
      x0 = -1;
      // Ein noch ausstehendes Bild würde sonst die Loslass-Animation überschreiben.
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (!on) { setShown(false); return; }
      on = false;
      const back_ = dx > W() * 0.35 || v > 0.45;
      busy = true;
      paint(back_ ? W() : 0, true);
      const el = top.current;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        el?.removeEventListener('transitionend', onEnd);
        busy = false;
        if (back_) {
          // Alte Seite bleibt außerhalb des Bildschirms, bis die neue Adresse gerendert ist (useLayoutEffect oben).
          leaving.current = true;
          quiet = true;
          go(live.current.back);
          // Falls sich die Adresse doch nicht ändert: nicht für immer verschoben lassen.
          setTimeout(() => { if (leaving.current) { leaving.current = false; quiet = false; clearTop(); setShown(false); } }, 600);
        } else { clearTop(); setShown(false); }
      };
      const onEnd = (ev: TransitionEvent) => { if (ev.target === el && ev.propertyName === 'transform') finish(); };
      el?.addEventListener('transitionend', onEnd);
      setTimeout(finish, 340);
    };
    addEventListener('touchstart', start, { passive: true });
    addEventListener('touchmove', move, { passive: false });
    addEventListener('touchend', end);
    addEventListener('touchcancel', end);
    return () => { if (raf) cancelAnimationFrame(raf); removeEventListener('touchstart', start); removeEventListener('touchmove', move); removeEventListener('touchend', end); removeEventListener('touchcancel', end); };
  }, []);
  return { top, under, shade };
}

/* ---------------- Zeile seitlich wischen (wie in iOS-Mail) ---------------- */
export type SwipeAct = { label: string; icon: string; tone?: 'bad' | 'acc'; run: () => void };
/** Es ist immer höchstens eine Zeile offen. */
let closeOpen: (() => void) | null = null;

/**
 * Nach links wischen zeigt die Aktionen rechts, ganz durchwischen führt die letzte (rote) direkt aus.
 * Antippen einer offenen Zeile schließt sie nur. Bewegung direkt am DOM, damit beim Ziehen nichts neu rendert.
 */
export function SwipeRow({ acts, children }: { acts: SwipeAct[]; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const open = useRef(false);
  const actsRef = useRef(acts);
  actsRef.current = acts;
  const AW = 78;
  useEffect(() => {
    const el = box.current, f = face.current;
    if (!el || !f || !acts.length) return;
    let x0 = -1, y0 = 0, dx = 0, base = 0, on = false;
    const reveal = () => actsRef.current.length * AW;
    const set = (x: number, anim: boolean) => {
      f.style.transition = anim ? 'transform 0.28s cubic-bezier(0.32, 0.72, 0, 1)' : 'none';
      f.style.transform = x ? `translate3d(${x}px, 0, 0)` : '';
      el.classList.toggle('swiping', x !== 0);
      // Ganz durchgewischt: die rote Aktion wächst über die ganze Breite.
      el.classList.toggle('full', -x > el.offsetWidth * 0.62);
    };
    const close = () => { open.current = false; set(0, true); if (closeOpen === close) closeOpen = null; };
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1 || e.touches[0].clientX < 24) { x0 = -1; return; } // Rand gehört dem Zurückwischen
      if (closeOpen && closeOpen !== close) closeOpen();
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; on = false; base = open.current ? -reveal() : 0;
    };
    const move = (e: TouchEvent) => {
      if (x0 < 0) return;
      const t = e.touches[0];
      dx = t.clientX - x0;
      if (!on) {
        if (Math.abs(t.clientY - y0) > 10 && Math.abs(t.clientY - y0) > Math.abs(dx)) { x0 = -1; return; }
        if (Math.abs(dx) < 10) return;
        on = true;
      }
      e.preventDefault();
      let x = Math.min(0, base + dx);
      // Über die Aktionen hinaus gebremst, außer man zieht weit (Durchwischen).
      const r = reveal();
      if (-x > r && -x < el.offsetWidth * 0.5) x = -(r + (-x - r) * 0.6);
      requestAnimationFrame(() => set(x, false));
    };
    const end = () => {
      if (x0 < 0) return;
      x0 = -1;
      if (!on) return;
      on = false;
      const x = Math.min(0, base + dx), r = reveal();
      if (-x > el.offsetWidth * 0.62) {
        const last = actsRef.current[actsRef.current.length - 1];
        set(-el.offsetWidth, true);
        setTimeout(() => { last?.run(); f.style.transition = 'none'; set(0, false); open.current = false; }, 240);
        return;
      }
      if (-x > r / 2) { open.current = true; set(-r, true); closeOpen = close; } else close();
    };
    // Klick auf eine offene Zeile schließt sie, statt den Chat zu öffnen.
    const click = (e: MouseEvent) => { if (open.current && f.contains(e.target as Node)) { e.preventDefault(); e.stopPropagation(); close(); } };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    el.addEventListener('click', click, true);
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); el.removeEventListener('click', click, true); if (closeOpen === close) closeOpen = null; };
  }, [acts.length]);
  if (!acts.length) return <>{children}</>;
  return (
    <div className="m-swipe" ref={box}>
      <div className="m-swipe-acts">
        {acts.map((a, i) => (
          <button key={a.label} className={'m-swipe-act' + (a.tone ? ' ' + a.tone : '') + (i === acts.length - 1 ? ' last' : '')} onClick={() => { closeOpen?.(); a.run(); }}>
            <Icon n={a.icon} size={19} /><span>{a.label}</span>
          </button>
        ))}
      </div>
      <div className="m-swipe-face" ref={face}>{children}</div>
    </div>
  );
}

/** Wischaktionen für einen Agenten: Anheften und Entlassen (mit Rückgängig). Koordination und Nicht-Admins: nichts. */
export function agentActs(a: AgentT, admin: boolean): SwipeAct[] {
  if (a.isChief || !admin) return [];
  return [
    { label: a.pinned ? t('Lösen') : t('Anheften'), icon: 'pin', run: () => void act(call('PATCH', `/agents/${a.id}`, { pinned: !a.pinned })) },
    { label: t('Entlassen'), icon: 'trash', tone: 'bad', run: () => softDelete(a.id, `/agents/${a.id}`, t('„{name}“', { name: a.name })) },
  ];
}

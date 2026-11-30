/**
 * Start page on the iPhone (and in any narrow window), modelled on the Rerun app:
 * only the chats. At the top your profile picture (menu with profile and Plush), the bell (inbox) and „+“,
 * at the bottom the search that filters the list. Everything else is in the profile menu.
 */
import { useEffect, useRef, useState } from 'react';
import { ago, agoShort, currentStep, openAsks, statusOf, type AgentT, type GroupT, type State } from './api';
import { Bot, Icon } from './ui';
import { go, unreadOf, useSeen } from './bus';
import { Face, useMe } from './members';
import { groupUnread, plain, Stack } from './groups';
import { openTask } from './task';
import { agentPath } from './threads';
import './home.css';
import { t } from './i18n';

/** Narrow enough for the phone view (like the media queries in mobile.css). */
export const NARROW = '(max-width: 860px)';
export function useNarrow() {
  const [n, setN] = useState(() => matchMedia(NARROW).matches);
  useEffect(() => { const m = matchMedia(NARROW); const f = () => setN(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return n;
}

type Row = { key: string; to: string; name: string; sub: string; live: boolean; ts?: number; asks: number; unread: number; av: React.ReactNode; tone?: string };

const short = (t: string) => plain(t).replace(/\[\[Antworten:[^\]]*\]\]/g, '').slice(0, 90);

function agentRow(s: State, seen: Record<string, number>, a: AgentT): Row {
  const st = statusOf(s, a.id);
  const last = [...s.messages].reverse().find((m) => m.agentId === a.id && m.from !== 'system' && !m.groupId);
  const mine = openAsks(s).filter((x) => !x.groupId && x.a.agentId === a.id);
  // If an approval or question is waiting, the tap leads into the conversation it is in.
  // Otherwise back into the last open conversation (threads.tsx), not always the main conversation.
  const to = mine.length ? (!(s.threads ?? []).find((t) => t.id === mine[0].threadId)?.main ? `a/${a.id}/${mine[0].threadId}` : 'a/' + a.id) : agentPath(s, a.id);
  const sub = st === 'running' ? currentStep(s, a.id) ?? t('arbeitet …') : st === 'waiting' ? t('wartet auf dich') : last ? (last.from === 'user' ? t('Du') + ': ' : '') + short(last.text) : a.role;
  return { key: a.id, to, name: a.name, sub, live: st !== 'idle', ts: st === 'idle' ? last?.ts : undefined, asks: mine.length, unread: unreadOf(s, seen, a.id), av: <Bot color={a.color} seed={a.id} status={st} size={46} />, tone: a.color };
}

function groupRow(s: State, seen: Record<string, number>, g: GroupT): Row {
  const sp = g.live?.speaker ? s.agents.find((a) => a.id === g.live!.speaker) : undefined;
  const last = [...s.messages].reverse().find((m) => m.groupId === g.id && (m.from === 'agent' || m.from === 'user'));
  const who = last && (last.from === 'user' ? t('Du') : s.agents.find((a) => a.id === last.agentId)?.name ?? 'Agent');
  const sub = sp ? t('{name} schreibt …', { name: sp.name }) : last ? `${who}: ${short(last.text)}` : t('Gruppenchat');
  return { key: g.id, to: 'g/' + g.id, name: g.title, sub, live: !!sp, ts: sp ? undefined : last?.ts, asks: openAsks(s).filter((x) => x.groupId === g.id).length, unread: groupUnread(s, seen, g), av: <Stack s={s} g={g} size={30} speaker={g.live?.speaker} /> };
}

export function Home({ s, menuOpen, onMenu }: { s: State; menuOpen: boolean; onMenu: () => void }) {
  const seen = useSeen();
  const me = useMe(s);
  const [q, setQ] = useState('');
  const [add, setAdd] = useState(false);
  const addRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!add) return;
    const f = (e: Event) => { if (!addRef.current?.contains(e.target as Node)) setAdd(false); };
    addEventListener('pointerdown', f);
    return () => removeEventListener('pointerdown', f);
  }, [add]);

  const chief = s.agents.find((a) => a.isChief);
  const team = s.agents.filter((a) => !a.isChief);
  const agents = [...(chief ? [chief] : []), ...team.filter((a) => a.pinned), ...team.filter((a) => !a.pinned)];
  const groups = [...(s.groups ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  const rows = [...agents.map((a) => agentRow(s, seen, a)), ...groups.map((g) => groupRow(s, seen, g))];
  const shown = q.trim() ? rows.filter((r) => (r.name + ' ' + r.sub).toLowerCase().includes(q.trim().toLowerCase())) : rows;
  const open = s.approvals.filter((a) => a.status === 'open').length;
  const pick = (f: () => void) => { setAdd(false); f(); };

  return (
    <div className="home">
      <header className="home-top">
        <button className={'home-me brand' + (menuOpen ? ' on' : '')} onClick={onMenu} aria-haspopup="menu" aria-expanded={menuOpen} aria-label={t('Profil und Plush')}><Face m={me} size={44} /></button>
        <span className="grow" />
        <button className="home-btn" onClick={() => go('arbeit/postfach')} aria-label={open ? t('Postfach, {n} offen', { n: open }) : t('Postfach')}>
          <Icon n="bell" size={20} />{open > 0 && <em className="home-badge">{open}</em>}
        </button>
        <div className="home-add" ref={addRef}>
          <button className={'home-btn' + (add ? ' on' : '')} onClick={() => setAdd(!add)} aria-haspopup="menu" aria-expanded={add} aria-label={t('Neu')}><Icon n="plus" size={20} /></button>
          {add && (
            <div className="home-pop" role="menu">
              <button role="menuitem" onClick={() => pick(openTask)}><Icon n="target" size={16} /><span>{t('Neue Aufgabe')}</span></button>
              <button role="menuitem" onClick={() => pick(() => go('hire'))}><Icon n="user" size={16} /><span>{t('Agent einstellen')}</span></button>
              <button role="menuitem" onClick={() => pick(() => go('g/new'))}><Icon n="chat" size={16} /><span>{t('Gruppenchat starten')}</span></button>
            </div>
          )}
        </div>
      </header>

      <ul className="home-list">
        {shown.map((r) => (
          <li key={r.key}>
            <button className={'home-row' + (r.asks || r.unread ? ' unread' : '')} onClick={() => go(r.to)}>
              <span className="home-av">{r.av}{r.asks ? <em className="av-badge ask">{r.asks}</em> : r.unread ? <em className="av-badge">{r.unread}</em> : null}</span>
              <span className="home-t">
                <span className="home-l1"><b>{r.name}</b>{r.ts ? <time>{agoShort(r.ts)}</time> : null}</span>
                <small className={(r.live ? 'live' : '') + (r.asks ? ' warn' : '')}>{r.sub}</small>
              </span>
            </button>
          </li>
        ))}
        {!shown.length && <li className="home-empty">{t('Nichts gefunden für „{q}“.', { q })}</li>}
      </ul>

      <label className="home-search">
        <Icon n="search" size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Suche')} aria-label={t('Chats durchsuchen')} enterKeyHint="search" />
        {q && <button onClick={() => setQ('')} aria-label={t('Suche leeren')}><Icon n="x" size={14} /></button>}
      </label>
    </div>
  );
}

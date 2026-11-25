import { useLayoutEffect, useRef, useState } from 'react';
import { call, ago, threadsOf, threadOf, type State, type AgentT, type ThreadT } from './api';
import { Icon } from './ui';
import { go, act, toast } from './bus';
import { assemble } from './pixels';

/** A new conversation this browser asked for; its tab assembles from pixels when it shows up. */
let expected: { agentId: string; at: number } | null = null;
export function newThread(agentId: string, body: { title?: string } = {}) {
  expected = { agentId, at: Date.now() };
  return act(call<ThreadT>('POST', `/agents/${agentId}/threads`, body)).then((t) => { if (t) go(`a/${agentId}/${t.id}`); else expected = null; return t; });
}

/** Conversations with one agent: the main chat, your own topics and one per automation. */
export function ThreadList({ s, agent, current }: { s: State; agent: AgentT; current: string }) {
  const [edit, setEdit] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const threads = threadsOf(s, agent.id);
  const cur = [...s.runs].reverse().find((r) => r.agentId === agent.id && (r.status === 'running' || r.status === 'waiting'));
  const busyIn = s.live[agent.id] !== undefined && cur ? threadOf(cur) : null;
  const waitIn = new Set(s.approvals.filter((a) => a.agentId === agent.id && a.status === 'open').map((a) => { const r = s.runs.find((x) => x.id === a.runId); return r ? threadOf(r) : ''; }));
  const of = (t: ThreadT) => s.messages.filter((m) => m.agentId === agent.id && threadOf(m) === t.id && m.from !== 'system');
  const open = (t: ThreadT) => go(`a/${agent.id}${t.main ? '' : '/' + t.id}`);
  const list = useRef<HTMLDivElement>(null);
  const newBtn = useRef<HTMLButtonElement>(null);
  const known = useRef<Set<string> | null>(null);
  useLayoutEffect(() => {
    const ids = new Set(threads.map((t) => t.id));
    const before = known.current;
    known.current = ids;
    if (!before || !expected || expected.agentId !== agent.id || Date.now() - expected.at > 10000) return;
    const fresh = threads.find((t) => !before.has(t.id) && !t.routineId && !t.main);
    if (!fresh) return;
    expected = null;
    const el = list.current?.querySelector<HTMLElement>(`[data-thr="${fresh.id}"]`);
    if (el) assemble(el, newBtn.current?.getBoundingClientRect());
  });
  const rename = (t: ThreadT, v: string) => { setEdit(null); if (v.trim() && v.trim() !== t.title) act(call('PATCH', `/threads/${t.id}`, { title: v.trim() })); };
  const del = (t: ThreadT) => {
    if (sure !== t.id) return setSure(t.id);
    setSure(null);
    act(call<{ cleared?: boolean }>('DELETE', `/threads/${t.id}`)).then((r) => {
      if (!r) return;
      toast(r.cleared ? `Verlauf von „${t.title}“ geleert.` : `„${t.title}“ gelöscht.`);
      if (t.id === current && !t.main) go('a/' + agent.id);
    });
  };
  // Newest or most recently active on top, the main conversation included: a new one lands at the very top.
  const mine = threads.filter((t) => !t.routineId).sort((a, b) => b.updatedAt - a.updatedAt);
  const auto = threads.filter((t) => t.routineId);
  const item = (t: ThreadT) => {
    const on = t.id === current;
    const ms = of(t);
    const n = ms.length;
    const last = ms.at(-1)?.ts;
    return (
      <div key={t.id} data-thr={t.id} className={'thr' + (on ? ' on' : '')} onMouseLeave={() => sure === t.id && setSure(null)}>
        {edit === t.id ? (
          <input autoFocus className="thr-edit" defaultValue={t.title} maxLength={80} aria-label="Gespräch umbenennen"
            onBlur={(e) => rename(t, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEdit(null); }} />
        ) : (
          <button className="thr-main" onClick={() => open(t)} onDoubleClick={() => setEdit(t.id)} aria-current={on ? 'page' : undefined} title={t.main ? 'Bekommt auch Übergaben von Kollegen · Doppelklick zum Umbenennen' : 'Doppelklick zum Umbenennen'}>
            <Icon n={t.main ? 'chat' : t.routineId ? 'clock' : 'dot'} size={14} />
            <span className="thr-t"><b>{t.title}</b><small>{busyIn === t.id ? <em className="live">arbeitet …</em> : waitIn.has(t.id) ? <em className="warn">wartet auf dich</em> : n ? `${n} ${n === 1 ? 'Nachricht' : 'Nachrichten'}${last ? ' · ' + ago(last).replace('vor ', '') : ''}` : 'leer'}</small></span>
          </button>
        )}
        {edit !== t.id && (
          <span className="thr-act">
            <button className="mini" title="Umbenennen" aria-label={`„${t.title}“ umbenennen`} onClick={() => setEdit(t.id)}><Icon n="edit" size={13} /></button>
            {(!t.main || n > 0 || t.hasSession) && (
              <button className={'mini' + (sure === t.id ? ' danger' : '')}
                title={sure === t.id ? (t.main ? 'Noch einmal klicken: Verlauf leeren' : 'Noch einmal klicken zum Löschen') : t.main ? 'Verlauf leeren (das Hauptgespräch bleibt, weil es Übergaben bekommt)' : 'Löschen'}
                aria-label={t.main ? `Verlauf von „${t.title}“ leeren` : `„${t.title}“ löschen`} onClick={() => del(t)}>
                {sure === t.id ? <small>{t.main ? 'Leeren?' : 'Löschen?'}</small> : <Icon n="trash" size={13} />}
              </button>
            )}
          </span>
        )}
      </div>
    );
  };
  return (
    <aside className="threads" aria-label="Gespräche">
      <button ref={newBtn} className="btn ghost small thr-new" onClick={() => newThread(agent.id)}><Icon n="plus" size={14} />Neues Gespräch</button>
      <div className="thr-list" ref={list}>
        {mine.map(item)}
        {auto.length > 0 && <><div className="thr-label">Automationen</div>{auto.map(item)}</>}
      </div>
      <p className="thr-hint">Jedes Gespräch hat sein eigenes Gedächtnis. Das Wissen teilen alle.</p>
    </aside>
  );
}

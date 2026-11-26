import { useLayoutEffect, useRef, useState } from 'react';
import { call, ago, threadsOf, threadOf, type State, type AgentT, type ThreadT } from './api';
import { Icon } from './ui';
import { go, act, toast } from './bus';

/** A new conversation this browser asked for; its row unfolds gently when it shows up. */
let expected: { agentId: string; at: number } | null = null;
// Ein Doppelklick auf „Neues Gespräch“ legt nur eins an.
let creating = false;
export function newThread(agentId: string, body: { title?: string } = {}) {
  if (creating) return Promise.resolve(undefined);
  creating = true;
  expected = { agentId, at: Date.now() };
  return act(call<ThreadT>('POST', `/agents/${agentId}/threads`, body)).then((t) => { if (t) go(`a/${agentId}/${t.id}`); else expected = null; return t; }).finally(() => { creating = false; });
}

/** Gespräche eines Agenten als Baum unter ihm in der Seitenleiste: Hauptgespräch, eigene Themen, eins je Automation. */
export function ThreadTree({ s, agent, current }: { s: State; agent: AgentT; current: string }) {
  const [edit, setEdit] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const threads = threadsOf(s, agent.id);
  const cur = [...s.runs].reverse().find((r) => r.agentId === agent.id && (r.status === 'running' || r.status === 'waiting'));
  const busyIn = s.live[agent.id] !== undefined && cur ? threadOf(cur) : null;
  const waitIn = new Set(s.approvals.filter((a) => a.agentId === agent.id && a.status === 'open').map((a) => { const r = s.runs.find((x) => x.id === a.runId); return r ? threadOf(r) : ''; }));
  const of = (t: ThreadT) => s.messages.filter((m) => m.agentId === agent.id && threadOf(m) === t.id && m.from !== 'system');
  const open = (t: ThreadT) => go(`a/${agent.id}${t.main ? '' : '/' + t.id}`);
  const [fresh, setFresh] = useState<string | null>(null);
  const known = useRef<Set<string> | null>(null);
  useLayoutEffect(() => {
    const ids = new Set(threads.map((t) => t.id));
    const before = known.current;
    known.current = ids;
    if (!before || !expected || expected.agentId !== agent.id || Date.now() - expected.at > 10000) return;
    const added = threads.find((t) => !before.has(t.id) && !t.routineId && !t.main);
    if (!added) return;
    expected = null;
    setFresh(added.id);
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
  // Leere Nebengespräche bleiben unsichtbar, solange sie nicht offen sind; „Neues Gespräch“ nimmt dann so eins wieder auf, statt das nächste anzulegen.
  const empty = (t: ThreadT) => !t.main && !t.routineId && !t.hasSession && of(t).length === 0;
  const blank = threads.find(empty);
  const mine = threads.filter((t) => !t.routineId && (!empty(t) || t.id === current)).sort((a, b) => b.updatedAt - a.updatedAt);
  const auto = threads.filter((t) => t.routineId);
  const item = (t: ThreadT) => {
    const on = t.id === current;
    const ms = of(t);
    const n = ms.length;
    const last = ms.at(-1)?.ts;
    return (
      <div key={t.id} data-thr={t.id} className={'thr' + (on ? ' on' : '') + (fresh === t.id ? ' in' : '')} onAnimationEnd={(e) => { if (e.target === e.currentTarget) setFresh(null); }} onMouseLeave={() => sure === t.id && setSure(null)}>
        {edit === t.id ? (
          <input autoFocus className="thr-edit" defaultValue={t.title} maxLength={80} aria-label="Gespräch umbenennen"
            onBlur={(e) => rename(t, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); (e.target as HTMLInputElement).value = t.title; setEdit(null); } }} />
        ) : (
          <button className="thr-main" onClick={() => open(t)} onDoubleClick={() => setEdit(t.id)} aria-current={on ? 'page' : undefined} title={t.main ? 'Bekommt auch Übergaben von Kollegen · Doppelklick zum Umbenennen' : 'Doppelklick zum Umbenennen'}>
            {t.routineId && <Icon n="clock" size={12} />}
            <b>{t.title}</b>
            {busyIn === t.id ? <em className="live">arbeitet</em> : waitIn.has(t.id) ? <em className="warn">wartet</em> : <small>{n && last ? ago(last).replace('vor ', '') : n ? '' : 'leer'}</small>}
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
    <div className={`ttree c-${agent.color}`} aria-label={`Gespräche mit ${agent.name}`} title="Jedes Gespräch hat sein eigenes Gedächtnis. Das Wissen teilen alle.">
      {/* Oben, damit das neue Gespräch direkt darunter auftaucht (die Liste ist nach neuestem sortiert). */}
      <button className="thr-new" onClick={() => (blank ? open(blank) : newThread(agent.id))}><Icon n="plus" size={12} /><span>Neues Gespräch</span></button>
      {mine.map(item)}
      {auto.map(item)}
    </div>
  );
}

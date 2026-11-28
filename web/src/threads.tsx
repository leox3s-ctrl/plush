import { useLayoutEffect, useRef, useState } from 'react';
import { call, ago, threadsOf, threadOf, type State, type AgentT, type ThreadT } from './api';
import { Icon } from './ui';
import { go, act, toast } from './bus';
import { softDelete, usePending } from './softdel';

/** A new conversation this browser asked for; its row unfolds gently when it shows up. */
let expected: { agentId: string; at: number } | null = null;
// Ein Doppelklick auf „Neues Gespräch“ legt nur eins an.
let creating = false;
/** Ab so vielen eigenen Gesprächen klappt der Baum ein. */
const LIMIT = 5;
export function newThread(agentId: string, body: { title?: string } = {}) {
  if (creating) return Promise.resolve(undefined);
  creating = true;
  expected = { agentId, at: Date.now() };
  return act(call<ThreadT>('POST', `/agents/${agentId}/threads`, body)).then((t) => { if (t) go(`a/${agentId}/${t.id}`); else expected = null; return t; }).finally(() => { creating = false; });
}

/** Zuletzt offenes Gespräch je Agent (nur auf diesem Gerät). Tippt man einen Agenten an, geht es dorthin zurück,
 *  statt immer ins Hauptgespräch. */
const LAST_KEY = 'tw-last-thread';
const lastMap = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(LAST_KEY) || '{}'); } catch { return {}; } };
export function rememberThread(agentId: string, threadId: string) {
  const m = lastMap();
  if (m[agentId] === threadId) return;
  m[agentId] = threadId;
  try { localStorage.setItem(LAST_KEY, JSON.stringify(m)); } catch { /* voll oder gesperrt: dann eben Hauptgespräch */ }
}
/** Adresse des Agenten mit seinem zuletzt offenen Gespräch; gibt es das nicht mehr, das Hauptgespräch. */
export function agentPath(s: State, agentId: string) {
  const t = threadsOf(s, agentId).find((x) => x.id === lastMap()[agentId]);
  return t && !t.main ? `a/${agentId}/${t.id}` : `a/${agentId}`;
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
  // Nebengespräche: ein Klick, weg, mit „Rückgängig“ im Hinweis. Das Hauptgespräch bleibt bestehen, nur der Verlauf wird geleert; das fragt einmal nach.
  const gone = usePending();
  const del = (t: ThreadT) => {
    if (!t.main) {
      if (t.id === current) go('a/' + agent.id);
      return softDelete(t.id, `/threads/${t.id}`, `„${t.title}“`);
    }
    if (sure !== t.id) return setSure(t.id);
    setSure(null);
    act(call<{ cleared?: boolean }>('DELETE', `/threads/${t.id}`)).then((r) => { if (r) toast(`Verlauf von „${t.title}“ geleert.`); });
  };
  // Newest or most recently active on top, the main conversation included: a new one lands at the very top.
  // Leere Nebengespräche bleiben unsichtbar, solange sie nicht offen sind; „Neues Gespräch“ nimmt dann so eins wieder auf, statt das nächste anzulegen.
  const empty = (t: ThreadT) => !t.main && !t.routineId && !t.hasSession && of(t).length === 0;
  const blank = threads.find(empty);
  // „Neu“ öffnet zuerst ein Namensfeld. Leer bestätigt, benennt der Server das Gespräch nach der ersten Nachricht.
  const [naming, setNaming] = useState(false);
  const create = (v: string) => {
    setNaming(false);
    const title = v.trim();
    if (blank) { if (title) act(call('PATCH', `/threads/${blank.id}`, { title })); open(blank); }
    else newThread(agent.id, title ? { title } : {});
  };
  const mine = threads.filter((t) => !t.routineId && !gone(t.id) && (!empty(t) || t.id === current)).sort((a, b) => b.updatedAt - a.updatedAt);
  const auto = threads.filter((t) => t.routineId && !gone(t.id));
  // Lange Listen klappen ein: die neuesten, dazu immer das offene und alles, was gerade arbeitet oder wartet.
  const [all, setAll] = useState(false);
  const keep = (t: ThreadT, i: number) => i < LIMIT - 1 || t.id === current || busyIn === t.id || waitIn.has(t.id);
  const shown = all || mine.length <= LIMIT ? mine : mine.filter(keep);
  const hidden = mine.length - shown.length;
  const item = (t: ThreadT) => {
    const on = t.id === current;
    const ms = of(t);
    const n = ms.length;
    const last = ms.at(-1)?.ts;
    const state = busyIn === t.id ? ' live' : waitIn.has(t.id) ? ' wait' : '';
    return (
      <div key={t.id} data-thr={t.id} className={'thr' + (on ? ' on' : '') + state +(fresh === t.id ? ' in' : '')} onAnimationEnd={(e) => { if (e.target === e.currentTarget) setFresh(null); }} onMouseLeave={() => sure === t.id && setSure(null)}>
        {edit === t.id ? (
          <input autoFocus className="thr-edit" defaultValue={t.title} maxLength={80} aria-label="Gespräch umbenennen"
            onBlur={(e) => rename(t, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); (e.target as HTMLInputElement).value = t.title; setEdit(null); } }} />
        ) : (
          <button className="thr-main" onClick={() => open(t)} onDoubleClick={() => setEdit(t.id)} aria-current={on ? 'page' : undefined} title={t.main ? 'Bekommt auch Übergaben von Kollegen · Doppelklick zum Umbenennen' : 'Doppelklick zum Umbenennen'}>
            {t.routineId && <Icon n="clock" size={12} />}
            {t.task && <span title={t.task.plan?.length ? `Aufgabe · ${t.task.plan.filter((p) => p.status === 'done' || p.status === 'skip').length}/${t.task.plan.length} erledigt` : 'Aufgabe'}><Icon n="target" size={12} /></span>}
            <b>{t.title}</b>
            {busyIn === t.id ? <em className="live">arbeitet</em> : waitIn.has(t.id) ? <em className="warn">wartet</em> : <small>{n && last ? ago(last).replace('vor ', '') : n ? '' : 'leer'}</small>}
          </button>
        )}
        {edit !== t.id && (
          <span className="thr-act">
            <button className="mini" title="Umbenennen" aria-label={`„${t.title}“ umbenennen`} onClick={() => setEdit(t.id)}><Icon n="edit" size={15} /></button>
            {(!t.main || n > 0 || t.hasSession) && (
              <button className={'mini' + (sure === t.id ? ' danger' : '')}
                title={sure === t.id ? 'Noch einmal klicken: Verlauf leeren' : t.main ? 'Verlauf leeren (das Hauptgespräch bleibt, weil es Übergaben bekommt)' : 'Löschen (lässt sich kurz rückgängig machen)'}
                aria-label={t.main ? `Verlauf von „${t.title}“ leeren` : `„${t.title}“ löschen`} onClick={() => del(t)}>
                {sure === t.id ? <small>Leeren?</small> : <Icon n="trash" size={15} />}
              </button>
            )}
          </span>
        )}
      </div>
    );
  };
  return (
    <div className={`ttree c-${agent.isChief ? 'chief' : agent.color}`} aria-label={`Gespräche mit ${agent.name}`} title="Jedes Gespräch hat sein eigenes Gedächtnis. Das Wissen teilen alle.">
      {/* Oben, damit das neue Gespräch direkt darunter auftaucht (die Liste ist nach neuestem sortiert). */}
      {/* Kopfzeile mit Knopf, damit „Neu“ nicht wie ein Gesprächsname aussieht. */}
      <div className="thr-head"><span>Gespräche</span><button className="thr-new" onClick={() => setNaming(true)} aria-expanded={naming} aria-label={`Neues Gespräch mit ${agent.name}`}><Icon n="plus" size={12} /><span>Neu</span></button></div>
      {naming && (
        <div className="thr thr-naming in">
          <input autoFocus className="thr-edit" placeholder="Worum geht’s?" maxLength={80} aria-label="Name des neuen Gesprächs"
            onKeyDown={(e) => { if (e.key === 'Enter') create(e.currentTarget.value); if (e.key === 'Escape') { e.stopPropagation(); setNaming(false); } }}
            onBlur={(e) => (e.target.value.trim() ? create(e.target.value) : setNaming(false))} />
        </div>
      )}
      {shown.map(item)}
      {mine.length > LIMIT && (
        <button className="thr-more" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? 'Weniger zeigen' : `${hidden} ${hidden === 1 ? 'weiteres' : 'weitere'}`}
        </button>
      )}
      {auto.length > 0 && <div className="thr-sub"><Icon n="clock" size={11} />Automationen</div>}
      {auto.map(item)}
    </div>
  );
}

import { useLayoutEffect, useRef, useState } from 'react';
import { call, ago, agoShort, cadence, threadsOf, threadOf, type State, type AgentT, type ThreadT } from './api';
import { Icon } from './ui';
import { go, act, toast } from './bus';
import { softDelete, usePending } from './softdel';
import { t, tn } from './i18n';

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

const focusField = () => setTimeout(() => document.querySelector<HTMLTextAreaElement>('.g2-composer textarea, .composer textarea')?.focus(), 60);
/** „Neues Gespräch“: nimmt ein leeres Nebengespräch wieder auf, sonst legt es eins an; danach steht der Cursor im Eingabefeld. */
export function startThread(s: State, agentId: string) {
  const blank = threadsOf(s, agentId).find((t) => !t.main && !t.routineId && !t.hasSession && !s.messages.some((m) => m.agentId === agentId && threadOf(m) === t.id && m.from !== 'system'));
  if (blank) { go(`a/${agentId}/${blank.id}`); focusField(); return; }
  void newThread(agentId).then((t) => t && focusField());
}

/** Gespräche eines Agenten als Baum unter ihm in der Seitenleiste: Hauptgespräch, eigene Themen, eins je Automation.
 *  `quiet`: ohne Kopfzeile (das „+“ sitzt dann in der Agent-Zeile) und Automationen nur nach einer feinen Linie. */
export function ThreadTree({ s, agent, current, quiet }: { s: State; agent: AgentT; current: string; quiet?: boolean }) {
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
  const del = (th: ThreadT) => {
    if (!th.main) {
      if (th.id === current) go('a/' + agent.id);
      return softDelete(th.id, `/threads/${th.id}`, t('„{title}“', { title: th.title }));
    }
    if (sure !== th.id) return setSure(th.id);
    setSure(null);
    act(call<{ cleared?: boolean }>('DELETE', `/threads/${th.id}`)).then((r) => { if (r) toast(t('Verlauf von „{title}“ geleert.', { title: th.title })); });
  };
  // Newest or most recently active on top, the main conversation included: a new one lands at the very top.
  // Leere Nebengespräche bleiben unsichtbar, solange sie nicht offen sind; „Neues Gespräch“ nimmt dann so eins wieder auf, statt das nächste anzulegen.
  const empty = (t: ThreadT) => !t.main && !t.routineId && !t.hasSession && of(t).length === 0;
  // „Neu“ legt sofort ein Gespräch an und öffnet es; der Server benennt es nach der ersten Nachricht.
  const create = () => startThread(s, agent.id);
  const mine = threads.filter((t) => !t.routineId && !gone(t.id) && (!empty(t) || t.id === current)).sort((a, b) => b.updatedAt - a.updatedAt);
  const auto = threads.filter((t) => t.routineId && !gone(t.id));
  // Lange Listen klappen ein: die neuesten, dazu immer das offene und alles, was gerade arbeitet oder wartet.
  const [all, setAll] = useState(false);
  const keep = (t: ThreadT, i: number) => i < LIMIT - 1 || t.id === current || busyIn === t.id || waitIn.has(t.id);
  const shown = all || mine.length <= LIMIT ? mine : mine.filter(keep);
  const hidden = mine.length - shown.length;
  const item = (th: ThreadT) => {
    const on = th.id === current;
    const ms = of(th);
    const n = ms.length;
    const last = ms.at(-1)?.ts;
    const state = busyIn === th.id ? ' live' : waitIn.has(th.id) ? ' wait' : '';
    const rt = th.routineId ? s.routines.find((r) => r.id === th.routineId) : undefined;
    const paused = !!rt && !rt.enabled;
    return (
      <div key={th.id} data-thr={th.id} className={'thr' + (on ? ' on' : '') + (th.routineId ? ' auto' : '') + (paused ? ' paused' : '') + state +(fresh === th.id ? ' in' : '')} onAnimationEnd={(e) => { if (e.target === e.currentTarget) setFresh(null); }} onMouseLeave={() => sure === th.id && setSure(null)}>
        {edit === th.id ? (
          <input autoFocus className="thr-edit" defaultValue={th.title} maxLength={80} aria-label={t('Gespräch umbenennen')}
            onBlur={(e) => rename(th, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); (e.target as HTMLInputElement).value = th.title; setEdit(null); } }} />
        ) : (
          <button className="thr-main" onClick={() => open(th)} onDoubleClick={() => setEdit(th.id)} aria-current={on ? 'page' : undefined} title={rt ? `${rt.name} · ${cadence(rt)}${paused ? ' · ' + t('pausiert') : ''}` : th.main ? t('Bekommt auch Übergaben von Kollegen · Doppelklick zum Umbenennen') : t('Doppelklick zum Umbenennen')}>
            {th.routineId && <Icon n="clock" size={12} />}
            {th.task && <span title={th.task.plan?.length ? t('Aufgabe · {done}/{total} erledigt', { done: th.task.plan.filter((p) => p.status === 'done' || p.status === 'skip').length, total: th.task.plan.length }) : t('Aufgabe')}><Icon n="target" size={12} /></span>}
            <b>{th.title}</b>
            {busyIn === th.id ? <em className="live">{t('arbeitet')}</em> : waitIn.has(th.id) ? <em className="warn">{t('wartet')}</em> : paused && quiet ? <small className="keep">{t('pausiert')}</small> : <small>{n && last ? agoShort(last) : n ? '' : t('leer')}</small>}
          </button>
        )}
        {edit !== th.id && (
          <span className="thr-act">
            <button className="mini" title={t('Umbenennen')} aria-label={t('„{title}“ umbenennen', { title: th.title })} onClick={() => setEdit(th.id)}><Icon n="edit" size={15} /></button>
            {(!th.main || n > 0 || th.hasSession) && (
              <button className={'mini' + (sure === th.id ? ' danger' : '')}
                title={sure === th.id ? t('Noch einmal klicken: Verlauf leeren') : th.main ? t('Verlauf leeren (das Hauptgespräch bleibt, weil es Übergaben bekommt)') : t('Löschen (lässt sich kurz rückgängig machen)')}
                aria-label={th.main ? t('Verlauf von „{title}“ leeren', { title: th.title }) : t('„{title}“ löschen', { title: th.title })} onClick={() => del(th)}>
                {sure === th.id ? <small>{t('Leeren?')}</small> : <Icon n="trash" size={15} />}
              </button>
            )}
          </span>
        )}
      </div>
    );
  };
  return (
    <div className={(quiet ? 'quiet ' : '') + `ttree c-${agent.isChief ? 'chief' : agent.color}`} aria-label={t('Gespräche mit {name}', { name: agent.name })} title={t('Jedes Gespräch hat sein eigenes Gedächtnis. Das Wissen teilen alle.')}>
      {/* Oben, damit das neue Gespräch direkt darunter auftaucht (die Liste ist nach neuestem sortiert). */}
      {/* Kopfzeile mit Knopf, damit „Neu“ nicht wie ein Gesprächsname aussieht. */}
      {!quiet && <div className="thr-head"><span>{t('Gespräche')}</span><button className="thr-new" onClick={create} aria-label={t('Neues Gespräch mit {name}', { name: agent.name })}><Icon n="plus" size={12} /><span>{t('Neu')}</span></button></div>}
      {shown.map(item)}
      {mine.length > LIMIT && (
        <button className="thr-more" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? t('Weniger zeigen') : tn(hidden, '{n} weiteres', '{n} weitere')}
        </button>
      )}
      {auto.length > 0 && quiet && <div className="thr-sep" role="separator" />}
      {auto.length > 0 && !quiet && <div className="thr-sub"><Icon n="clock" size={11} />{t('Automationen')}</div>}
      {auto.map(item)}
    </div>
  );
}

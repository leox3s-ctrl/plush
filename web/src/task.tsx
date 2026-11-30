import { useEffect, useState } from 'react';
import { call, type State, type ThreadT, type PlanStepT } from './api';
import { Bot, Icon } from './ui';
import { go, act } from './bus';
import { t } from './i18n';
import './task.css';

/* „Neue Aufgabe“: you only describe the end result. The agent clarifies what it's missing (above all where data comes from),
   plans the way and works through it. It can be opened from anywhere via openTask(). */
const OPEN = 'tw-task-open';
export const openTask = () => window.dispatchEvent(new Event(OPEN));

/** Mounted once in the app and shows the dialog as soon as someone calls openTask(). */
export function TaskHost({ s }: { s: State }) {
  const [open, setOpen] = useState(false);
  // Only open the new conversation once it has arrived in the state; otherwise the view jumps back to the main conversation.
  const [pending, setPending] = useState<ThreadT | null>(null);
  useEffect(() => { const f = () => setOpen(true); window.addEventListener(OPEN, f); return () => window.removeEventListener(OPEN, f); }, []);
  useEffect(() => {
    if (!pending) return;
    const to = () => { go(`a/${pending.agentId}/${pending.id}`); setPending(null); };
    if (s.threads?.some((th) => th.id === pending.id)) { to(); return; }
    const tm = window.setTimeout(to, 3000);
    return () => window.clearTimeout(tm);
  }, [pending, s.threads]);
  return open ? <TaskDialog s={s} close={() => setOpen(false)} started={setPending} /> : null;
}

// Short enough for one line, so the examples form an even list.
const EXAMPLES = [
  t('30 Bäckereien rund um Lindau mit Ansprechpartner und E-Mail, als Excel'),
  t('Angebot für Kunde Müller als PDF, Preise wie beim letzten Mal'),
  t('Offene Posten aus dem Postfach, sortiert nach Fälligkeit'),
];

function TaskDialog({ s, close, started }: { s: State; close: () => void; started: (th: ThreadT) => void }) {
  const chief = s.agents.find((a) => a.isChief);
  const [goal, setGoal] = useState('');
  const [who, setWho] = useState(chief?.id ?? s.agents[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const agents = [...(chief ? [chief] : []), ...s.agents.filter((a) => !a.isChief)];
  const start = () => {
    const g = goal.trim();
    if (!g || busy || !who) return;
    setBusy(true);
    act(call<{ thread: ThreadT }>('POST', '/tasks', { goal: g, agentId: who })).then((r) => {
      setBusy(false);
      if (!r) return;
      close();
      started(r.thread);
    });
  };
  const sel = s.agents.find((a) => a.id === who);
  return (
    <div className="pal" onClick={(e) => e.target === e.currentTarget && close()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <div className="pal-box tk" role="dialog" aria-modal="true" aria-labelledby="tk-h">
        <div className="tk-head">
          <span className="tk-ic"><Icon n="target" size={16} /></span>
          <div><h2 id="tk-h">{t('Neue Aufgabe')}</h2><p>{sel?.isChief ? t('Beschreib nur, was am Ende rauskommen soll. Den Weg plant das Team, und was fehlt, etwa woher die Daten kommen, wird nachgefragt.') : sel ? t('Beschreib nur, was am Ende rauskommen soll. Den Weg plant {name}, und was fehlt, etwa woher die Daten kommen, wird nachgefragt.', { name: sel.name }) : t('Beschreib nur, was am Ende rauskommen soll. Den Weg plant der Agent, und was fehlt, etwa woher die Daten kommen, wird nachgefragt.')}</p></div>
        </div>
        <label className="tk-lab" htmlFor="tk-goal">{t('Was soll am Ende rauskommen?')}</label>
        <textarea id="tk-goal" autoFocus rows={4} value={goal} maxLength={4000} placeholder={t('Das Ergebnis, nicht den Weg: was, in welcher Form, für wen')}
          onChange={(e) => setGoal(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); start(); } }} />
        {!goal && <div className="tk-ex" aria-label={t('Beispiele')}>{EXAMPLES.map((x) => <button key={x} className="tk-exb" title={x} onClick={() => setGoal(x)}><Icon n="arrow" size={12} /><span>{x}</span></button>)}</div>}
        <div className="tk-lab">{t('Wer kümmert sich?')}</div>
        <div className="tk-who" role="radiogroup" aria-label={t('Wer kümmert sich?')}>
          {agents.map((a) => (
            <button key={a.id} role="radio" aria-checked={a.id === who} className={'tk-ag' + (a.id === who ? ' on' : '')} onClick={() => setWho(a.id)} title={a.isChief ? t('Plant und verteilt die Schritte ans Team') : a.role}>
              <Bot color={a.color} seed={a.id} size={20} /><span>{a.name}</span>{a.isChief && <small>{t('verteilt')}</small>}
            </button>
          ))}
        </div>
        <div className="tk-foot">
          <span className="mut"><kbd>⌘↵</kbd> {t('starten')}</span>
          <button className="btn ghost small" onClick={close}>{t('Abbrechen')}</button>
          <button className="btn small" disabled={!goal.trim() || busy || !who} onClick={start}><Icon n="play" size={13} />{t('Aufgabe starten')}</button>
        </div>
      </div>
    </div>
  );
}

const ST_LABEL: Record<PlanStepT['status'], string> = { todo: t('offen'), doing: t('läuft'), done: t('erledigt'), skip: t('fällt weg') };

/** Goal and plan at the top of the task conversation. Before the plan: the agent is still clarifying what's missing. */
export function TaskPlan({ s, thread, busy, waiting }: { s: State; thread: ThreadT; busy: boolean; waiting: boolean }) {
  const task = thread.task!;
  const plan = task.plan ?? [];
  const done = plan.filter((p) => p.status === 'done' || p.status === 'skip').length;
  const finished = plan.length > 0 && done === plan.length;
  const [open, setOpen] = useState(!finished);
  // If a colleague is working on a handed-off step, the task isn't stalled, even if the owner is free.
  const away = plan.find((p) => p.status === 'doing' && p.who);
  const state = finished ? t('Fertig') : waiting ? t('Wartet auf dich') : !plan.length ? (busy ? t('Klärt, was fehlt …') : t('Noch kein Plan')) : busy ? t('Arbeitet') : away ? t('Bei {name}', { name: away.who }) : t('Offen');
  return (
    <section className={'tk-plan' + (finished ? ' fin' : '') + (open ? ' open' : '')} aria-label={t('Aufgabe')}>
      <button className="tk-top" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="tk-ic"><Icon n={finished ? 'check' : 'target'} size={14} /></span>
        <span className="tk-goal" title={task.goal}>{task.goal}</span>
        <span className={'tk-state' + (waiting ? ' warn' : (busy || away) && !finished ? ' live' : '')}>{state}</span>
        {plan.length > 0 && <span className="tk-n">{done}/{plan.length}</span>}
        <Icon n="chev" size={12} />
      </button>
      {plan.length > 0 && <div className="tk-bar" aria-hidden="true"><i style={{ width: `${(done / plan.length) * 100}%` }} /></div>}
      {open && plan.length > 0 && (
        <ol className="tk-steps">
          {plan.map((p, i) => {
            const a = p.who ? s.agents.find((x) => x.name.toLowerCase() === p.who!.toLowerCase()) : undefined;
            return (
              <li key={i} className={'st-' + p.status} aria-label={`${p.text}, ${ST_LABEL[p.status]}`}>
                <span className="tk-mark" aria-hidden="true">{p.status === 'done' ? <Icon n="check" size={11} /> : p.status === 'skip' ? <Icon n="x" size={10} /> : null}</span>
                <span className="tk-txt">{p.text}</span>
                {p.who && <span className="tk-by">{a && <Bot color={a.color} seed={a.id} size={14} />}{p.who}</span>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

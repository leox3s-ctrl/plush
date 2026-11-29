import { Fragment, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { call, clock, ago, agoShort, openAsks, type State, type AgentT, type RunT, type ThreadT } from './api';
import { softDelete, usePending } from './softdel';
import { Bot, Icon, SearchField, matches } from './ui';
import { go, act, agentName, toast } from './bus';
import { openTask } from './task';
import { lookOf, nowOf, StateTag, toolsOf, approveNow, modelName, shortRole } from './shell';
import { useNarrow } from './home';
import { t, tn, locale } from './i18n';

/* Seiten in der Verwaltung: Agenten, Aufgaben, Aktivität, Gruppenchats. Alles Tabellen im selben Raster. */

const vars = (v: Record<string, string | number>) => v as CSSProperties;
const RUN: Record<RunT['status'], { label: string; icon: string; tone: string }> = {
  running: { label: t('Läuft'), icon: 'dot', tone: 'run' }, waiting: { label: t('Wartet auf dich'), icon: 'dot', tone: 'wait' },
  done: { label: t('Erledigt'), icon: 'check', tone: 'done' }, error: { label: t('Fehler'), icon: 'alert', tone: 'err' }, stopped: { label: t('Angehalten'), icon: 'stop', tone: 'done' },
};
function RunState({ r }: { r: RunT }) {
  const d = RUN[r.status];
  return <span className={'au-rs t-' + d.tone}>{d.icon === 'dot' ? <i className="au-dot" /> : <Icon n={d.icon} size={13} />}{d.label}</span>;
}
const chiefOf = (s: State) => s.agents.find((a) => a.isChief);
const askTo = (s: State, x: ReturnType<typeof openAsks>[number]) => x.groupId ? 'g/' + x.groupId : (s.threads ?? []).find((t) => t.id === x.threadId)?.main ? 'a/' + x.a.agentId : `a/${x.a.agentId}/${x.threadId}`;

function Head({ h, p, children }: { h: string; p?: ReactNode; children?: ReactNode }) {
  return <header className="au-head"><div className="grow"><h1>{h}</h1>{p && <p>{p}</p>}</div>{children}</header>;
}
/** iPhone: Kopf neben dem runden Zurück-Pfeil, rechts ein Knopf (meist Plus). */
function MHead({ h, p, children }: { h: string; p?: ReactNode; children?: ReactNode }) {
  return <div className="m-tasks-head"><div className="grow"><h1>{h}</h1>{p && <p>{p}</p>}</div>{children}</div>;
}
const agentLook = (look: string) => (look === 'running' ? 'running' : look === 'waiting' ? 'waiting' : 'idle') as 'running' | 'waiting' | 'idle';


/* ---------------- Agenten ---------------- */
export function AgentsPage({ s }: { s: State }) {
  const narrow = useNarrow();
  const list = [...s.agents].sort((x, y) => Number(!!y.isChief) - Number(!!x.isChief));
  if (narrow) return (
    <div className="m-tasks">
      <MHead h={t('Agenten')} p={tn(list.length, '{n} Agent', '{n} Agenten')}><button className="m-ib" onClick={() => go('hire')} aria-label={t('Agent einstellen')}><Icon n="plus" size={21} /></button></MHead>
      <div className="m-group m-tasks-first">
        {list.map((a) => {
          const look = lookOf(s, a);
          return (
            <button key={a.id} className="m-grow m-task" onClick={() => go('a/' + a.id)}>
              <Bot color={a.color} seed={a.id} status={agentLook(look)} size={32} />
              <span className="m-grow-t">
                <b>{a.name}</b>
                <small className={look === 'running' ? 'live' : look === 'waiting' ? 'warn' : look === 'error' ? 'bad' : ''}>{look === 'idle' ? (a.isChief ? t('bereit, verteilt deine Aufträge') : shortRole(a) ? t('bereit · {role}', { role: shortRole(a) }) : t('bereit')) : nowOf(s, a, look)}</small>
                <small>{modelName(s, a.model)}{toolsOf(s, a).length ? ' · ' + toolsOf(s, a).join(' · ') : ''}</small>
              </span>
              <Icon n="chev" size={14} />
            </button>
          );
        })}
      </div>
    </div>
  );
  return (
    <div className="au-page">
      <Head h={t('Agenten')} p={tn(list.length, '{n} Agent · Modell und Werkzeuge stellst du pro Agent ein', '{n} Agenten · Modell und Werkzeuge stellst du pro Agent ein')}>
        <button className="au-btn" onClick={() => go('hire')}><Icon n="plus" size={14} />{t('Agent einstellen')}</button>
      </Head>
      <table className="au-table big">
        <thead><tr><th style={{ width: '28%' }}>{t('Agent')}</th><th style={{ width: '14%' }}>{t('Zustand')}</th><th>{t('Jetzt')}</th><th style={{ width: '13%' }}>{t('Modell')}</th><th style={{ width: '18%' }}>{t('Werkzeuge')}</th></tr></thead>
        <tbody>{list.map((a) => {
          const look = lookOf(s, a);
          return (
            <tr key={a.id} onClick={() => go('a/' + a.id)}>
              <td><span className="au-who lg"><Bot color={a.color} seed={a.id} status={look === 'running' ? 'running' : look === 'waiting' ? 'waiting' : 'idle'} size={24} /><b>{a.name}</b><small>{a.isChief ? t('Koordination') : shortRole(a)}</small></span></td>
              <td><StateTag look={look} /></td>
              <td className="ell">{look === 'idle' ? t('Wartet auf einen Auftrag') : nowOf(s, a, look)}</td>
              <td className="num">{modelName(s, a.model)}</td>
              <td className="ell dim">{toolsOf(s, a).join(' · ') || '–'}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

/* ---------------- Aufgaben ---------------- */
/** Eine Aufgabe = ein Gespräch, das über „Neue Aufgabe“ entstanden ist. Chats, Automationen und Postfach-Läufe stehen unter „Läufe & Statistik“. */
type TaskRow = { th: ThreadT; run?: RunT; first?: RunT };
function taskRows(s: State, gone: (id: string) => boolean): TaskRow[] {
  return (s.threads ?? []).filter((th) => th.task && !gone(th.id)).map((th) => {
    const rs = s.runs.filter((r) => r.threadId === th.id && !r.parentRunId);
    return { th, first: rs.reduce<RunT | undefined>((m, r) => (!m || r.startedAt < m.startedAt ? r : m), undefined), run: rs.reduce<RunT | undefined>((m, r) => (!m || r.startedAt > m.startedAt ? r : m), undefined) };
  }).sort((x, y) => y.th.task!.createdAt - x.th.task!.createdAt);
}
const taskBusy = (x: TaskRow) => x.run?.status === 'running' || x.run?.status === 'waiting';
const taskTo = (x: TaskRow) => `a/${x.th.agentId}/${x.th.id}`;
const delTask = (x: TaskRow) => softDelete(x.th.id, `/threads/${x.th.id}`, t('„{title}“', { title: x.th.title }));
function taskSteps(x: TaskRow) {
  const plan = x.th.task?.plan;
  if (plan?.length) return `${plan.filter((p) => p.status === 'done' || p.status === 'skip').length}/${plan.length}`;
  return '';
}
function TaskState({ x }: { x: TaskRow }) {
  return x.run ? <RunState r={x.run} /> : <span className="au-rs t-wait"><i className="au-dot" />{t('In der Warteschlange')}</span>;
}
/** „Erledigte löschen“: erster Klick fragt, zweiter löscht alles, was gerade nicht läuft. */
function ClearDone({ rows, mobile }: { rows: TaskRow[]; mobile?: boolean }) {
  const [sure, setSure] = useState(false);
  const done = rows.filter((x) => !taskBusy(x));
  if (!done.length) return null;
  const clear = () => {
    if (!sure) { setSure(true); setTimeout(() => setSure(false), 4000); return; }
    setSure(false);
    for (const x of done) void act(call('DELETE', `/threads/${x.th.id}`));
    toast(tn(done.length, '{n} Aufgabe gelöscht.', '{n} Aufgaben gelöscht.'));
  };
  if (mobile) return <button className={'m-ib' + (sure ? ' warn' : '')} onClick={clear} aria-label={t('Erledigte löschen')} title={sure ? t('Nochmal tippen zum Löschen') : t('Erledigte löschen')}><Icon n="trash" size={19} /></button>;
  return <button className={'au-btn ghost' + (sure ? ' warn' : '')} onClick={clear}><Icon n="trash" size={14} />{sure ? tn(done.length, '{n} Aufgabe wirklich löschen?', '{n} Aufgaben wirklich löschen?') : t('Erledigte löschen')}</button>;
}
function TaskTable({ s, rows }: { s: State; rows: TaskRow[] }) {
  return (
    <table className="au-table">
      <thead><tr><th>{t('Aufgabe')}</th><th style={{ width: '18%' }}>{t('Zuständig')}</th><th style={{ width: '16%' }}>{t('Status')}</th><th className="r" style={{ width: 80 }}>{t('Schritte')}</th><th className="r" style={{ width: 110 }}>{t('Gestartet')}</th><th style={{ width: 44 }} /></tr></thead>
      <tbody>{rows.map((x) => {
        const a = s.agents.find((y) => y.id === x.th.agentId);
        const at = x.first?.startedAt ?? x.th.task!.createdAt;
        return (
          <tr key={x.th.id} onClick={() => go(taskTo(x))}>
            <td className="strong">{x.th.title}</td>
            <td><span className="au-who">{a && <Bot color={a.color} seed={a.id} size={18} />}{a?.name ?? t('Agent')}</span></td>
            <td><TaskState x={x} /></td>
            <td className="r num">{taskSteps(x) || '–'}</td>
            <td className="r num dim" title={new Date(at).toLocaleString(locale)}>{agoShort(at)}</td>
            <td className="r">{!taskBusy(x) && <button className="au-ic au-row-del" aria-label={t('Aufgabe löschen')} title={t('Aufgabe löschen')} onClick={(e) => { e.stopPropagation(); delTask(x); }}><Icon n="trash" size={14} /></button>}</td>
          </tr>
        );
      })}</tbody>
    </table>
  );
}
export function TasksPage({ s }: { s: State }) {
  const narrow = useNarrow();
  const gone = usePending();
  const rows = taskRows(s, gone);
  const live = rows.filter(taskBusy).length;
  const asks = openAsks(s);
  if (narrow) return <TasksMobile s={s} rows={rows} live={live} asks={asks} />;
  return (
    <div className="au-page">
      <Head h={t('Aufgaben')} p={`${tn(rows.length, '{n} Aufgabe', '{n} Aufgaben')} · ${tn(live, '{n} läuft', '{n} laufen')}`}>
        <ClearDone rows={rows} />
        <button className="au-btn ghost" onClick={() => go('arbeit/postfach/verlauf')}><Icon n="inbox" size={14} />{t('Verlauf der Freigaben')}</button>
        <button className="au-btn primary" onClick={openTask}><Icon n="plus" size={14} />{t('Neue Aufgabe')}</button>
      </Head>
      {asks.length > 0 && (
        <section className="au-block tight">
          <div className="au-block-h"><h2>{t('Braucht dich')}</h2><small>{asks.length}</small></div>
          <table className="au-table">
            <tbody>{asks.map((x) => {
              const a = s.agents.find((y) => y.id === x.a.agentId);
              const q = x.a.kind === 'question';
              return (
                <tr key={x.a.id} onClick={() => go(askTo(s, x))}>
                  <td style={{ width: '22%' }}><span className="au-who">{a && <Bot color={a.color} seed={a.id} status="waiting" size={18} />}{agentName(s, x.a.agentId)}</span></td>
                  <td>{q ? t('Frage') : t('Freigabe')} · {x.a.title}</td>
                  <td className="r num dim" style={{ width: 90 }}>{clock(x.a.ts)}</td>
                  <td className="r" style={{ width: 120 }}>{q ? <button className="au-btn warn sm" onClick={(e) => { e.stopPropagation(); go(askTo(s, x)); }}>{t('Antworten')}</button> : <button className="au-btn sm" onClick={(e) => { e.stopPropagation(); void approveNow(x.a.id); }}>{t('Freigeben')}</button>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </section>
      )}
      {rows.length ? <TaskTable s={s} rows={rows} /> : (
        <div className="au-none"><Icon n="soft-aufgaben" size={24} /><b>{t('Noch keine Aufgaben')}</b><p>{t('Beschreib ein Endergebnis, der Agent plant den Weg und fragt nach, wenn etwas fehlt. Chats und Automationen findest du unter „Läufe & Statistik“.')}</p><button className="au-btn primary" onClick={openTask}><Icon n="plus" size={14} />{t('Neue Aufgabe')}</button></div>
      )}
    </div>
  );
}

/** iPhone: dieselben Aufgaben als Liste im Stil der Team-Seite statt der breiten Tabelle. */
function TasksMobile({ s, rows, live, asks }: { s: State; rows: TaskRow[]; live: number; asks: ReturnType<typeof openAsks> }) {
  // Wie im Team-Reiter: „läuft“ zählt nur, was gerade arbeitet; was auf dich wartet, steht extra.
  const run = rows.filter((x) => x.run?.status === 'running').length, wait = live - run;
  const sub = rows.length ? [tn(rows.length, '{n} Aufgabe', '{n} Aufgaben'), run ? tn(run, '{n} läuft', '{n} laufen') : '', wait ? tn(wait, '{n} wartet auf dich', '{n} warten auf dich') : ''].filter(Boolean).join(' · ') : '';
  return (
    <div className="m-tasks">
      <MHead h={t('Aufgaben')} p={sub}><ClearDone rows={rows} mobile /><button className="m-ib" onClick={openTask} aria-label={t('Neue Aufgabe')}><Icon n="plus" size={21} /></button></MHead>
      {asks.length > 0 && <>
        <div className="m-gh">{t('Braucht dich')}</div>
        <div className="m-group">
          {asks.map((x) => {
            const a = s.agents.find((y) => y.id === x.a.agentId);
            const q = x.a.kind === 'question';
            return (
              <div key={x.a.id} className="m-grow m-task">
                <button className="m-task-main" onClick={() => go(askTo(s, x))}>
                  {a ? <Bot color={a.color} seed={a.id} status="waiting" size={32} /> : <span className="m-grow-ic"><Icon n="inbox" size={19} /></span>}
                  <span className="m-grow-t"><b>{x.a.title}</b><small className="warn">{q ? t('Frage') : t('Freigabe')} · {agentName(s, x.a.agentId)} · {clock(x.a.ts)}</small></span>
                </button>
                {q ? <button className="au-btn warn sm" onClick={() => go(askTo(s, x))}>{t('Antworten')}</button>
                  : <button className="au-btn sm" onClick={() => void approveNow(x.a.id)}>{t('Freigeben')}</button>}
              </div>
            );
          })}
        </div>
      </>}
      {rows.length ? <>
        {asks.length > 0 && <div className="m-gh">{t('Alle Aufgaben')}</div>}
        <div className={'m-group' + (asks.length ? '' : ' m-tasks-first')}>
          {rows.map((x) => {
            const a = s.agents.find((y) => y.id === x.th.agentId);
            const st = taskSteps(x);
            return (
              <div key={x.th.id} className="m-grow m-task">
                <button className="m-task-main" onClick={() => go(taskTo(x))}>
                  {a ? <Bot color={a.color} seed={a.id} status={x.run?.status === 'running' ? 'running' : x.run?.status === 'waiting' ? 'waiting' : 'idle'} size={32} /> : <span className="m-grow-ic"><Icon n="task" size={19} /></span>}
                  <span className="m-grow-t">
                    <b>{x.th.title}</b>
                    <small>{x.run ? <span className={'m-task-st t-' + RUN[x.run.status].tone}>{RUN[x.run.status].label}</span> : t('In der Warteschlange')} · {a?.name ?? t('Agent')} · {ago(x.first?.startedAt ?? x.th.task!.createdAt)}</small>
                  </span>
                  {st && <span className="m-grow-meta num">{st}</span>}
                </button>
                {!taskBusy(x) && <button className="m-ib" onClick={() => delTask(x)} aria-label={t('Aufgabe löschen')}><Icon n="trash" size={17} /></button>}
              </div>
            );
          })}
        </div>
      </> : (
        <div className="au-none"><Icon n="soft-aufgaben" size={24} /><b>{t('Noch keine Aufgaben')}</b><p>{t('Beschreib ein Endergebnis, der Agent plant den Weg und fragt nach, wenn etwas fehlt.')}</p><button className="au-btn primary" onClick={openTask}><Icon n="plus" size={14} />{t('Neue Aufgabe')}</button></div>
      )}
    </div>
  );
}

/* ---------------- Aktivität ---------------- */
type Ev = { ts: number; who: string; agent?: AgentT; text: string; to?: string };
/** Anzeigename für dich in der Aktivität (wird auch beim Filtern verglichen). */
const YOU = t('Du');
export function ActivityPage({ s }: { s: State }) {
  const narrow = useNarrow();
  const [only, setOnly] = useState<string>('');
  const [q, setQ] = useState('');
  const evs = useMemo(() => {
    const out: Ev[] = [];
    const byId = new Map(s.agents.map((a) => [a.id, a]));
    for (const r of s.runs) {
      const a = byId.get(r.agentId);
      for (const st of r.steps) out.push({ ts: st.ts, who: a?.name ?? t('Agent'), agent: a, text: st.label, to: 'runs/' + r.id });
      if (r.status === 'done' && r.endedAt) out.push({ ts: r.endedAt, who: a?.name ?? t('Agent'), agent: a, text: t('Fertig: {title}', { title: r.title }), to: 'runs/' + r.id });
      if (r.status === 'error' && r.endedAt) out.push({ ts: r.endedAt, who: a?.name ?? t('Agent'), agent: a, text: t('Fehler: {error}', { error: r.error ?? r.title }), to: 'runs/' + r.id });
    }
    for (const m of s.messages) {
      if (m.from === 'user' && !m.groupId) out.push({ ts: m.ts, who: YOU, text: t('Auftrag an {name}: {text}', { name: byId.get(m.agentId)?.name ?? t('Agent'), text: m.text.replace(/\s+/g, ' ').slice(0, 90) }), to: 'a/' + m.agentId });
      if (m.from === 'handoff' && m.by) { const a = byId.get(m.agentId); out.push({ ts: m.ts, who: a?.name ?? t('Agent'), agent: a, text: m.by, to: 'a/' + m.agentId }); }
    }
    for (const ap of s.approvals) if (ap.decidedAt) out.push({ ts: ap.decidedAt, who: ap.decidedBy === 'Autopilot' ? t('Prüfer') : !ap.decidedBy || ap.decidedBy === 'Du' ? YOU : ap.decidedBy, text: `${ap.status === 'approved' ? t('Freigegeben') : ap.status === 'answered' ? t('Beantwortet') : ap.status === 'denied' ? t('Abgelehnt') : t('Verfallen')}: ${ap.title}` });
    for (const l of s.log ?? []) out.push({ ts: l.ts, who: l.who, agent: s.agents.find((a) => a.name === l.who), text: l.what });
    return out.sort((x, y) => y.ts - x.ts);
  }, [s.runs, s.messages, s.approvals, s.log, s.agents]);
  // Erst filtern, dann kürzen: die Suche findet auch ältere Ereignisse.
  const shown = evs.filter((e) => (!only || (only === 'me' ? e.who === YOU : e.agent?.id === only)) && matches(q, e.who, e.text)).slice(0, 400);
  const today0 = new Date().setHours(0, 0, 0, 0);
  if (narrow) {
    const days: { label: string; evs: Ev[] }[] = [];
    for (const e of shown) {
      const label = new Date(e.ts).setHours(0, 0, 0, 0) === today0 ? t('Heute') : new Date(e.ts).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
      if (days[days.length - 1]?.label !== label) days.push({ label, evs: [] });
      days[days.length - 1].evs.push(e);
    }
    return (
      <div className="m-tasks">
        <MHead h={t('Aktivität')} p={tn(evs.filter((e) => e.ts >= today0).length, 'heute {n} Ereignis', 'heute {n} Ereignisse')}><button className="m-ib" onClick={() => go('arbeit/laeufe')} aria-label={t('Läufe und Statistik')}><Icon n="trend" size={20} /></button></MHead>
        <div className="au-tools m-act-tools">
          <SearchField q={q} setQ={setQ} label={t('Aktivität durchsuchen')} />
          <div className="au-filter">
            <button aria-pressed={!only} onClick={() => setOnly('')}>{t('Alle')}</button>
            <button aria-pressed={only === 'me'} onClick={() => setOnly('me')}>{YOU}</button>
            {s.agents.map((a) => <button key={a.id} aria-pressed={only === a.id} onClick={() => setOnly(a.id)}><Bot color={a.color} seed={a.id} size={14} />{a.name}</button>)}
          </div>
        </div>
        {days.length ? days.map((d) => (
          <Fragment key={d.label}>
            <div className="m-gh">{d.label}</div>
            <div className="m-group">
              {d.evs.map((e, i) => {
                const body = <>
                  {e.agent ? <Bot color={e.agent.color} seed={e.agent.id} size={26} /> : <span className="m-grow-ic"><Icon n="user" size={18} /></span>}
                  <span className="m-grow-t"><b className="m-act-t">{e.text}</b><small>{e.who} · {clock(e.ts)}</small></span>
                </>;
                return e.to ? <button key={i} className="m-grow m-task" onClick={() => go(e.to!)}>{body}<Icon n="chev" size={14} /></button> : <div key={i} className="m-grow m-task">{body}</div>;
              })}
            </div>
          </Fragment>
        )) : <p className="au-empty m-act-empty">{q ? t('Nichts gefunden für „{q}“.', { q: q.trim() }) : evs.length ? t('Nichts in dieser Ansicht.') : t('Noch nichts passiert.')}</p>}
      </div>
    );
  }
  return (
    <div className="au-page">
      <Head h={t('Aktivität')} p={`${t('Alles, was dein Team getan hat')} · ${tn(evs.filter((e) => e.ts >= today0).length, 'heute {n} Ereignis', 'heute {n} Ereignisse')}`}>
        <button className="au-btn ghost" onClick={() => go('runs')}><Icon n="trend" size={14} />{t('Läufe und Statistik')}</button>
      </Head>
      <div className="au-tools">
        <SearchField q={q} setQ={setQ} label={t('Aktivität durchsuchen')} hint="/" />
        <div className="au-filter">
          <button aria-pressed={!only} onClick={() => setOnly('')}>{t('Alle')}</button>
          <button aria-pressed={only === 'me'} onClick={() => setOnly('me')}>{YOU}</button>
          {s.agents.map((a) => <button key={a.id} aria-pressed={only === a.id} onClick={() => setOnly(a.id)}><Bot color={a.color} seed={a.id} size={14} />{a.name}</button>)}
        </div>
      </div>
      {shown.length ? (
        <table className="au-table">
          <thead><tr><th style={{ width: 90 }}>{t('Zeit')}</th><th style={{ width: '20%' }}>{t('Agent')}</th><th>{t('Ereignis')}</th></tr></thead>
          <tbody>{shown.map((e, i) => {
            const day = new Date(e.ts).setHours(0, 0, 0, 0);
            const prev = i > 0 ? new Date(shown[i - 1].ts).setHours(0, 0, 0, 0) : today0;
            return [
              day !== prev ? <tr key={'d' + i} className="au-day"><td colSpan={3}>{new Date(e.ts).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}</td></tr> : null,
              <tr key={i} onClick={e.to ? () => go(e.to!) : undefined} className={e.to ? '' : 'flat'}>
                <td className="num dim">{clock(e.ts)}</td>
                <td><span className="au-who">{e.agent ? <Bot color={e.agent.color} seed={e.agent.id} size={18} /> : <span className="au-you" />}{e.who}</span></td>
                <td className="ell">{e.text}</td>
              </tr>,
            ];
          })}</tbody>
        </table>
      ) : <p className="au-empty">{q ? t('Nichts gefunden für „{q}“.', { q: q.trim() }) : evs.length ? t('Nichts in dieser Ansicht.') : t('Noch nichts passiert.')}</p>}
    </div>
  );
}

/* ---------------- Gruppenchats ---------------- */
export function GroupsPage({ s }: { s: State }) {
  const narrow = useNarrow();
  const list = [...(s.groups ?? [])].sort((x, y) => y.updatedAt - x.updatedAt);
  if (narrow) return (
    <div className="m-tasks">
      <MHead h={t('Gruppenchats')} p={list.length ? tn(list.length, '{n} Gruppe', '{n} Gruppen') : undefined}><button className="m-ib" onClick={() => go('g/new')} aria-label={t('Gruppenchat starten')}><Icon n="plus" size={21} /></button></MHead>
      {list.length ? (
        <div className="m-group m-tasks-first">
          {list.map((g) => (
            <button key={g.id} className="m-grow m-task" onClick={() => go('g/' + g.id)}>
              <span className="au-stack">{g.members.slice(0, 3).map((m) => { const a = s.agents.find((x) => x.id === m.agentId); return a ? <Bot key={m.agentId} color={a.color} seed={a.id} size={22} /> : null; })}</span>
              <span className="m-grow-t"><b>{g.title}</b><small>{tn(g.members.length, '{n} Agent', '{n} Agenten')} · {ago(g.updatedAt)}</small></span>
              <Icon n="chev" size={14} />
            </button>
          ))}
        </div>
      ) : (
        <div className="au-none"><Icon n="folder" size={22} /><b>{t('Noch keine Gruppenchats')}</b><p>{t('Lass zum Beispiel Recherche und Content gemeinsam einen Beitrag planen.')}</p><button className="au-btn primary" onClick={() => go('g/new')}><Icon n="plus" size={14} />{t('Gruppenchat starten')}</button></div>
      )}
    </div>
  );
  return (
    <div className="au-page">
      <Head h={t('Gruppenchats')} p={t('Mehrere Agenten mit Rollen reden miteinander über ein Thema')}>
        <button className="au-btn primary" onClick={() => go('g/new')}><Icon n="plus" size={14} />{t('Gruppenchat starten')}</button>
      </Head>
      {list.length ? (
        <table className="au-table big">
          <thead><tr><th>{t('Thema')}</th><th style={{ width: '30%' }}>{t('Teilnehmer')}</th><th className="r" style={{ width: 110 }}>{t('Runden')}</th><th className="r" style={{ width: 130 }}>{t('Zuletzt')}</th></tr></thead>
          <tbody>{list.map((g) => (
            <tr key={g.id} onClick={() => go('g/' + g.id)}>
              <td><span className="au-who lg"><span className="au-gic"><Icon n="chat" size={14} /></span><b>{g.title}</b><small>{g.topic}</small></span></td>
              <td><span className="au-stack">{g.members.map((m) => { const a = s.agents.find((x) => x.id === m.agentId); return a ? <Bot key={m.agentId} color={a.color} seed={a.id} size={20} /> : null; })}</span></td>
              <td className="r num">{g.rounds}</td>
              <td className="r num dim">{agoShort(g.updatedAt)}</td>
            </tr>
          ))}</tbody>
        </table>
      ) : (
        <div className="au-none"><Icon n="folder" size={22} /><b>{t('Noch keine Gruppenchats')}</b><p>{t('Lass zum Beispiel Recherche und Content gemeinsam einen Beitrag planen.')}</p><button className="au-btn primary" onClick={() => go('g/new')}><Icon n="plus" size={14} />{t('Gruppenchat starten')}</button></div>
      )}
    </div>
  );
}


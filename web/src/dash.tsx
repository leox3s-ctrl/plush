import { Fragment, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { call, clock, ago, openAsks, type State, type AgentT, type RunT } from './api';
import { Bot, Icon, SearchField, matches } from './ui';
import { go, act, agentName } from './bus';
import { openTask } from './task';
import { lookOf, nowOf, StateTag, runNo, toolsOf, approveNow, modelName, shortRole } from './shell';
import { useNarrow } from './home';

/* Seiten in der Verwaltung: Agenten, Aufgaben, Aktivität, Gruppenchats. Alles Tabellen im selben Raster. */

const vars = (v: Record<string, string | number>) => v as CSSProperties;
const RUN: Record<RunT['status'], { label: string; icon: string; tone: string }> = {
  running: { label: 'Läuft', icon: 'dot', tone: 'run' }, waiting: { label: 'Wartet auf dich', icon: 'dot', tone: 'wait' },
  done: { label: 'Erledigt', icon: 'check', tone: 'done' }, error: { label: 'Fehler', icon: 'alert', tone: 'err' }, stopped: { label: 'Angehalten', icon: 'stop', tone: 'done' },
};
function RunState({ r }: { r: RunT }) {
  const d = RUN[r.status];
  return <span className={'au-rs t-' + d.tone}>{d.icon === 'dot' ? <i className="au-dot" /> : <Icon n={d.icon} size={13} />}{d.label}</span>;
}
/** Schritte „4/6“: aus dem Plan der Aufgabe, sonst die Zahl der Werkzeugschritte. */
function stepsOf(s: State, r: RunT) {
  const plan = r.threadId ? s.threads?.find((t) => t.id === r.threadId)?.task?.plan : undefined;
  if (plan?.length) return `${plan.filter((p) => p.status === 'done' || p.status === 'skip').length}/${plan.length}`;
  return String(r.steps.length);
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


function RunTable({ s, runs, ids }: { s: State; runs: RunT[]; ids?: boolean }) {
  return (
    <table className="au-table">
      <thead><tr>{ids && <th style={{ width: 90 }}>ID</th>}<th>Aufgabe</th><th style={{ width: '18%' }}>Zuständig</th><th style={{ width: '16%' }}>Status</th><th className="r" style={{ width: 80 }}>Schritte</th>{ids && <th className="r" style={{ width: 110 }}>Gestartet</th>}</tr></thead>
      <tbody>{runs.map((r) => {
        const a = s.agents.find((x) => x.id === r.agentId);
        return (
          <tr key={r.id} onClick={() => go('runs/' + r.id)}>
            {ids && <td className="num dim">L-{runNo(s, r)}</td>}
            <td className="strong">{r.title || 'Lauf'}</td>
            <td><span className="au-who">{a && <Bot color={a.color} seed={a.id} size={18} />}{a?.name ?? 'Agent'}</span></td>
            <td><RunState r={r} /></td>
            <td className="r num">{stepsOf(s, r)}</td>
            {ids && <td className="r num dim" title={new Date(r.startedAt).toLocaleString('de-DE')}>{ago(r.startedAt).replace('vor ', '')}</td>}
          </tr>
        );
      })}</tbody>
    </table>
  );
}

/* ---------------- Agenten ---------------- */
export function AgentsPage({ s }: { s: State }) {
  const narrow = useNarrow();
  const list = [...s.agents].sort((x, y) => Number(!!y.isChief) - Number(!!x.isChief));
  if (narrow) return (
    <div className="m-tasks">
      <MHead h="Agenten" p={`${list.length} Agenten`}><button className="m-ib" onClick={() => go('hire')} aria-label="Agent einstellen"><Icon n="plus" size={21} /></button></MHead>
      <div className="m-group m-tasks-first">
        {list.map((a) => {
          const look = lookOf(s, a);
          return (
            <button key={a.id} className="m-grow m-task" onClick={() => go('a/' + a.id)}>
              <Bot color={a.color} seed={a.id} status={agentLook(look)} size={32} />
              <span className="m-grow-t">
                <b>{a.name}</b>
                <small className={look === 'running' ? 'live' : look === 'waiting' ? 'warn' : look === 'error' ? 'bad' : ''}>{look === 'idle' ? (a.isChief ? 'bereit, verteilt deine Aufträge' : shortRole(a) ? `bereit · ${shortRole(a)}` : 'bereit') : nowOf(s, a, look)}</small>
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
      <Head h="Agenten" p={`${list.length} Agenten · Modell und Werkzeuge stellst du pro Agent ein`}>
        <button className="au-btn" onClick={() => go('hire')}><Icon n="plus" size={14} />Agent einstellen</button>
      </Head>
      <table className="au-table big">
        <thead><tr><th style={{ width: '28%' }}>Agent</th><th style={{ width: '14%' }}>Zustand</th><th>Jetzt</th><th style={{ width: '13%' }}>Modell</th><th style={{ width: '18%' }}>Werkzeuge</th></tr></thead>
        <tbody>{list.map((a) => {
          const look = lookOf(s, a);
          return (
            <tr key={a.id} onClick={() => go('a/' + a.id)}>
              <td><span className="au-who lg"><Bot color={a.color} seed={a.id} status={look === 'running' ? 'running' : look === 'waiting' ? 'waiting' : 'idle'} size={24} /><b>{a.name}</b><small>{a.isChief ? 'Koordination' : shortRole(a)}</small></span></td>
              <td><StateTag look={look} /></td>
              <td className="ell">{look === 'idle' ? 'Wartet auf einen Auftrag' : nowOf(s, a, look)}</td>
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
export function TasksPage({ s }: { s: State }) {
  const narrow = useNarrow();
  const runs = [...s.runs].filter((r) => !r.parentRunId).sort((x, y) => y.startedAt - x.startedAt).slice(0, 80);
  const live = runs.filter((r) => r.status === 'running' || r.status === 'waiting').length;
  const asks = openAsks(s);
  if (narrow) return <TasksMobile s={s} runs={runs} live={live} asks={asks} />;
  return (
    <div className="au-page">
      <Head h="Aufgaben" p={`${runs.length} Aufgaben · ${live} ${live === 1 ? 'läuft' : 'laufen'}`}>
        <button className="au-btn ghost" onClick={() => go('inbox')}><Icon n="inbox" size={14} />Verlauf der Freigaben</button>
        <button className="au-btn primary" onClick={openTask}><Icon n="plus" size={14} />Neue Aufgabe</button>
      </Head>
      {asks.length > 0 && (
        <section className="au-block tight">
          <div className="au-block-h"><h2>Braucht dich</h2><small>{asks.length}</small></div>
          <table className="au-table">
            <tbody>{asks.map((x) => {
              const a = s.agents.find((y) => y.id === x.a.agentId);
              const q = x.a.kind === 'question';
              return (
                <tr key={x.a.id} onClick={() => go(askTo(s, x))}>
                  <td style={{ width: '22%' }}><span className="au-who">{a && <Bot color={a.color} seed={a.id} status="waiting" size={18} />}{agentName(s, x.a.agentId)}</span></td>
                  <td>{q ? 'Frage' : 'Freigabe'} · {x.a.title}</td>
                  <td className="r num dim" style={{ width: 90 }}>{clock(x.a.ts)}</td>
                  <td className="r" style={{ width: 120 }}>{q ? <button className="au-btn warn sm" onClick={(e) => { e.stopPropagation(); go(askTo(s, x)); }}>Antworten</button> : <button className="au-btn sm" onClick={(e) => { e.stopPropagation(); void approveNow(x.a.id); }}>Freigeben</button>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </section>
      )}
      {runs.length ? <RunTable s={s} runs={runs} ids /> : (
        <div className="au-none"><Icon n="task" size={22} /><b>Noch keine Aufgaben</b><p>Beschreib ein Endergebnis, der Agent plant den Weg und fragt nach, wenn etwas fehlt.</p><button className="au-btn primary" onClick={openTask}><Icon n="plus" size={14} />Neue Aufgabe</button></div>
      )}
    </div>
  );
}

/** iPhone: dieselben Aufgaben als Liste im Stil der Team-Seite statt der breiten Tabelle. */
function TasksMobile({ s, runs, live, asks }: { s: State; runs: RunT[]; live: number; asks: ReturnType<typeof openAsks> }) {
  // Wie im Team-Reiter: „läuft“ zählt nur, was gerade arbeitet; was auf dich wartet, steht extra.
  const run = runs.filter((r) => r.status === 'running').length, wait = live - run;
  const sub = runs.length ? [`${runs.length} ${runs.length === 1 ? 'Aufgabe' : 'Aufgaben'}`, run ? `${run} ${run === 1 ? 'läuft' : 'laufen'}` : '', wait ? `${wait} ${wait === 1 ? 'wartet' : 'warten'} auf dich` : ''].filter(Boolean).join(' · ') : '';
  return (
    <div className="m-tasks">
      <MHead h="Aufgaben" p={sub}><button className="m-ib" onClick={openTask} aria-label="Neue Aufgabe"><Icon n="plus" size={21} /></button></MHead>
      {asks.length > 0 && <>
        <div className="m-gh">Braucht dich</div>
        <div className="m-group">
          {asks.map((x) => {
            const a = s.agents.find((y) => y.id === x.a.agentId);
            const q = x.a.kind === 'question';
            return (
              <div key={x.a.id} className="m-grow m-task">
                <button className="m-task-main" onClick={() => go(askTo(s, x))}>
                  {a ? <Bot color={a.color} seed={a.id} status="waiting" size={32} /> : <span className="m-grow-ic"><Icon n="inbox" size={19} /></span>}
                  <span className="m-grow-t"><b>{x.a.title}</b><small className="warn">{q ? 'Frage' : 'Freigabe'} · {agentName(s, x.a.agentId)} · {clock(x.a.ts)}</small></span>
                </button>
                {q ? <button className="au-btn warn sm" onClick={() => go(askTo(s, x))}>Antworten</button>
                  : <button className="au-btn sm" onClick={() => void approveNow(x.a.id)}>Freigeben</button>}
              </div>
            );
          })}
        </div>
      </>}
      {runs.length ? <>
        {asks.length > 0 && <div className="m-gh">Alle Aufgaben</div>}
        <div className={'m-group' + (asks.length ? '' : ' m-tasks-first')}>
          {runs.map((r) => {
            const a = s.agents.find((x) => x.id === r.agentId);
            const d = RUN[r.status];
            return (
              <button key={r.id} className="m-grow m-task" onClick={() => go('runs/' + r.id)}>
                {a ? <Bot color={a.color} seed={a.id} status={r.status === 'running' ? 'running' : r.status === 'waiting' ? 'waiting' : 'idle'} size={32} /> : <span className="m-grow-ic"><Icon n="task" size={19} /></span>}
                <span className="m-grow-t">
                  <b>{r.title || 'Lauf'}</b>
                  <small><span className={'m-task-st t-' + d.tone}>{d.label}</span> · {a?.name ?? 'Agent'} · {ago(r.startedAt)}</small>
                </span>
                {stepsOf(s, r).includes('/') && <span className="m-grow-meta num">{stepsOf(s, r)}</span>}
                <Icon n="chev" size={14} />
              </button>
            );
          })}
        </div>
      </> : (
        <div className="au-none"><Icon n="task" size={22} /><b>Noch keine Aufgaben</b><p>Beschreib ein Endergebnis, der Agent plant den Weg und fragt nach, wenn etwas fehlt.</p><button className="au-btn primary" onClick={openTask}><Icon n="plus" size={14} />Neue Aufgabe</button></div>
      )}
    </div>
  );
}

/* ---------------- Aktivität ---------------- */
type Ev = { ts: number; who: string; agent?: AgentT; text: string; to?: string };
export function ActivityPage({ s }: { s: State }) {
  const narrow = useNarrow();
  const [only, setOnly] = useState<string>('');
  const [q, setQ] = useState('');
  const evs = useMemo(() => {
    const out: Ev[] = [];
    const byId = new Map(s.agents.map((a) => [a.id, a]));
    for (const r of s.runs) {
      const a = byId.get(r.agentId);
      for (const st of r.steps) out.push({ ts: st.ts, who: a?.name ?? 'Agent', agent: a, text: st.label, to: 'runs/' + r.id });
      if (r.status === 'done' && r.endedAt) out.push({ ts: r.endedAt, who: a?.name ?? 'Agent', agent: a, text: `Fertig: ${r.title}`, to: 'runs/' + r.id });
      if (r.status === 'error' && r.endedAt) out.push({ ts: r.endedAt, who: a?.name ?? 'Agent', agent: a, text: `Fehler: ${r.error ?? r.title}`, to: 'runs/' + r.id });
    }
    for (const m of s.messages) {
      if (m.from === 'user' && !m.groupId) out.push({ ts: m.ts, who: 'Du', text: `Auftrag an ${byId.get(m.agentId)?.name ?? 'Agent'}: ${m.text.replace(/\s+/g, ' ').slice(0, 90)}`, to: 'a/' + m.agentId });
      if (m.from === 'handoff' && m.by) { const a = byId.get(m.agentId); out.push({ ts: m.ts, who: a?.name ?? 'Agent', agent: a, text: m.by, to: 'a/' + m.agentId }); }
    }
    for (const ap of s.approvals) if (ap.decidedAt) out.push({ ts: ap.decidedAt, who: ap.decidedBy === 'Autopilot' ? 'Prüfer' : ap.decidedBy || 'Du', text: `${ap.status === 'approved' ? 'Freigegeben' : ap.status === 'answered' ? 'Beantwortet' : ap.status === 'denied' ? 'Abgelehnt' : 'Verfallen'}: ${ap.title}` });
    for (const l of s.log ?? []) out.push({ ts: l.ts, who: l.who, agent: s.agents.find((a) => a.name === l.who), text: l.what });
    return out.sort((x, y) => y.ts - x.ts);
  }, [s.runs, s.messages, s.approvals, s.log, s.agents]);
  // Erst filtern, dann kürzen: die Suche findet auch ältere Ereignisse.
  const shown = evs.filter((e) => (!only || (only === 'me' ? e.who === 'Du' : e.agent?.id === only)) && matches(q, e.who, e.text)).slice(0, 400);
  const today0 = new Date().setHours(0, 0, 0, 0);
  if (narrow) {
    const days: { label: string; evs: Ev[] }[] = [];
    for (const e of shown) {
      const label = new Date(e.ts).setHours(0, 0, 0, 0) === today0 ? 'Heute' : new Date(e.ts).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
      if (days[days.length - 1]?.label !== label) days.push({ label, evs: [] });
      days[days.length - 1].evs.push(e);
    }
    return (
      <div className="m-tasks">
        <MHead h="Aktivität" p={`heute ${evs.filter((e) => e.ts >= today0).length} Ereignisse`}><button className="m-ib" onClick={() => go('arbeit/laeufe')} aria-label="Läufe und Statistik"><Icon n="trend" size={20} /></button></MHead>
        <div className="au-tools m-act-tools">
          <SearchField q={q} setQ={setQ} label="Aktivität durchsuchen" />
          <div className="au-filter">
            <button aria-pressed={!only} onClick={() => setOnly('')}>Alle</button>
            <button aria-pressed={only === 'me'} onClick={() => setOnly('me')}>Du</button>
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
        )) : <p className="au-empty m-act-empty">{q ? `Nichts gefunden für „${q.trim()}“.` : evs.length ? 'Nichts in dieser Ansicht.' : 'Noch nichts passiert.'}</p>}
      </div>
    );
  }
  return (
    <div className="au-page">
      <Head h="Aktivität" p={`Alles, was dein Team getan hat · heute ${evs.filter((e) => e.ts >= today0).length} Ereignisse`}>
        <button className="au-btn ghost" onClick={() => go('runs')}><Icon n="trend" size={14} />Läufe und Statistik</button>
      </Head>
      <div className="au-tools">
        <SearchField q={q} setQ={setQ} label="Aktivität durchsuchen" hint="/" />
        <div className="au-filter">
          <button aria-pressed={!only} onClick={() => setOnly('')}>Alle</button>
          <button aria-pressed={only === 'me'} onClick={() => setOnly('me')}>Du</button>
          {s.agents.map((a) => <button key={a.id} aria-pressed={only === a.id} onClick={() => setOnly(a.id)}><Bot color={a.color} seed={a.id} size={14} />{a.name}</button>)}
        </div>
      </div>
      {shown.length ? (
        <table className="au-table">
          <thead><tr><th style={{ width: 90 }}>Zeit</th><th style={{ width: '20%' }}>Agent</th><th>Ereignis</th></tr></thead>
          <tbody>{shown.map((e, i) => {
            const day = new Date(e.ts).setHours(0, 0, 0, 0);
            const prev = i > 0 ? new Date(shown[i - 1].ts).setHours(0, 0, 0, 0) : today0;
            return [
              day !== prev ? <tr key={'d' + i} className="au-day"><td colSpan={3}>{new Date(e.ts).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</td></tr> : null,
              <tr key={i} onClick={e.to ? () => go(e.to!) : undefined} className={e.to ? '' : 'flat'}>
                <td className="num dim">{clock(e.ts)}</td>
                <td><span className="au-who">{e.agent ? <Bot color={e.agent.color} seed={e.agent.id} size={18} /> : <span className="au-you" />}{e.who}</span></td>
                <td className="ell">{e.text}</td>
              </tr>,
            ];
          })}</tbody>
        </table>
      ) : <p className="au-empty">{q ? `Nichts gefunden für „${q.trim()}“.` : evs.length ? 'Nichts in dieser Ansicht.' : 'Noch nichts passiert.'}</p>}
    </div>
  );
}

/* ---------------- Gruppenchats ---------------- */
export function GroupsPage({ s }: { s: State }) {
  const narrow = useNarrow();
  const list = [...(s.groups ?? [])].sort((x, y) => y.updatedAt - x.updatedAt);
  if (narrow) return (
    <div className="m-tasks">
      <MHead h="Gruppenchats" p={list.length ? `${list.length} ${list.length === 1 ? 'Gruppe' : 'Gruppen'}` : undefined}><button className="m-ib" onClick={() => go('g/new')} aria-label="Gruppenchat starten"><Icon n="plus" size={21} /></button></MHead>
      {list.length ? (
        <div className="m-group m-tasks-first">
          {list.map((g) => (
            <button key={g.id} className="m-grow m-task" onClick={() => go('g/' + g.id)}>
              <span className="au-stack">{g.members.slice(0, 3).map((m) => { const a = s.agents.find((x) => x.id === m.agentId); return a ? <Bot key={m.agentId} color={a.color} seed={a.id} size={22} /> : null; })}</span>
              <span className="m-grow-t"><b>{g.title}</b><small>{g.members.length} Agenten · {ago(g.updatedAt)}</small></span>
              <Icon n="chev" size={14} />
            </button>
          ))}
        </div>
      ) : (
        <div className="au-none"><Icon n="folder" size={22} /><b>Noch keine Gruppenchats</b><p>Lass zum Beispiel Recherche und Content gemeinsam einen Beitrag planen.</p><button className="au-btn primary" onClick={() => go('g/new')}><Icon n="plus" size={14} />Gruppenchat starten</button></div>
      )}
    </div>
  );
  return (
    <div className="au-page">
      <Head h="Gruppenchats" p="Mehrere Agenten mit Rollen reden miteinander über ein Thema">
        <button className="au-btn primary" onClick={() => go('g/new')}><Icon n="plus" size={14} />Gruppenchat starten</button>
      </Head>
      {list.length ? (
        <table className="au-table big">
          <thead><tr><th>Thema</th><th style={{ width: '30%' }}>Teilnehmer</th><th className="r" style={{ width: 110 }}>Runden</th><th className="r" style={{ width: 130 }}>Zuletzt</th></tr></thead>
          <tbody>{list.map((g) => (
            <tr key={g.id} onClick={() => go('g/' + g.id)}>
              <td><span className="au-who lg"><span className="au-gic"><Icon n="chat" size={14} /></span><b>{g.title}</b><small>{g.topic}</small></span></td>
              <td><span className="au-stack">{g.members.map((m) => { const a = s.agents.find((x) => x.id === m.agentId); return a ? <Bot key={m.agentId} color={a.color} seed={a.id} size={20} /> : null; })}</span></td>
              <td className="r num">{g.rounds}</td>
              <td className="r num dim">{ago(g.updatedAt).replace('vor ', '')}</td>
            </tr>
          ))}</tbody>
        </table>
      ) : (
        <div className="au-none"><Icon n="folder" size={22} /><b>Noch keine Gruppenchats</b><p>Lass zum Beispiel Recherche und Content gemeinsam einen Beitrag planen.</p><button className="au-btn primary" onClick={() => go('g/new')}><Icon n="plus" size={14} />Gruppenchat starten</button></div>
      )}
    </div>
  );
}


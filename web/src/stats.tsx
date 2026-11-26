import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { type AgentT, type ApprovalT, type RunT, type State } from './api';
import { Bot, Icon } from './ui';
import { go } from './bus';

/* Statistik: working hours of the team, read from the stored runs (the server keeps the last 400).
   Work time is the run's duration minus the time it sat waiting on an approval, so a run that waited
   three hours for a click does not count as three hours of work. */

const H = 36e5, D = 864e5;
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const WD_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const RANGES = [
  { id: '7d', label: '7 Tage', since: 'in den letzten 7 Tagen', ms: 7 * D },
  { id: '30d', label: '30 Tage', since: 'in den letzten 30 Tagen', ms: 30 * D },
  { id: 'all', label: 'Alles', since: '', ms: Infinity },
] as const;
type RangeId = (typeof RANGES)[number]['id'];

/** "42 min", "3 Std 12 min", "41 Std". */
export function hrs(ms: number) {
  if (ms <= 0) return '–';
  const m = Math.round(ms / 6e4);
  if (m < 1) return `${Math.max(1, Math.round(ms / 1000))} s`;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return h >= 10 || !r ? `${h} Std` : `${h} Std ${r} min`;
}
const pct = (x: number) => `${Math.round(x * 100)} %`;
const dayKey = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const wdOf = (t: number) => (new Date(t).getDay() + 6) % 7; // Monday = 0
/** "mcp__gmail__send_email" → "send email (gmail)"; built-in tools stay as they are. */
const shortTool = (t: string) => {
  const m = /^mcp__(.+?)__(.+)$/.exec(t);
  return m ? `${m[2].replace(/_/g, ' ')} (${m[1].replace(/_/g, ' ')})` : t.replace(/_/g, ' ');
};

/** Run time minus approval waits, as [start, end] pieces. */
function workPieces(r: RunT, waits: ApprovalT[], now: number): [number, number][] {
  const end = r.endedAt ?? now;
  let pieces: [number, number][] = [[r.startedAt, end]];
  for (const a of waits) {
    const ws = a.ts, we = a.decidedAt ?? end;
    pieces = pieces.flatMap(([s, e]) => (we <= s || ws >= e ? [[s, e]] : ([[s, ws], [we, e]] as [number, number][]).filter(([x, y]) => y > x)));
  }
  return pieces;
}
/** Splits [s, e] at full local hours; calls f(hourStart, ms). */
function eachHour(s: number, e: number, f: (h: number, ms: number) => void) {
  let t = s;
  while (t < e) {
    const n = new Date(t); n.setMinutes(60, 0, 0);
    const stop = Math.min(e, n.getTime());
    f(t, stop - t);
    t = stop;
  }
}

type AgentStat = { id: string; a?: AgentT; work: number; runs: number; ok: number; bad: number; steps: number; night: number; early: number };

function compute(s: State, from: number, now: number) {
  const runs = s.runs.filter((r) => (r.endedAt ?? now) >= from);
  const waitsByRun = new Map<string, ApprovalT[]>();
  for (const a of s.approvals) if (a.runId) (waitsByRun.get(a.runId) ?? waitsByRun.set(a.runId, []).get(a.runId)!).push(a);

  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ ms: 0, runs: new Set<string>() })));
  const byDay = new Map<number, number>();
  const per = new Map<string, AgentStat>();
  const tools = new Map<string, number>();
  let work = 0, night = 0, steps = 0, ok = 0, bad = 0, waited = 0;
  let longest: { r: RunT; ms: number } | undefined;

  for (const r of runs) {
    const known = s.agents.find((a) => a.id === r.agentId);
    const k = known ? r.agentId : '__gone';
    const g = per.get(k) ?? { id: k, a: known, work: 0, runs: 0, ok: 0, bad: 0, steps: 0, night: 0, early: 0 };
    per.set(k, g);
    const pieces = workPieces(r, waitsByRun.get(r.id) ?? [], now);
    let rw = 0;
    for (const [ps, pe] of pieces) {
      eachHour(Math.max(ps, from), Math.min(pe, now), (h, ms) => {
        const d = new Date(h), wd = wdOf(h), hr = d.getHours();
        const c = grid[wd][hr]; c.ms += ms; c.runs.add(r.id);
        byDay.set(dayKey(h), (byDay.get(dayKey(h)) ?? 0) + ms);
        if (hr >= 22 || hr < 7) { night += ms; g.night += ms; }
        if (hr >= 5 && hr < 8) g.early += ms;
        rw += ms;
      });
    }
    /* now is the end of the window: for the previous period, a run reaching into this one is cut there. */
    waited += Math.max(0, (Math.min(r.endedAt ?? now, now) - Math.max(r.startedAt, from)) - rw);
    work += rw;
    steps += r.steps.length;
    if (r.status === 'done') ok++;
    if (r.status === 'error') bad++;
    for (const st of r.steps) if (st.ts >= from) tools.set(shortTool(st.tool), (tools.get(shortTool(st.tool)) ?? 0) + 1);
    if (!longest || rw > longest.ms) longest = { r, ms: rw };

    g.work += rw; g.runs++; g.steps += r.steps.length;
    if (r.status === 'done') g.ok++;
    if (r.status === 'error') g.bad++;
  }

  /* Core hours: the shortest run of consecutive hours of the day that holds 80 % of the work. */
  const hourTot = Array.from({ length: 24 }, (_, h) => grid.reduce((n, row) => n + row[h].ms, 0));
  let core: [number, number] | undefined;
  if (work > 0) {
    for (let len = 1; len <= 24 && !core; len++)
      for (let st = 0; st < 24; st++) {
        let sum = 0;
        for (let i = 0; i < len; i++) sum += hourTot[(st + i) % 24];
        if (sum >= work * 0.8) { core = [st, (st + len) % 24]; break; }
      }
  }

  let max = 0, peak: { wd: number; h: number } | undefined;
  grid.forEach((row, wd) => row.forEach((c, h) => { if (c.ms > max) { max = c.ms; peak = { wd, h }; } }));
  const busiestDay = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];

  /* Streak: days in a row with at least one run, counted back from today (yesterday keeps it alive). */
  const days = new Set(s.runs.map((r) => dayKey(r.startedAt)));
  let streak = 0;
  for (let d = days.has(dayKey(now)) ? dayKey(now) : dayKey(now - D); days.has(d); d = dayKey(d - D / 2)) streak++;
  let best = 0, cur = 0, prev = 0;
  for (const d of [...days].sort((a, b) => a - b)) { cur = prev && Math.round((d - prev) / D) === 1 ? cur + 1 : 1; best = Math.max(best, cur); prev = d; }

  const agents = [...per.values()].sort((a, b) => b.work - a.work);
  return {
    runs, work, night, steps, ok, bad, waited, grid, max, peak, core, busiestDay, streak, best,
    longest, agents, tools: [...tools.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
  };
}

export function Stats({ s, now }: { s: State; now: number }) {
  const [range, setRange] = useState<RangeId>(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem('tw-stats-range'); } catch {}
    return RANGES.find((x) => x.id === saved)?.id ?? '30d';
  });
  const pick = (id: RangeId) => { setRange(id); try { localStorage.setItem('tw-stats-range', id); } catch {} };
  const R = RANGES.find((x) => x.id === range) ?? RANGES[1];
  const from = R.ms === Infinity ? 0 : now - R.ms;
  /* Recompute once a minute, not every live tick. */
  const tick = Math.floor(now / 6e4);
  const st = useMemo(() => compute(s, from, now), [s.runs, s.approvals, s.agents, range, tick]);
  const prev = useMemo(() => (R.ms === Infinity ? null : compute({ ...s, runs: s.runs.filter((r) => r.startedAt < from) }, from - R.ms, from)), [s.runs, s.approvals, range, tick]);
  const oldest = s.runs[0]?.startedAt;

  if (!st.runs.length) return (
    <>
      <StatsHead range={range} pick={pick} oldest={oldest} capped={s.runs.length >= 400} />
      <div className="blank"><b>Noch nichts zu zählen</b><p>{s.runs.length ? 'In diesem Zeitraum hat kein Agent gearbeitet.' : 'Sobald deine Agenten arbeiten, siehst du hier ihre Stunden.'}</p></div>
    </>
  );

  /* Compare only when the stored runs reach back over the whole previous period and it had real work. */
  const covered = R.ms !== Infinity && oldest != null && (s.runs.length < 400 || oldest <= from - R.ms);
  const delta = covered && prev && prev.work > 30 * 6e4 ? st.work / prev.work - 1 : null;
  const doneish = st.ok + st.bad;
  const q = doneish ? st.ok / doneish : null;
  const qTone = q == null ? '' : q >= 0.9 ? 'ok' : q >= 0.7 ? 'warn' : 'bad';
  const record = st.streak >= 3 && st.streak >= st.best;

  return (
    <>
      <StatsHead range={range} pick={pick} oldest={oldest} capped={s.runs.length >= 400} />

      <section className="st-hero">
        <div className="st-big">
          <b>{hrs(st.work)}</b>
          <span>
            gearbeitet{R.since ? ` ${R.since}` : ''}
            {delta != null && <em className={'st-badge ' + (delta >= 0 ? 'ok' : 'mute')}><Icon n="trend" size={12} />{delta > 9.99 ? '×' + (delta + 1).toFixed(0) : (delta >= 0 ? '+' : '−') + pct(Math.abs(delta))} zum Zeitraum davor</em>}
          </span>
        </div>
        <dl className="st-kv">
          <div><span className="st-ico c-sky"><Icon n="clock" size={15} /></span><dt>Kernzeit</dt><dd>{st.core ? `${st.core[0]}–${st.core[1] || 24} Uhr` : '–'}</dd></div>
          <div><span className={'st-ico t-' + (qTone || 'mute')}><Icon n="target" size={15} /></span><dt>Erfolgsquote</dt><dd className={'t-' + qTone}>{q != null ? pct(q) : '–'}</dd></div>
          <div title={`Rekord: ${st.best} ${st.best === 1 ? 'Tag' : 'Tage'}`}>
            <span className={'st-ico ' + (st.streak >= 3 ? 'c-amber hot' : 't-mute')}><Icon n="flame" size={15} /></span>
            <dt>Serie{record && <em className="st-badge warn">Rekord</em>}</dt><dd>{st.streak} {st.streak === 1 ? 'Tag' : 'Tage'}</dd>
          </div>
        </dl>
      </section>

      <PunchCard st={st} />

      <div className="st-two">
        <Timesheet st={st} />
        <Facts st={st} />
      </div>
    </>
  );
}

function StatsHead({ range, pick, oldest, capped }: { range: RangeId; pick: (id: RangeId) => void; oldest?: number; capped: boolean }) {
  return (
    <div className="st-head">
      <p>
        Arbeitszeit ohne die Wartezeit auf deine Freigaben.
        {capped && oldest ? ` Basis: die letzten 400 Läufe, ab ${new Date(oldest).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}.` : ''}
      </p>
      <div className="seg" role="tablist" aria-label="Zeitraum der Statistik">
        {RANGES.map((x) => <button key={x.id} role="tab" className={x.id === range ? 'on' : ''} aria-selected={x.id === range} onClick={() => pick(x.id)}>{x.label}</button>)}
      </div>
    </div>
  );
}

type St = ReturnType<typeof compute>;

/* ---------- working hours: weekday × hour of day ---------- */
function PunchCard({ st }: { st: St }) {
  const host = useRef<HTMLElement>(null);
  const [tip, setTip] = useState<{ wd: number; h: number; x: number; y: number } | null>(null);
  const lvl = (v: number) => (v <= 0 ? 0 : Math.round(14 + 66 * Math.sqrt(v / st.max)));
  const show = (e: React.MouseEvent | React.FocusEvent, wd: number, h: number) => {
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect(), o = host.current!.getBoundingClientRect();
    setTip({ wd, h, x: Math.min(Math.max(b.left + b.width / 2 - o.left, 110), o.width - 110), y: b.bottom - o.top });
  };
  const end = st.core ? st.core[1] || 24 : 0;
  const inCore = (h: number) => !!st.core && (st.core[0] < end ? h >= st.core[0] && h < end : h >= st.core[0] || h < st.core[1]);
  const c = tip && st.grid[tip.wd][tip.h];

  return (
    <section className="pc card" ref={host} onMouseLeave={() => setTip(null)} aria-label="Working Hours: Arbeitszeit nach Wochentag und Uhrzeit">
      <header className="st-sec-h">
        <h2>Working Hours</h2>
        {st.core && <em className="st-badge signal"><Icon n="clock" size={12} />Kernzeit {st.core[0]}–{st.core[1] || 24} Uhr</em>}
        {st.peak && <em className="st-badge"><Icon n="zap" size={12} />Peak {WD[st.peak.wd]} {st.peak.h} Uhr</em>}
      </header>
      <div className="pc-grid">
        <span />
        <div className="pc-hours">{Array.from({ length: 24 }, (_, h) => <time key={h} className={(inCore(h) ? 'core' : '') + (inCore(h) && !inCore((h + 1) % 24) ? ' last' : '')}>{h % 3 === 0 ? h : ''}</time>)}</div>
        {st.grid.map((row, wd) => (
          <div key={wd} className="pc-row">
            <span className={'pc-wd' + (wd >= 5 ? ' we' : '')}>{WD[wd]}</span>
            <div className="pc-cells">
              {row.map((cell, h) => cell.ms ? (
                <button key={h} className={'pc-cell' + (tip?.wd === wd && tip.h === h ? ' hot' : '')} style={{ '--p': lvl(cell.ms) + '%' } as CSSProperties}
                  onMouseEnter={(e) => show(e, wd, h)} onFocus={(e) => show(e, wd, h)} onBlur={() => setTip(null)}
                  aria-label={`${WD_LONG[wd]} ${h}–${h + 1} Uhr: ${hrs(cell.ms)}`} />
              ) : <i key={h} className="pc-cell off" />)}
            </div>
          </div>
        ))}
      </div>
      <div className="pc-foot">
        <span><i className="pc-core-key" />Kernzeit: 80 % der Arbeit</span>
        <span className="pc-legend" aria-hidden="true">weniger{[0, 25, 45, 65, 80].map((p) => <i key={p} className={p ? '' : 'off'} style={{ '--p': p + '%' } as CSSProperties} />)}mehr</span>
      </div>
      {tip && c && (
        <div className="tl-tip pc-tip" style={{ left: tip.x, top: tip.y + 8 }}>
          <div className="tl-tip-h"><b>{WD_LONG[tip.wd]}s, {tip.h}–{tip.h + 1} Uhr</b></div>
          <div className="tl-tip-m"><span>{hrs(c.ms)} gearbeitet</span><span>{c.runs.size} {c.runs.size === 1 ? 'Lauf' : 'Läufe'}</span></div>
        </div>
      )}
    </section>
  );
}

/** Up to two little badges per agent, from its own numbers. */
function badgesOf(g: AgentStat, rank: number, n: number) {
  const out: { label: string; icon: string; tone: string; hint: string }[] = [];
  if (rank === 0 && n > 1) out.push({ label: 'Top', icon: 'trophy', tone: 'signal', hint: 'Die meisten Arbeitsstunden im Team' });
  if (g.runs >= 3 && g.bad === 0) out.push({ label: 'Fehlerfrei', icon: 'check', tone: 'ok', hint: 'Kein Lauf mit Fehler' });
  else if (g.runs >= 4 && g.bad / g.runs > 0.25) out.push({ label: 'Fehleranfällig', icon: 'x', tone: 'bad', hint: `${g.bad} von ${g.runs} Läufen mit Fehler` });
  if (g.work > 0 && g.night / g.work > 0.25) out.push({ label: 'Nachteule', icon: 'moon', tone: 'violet', hint: 'Mehr als ein Viertel der Arbeit zwischen 22 und 7 Uhr' });
  else if (g.work > 0 && g.early / g.work > 0.2) out.push({ label: 'Frühaufsteher', icon: 'sun', tone: 'warn', hint: 'Viel Arbeit zwischen 5 und 8 Uhr' });
  return out.slice(0, 2);
}

/* ---------- timesheet per agent ---------- */
function Timesheet({ st }: { st: St }) {
  const top = st.agents[0]?.work ?? 0;
  return (
    <section className="st-list" aria-label="Stundenzettel pro Agent">
      <h2>Stundenzettel</h2>
      <ol>
        {st.agents.map((g, i) => {
          const q = g.ok + g.bad ? g.ok / (g.ok + g.bad) : null;
          return (
            <li key={g.id}>
              <button className="ts-row" onClick={() => g.a && go('a/' + g.a.id)} disabled={!g.a}>
                {g.a ? <Bot color={g.a.color} seed={g.a.id} size={22} /> : <span className="tl-gone" />}
                <span className="ts-main">
                  <span className="ts-name"><b>{g.a?.name ?? 'Entfernt'}</b><small>{g.runs} {g.runs === 1 ? 'Lauf' : 'Läufe'}{q != null ? ` · ${pct(q)} ok` : ''}</small>
                    {badgesOf(g, i, st.agents.length).map((b) => <em key={b.label} className={'st-badge ' + b.tone} title={b.hint}><Icon n={b.icon} size={11} />{b.label}</em>)}
                  </span>
                  <span className={'ts-bar c-' + (g.a?.color ?? 'slate')}><i style={{ width: top ? `${Math.max(2, (g.work / top) * 100)}%` : 0 }} /></span>
                </span>
                <span className="ts-h">{hrs(g.work)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/* ---------- a few fun facts, as plain lines ---------- */
function Facts({ st }: { st: St }) {
  const night = st.work ? st.night / st.work : 0;
  const items: { k: string; v: string; icon: string; c: string; run?: RunT }[] = [];
  if (st.longest && st.longest.ms > 0) items.push({ k: 'Längster Einsatz', v: hrs(st.longest.ms), icon: 'zap', c: 'c-sky', run: st.longest.r });
  if (st.busiestDay) items.push({ k: `Stärkster Tag (${new Date(st.busiestDay[0]).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })})`, v: hrs(st.busiestDay[1]), icon: 'cal', c: 'c-mint' });
  if (st.tools[0]) items.push({ k: 'Lieblingswerkzeug', v: st.tools[0][0], icon: 'wrench', c: 'c-teal' });
  items.push({ k: 'Nachtschicht (22–7 Uhr)', v: pct(night), icon: 'moon', c: 'c-violet' });
  if (st.waited > 6e4) items.push({ k: 'Auf deine Freigabe gewartet', v: hrs(st.waited), icon: 'hourglass', c: 'c-amber' });

  return (
    <section className="st-list" aria-label="Fun Facts">
      <h2>Fun Facts</h2>
      <ul>
        {items.map((it) => {
          const body = <><span className={'st-ico ' + it.c}><Icon n={it.icon} size={14} /></span><span className="fx-k">{it.k}</span><b title={it.v}>{it.v}</b></>;
          return (
            <li key={it.k}>
              {it.run
                ? <button className="fx-row" onClick={() => go('runs/' + it.run!.id)} title={it.run.title}>{body}</button>
                : <div className="fx-row">{body}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

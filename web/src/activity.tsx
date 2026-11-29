import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ago, clock, type AgentT, type RunT, type State } from './api';
import { Bot, Icon, SearchField, matches } from './ui';
import { go } from './bus';
import { saveSynced } from './sync';
import { Stats, hrs } from './stats';
import { t, tn, locale } from './i18n';
import './stats.css';
import './activity.css';

/* Aktivität: a live heatmap (one row per agent, one column per time slot),
   a small totals strip and the run list grouped by day. */

const TRIGGER = { chat: t('Chat'), routine: t('Automation'), webhook: t('Webhook'), handoff: t('Übergabe'), group: t('Gruppenchat') } as const;
const RUNST = { running: t('läuft'), waiting: t('wartet auf dich'), done: t('fertig'), error: t('Fehler'), stopped: t('angehalten') } as const;
const money = (c?: number) => (c == null ? '–' : new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', minimumFractionDigits: c < 0.1 ? 3 : 2, maximumFractionDigits: c < 0.1 ? 3 : 2 }).format(c));
const live = (r: RunT) => r.status === 'running' || r.status === 'waiting';

const H = 36e5;
/** "42 s", "3 min 5 s", ab einer Stunde "2 Std 10 min" (statt "130 min 4 s"). */
const len = (ms: number) => { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : hrs(ms); };
/** Local UTC offset at t, so day and hour labels stay right across a DST change. */
const off = (t: number) => -new Date(t).getTimezoneOffset() * 6e4;
const RANGES = [
  { id: '1h', label: t('1 Std'), ms: H, bucket: 2 * 6e4, bucketLabel: t('2 Minuten'), labelMs: 10 * 6e4 },
  { id: '6h', label: t('6 Std'), ms: 6 * H, bucket: 10 * 6e4, bucketLabel: t('10 Minuten'), labelMs: H },
  { id: '24h', label: t('24 Std'), ms: 24 * H, bucket: 30 * 6e4, bucketLabel: t('30 Minuten'), labelMs: 3 * H },
  { id: '7d', label: t('7 Tage'), ms: 7 * 24 * H, bucket: 4 * H, bucketLabel: t('4 Stunden'), labelMs: 24 * H },
] as const;
type RangeId = (typeof RANGES)[number]['id'];

/* What kind of step a tool call is, for the dot colour in the step strip. */
const kindOf = (tool: string) =>
  /approval|ask_human/.test(tool) ? 'ask' : /hand_off/.test(tool) ? 'hand' : /Write|Edit|remember|Bash|send|post/i.test(tool) ? 'act' : 'read';

/** Re-render every second while something runs, otherwise twice a minute so the axis keeps drifting. */
function useNow(fast: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const tm = setInterval(() => setNow(Date.now()), fast ? 1000 : 30000); return () => clearInterval(tm); }, [fast]);
  return now;
}
/** Chief first, then everyone else in hiring order. */
function agentOrder(s: State) {
  const chief = s.agents.filter((a) => a.isChief);
  return [...chief, ...s.agents.filter((a) => !a.isChief)];
}

export function Activity({ s, view = 'live' }: { s: State; view?: 'live' | 'stats' }) {
  const any = s.runs.some(live);
  const now = useNow(any);
  const [range, setRange] = useState<RangeId>(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem('tw-act-range'); } catch {}
    const hit = RANGES.find((x) => x.id === saved);
    if (hit) return hit.id;
    /* Smallest window that still shows the last few runs. */
    const ref = s.runs.at(-Math.min(5, s.runs.length))?.startedAt ?? 0;
    return (RANGES.find((x) => Date.now() - ref < x.ms * 0.9) ?? RANGES[3]).id;
  });
  const pick = (id: RangeId) => { setRange(id); try { localStorage.setItem('tw-act-range', id); } catch {} };
  const [only, setOnly] = useState<string | null>(null);
  const R = RANGES.find((x) => x.id === range)!;
  const t0 = now - R.ms;
  const inRange = s.runs.filter((r) => (r.endedAt ?? now) >= t0);
  const running = s.runs.filter(live);
  const apikey = s.settings.provider === 'apikey';

  const busy = inRange.reduce((n, r) => n + ((r.endedAt ?? now) - Math.max(r.startedAt, t0)), 0);
  const steps = inRange.reduce((n, r) => n + r.steps.length, 0);
  const cost = inRange.reduce((n, r) => n + (r.costUsd ?? 0), 0);
  const fails = inRange.filter((r) => r.status === 'error').length;

  return (
    <div className="page act">
      <header className="act-head">
        <div className="grow">
          <h1>{t('Aktivität')}</h1>
          <p className={'act-live' + (running.length ? ' on' : '')}>
            <i />{running.length ? tn(running.length, '{n} Lauf gerade aktiv', '{n} Läufe gerade aktiv') : t('Gerade ruhig')}
            <span>· {t('aktualisiert live')}</span>
          </p>
        </div>
        <div className="act-views" role="tablist" aria-label={t('Ansicht')}>
          <button role="tab" className={view === 'live' ? 'on' : ''} aria-selected={view === 'live'} onClick={() => go('arbeit/laeufe')}>{t('Live')}</button>
          <button role="tab" className={view === 'stats' ? 'on' : ''} aria-selected={view === 'stats'} onClick={() => go('arbeit/laeufe/statistik')}>{t('Statistik')}</button>
        </div>
        {view === 'live' && (
          <div className="seg" role="tablist" aria-label={t('Zeitraum')}>
            {RANGES.map((x) => <button key={x.id} role="tab" className={x.id === range ? "on" : ""} aria-selected={x.id === range} onClick={() => pick(x.id)}>{x.label}</button>)}
          </div>
        )}
      </header>

      {view === 'stats' ? <Stats s={s} now={now} /> : <>

      <Heatmap s={s} now={now} R={R} only={only} setOnly={setOnly} />

      <div className="act-sum">
        <div><b>{inRange.length}</b><span>{t('Läufe')}{fails ? <em> · {t('{n} mit Fehler', { n: fails })}</em> : null}</span></div>
        <div title={t('Summe der Laufzeiten, mit Wartezeit auf deine Freigaben. Die reine Arbeitszeit steht unter Statistik.')}><b>{busy ? len(busy) : '–'}</b><span>{t('Laufzeit')}</span></div>
        <div><b>{steps}</b><span>{t('Schritte')}</span></div>
        <div title={apikey ? t('Abgerechnet über deinen API-Key') : t('Was die Läufe über die API gekostet hätten. Mit Abo zahlst du nichts extra.')}>
          <b>{cost ? money(cost) : '–'}</b><span>{apikey ? t('Kosten') : t('API-Wert, im Abo enthalten')}</span>
        </div>
      </div>

      {/* Läufe erst nach Klick auf einen Agenten in der Heatmap, sonst bleibt die Seite eine ruhige Übersicht. */}
      {!s.runs.length && <RunList s={s} now={now} only={null} setOnly={setOnly} />}
      {only && <RunWin s={s} now={now} id={only} close={() => setOnly(null)} />}
      </>}
    </div>
  );
}

/* Läufe eines Agenten als eigenes Fenster über der Seite; Esc oder Klick daneben schließt es. */
function RunWin({ s, now, id, close }: { s: State; now: number; id: string; close: () => void }) {
  const a = s.agents.find((x) => x.id === id);
  const runs = s.runs.filter((r) => r.agentId === id || (id === '__gone' && !s.agents.some((x) => x.id === r.agentId)));
  const act = runs.find(live);
  const busy = runs.reduce((n, r) => n + ((r.endedAt ?? now) - r.startedAt), 0);
  const [q, setQ] = useState('');
  useEffect(() => {
    /* Steht etwas in der Suche, leert Esc erst die Suche und schließt das Fenster erst beim nächsten Mal. */
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') { if ((e.target as HTMLInputElement | null)?.value) return; e.stopPropagation(); close(); } };
    addEventListener('keydown', f, true); return () => removeEventListener('keydown', f, true);
  }, [close]);
  return (
    <div className="g2-veil vw" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="rw" role="dialog" aria-modal="true" aria-label={t('Läufe von {name}', { name: a?.name ?? t('Entfernt') })}>
        <header className="rw-head">
          {a ? <Bot color={a.color} seed={a.id} size={30} status={act ? (act.status === 'waiting' ? 'waiting' : 'running') : 'idle'} /> : <span className="tl-gone big" />}
          <div className="grow">
            <b>{a?.name ?? t('Entfernt')}</b>
            <small>{tn(runs.length, '{n} Lauf', '{n} Läufe')}{runs.length ? ` · ${len(busy)}` : ''}</small>
          </div>
          <button className="g2-ib" onClick={close} title={t('Schließen (Esc)')} aria-label={t('Schließen')}><Icon n="x" size={17} /></button>
        </header>
        {runs.length > 0 && <div className="rw-search"><SearchField q={q} setQ={setQ} label={t('Läufe durchsuchen')} hint="/" /></div>}
        <div className="rw-body"><RunList s={s} now={now} only={id} setOnly={() => close()} bare q={q} /></div>
      </div>
    </div>
  );
}

/* ---------------- heatmap ---------------- */
/* One row per agent, one column per time slot. A cell's colour strength is how long that agent worked
   in the slot (square-root scaled against the busiest cell, so short runs stay visible). */
type Cell = { busy: number; runs: RunT[]; steps: number; live?: 'running' | 'waiting'; err: boolean };
type Tip = { lane: string; a?: AgentT; i: number; c: Cell; x: number; y: number };

const level = (v: number, max: number) => (v <= 0 || max <= 0 ? 0 : Math.round(22 + 78 * Math.sqrt(Math.min(1, v / max))));

function Heatmap({ s, now, R, only, setOnly }: { s: State; now: number; R: (typeof RANGES)[number]; only: string | null; setOnly: (id: string | null) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const B = R.bucket, N = Math.round(R.ms / B);
  const tz = -new Date(now).getTimezoneOffset() * 6e4;
  const bEnd = Math.floor((now + tz) / B) * B - tz + B;
  const b0 = bEnd - N * B;
  const runs = s.runs.filter((r) => (r.endedAt ?? now) >= b0);

  const order = agentOrder(s);
  const orphan = runs.some((r) => !s.agents.find((a) => a.id === r.agentId));
  const lanes: { id: string; a?: AgentT }[] = [...order.map((a) => ({ id: a.id, a })), ...(orphan ? [{ id: '__gone' }] : [])];
  const laneOf = (r: RunT) => (s.agents.find((a) => a.id === r.agentId) ? r.agentId : '__gone');

  const grid = useMemo(() => {
    const m = new Map<string, Cell[]>(lanes.map((l) => [l.id, Array.from({ length: N }, () => ({ busy: 0, runs: [], steps: 0, err: false }))]));
    const total = Array.from({ length: N }, () => 0);
    for (const r of runs) {
      const row = m.get(laneOf(r)); if (!row) continue;
      const end = r.endedAt ?? now;
      const i0 = Math.max(0, Math.floor((r.startedAt - b0) / B)), i1 = Math.min(N - 1, Math.floor((Math.max(end - 1, r.startedAt) - b0) / B));
      for (let i = i0; i <= i1; i++) {
        const bs = b0 + i * B, be = bs + B;
        const c = row[i];
        const part = Math.max(0, Math.min(end, be) - Math.max(r.startedAt, bs));
        c.busy += part; total[i] += part;
        c.runs.push(r);
        c.steps += r.steps.filter((st) => st.ts >= bs && st.ts < be).length;
        if (r.status === 'error' && i === i1) c.err = true;
        if (live(r) && i === N - 1) c.live = c.live === 'running' || r.status === 'running' ? 'running' : 'waiting';
      }
    }
    let max = 0;
    for (const row of m.values()) for (const c of row) max = Math.max(max, c.busy);
    return { m, total, max, tmax: Math.max(0, ...total) };
  }, [s.runs, s.agents, lanes.map((l) => l.id).join(), b0, N, now]);

  const labelEvery = R.labelMs;
  const lbl = (ts: number) => (labelEvery >= 24 * H ? new Date(ts).toLocaleDateString(locale, { weekday: 'short', day: 'numeric' }) : clock(ts));
  const span = (i: number) => {
    const bs = b0 + i * B, be = Math.min(bs + B, now);
    return B >= 24 * H || (B >= 3 * H && new Date(bs).getDate() !== new Date(now).getDate())
      ? `${new Date(bs).toLocaleDateString(locale, { weekday: 'short', day: 'numeric' })}, ${clock(bs)}–${clock(be)}`
      : `${clock(bs)}–${clock(be)}`;
  };

  const show = (e: React.MouseEvent | React.FocusEvent, lane: string, a: AgentT | undefined, i: number, c: Cell) => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const host = hostRef.current!.getBoundingClientRect();
    setTip({ lane, a, i, c, x: Math.min(Math.max(box.left + box.width / 2 - host.left, 140), host.width - 140), y: box.bottom - host.top });
  };
  const open = (lane: string, c: Cell) => {
    if (c.runs.length === 1) go('runs/' + c.runs[0].id);
    else if (c.runs.length > 1) setOnly(only === lane ? null : lane);
  };

  return (
    <section className="hm card" aria-label={t('Heatmap der Aktivität')} ref={hostRef} onMouseLeave={() => setTip(null)} style={{ '--n': N } as CSSProperties}>
      <div className="hm-row hm-axis" aria-hidden="true">
        <span />
        <div className="hm-cells">
          {Array.from({ length: N }, (_, i) => {
            /* Label the slot that holds a local label boundary (full hour, midnight), with that slot's own offset. */
            const ts = b0 + i * B, lt = ts + off(ts), at = Math.ceil(lt / labelEvery) * labelEvery;
            return <time key={i}>{at < lt + B && i < N - 4 ? lbl(at - off(ts)) : ''}</time>;
          })}
          <span className="hm-now-lbl">{t('jetzt')}</span>
        </div>
      </div>

      {lanes.map((l) => {
        const row = grid.m.get(l.id)!;
        const n = new Set(row.flatMap((c) => c.runs.map((r) => r.id))).size;
        const st = row[N - 1].live;
        return (
          <div key={l.id} className={'hm-row' + (only && only !== l.id ? ' dim' : '')}>
            <button className={'tl-name' + (only === l.id ? ' on' : '') + (n ? '' : ' idle')} onClick={() => setOnly(only === l.id ? null : l.id)} title={only === l.id ? t('Läufe ausblenden') : t('Läufe von {name} zeigen', { name: l.a?.name ?? t('Entfernt') })}>
              {l.a ? <Bot color={l.a.color} seed={l.a.id} size={22} status={st ?? 'idle'} /> : <span className="tl-gone" />}
              <span>{l.a?.name ?? t('Entfernt')}</span>
              {n > 0 && <small>{n}</small>}
            </button>
            <div className={'hm-cells c-' + (l.a?.color ?? 'slate')}>
              {row.map((c, i) => {
                const p = level(c.busy, grid.max);
                const hot = tip?.lane === l.id && tip.i === i;
                return c.runs.length ? (
                  <button
                    key={i}
                    className={'hm-cell' + (c.live ? ' live-' + c.live : '') + (c.err ? ' err' : '') + (hot ? ' hot' : '')}
                    style={{ '--p': p + '%' } as CSSProperties}
                    onClick={() => open(l.id, c)}
                    onMouseEnter={(e) => show(e, l.id, l.a, i, c)} onFocus={(e) => show(e, l.id, l.a, i, c)} onBlur={() => setTip(null)}
                    aria-label={`${l.a?.name ?? t('Entfernt')}, ${span(i)}: ${tn(c.runs.length, '{n} Lauf', '{n} Läufe')}, ${len(c.busy)}`}
                  />
                ) : <i key={i} className="hm-cell off" />;
              })}
            </div>
          </div>
        );
      })}

      <div className="hm-row hm-total">
        <span className="hm-total-lbl">{t('Alle')}</span>
        <div className="hm-cells">
          {grid.total.map((v, i) => <i key={i} className={'hm-cell' + (v ? '' : ' off')} style={{ '--p': level(v, grid.tmax) + '%' } as CSSProperties} title={v ? `${span(i)}: ${len(v)}` : undefined} />)}
        </div>
      </div>

      <div className="hm-foot">
        <span>{t('{size} pro Kästchen', { size: R.bucketLabel })}{s.runs.length > 0 && <> · {t('Klick auf einen Agenten zeigt seine Läufe')}</>}</span>
        <span className="hm-legend" aria-hidden="true">{t('weniger')}{[0, 30, 55, 80, 100].map((p) => <i key={p} className={p ? '' : 'off'} style={{ '--p': p + '%' } as CSSProperties} />)}{t('mehr')}</span>
      </div>

      {tip && (
        <div className="tl-tip" style={{ left: tip.x, top: tip.y + 8 }}>
          <div className="tl-tip-h">{tip.a && <Bot color={tip.a.color} seed={tip.a.id} size={18} />}<b>{tip.a?.name ?? t('Entfernt')}</b><span className="tl-st">{span(tip.i)}</span></div>
          <div className="tl-tip-m">
            <span>{tn(tip.c.runs.length, '{n} Lauf', '{n} Läufe')}</span><span>{t('{time} aktiv', { time: len(tip.c.busy) })}</span>
            <span>{tn(tip.c.steps, '{n} Schritt', '{n} Schritte')}</span>
          </div>
          <ul>{tip.c.runs.slice(-4).reverse().map((r) => <li key={r.id} className={'st-' + r.status}>{r.title}</li>)}</ul>
          {tip.c.runs.length > 1 && <small className="hm-tip-hint">{tip.a ? t('Klick zeigt nur {name} in der Liste', { name: tip.a.name }) : t('Klick zeigt nur diese in der Liste')}</small>}
        </div>
      )}
      {!runs.length && <p className="tl-empty">{t('In diesem Zeitraum ist nichts gelaufen.')}</p>}
    </section>
  );
}

/* ---------------- list ---------------- */
/* Runs grouped by agent. Each group folds open; a bell badge counts runs that started since the group
   was last opened (kept in localStorage, so it survives reloads). */
const SEEN_KEY = 'tw-act-seen' as const, OPEN_KEY = 'tw-act-open' as const;
const readJSON = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? '') ?? d; } catch { return d; } };
const writeJSON = (k: typeof SEEN_KEY | typeof OPEN_KEY, v: unknown) => saveSynced(k, v);

function when(ts: number) {
  if (Date.now() - ts < 36e5) return ago(ts);
  const d = new Date(ts), n = new Date();
  const k = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dd = Math.round((k(n) - k(d)) / 864e5);
  return dd === 0 ? clock(ts) : dd === 1 ? t('gestern {time}', { time: clock(ts) }) : `${d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} ${clock(ts)}`;
}

function RunList({ s, now, only, setOnly, bare, q = '' }: { s: State; now: number; only: string | null; setOnly: (id: string | null) => void; bare?: boolean; q?: string }) {
  /* Suche über Titel, Fehler, Auslöser, Status und die Schritte eines Laufs. */
  const hit = (r: RunT) => matches(q, r.title, r.error, TRIGGER[r.trigger], RUNST[r.status], ...r.steps.map((st) => st.label));
  const apikey = s.settings.provider === 'apikey';
  const known = (r: RunT) => s.agents.some((a) => a.id === r.agentId);
  const groups = [
    ...agentOrder(s).map((a) => ({ id: a.id, a: a as AgentT | undefined, runs: s.runs.filter((r) => r.agentId === a.id) })),
    { id: '__gone', a: undefined, runs: s.runs.filter((r) => !known(r)) },
  ].filter((g) => g.runs.length).map((g) => ({ ...g, runs: [...g.runs].reverse() }));

  /* First visit: everything that exists counts as seen, so the badge only marks what comes later. */
  const [seen, setSeen] = useState<Record<string, number>>(() => {
    const saved = readJSON<Record<string, number> | null>(SEEN_KEY, null);
    if (saved) return saved;
    const init = Object.fromEntries(groups.map((g) => [g.id, g.runs[0].startedAt]));
    writeJSON(SEEN_KEY, init);
    return init;
  });
  const [open, setOpen] = useState<Record<string, boolean>>(() => readJSON(OPEN_KEY, {}));
  /* How many rows each open group shows; "Mehr zeigen" raises it. */
  const [lim, setLim] = useState<Record<string, number>>({});
  /* Rows keep their "neu" tag while the group stays open: compare against what was seen when it opened. */
  const since = useRef<Record<string, number>>({ ...seen });
  const isOpen = (id: string) => only === id || !!open[id];
  const fresh = (g: (typeof groups)[number]) => g.runs.filter((r) => r.startedAt > (seen[g.id] ?? 0));

  /* An open group is being looked at: whatever lands in it counts as seen right away. */
  const latest = groups.map((g) => `${g.id}:${g.runs[0].startedAt}`).join();
  useEffect(() => {
    const next = { ...seen };
    let changed = false;
    for (const g of groups) if (isOpen(g.id) && g.runs[0].startedAt > (next[g.id] ?? 0)) { next[g.id] = g.runs[0].startedAt; changed = true; }
    if (changed) { setSeen(next); writeJSON(SEEN_KEY, next); }
  }, [latest, open, only]);

  const toggle = (id: string) => {
    const next = { ...open, [id]: !isOpen(id) };
    if (next[id]) since.current[id] = seen[id] ?? 0;
    if (only === id && !next[id]) setOnly(null);
    setOpen(next); writeJSON(OPEN_KEY, next);
  };

  const chief = s.agents.find((a) => a.isChief);
  if (!s.runs.length) return <div className="blank"><Icon n="runs" size={22} /><b>{t('Noch kein Lauf')}</b><p>{t('Gib einem Agenten den ersten Auftrag.')}</p>{chief && <button className="btn small" onClick={() => go('a/' + chief.id)}>{t('Auftrag an {name}', { name: chief.name })}</button>}</div>;
  const shown = only ? groups.filter((g) => g.id === only) : groups;
  const onlyName = only && (s.agents.find((a) => a.id === only)?.name ?? t('Entfernt'));
  return (
    <div className="rl">
      {only && !bare && <div className="rl-filter">{t('Nur')} <b>{onlyName}</b><button onClick={() => setOnly(null)} aria-label={t('Filter aufheben')}><Icon n="x" size={13} /></button></div>}
      {only && !shown.length && <p className="rl-none">{t('{name} hatte noch keinen Lauf.', { name: onlyName })}</p>}
      {q.trim() && shown.length > 0 && !shown.some((g) => g.runs.some(hit)) && <p className="rl-none">{t('Kein Lauf passt zu „{q}“.', { q: q.trim() })}</p>}
      {shown.map((g) => {
        const rows = q.trim() ? g.runs.filter(hit) : g.runs;
        if (q.trim() && !rows.length) return null;
        const o = isOpen(g.id);
        const max = lim[g.id] ?? 60;
        const nNew = fresh(g).length;
        const act = g.runs.find(live);
        const busy = g.runs.reduce((n, r) => n + ((r.endedAt ?? now) - r.startedAt), 0);
        return (
          <section key={g.id} className={'rl-agent' + (o ? ' open' : '') + (nNew ? ' has-new' : '')}>
            {!bare && <button className="rl-head" onClick={() => toggle(g.id)} aria-expanded={o}>
              <span className="rl-chev"><Icon n="chev" size={14} /></span>
              {g.a ? <Bot color={g.a.color} seed={g.a.id} size={28} status={act ? (act.status === 'waiting' ? 'waiting' : 'running') : 'idle'} /> : <span className="tl-gone big" />}
              <span className="rl-head-main">
                <b>{g.a?.name ?? t('Entfernt')}</b>
                <small>
                  {act ? <span className={'rl-st st-' + act.status}>{RUNST[act.status]}</span> : <span>{t('zuletzt {when}', { when: when(g.runs[0].startedAt) })}</span>}
                  <span title={g.runs[0].title}>{g.runs[0].title}</span>
                </small>
              </span>
              {/* The badge slot always exists, so the counts line up across groups with and without news. */}
              {nNew > 0 ? <span className="rl-new" title={tn(nNew, '{n} neuer Lauf seit du zuletzt reingeschaut hast', '{n} neue Läufe seit du zuletzt reingeschaut hast')}><Icon n="bell" size={13} />{nNew}</span> : <span />}
              <span className="rl-n">{g.runs.length}<small> {g.runs.length === 1 ? t('Lauf') : t('Läufe')}</small></span>
              <span className="rl-n rl-busy" title={t('Laufzeit')}>{len(busy)}</span>
            </button>}
            {o && (
              <div className="rl-rows">
                {rows.slice(0, max).map((r) => {
                  const end = r.endedAt ?? now;
                  const span = Math.max(1, end - r.startedAt);
                  const isNew = r.startedAt > (since.current[g.id] ?? seen[g.id] ?? 0);
                  return (
                    <button key={r.id} className={'rl-row st-' + r.status + (isNew ? ' new' : '')} onClick={() => go('runs/' + r.id)}>
                      <span className="rl-dot" title={RUNST[r.status]} />
                      <span className="rl-main">
                        <b>{r.title}</b>
                        <small>
                          <span>{TRIGGER[r.trigger]}</span>
                          <span className="rl-st">{RUNST[r.status]}</span>
                          {r.error && <span className="rl-err">{r.error}</span>}
                        </small>
                      </span>
                      <span className={'rl-strip c-' + (g.a?.color ?? 'slate')} title={r.steps.map((st) => st.label).join('\n') || t('Keine Schritte')}>
                        <i className="rl-fill" style={{ width: live(r) ? '100%' : undefined }} />
                        {r.steps.map((st, j) => <i key={j} className={'rl-step k-' + kindOf(st.tool)} style={{ left: `${Math.min(97, Math.max(3, ((st.ts - r.startedAt) / span) * 100))}%` }} />)}
                      </span>
                      <span className="rl-n rl-steps">{r.steps.length}<small> {r.steps.length === 1 ? t('Schritt') : t('Schritte')}</small></span>
                      <span className="rl-n">{len(end - r.startedAt)}</span>
                      <span className={'rl-n rl-cost' + (apikey ? '' : ' faint')}>{money(r.costUsd)}</span>
                      <time title={new Date(r.startedAt).toLocaleString(locale)}>{when(r.startedAt)}</time>
                    </button>
                  );
                })}
                {rows.length > max && (
                  <p className="rl-more">
                    {tn(rows.length - max, '{n} älterer Lauf ausgeblendet', '{n} ältere Läufe ausgeblendet')}
                    <button onClick={() => setLim({ ...lim, [g.id]: max + 60 })}>{t('{n} weitere zeigen', { n: Math.min(60, rows.length - max) })}</button>
                  </p>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

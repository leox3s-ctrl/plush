/**
 * Small, quiet cards for what an agent did: a mail that went out, the sources of a search, a note in the
 * knowledge base, an automation, a decided approval. Built from step cards (server/stepcard.ts) and
 * attachments. Messages from before these existed have neither and keep their plain lines.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { clock, cadence, dur, type State, type MessageT, type RunT, type Step, type StepCard, type Attachment, type ApprovalT } from './api';
import { Bot, Icon, Md } from './ui';
import { go, calm } from './bus';
import { t, locale, lang } from './i18n';
import './widgets.css';

type CardOf<K extends StepCard['kind']> = Extract<StepCard, { kind: K }>;
type Att<K extends Attachment['kind']> = Extract<Attachment, { kind: K }>;
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const when = (ts: number) => new Date(ts).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Icon for a line in the step list. */
export function stepIcon(x: Step): string {
  if (x.ok === false) return 'x';
  const c = x.card;
  if (c) return c.kind === 'mail' ? (c.op === 'draft' ? 'edit' : 'send') : c.kind === 'search' ? 'search' : c.kind === 'web' ? 'globe' : c.kind === 'file' ? 'edit' : 'chat';
  const t = x.tool;
  if (t === 'WebSearch') return 'search';
  if (t === 'WebFetch') return 'globe';
  if (t === 'Read' || t === 'Glob' || t === 'Grep') return 'file';
  if (t === 'Write' || t === 'Edit' || t === 'MultiEdit' || t === 'NotebookEdit') return 'edit';
  if (t === 'Bash' || /__shell$/.test(t)) return 'term';
  return ({ hand_off: 'arrow', ask_human: 'chat', request_approval: 'check', remember: 'book', create_routine: 'clock', team_status: 'board', send_telegram: 'send', hire_agent: 'user' } as Record<string, string>)[t] ?? (t.startsWith('mcp__') ? 'plug' : 'dot');
}

/** Frame shared by all cards: icon, title, a quiet second line, an optional state on the right. */
function Wg({ icon, lead, title, sub, state, to, className = '', children }: { icon?: string; lead?: ReactNode; title: ReactNode; sub?: ReactNode; state?: ReactNode; to?: string; className?: string; children?: ReactNode }) {
  const inner = (
    <>
      <span className="wg-head">
        {lead ?? <span className="wg-ic"><Icon n={icon ?? 'dot'} size={13} /></span>}
        <span className="wg-t"><b>{title}</b>{sub ? <small>{sub}</small> : null}</span>
        {state}
      </span>
      {children}
    </>
  );
  return to ? <button className={'wg link ' + className} onClick={() => go(to)}>{inner}</button> : <div className={'wg ' + className}>{inner}</div>;
}
/* ---- motion helpers: everything animates only while a run is live, the history stands still ---- */

/** A check mark that draws itself when it appears live (anim), or stands there drawn. */
export function Check({ anim, size = 13 }: { anim?: boolean; size?: number }) {
  const [drawn, setDrawn] = useState(!anim || calm());
  useEffect(() => { if (drawn) return; const t = setTimeout(() => setDrawn(true), 40); return () => clearTimeout(t); }, [drawn]);
  return (
    <svg className={'chk' + (drawn ? '' : ' undrawn')} width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path pathLength={1} d="M3.5 8.5l3 3 6-7" />
    </svg>
  );
}

/** A number that rolls to its new value (ease-out, half a second) instead of jumping. */
function Num({ n, anim }: { n: number; anim?: boolean }) {
  const [v, setV] = useState(anim ? 0 : n);
  const at = useRef(v);
  useEffect(() => {
    if (!anim || calm()) { at.current = n; setV(n); return; }
    const a = at.current, t0 = performance.now();
    let raf = 0;
    const tick = () => { const p = Math.min(1, (performance.now() - t0) / 500); const x = Math.round(a + (n - a) * (1 - (1 - p) ** 3)); at.current = x; setV(x); if (p < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [n, anim]);
  return <>{v}</>;
}

/** Labels stacked in one place: the current one is shown, earlier ones leave upwards, later ones wait below. */
function Swap({ cur, items }: { cur: string; items: [string, ReactNode][] }) {
  const i = items.findIndex(([k]) => k === cur);
  return <span className="wg-swap">{items.map(([k, node], j) => <span key={k} className={j === i ? 'on' : j < i ? 'past' : ''} aria-hidden={j !== i}>{node}</span>)}</span>;
}

/** Opens its content smoothly (height, fade, a little lift) when it mounts. */
export const Open = ({ children }: { children: ReactNode }) => <div className="wg-open"><div>{children}</div></div>;
const rise = (i: number): CSSProperties => ({ animationDelay: `${Math.min(i, 8) * 70}ms` });

const Done = ({ anim }: { anim?: boolean }) => <span className="wg-st ok" title={t('Erledigt')}><Check anim={anim} /></span>;
const NotDone = ({ text }: { text: string }) => <span className="wg-st no">{text}</span>;
type Phase = 'run' | 'ok' | 'no' | 'idle';
const phaseOf = (ok: boolean | undefined, live?: boolean): Phase => (ok === false ? 'no' : ok ? 'ok' : live ? 'run' : 'idle');
/** Icon square that turns into a drawn check once the step went through. */
const PhaseIcon = ({ icon, ph, live }: { icon: string; ph: Phase; live?: boolean }) => (
  <span className={'wg-ic' + (ph === 'ok' && live ? ' ok' : '')}>{ph === 'ok' && live ? <Check anim /> : <Icon n={ph === 'no' ? 'x' : icon} size={13} />}</span>
);
/** Title that crossfades from "is sending …" (shimmering) to the result. */
const PhaseTitle = ({ ph, live, labels }: { ph: Phase; live?: boolean; labels: Record<Phase, string> }) =>
  live ? <Swap cur={ph} items={[['run', <span className="wg-shim">{labels.run}</span>], ['ok', labels.ok], ['no', labels.no]]} /> : <>{labels[ph]}</>;
/** Hairline along the bottom edge while something goes out. */
const Prog = ({ ph, live }: { ph: Phase; live?: boolean }) => (live ? <span className={'wg-prog' + (ph === 'run' ? ' go' : ' done')} aria-hidden="true" /> : null);

function MailCard({ c, ok, live }: { c: CardOf<'mail'>; ok?: boolean; live?: boolean }) {
  const draft = c.op === 'draft';
  const ph = phaseOf(ok, live);
  const labels: Record<Phase, string> = draft
    ? { run: t('Legt den Entwurf an …'), ok: t('E-Mail-Entwurf'), no: t('Entwurf nicht angelegt'), idle: t('E-Mail-Entwurf') }
    : { run: t('Verschickt die E-Mail …'), ok: c.reply ? t('Antwort verschickt') : t('E-Mail verschickt'), no: t('E-Mail nicht verschickt'), idle: t('E-Mail') };
  return (
    <Wg lead={<PhaseIcon icon={draft ? 'edit' : 'send'} ph={ph} live={live} />} title={<PhaseTitle ph={ph} live={live} labels={labels} />} sub={draft && ok ? `${t('liegt in den Entwürfen')}${c.via ? ' · ' + c.via : ''}` : c.via}
      state={ph === 'no' ? <NotDone text={draft ? t('fehlgeschlagen') : t('nicht gesendet')} /> : ph === 'ok' && !live ? <Done /> : null} className={ph === 'no' ? 'off' : ''}>
      {(c.to || c.subject) && <dl className="wg-kv">{c.to && <><dt>{t('An')}</dt><dd>{c.to}</dd></>}{c.subject && <><dt>{t('Betreff')}</dt><dd>{c.subject}</dd></>}</dl>}
      {c.preview && <p className={'wg-quote' + (live ? ' reveal' : '')}>{c.preview}</p>}
      <Prog ph={ph} live={live} />
    </Wg>
  );
}

function MessageCard({ c, ok, live }: { c: CardOf<'message'>; ok?: boolean; live?: boolean }) {
  const what = c.op ? `${c.channel}-${t(c.op)}` : t('{channel}-Nachricht', { channel: c.channel });
  const ph = phaseOf(ok, live);
  const sub = [c.to && t('an {to}', { to: c.to }), c.later && ok !== false && t('geplant in {n} Min.', { n: c.later })].filter(Boolean).join(' · ');
  return (
    <Wg lead={<PhaseIcon icon="chat" ph={ph} live={live} />} title={<PhaseTitle ph={ph} live={live} labels={{ run: t('{what} geht raus …', { what }), ok: what, no: what, idle: what }} />} sub={sub}
      state={ph === 'no' ? <NotDone text={t('nicht gesendet')} /> : ph === 'ok' && !live ? <Done /> : null} className={ph === 'no' ? 'off' : ''}>
      {c.preview && <p className={'wg-quote' + (live ? ' reveal' : '')}>{c.preview}</p>}
      <Prog ph={ph} live={live} />
    </Wg>
  );
}

/** All searches and opened pages of one answer in one card: queries on top, sources below. Live, new ones rise in one after another. */
function Research({ steps, live }: { steps: Step[]; live?: boolean }) {
  const [all, setAll] = useState(false);
  const queries = steps.flatMap((x) => (x.card?.kind === 'search' ? [x.card.query] : []));
  const seen = new Set<string>();
  const src: { title: string; url: string; read?: boolean; k: number }[] = [];
  for (const x of steps) if (x.card?.kind === 'web' && x.ok !== false && !seen.has(x.card.url)) { seen.add(x.card.url); src.push({ url: x.card.url, title: x.card.title || host(x.card.url), read: true, k: 0 }); }
  for (const x of steps) if (x.card?.kind === 'search') (x.card.links ?? []).forEach((l, k) => { if (!seen.has(l.url)) { seen.add(l.url); src.push({ ...l, k }); } });
  if (!queries.length && !src.length) return null;
  const shown = all ? src : src.slice(0, 4);
  const running = live && steps.some((x) => x.ok === undefined);
  const sub = <>{queries.length > 0 && <><Num n={queries.length} anim={live} /> {queries.length === 1 ? (lang === 'en' ? 'search' : 'Suche') : t('Suchen')}</>}{queries.length > 0 && src.length > 0 && ' · '}{src.length > 0 && <><Num n={src.length} anim={live} /> {src.length === 1 ? t('Quelle') : t('Quellen')}</>}</>;
  return (
    <Wg className={running ? 'searching' : ''} lead={<span className="wg-ic"><Icon n="search" size={13} /></span>} title={live ? <Swap cur={running ? 'run' : 'ok'} items={[['run', <span className="wg-shim">{t('Recherchiert …')}</span>], ['ok', t('Recherche')]]} /> : t('Recherche')} sub={sub}>
      {queries.length > 0 && <div className="wg-chips">{[...new Set(queries)].slice(0, 6).map((q) => <span key={q} className={'wg-chip' + (live ? ' wg-rise' : '')} title={q}>{q}</span>)}</div>}
      {src.length > 0 && (
        <ul className="wg-src">
          {shown.map((l) => (
            <li key={l.url} className={live ? 'wg-rise' : undefined} style={live ? rise(l.k) : undefined}><a href={/^https?:\/\//i.test(l.url) ? l.url : undefined} target="_blank" rel="noreferrer noopener" title={l.url}><span className="t">{l.title}</span><span className="h">{host(l.url)}</span>{l.read && <span className="r">{t('gelesen')}</span>}</a></li>
          ))}
        </ul>
      )}
      {src.length > 4 && <button className="wg-more" onClick={() => setAll(!all)}>{all ? t('Weniger') : t('{n} weitere', { n: src.length - 4 })}</button>}
    </Wg>
  );
}

function MemoryCard({ s, a }: { s: State; a: Att<'memory'> }) {
  const page = s.pages.find((p) => p.id === a.pageId);
  return (
    <Wg icon="book" title={t('Als Wissen notiert')} sub={page?.title ?? a.text} to="brain">
      {a.note && <p className="wg-quote">{a.note}</p>}
    </Wg>
  );
}

/** "in 12 Min." / "in 2 Std. 5 Min." / "morgen 08:00" for the next run; ticks along while the card is on screen. */
function soon(ts: number, now: number) {
  const min = Math.round((ts - now) / 60e3);
  if (min <= 0) return t('gleich');
  if (min < 60) return t('in {n} Min.', { n: min });
  if (min < 12 * 60) { const h = Math.floor(min / 60), m = min % 60; return m ? t('in {h} Std. {m} Min.', { h, m }) : t('in {h} Std.', { h }); }
  return when(ts);
}

/** Clock whose hands point at the next run. Fresh: they spin into place once. */
function RoutineClock({ at }: { at?: number | null }) {
  const d = at ? new Date(at) : null;
  const m = d ? d.getMinutes() * 6 : 0, h = d ? (d.getHours() % 12) * 30 + d.getMinutes() / 2 : 300;
  return (
    <svg className="wa-clock" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" style={{ '--h': h + 'deg', '--m': m + 'deg' } as CSSProperties}>
      <circle cx="12" cy="12" r="8.6" />
      <path className="wa-h" d="M12 12V7.6" />
      <path className="wa-m" d="M12 12V5.4" strokeWidth="1.4" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function RoutineCard({ s, a, self, ts }: { s: State; a: Att<'routine'>; self: string; ts: number }) {
  const r = s.routines.find((x) => x.id === a.id);
  const name = r?.name ?? a.name ?? a.text.split(' · ')[0];
  const line = r ? cadence(r) : a.cadence ?? a.text.split(' · ').slice(1).join(' · ');
  const next = r?.enabled === false ? null : r?.nextAt ?? a.nextAt;
  const who = r?.agentId ?? a.agentId;
  const other = who && who !== self ? s.agents.find((x) => x.id === who) : undefined;
  const owner = s.agents.find((x) => x.id === (who ?? self));
  const st = r && !r.enabled ? t('pausiert') : !r && a.id ? t('gelöscht') : '';
  // Just created: the card comes in and the clock turns to the next run. Older ones stand still.
  const [fresh] = useState(() => !calm() && Date.now() - ts < 90e3);
  const [now, setNow] = useState(Date.now);
  useEffect(() => { if (!next) return; const tm = setInterval(() => setNow(Date.now()), 30e3); return () => clearInterval(tm); }, [next]);
  return (
    <button className={'wg link wg-auto' + (owner ? (owner.isChief ? ' wa-sun' : ` c-${owner.color}`) : '') + (st ? ' off' : '') + (fresh ? ' fresh' : '')} onClick={() => go('routines')} aria-label={t('Automation {name} öffnen', { name })}>
      <span className="wa-ic"><RoutineClock at={next} /></span>
      <span className="wa-t">
        <small>{st ? <>{t('Automation')} · {st}</> : <><span className="wa-live" />{t('Automation aktiv')}</>}{other ? ' · ' + t('macht {name}', { name: other.name }) : ''}</small>
        <b>{name}</b>
        {(line || next) && <span className="wa-meta">{line && <span>{line}</span>}{line && next ? ' ' : null}{next ? <span title={when(next)}>{t('Nächster Lauf {when}', { when: soon(next, now) })}</span> : null}</span>}
      </span>
      <span className="wa-go"><Icon n="chev" size={14} /></span>
    </button>
  );
}

function HandoffCard({ s, a }: { s: State; a: Att<'handoff'> }) {
  const ag = s.agents.find((x) => x.id === a.agentId);
  return (
    <Wg lead={ag ? <Bot color={ag.color} seed={ag.id} size={22} /> : undefined} icon="arrow" title={t('An {name} übergeben', { name: ag?.name ?? t('Agent') })} to={'a/' + a.agentId}>
      {a.text && <p className="wg-quote">{a.text}</p>}
    </Wg>
  );
}

/**
 * Cards below an agent's answer. Files are drawn by the chat itself (they open a preview there),
 * hand-offs with a live run by its TeamBlock; this covers everything else.
 */
export function ActionCards({ s, m, handoffs }: { s: State; m: MessageT; handoffs: boolean }) {
  const steps = m.steps ?? [];
  const att = m.attachments ?? [];
  const out = steps.filter((x) => x.card?.kind === 'mail' || x.card?.kind === 'message');
  const research = steps.filter((x) => x.card?.kind === 'search' || x.card?.kind === 'web');
  const rest = att.filter((a) => a.kind === 'memory' || a.kind === 'routine' || (handoffs && a.kind === 'handoff'));
  if (!out.length && !research.length && !rest.length) return null;
  return (
    <div className="wgs">
      {research.length > 0 && <Research steps={research} />}
      {out.map((x, i) => (x.card?.kind === 'mail' ? <MailCard key={'o' + i} c={x.card} ok={x.ok} /> : x.card?.kind === 'message' ? <MessageCard key={'o' + i} c={x.card} ok={x.ok} /> : null))}
      {rest.map((a, i) => (a.kind === 'memory' ? <MemoryCard key={'a' + i} s={s} a={a} /> : a.kind === 'routine' ? <RoutineCard key={'a' + i} s={s} a={a} self={m.agentId} ts={m.ts} /> : a.kind === 'handoff' ? <HandoffCard key={'a' + i} s={s} a={a} /> : null))}
    </div>
  );
}

/** "Neu · 24 Zeilen" / "Geändert · +3 −1" for a file card, from the step that wrote it. */
export function fileNote(steps: Step[] | undefined, path: string): string | undefined {
  const w = (steps ?? []).filter((x): x is Step & { card: CardOf<'file'> } => x.card?.kind === 'file' && x.ok !== false && (x.card.path === path || path.endsWith('/' + x.card.path)));
  if (!w.length) return undefined;
  const created = w[0].card.op === 'write' && !w.slice(1).length;
  if (created) return w[0].card.add ? t('Neu · {n} Zeilen', { n: w[0].card.add }) : t('Neu');
  const add = w.reduce((n, x) => n + (x.card.add ?? 0), 0), del = w.reduce((n, x) => n + (x.card.del ?? 0), 0);
  return w[0].card.op === 'write' && w.length > 1 ? t('Neu · {n}× überarbeitet', { n: w.length - 1 }) : `${t('Geändert')}${add || del ? ` · +${add} −${del}` : ''}`;
}

/** The approval or question a system line like "Freigegeben (Du): …" is about. */
export function decidedApproval(s: State, m: MessageT): ApprovalT | undefined {
  if (!m.runId) return undefined;
  return s.approvals.find((a) => a.runId === m.runId && a.agentId === m.agentId && a.status !== 'open' && a.status !== 'expired'
    && (m.text.includes(a.title) || (a.kind === 'question' && !!a.answer && m.text.endsWith(a.answer))));
}

const FREE = new Set(['Freie Hand', 'Prüfer', 'Autopilot']);
/** Decided by a person: a small card. Decided automatically (Freie Hand, Prüfer): undefined, the quiet line stays. */
export function DecidedCard({ s, a, fresh }: { s: State; a: ApprovalT; fresh?: boolean }) {
  if (a.decidedBy && FREE.has(a.decidedBy)) return null;
  const ag = s.agents.find((x) => x.id === a.agentId);
  const who = !a.decidedBy || a.decidedBy === 'Du' || a.decidedBy === s.me?.name ? 'Du' : a.decidedBy;
  const at = a.decidedAt ?? a.ts;
  const whoLabel = who === 'Du' ? t('Du') : who;
  if (a.kind === 'question') {
    const answered = a.status === 'answered';
    return (
      <div className="wg qa">
        <span className="wg-head"><span className="wg-ic"><Icon n="chat" size={13} /></span><span className="wg-t"><b>{t('Rückfrage von {name}', { name: ag?.name ?? t('Agent') })}</b></span><time>{clock(at)}</time></span>
        <p className="qa-q">{a.title}</p>
        <p className={'qa-a' + (answered ? '' : ' skip')}><span>{whoLabel}</span>{answered ? a.answer : t('übersprungen')}</p>
      </div>
    );
  }
  const ok = a.status === 'approved';
  const verb = a.kind === 'hire' ? (ok ? t('Eingestellt') : t('Nicht eingestellt')) : ok ? t('Freigegeben') : t('Abgelehnt');
  return (
    <div className={'wg decided ' + (ok ? 'yes' : 'no')}>
      <span className="wg-head"><span className="wg-ic">{ok ? <Check anim={fresh} /> : <Icon n="x" size={13} />}</span><span className="wg-t"><b>{a.title}</b><small>{who === 'Du' ? t('{verb} von dir', { verb }) : t('{verb} von {name}', { verb, name: who })}{a.channel ? ` · ${a.channel}` : ''}</small></span><time>{clock(at)}</time></span>
      {a.answer && <p className="wg-line"><Icon n="chat" size={12} />{a.answer}</p>}
      {a.draft?.trim() && <details className="wg-draft"><summary><Icon n="chev" size={11} />{t('Inhalt ansehen')}</summary><div className="wg-doc"><Md text={a.draft} /></div></details>}
    </div>
  );
}

/**
 * Cards while a run is live, in the order things happened: one research card from the first search on,
 * each mail or message as it goes out. A send that waits for a yes is shown by its approval card instead
 * (hold), and opens here once it was decided.
 */
export function LiveCards({ run, hold }: { run: RunT; hold: boolean }) {
  const items: ReactNode[] = [];
  const research = run.steps.filter((x) => x.card?.kind === 'search' || x.card?.kind === 'web');
  let placed = false;
  run.steps.forEach((x, i) => {
    const c = x.card;
    if (!c) return;
    if (c.kind === 'search' || c.kind === 'web') { if (!placed) { placed = true; items.push(<Open key="r"><Research steps={research} live /></Open>); } return; }
    if (c.kind !== 'mail' && c.kind !== 'message') return;
    if (hold && x.ok === undefined) return;
    items.push(<Open key={'o' + i}>{c.kind === 'mail' ? <MailCard c={c} ok={x.ok} live /> : <MessageCard c={c} ok={x.ok} live />}</Open>);
  });
  return items.length ? <div className="wgs">{items}</div> : null;
}

type Shown = { key: string; label: string; icon: string };
/** The one line that says what the agent is doing right now. A new step slides in from below, the old one leaves upwards. */
export function LiveNow({ steps, waiting, elapsed, since }: { steps: Step[]; waiting?: string; elapsed: string; since?: number }) {
  // With since the time keeps running on its own, even if a step takes long and nothing else redraws.
  const [, tick] = useState(0);
  useEffect(() => { if (since == null) return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [since]);
  const ms = since != null ? Date.now() - since : 0;
  const time = since != null ? (ms < 1000 ? '0 s' : dur(ms)) : elapsed;
  const x = steps.at(-1);
  const now: Shown = waiting ? { key: 'wait', label: waiting, icon: 'clock' } : x ? { key: x.ts + x.label, label: x.label, icon: stepIcon(x) } : { key: 'start', label: t('liest den Auftrag und das Wissen …'), icon: 'book' };
  const last = useRef(now);
  const [prev, setPrev] = useState<Shown | null>(null);
  useEffect(() => {
    if (last.current.key === now.key) return;
    setPrev(last.current); last.current = now;
    const t = setTimeout(() => setPrev(null), 420);
    return () => clearTimeout(t);
  }, [now.key]);
  const line = (v: Shown, cls: string) => (
    <span key={cls + v.key} className={'ln-t ' + cls} aria-hidden={cls === 'gone' || undefined}><span className="st-ic"><Icon n={v.icon} size={12} /></span><span className={cls === 'gone' ? '' : waiting ? 'wait' : 'wg-shim'}>{v.label}</span></span>
  );
  return (
    <div className="live-now">
      {/* Only the step is read aloud, not every second of the clock. */}
      <span className="ln-stage" aria-live="polite">{prev && line(prev, 'gone')}{line(now, 'cur')}</span>
      <time>{steps.length ? t('Schritt {n}', { n: steps.length }) + ' · ' : ''}{time}</time>
    </div>
  );
}

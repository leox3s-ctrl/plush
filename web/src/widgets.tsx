/**
 * Small, quiet cards for what an agent did: a mail that went out, the sources of a search, a note in the
 * knowledge base, an automation, a decided approval. Built from step cards (server/stepcard.ts) and
 * attachments. Messages from before these existed have neither and keep their plain lines.
 */
import { useState, type ReactNode } from 'react';
import { clock, cadence, type State, type MessageT, type Step, type StepCard, type Attachment, type ApprovalT } from './api';
import { Bot, Icon, Md } from './ui';
import { go } from './bus';
import './widgets.css';

type CardOf<K extends StepCard['kind']> = Extract<StepCard, { kind: K }>;
type Att<K extends Attachment['kind']> = Extract<Attachment, { kind: K }>;
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const when = (ts: number) => new Date(ts).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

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
const Done = () => <span className="wg-st ok" title="Erledigt"><Icon n="check" size={13} /></span>;
const NotDone = ({ t }: { t: string }) => <span className="wg-st no">{t}</span>;

function MailCard({ c, ok }: { c: CardOf<'mail'>; ok?: boolean }) {
  const draft = c.op === 'draft';
  const title = draft ? (ok === false ? 'Entwurf nicht angelegt' : 'E-Mail-Entwurf') : ok === false ? 'E-Mail nicht verschickt' : ok ? (c.reply ? 'Antwort verschickt' : 'E-Mail verschickt') : 'E-Mail';
  return (
    <Wg icon={draft ? 'edit' : 'send'} title={title} sub={draft && ok ? `liegt in den Entwürfen${c.via ? ' · ' + c.via : ''}` : c.via} state={ok === false ? <NotDone t={draft ? 'fehlgeschlagen' : 'nicht gesendet'} /> : ok ? <Done /> : null} className={ok === false ? 'off' : ''}>
      {(c.to || c.subject) && <dl className="wg-kv">{c.to && <><dt>An</dt><dd>{c.to}</dd></>}{c.subject && <><dt>Betreff</dt><dd>{c.subject}</dd></>}</dl>}
      {c.preview && <p className="wg-quote">{c.preview}</p>}
    </Wg>
  );
}

function MessageCard({ c, ok }: { c: CardOf<'message'>; ok?: boolean }) {
  const what = c.op ? `${c.channel}-${c.op}` : `${c.channel}-Nachricht`;
  const sub = [c.to && `an ${c.to}`, c.later && ok !== false && `geplant in ${c.later} Min.`].filter(Boolean).join(' · ');
  return (
    <Wg icon="chat" title={what} sub={sub} state={ok === false ? <NotDone t="nicht gesendet" /> : ok ? <Done /> : null} className={ok === false ? 'off' : ''}>
      {c.preview && <p className="wg-quote">{c.preview}</p>}
    </Wg>
  );
}

/** All searches and opened pages of one answer in one card: queries on top, sources below. */
function Research({ steps }: { steps: Step[] }) {
  const [all, setAll] = useState(false);
  const queries = steps.flatMap((x) => (x.card?.kind === 'search' ? [x.card.query] : []));
  const seen = new Set<string>();
  const src: { title: string; url: string; read?: boolean }[] = [];
  for (const x of steps) if (x.card?.kind === 'web' && x.ok !== false && !seen.has(x.card.url)) { seen.add(x.card.url); src.push({ url: x.card.url, title: x.card.title || host(x.card.url), read: true }); }
  for (const x of steps) if (x.card?.kind === 'search') for (const l of x.card.links ?? []) if (!seen.has(l.url)) { seen.add(l.url); src.push(l); }
  if (!queries.length && !src.length) return null;
  const shown = all ? src : src.slice(0, 4);
  const sub = [queries.length && `${queries.length} ${queries.length === 1 ? 'Suche' : 'Suchen'}`, src.length && `${src.length} ${src.length === 1 ? 'Quelle' : 'Quellen'}`].filter(Boolean).join(' · ');
  return (
    <Wg icon="search" title="Recherche" sub={sub}>
      {queries.length > 0 && <div className="wg-chips">{[...new Set(queries)].slice(0, 6).map((q) => <span key={q} className="wg-chip" title={q}>{q}</span>)}</div>}
      {src.length > 0 && (
        <ul className="wg-src">
          {shown.map((l) => (
            <li key={l.url}><a href={l.url} target="_blank" rel="noreferrer noopener" title={l.url}><span className="t">{l.title}</span><span className="h">{host(l.url)}</span>{l.read && <span className="r">gelesen</span>}</a></li>
          ))}
        </ul>
      )}
      {src.length > 4 && <button className="wg-more" onClick={() => setAll(!all)}>{all ? 'Weniger' : `${src.length - 4} weitere`}</button>}
    </Wg>
  );
}

function MemoryCard({ s, a }: { s: State; a: Att<'memory'> }) {
  const page = s.pages.find((p) => p.id === a.pageId);
  return (
    <Wg icon="book" title="Als Wissen notiert" sub={page?.title ?? a.text} to="brain">
      {a.note && <p className="wg-quote">{a.note}</p>}
    </Wg>
  );
}

function RoutineCard({ s, a, self }: { s: State; a: Att<'routine'>; self: string }) {
  const r = s.routines.find((x) => x.id === a.id);
  const name = r?.name ?? a.name ?? a.text.split(' · ')[0];
  const line = r ? cadence(r) : a.cadence ?? a.text.split(' · ').slice(1).join(' · ');
  const next = r?.enabled === false ? null : r?.nextAt ?? a.nextAt;
  const who = r?.agentId ?? a.agentId;
  const other = who && who !== self ? s.agents.find((x) => x.id === who) : undefined;
  return (
    <Wg icon="clock" title={`Automation „${name}“`} sub={[line, other && `macht ${other.name}`].filter(Boolean).join(' · ')} to="routines"
      state={r && !r.enabled ? <span className="wg-st">pausiert</span> : !r && a.id ? <span className="wg-st">gelöscht</span> : null}>
      {next ? <p className="wg-line"><Icon n="cal" size={12} />Nächster Lauf {when(next)}</p> : null}
    </Wg>
  );
}

function HandoffCard({ s, a }: { s: State; a: Att<'handoff'> }) {
  const ag = s.agents.find((x) => x.id === a.agentId);
  return (
    <Wg lead={ag ? <Bot color={ag.color} seed={ag.id} size={22} /> : undefined} icon="arrow" title={`An ${ag?.name ?? 'Agent'} übergeben`} to={'a/' + a.agentId}>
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
      {out.map((x, i) => (x.card?.kind === 'mail' ? <MailCard key={'o' + i} c={x.card} ok={x.ok} /> : x.card?.kind === 'message' ? <MessageCard key={'o' + i} c={x.card} ok={x.ok} /> : null))}
      {research.length > 0 && <Research steps={research} />}
      {rest.map((a, i) => (a.kind === 'memory' ? <MemoryCard key={'a' + i} s={s} a={a} /> : a.kind === 'routine' ? <RoutineCard key={'a' + i} s={s} a={a} self={m.agentId} /> : a.kind === 'handoff' ? <HandoffCard key={'a' + i} s={s} a={a} /> : null))}
    </div>
  );
}

/** "Neu · 24 Zeilen" / "Geändert · +3 −1" for a file card, from the step that wrote it. */
export function fileNote(steps: Step[] | undefined, path: string): string | undefined {
  const w = (steps ?? []).filter((x): x is Step & { card: CardOf<'file'> } => x.card?.kind === 'file' && x.ok !== false && (x.card.path === path || path.endsWith('/' + x.card.path)));
  if (!w.length) return undefined;
  const created = w[0].card.op === 'write' && !w.slice(1).length;
  if (created) return `Neu${w[0].card.add ? ` · ${w[0].card.add} Zeilen` : ''}`;
  const add = w.reduce((n, x) => n + (x.card.add ?? 0), 0), del = w.reduce((n, x) => n + (x.card.del ?? 0), 0);
  return w[0].card.op === 'write' && w.length > 1 ? `Neu · ${w.length - 1}× überarbeitet` : `Geändert${add || del ? ` · +${add} −${del}` : ''}`;
}

/** The approval or question a system line like "Freigegeben (Du): …" is about. */
export function decidedApproval(s: State, m: MessageT): ApprovalT | undefined {
  if (!m.runId) return undefined;
  return s.approvals.find((a) => a.runId === m.runId && a.agentId === m.agentId && a.status !== 'open' && a.status !== 'expired'
    && (m.text.includes(a.title) || (a.kind === 'question' && !!a.answer && m.text.endsWith(a.answer))));
}

const FREE = new Set(['Freie Hand', 'Prüfer', 'Autopilot']);
/** Decided by a person: a small card. Decided automatically (Freie Hand, Prüfer): undefined, the quiet line stays. */
export function DecidedCard({ s, a }: { s: State; a: ApprovalT }) {
  if (a.decidedBy && FREE.has(a.decidedBy)) return null;
  const ag = s.agents.find((x) => x.id === a.agentId);
  const who = !a.decidedBy || a.decidedBy === 'Du' || a.decidedBy === s.me?.name ? 'Du' : a.decidedBy;
  const t = a.decidedAt ?? a.ts;
  if (a.kind === 'question') {
    const answered = a.status === 'answered';
    return (
      <div className="wg qa">
        <span className="wg-head"><span className="wg-ic"><Icon n="chat" size={13} /></span><span className="wg-t"><b>Rückfrage von {ag?.name ?? 'Agent'}</b></span><time>{clock(t)}</time></span>
        <p className="qa-q">{a.title}</p>
        <p className={'qa-a' + (answered ? '' : ' skip')}><span>{who}</span>{answered ? a.answer : 'übersprungen'}</p>
      </div>
    );
  }
  const ok = a.status === 'approved';
  const verb = a.kind === 'hire' ? (ok ? 'Eingestellt' : 'Nicht eingestellt') : ok ? 'Freigegeben' : 'Abgelehnt';
  return (
    <div className={'wg decided ' + (ok ? 'yes' : 'no')}>
      <span className="wg-head"><span className="wg-ic"><Icon n={ok ? 'check' : 'x'} size={13} /></span><span className="wg-t"><b>{a.title}</b><small>{verb} von {who === 'Du' ? 'dir' : who}{a.channel ? ` · ${a.channel}` : ''}</small></span><time>{clock(t)}</time></span>
      {a.answer && <p className="wg-line"><Icon n="chat" size={12} />{a.answer}</p>}
      {a.draft?.trim() && <details className="wg-draft"><summary><Icon n="chev" size={11} />Inhalt ansehen</summary><div className="wg-doc"><Md text={a.draft} /></div></details>}
    </div>
  );
}

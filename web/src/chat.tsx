import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject, type KeyboardEvent as RKE } from 'react';
import { call, callWithProgress, clock, dur, ago, type State, type AgentT, type MessageT, type ApprovalT, type RunT, type ThreadT, type Attachment, type Step, threadOf, useLiveText } from './api';
import { Bot, BotLink, Icon, Md, Sheet, Fold } from './ui';
import { Select } from './select';
import { go, act, toast, modelOpts, modelShown, typing, calm, markSeen, openPanelView } from './bus';
import { desk, inIOS } from './desktop';
import { TaskPlan } from './task';
import { saveSynced } from './sync';
import { useRecorder, RecordBar, MicButton, VoiceNote, canRecord } from './voice';
import './chatbg.css';
import './marks.css';
import './upload.css';
import { SharedRunCard } from './runshare';
import { t, tn, locale } from './i18n';
import { authHeaders } from './auth';
import { ConnectCards } from './connect-card';
import { ActionCards, Check, DecidedCard, LiveCards, LiveNow, Open, decidedApproval, fileNote, stepIcon } from './widgets';

/* ---------------- helpers ---------------- */
const REPLY = /\n?[ \t]*\[\[Antworten:\s*([^\]]+)\]\]\s*$/;
/** Agents may end with [[Antworten: A | B]]; the UI turns that into buttons. */
export function splitReplies(t: string) {
  const m = t.match(REPLY);
  if (m) return { text: t.slice(0, m.index).trimEnd(), options: m[1].split('|').map((x) => x.trim()).filter(Boolean).slice(0, 3), marked: true };
  return { text: t, options: offered(t), marked: false };
}
/** A message that ends in a question (own paragraph or last sentence) with answer buttons: the question goes on a card. */
function askOf(t: string): { lead: string; question: string } | null {
  const paras = t.trim().split(/\n\s*\n/);
  const last = paras.pop()!.trim();
  if (!/\?\**\s*$/.test(last) || last.length > 220 || /^\s*(?:[-*•]|\d+[.)])\s/m.test(last) || last.includes('\n')) return null;
  const split = last.match(/^([\s\S]*?[.!:…])\s+([^.!?:…]+\?)\**\s*$/);
  const lead = [...paras, ...(split ? [split[1]] : [])].join('\n\n').trim();
  const question = (split ? split[2] : last).replace(/^\*\*|\*\*$/g, '').trim();
  return { lead, question };
}
const LETTERS = 'ABCD';
/** Fallback: a closing question followed by 2–3 short list items ("Wie geht es weiter? 1. **Überarbeiten:** …") becomes buttons too. */
function offered(t: string): string[] {
  const lines = t.trimEnd().split('\n');
  const items: string[] = [];
  let i = lines.length - 1;
  for (; i >= 0 && items.length < 4; i--) {
    const l = lines[i].trim();
    if (!l) { if (items.length) break; continue; }
    const li = l.match(/^(?:\d+[.)]|[-*•])\s+(.*)$/);
    if (!li) break;
    items.unshift(li[1]);
  }
  while (i >= 0 && !lines[i].trim()) i--;
  if (items.length < 2 || items.length > 3 || i < 0 || !/\?\s*\**\s*$/.test(lines[i])) return [];
  const label = (x: string) => (x.match(/^\*\*(.+?)\*\*/)?.[1] ?? x.split(/[:–—]/)[0]).replace(/[*:]/g, '').trim();
  const out = items.map(label);
  return out.every((x) => x && x.length <= 48) ? out : [];
}
export const cleanLive = (t: string) => splitReplies(t).text.replace(/\[\[Reaktion:[^\]]*\]\]/g, '').replace(/\[\[[^\]]*$/, '').trimEnd();
/** An agent's streaming reply. Reads the text itself (useLiveText) so only this bubble redraws per chunk, not the whole chat. */
export function LiveBubble({ agentId, clean = cleanLive, onGrow }: { agentId: string; clean?: (t: string) => string; onGrow?: () => void }) {
  const raw = useLiveText(agentId);
  const text = raw ? clean(raw) : '';
  useLayoutEffect(() => { onGrow?.(); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return text ? <div className="bub streaming"><Md text={text} /></div> : null;
}
export const plus = (ms: number) => (ms < 1000 ? '0 s' : dur(ms));
// Without HTTPS there is no navigator.clipboard; then show a message instead of failing silently.
// The call stays synchronous inside the click, otherwise WebKit (Safari, Mac app) refuses to write for lack of a user gesture.
const copy = (txt: string) => {
  let p: Promise<void>;
  try { p = navigator.clipboard.writeText(txt); } catch (e) { p = Promise.reject(e); }
  return p.then(() => { toast(t('Kopiert.')); return true; }, () => { toast(t('Kopieren hat nicht geklappt.')); return false; });
};
/** Copy as a small icon under every message; after the click a check mark shows briefly. */
function CopyBtn({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done) return; const t = window.setTimeout(() => setDone(false), 1400); return () => window.clearTimeout(t); }, [done]);
  return <button className={'msg-copy' + (done ? ' done' : '')} title={done ? t('Kopiert') : t('Nachricht kopieren')} aria-label={done ? t('Kopiert') : t('Nachricht kopieren')} onClick={() => copy(text).then(setDone)}><Icon n={done ? 'check' : 'copy'} size={13} /></button>;
}
/* ---------------- replies ---------------- */
/** What a message replies to: ID, who wrote it, short excerpt. */
export type ReplyT = { id: string; who: string; text: string };
const snippet = (t: string) => t.replace(/\n\nAngehängte Dateien[\s\S]*$/, '').replace(/\[\[[^\]]*\]\]/g, '').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 240);
const replyLabel = (r: ReplyT) => (r.who === 'Du' ? t('Antwort auf deine Nachricht') : t('Antwort an {name}', { name: r.who }));
/** Sits above the input field while a reply is being prepared. Esc or × cancels. */
export function ReplyBar({ r, onClose }: { r: ReplyT; onClose: () => void }) {
  return (
    <div className="reply-bar" key={r.id}>
      <span className="rb-ic" aria-hidden="true"><Icon n="reply" size={14} /></span>
      <span className="rb-tx"><b>{replyLabel(r)}</b><small>{r.text}</small></span>
      <button type="button" className="rb-x" aria-label={t('Antwort abbrechen')} title={t('Abbrechen (Esc)')} onClick={onClose}><Icon n="x" size={13} /></button>
    </div>
  );
}
/**
 * Long histories: on open only build the latest messages, load older ones in chunks when scrolling up.
 * Hundreds of messages at once cost noticeable time on the iPhone when opening and swiping back.
 * The scroll position stays put while loading (height inserted at the top is compensated).
 */
const WINDOW = 50;
export function useMsgWindow<T>(msgs: T[], box: RefObject<HTMLDivElement | null>, resetKey: string) {
  const [n, setN] = useState(WINDOW);
  const before = useRef<{ h: number; top: number } | null>(null);
  useEffect(() => { setN(WINDOW); }, [resetKey]);
  useLayoutEffect(() => {
    const b = box.current, was = before.current;
    before.current = null;
    // Set it absolutely: newer browsers already keep the position when inserting at the top (scroll anchoring), older ones don't.
    if (b && was) b.scrollTop = was.top + (b.scrollHeight - was.h);
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  // Jumping to a quote that isn't built yet: show everything (jumpTo tries again afterwards).
  useEffect(() => { const f = () => setN(Infinity); addEventListener('tw-msgs-all', f); return () => removeEventListener('tw-msgs-all', f); }, []);
  const hidden = Math.max(0, msgs.length - n);
  const more = () => { if (!hidden || before.current) return; const b = box.current; if (!b) return; before.current = { h: b.scrollHeight, top: b.scrollTop }; setN((x) => x + WINDOW); };
  /** Call from onScroll: load early so you don't get stuck at an edge when swiping up. */
  const onScroll = (b: HTMLDivElement) => { if (hidden && b.scrollTop < 1200) more(); };
  return { shown: hidden ? msgs.slice(hidden) : msgs, hidden, more, onScroll };
}

/** Jumps to the quoted message and makes it light up briefly. */
function jumpTo(id: string, again = true) {
  const el = document.querySelector<HTMLElement>(`.msg[data-mid="${CSS.escape(id)}"]`);
  if (!el && again) { dispatchEvent(new window.Event('tw-msgs-all')); setTimeout(() => jumpTo(id, false), 60); return; }
  if (!el) { toast(t('Die Nachricht steht nicht mehr im Verlauf.')); return; }
  el.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1600);
}
/** Quote above your own message; a tap jumps to the original. */
function Quote({ r, me }: { r: ReplyT; me?: string }) {
  return (
    <button className="msg-quote" onClick={() => jumpTo(r.id)} title={t('Zur Nachricht springen')}>
      <b>{r.who === me || r.who === 'Du' ? t('Du') : r.who}</b><span>{r.text}</span>
    </button>
  );
}
/**
 * On the phone: swipe a message to the right to reply, like in WhatsApp. The bubble follows the finger; past the
 * threshold the arrow shows fully and the iPhone gives a short tap; letting go starts the reply, the bubble springs back.
 * The left edge (up to 28 px) is kept for swiping back (g2-mobile.tsx).
 */
function useSwipeReply(box: RefObject<HTMLDivElement | null>, onReply: (id: string) => void) {
  const cb = useRef(onReply);
  cb.current = onReply;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const AT = 56, MAX = 80;
    let row: HTMLElement | null = null, x0 = 0, y0 = 0, dx = 0, on = false, armed = false, raf = 0;
    const paint = () => {
      raf = 0;
      if (!row) return;
      const d = dx < AT ? dx : Math.min(MAX, AT + (dx - AT) * 0.3);
      row.style.transform = `translateX(${d.toFixed(1)}px)`;
      row.style.setProperty('--sw', Math.min(1, d / AT).toFixed(3));
    };
    const start = (e: TouchEvent) => {
      row = null;
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      const tg = e.target as Element;
      if (t.clientX <= 28 || tg.closest('pre, table, input, textarea, audio, [data-noswipe]')) return;
      const r = tg.closest<HTMLElement>('.msg[data-reply]');
      if (!r || !el.contains(r)) return;
      row = r; x0 = t.clientX; y0 = t.clientY; dx = 0; on = false; armed = false;
    };
    const move = (e: TouchEvent) => {
      if (!row) return;
      const t = e.touches[0];
      const mx = t.clientX - x0, my = t.clientY - y0;
      if (!on) {
        // Decide first: vertical scrolls the history, left does nothing, right swipes the message.
        if ((Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) || mx < -8) { row = null; return; }
        if (mx < 10) return;
        on = true;
        row.classList.add('swiping');
      }
      e.preventDefault();
      dx = Math.max(0, mx - 10);
      if (!armed && dx >= AT) { armed = true; row.classList.add('armed'); if (inIOS) void desk('haptic', { style: 'light' }); }
      else if (armed && dx < AT) { armed = false; row.classList.remove('armed'); }
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const end = () => {
      const r = row;
      row = null;
      if (!r || !on) return;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      r.classList.remove('swiping', 'armed');
      r.style.transform = '';
      r.style.removeProperty('--sw');
      if (armed && r.dataset.mid) cb.current(r.dataset.mid);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => { if (raf) cancelAnimationFrame(raf); el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); };
  }, []);
}
const SwipeIc = () => <span className="sw-ic" aria-hidden="true"><Icon n="reply" size={16} /></span>;

const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Highlights @Name mentions of real teammates. */
export function Mentions({ s, text }: { s: State; text: string }) {
  const names = s.agents.map((a) => a.name).sort((a, b) => b.length - a.length);
  if (!names.length || !text.includes('@')) return <>{text}</>;
  const re = new RegExp(`(@(?:${names.map(esc).join('|')}))`, 'g');
  return <>{text.split(re).map((p, i) => (i % 2 ? <span key={i} className="mention">{p}</span> : p))}</>;
}

/** One quiet line in the conversation for things that happened, not things that were said. */
function Event({ icon, tone = '', children, to }: { icon: string; tone?: string; children: ReactNode; to?: string }) {
  const body = <><span className="ev-ic"><Icon n={icon} size={13} /></span><span className="ev-tx">{children}</span></>;
  return to ? <button className={'ev-line ' + tone} onClick={() => go(to)}>{body}</button> : <div className={'ev-line ' + tone}>{body}</div>;
}

/** Started by an automation or a webhook: a thin divider in the history instead of a bubble; the order expands on click. */
function Trigger({ m }: { m: MessageT }) {
  const [open, setOpen] = useState(false);
  const kind = m.by?.startsWith('Webhook') ? 'Webhook' : 'Automation';
  const name = m.by?.match(/„(.+)“/)?.[1];
  return (
    <div className="msg trig">
      <button className={'trig-line' + (open ? ' open' : '')} onClick={() => setOpen(!open)} aria-expanded={open} title={open ? t('Auftrag ausblenden') : t('Auftrag der Automation anzeigen')}>
        <i aria-hidden="true" />
        <span className="trig-chip"><Icon n="clock" size={12} /><span>{t(kind)}</span>{name && <b>{name}</b>}<Icon n="chev" size={11} /></span>
        <i aria-hidden="true" />
      </button>
      {open && <div className="trig-body">{m.text}</div>}
    </div>
  );
}

/** With s, decisions a person made show as a small card (question and answer, or what was approved). */
export function systemEvent(m: MessageT, s?: State) {
  if (m.error) return <Event key={m.id} icon="x" tone="bad">{m.text}</Event>;
  const t = m.text;
  const ap = s && /^(Freigegeben|Abgelehnt)|antwortes?t:|überspring/.test(t) ? decidedApproval(s, m) : undefined;
  const fresh = Date.now() - m.ts < 15_000;
  const card = ap && s ? DecidedCard({ s, a: ap, fresh }) : null;
  if (card) return <div key={m.id} className="msg-ev">{fresh ? <Open>{card}</Open> : card}</div>;
  if (/^Freigegeben/.test(t)) return <Event key={m.id} icon="check" tone="ok">{t}</Event>;
  if (/^Abgelehnt/.test(t)) return <Event key={m.id} icon="x" tone="warn">{t}</Event>;
  if (/antwortet:/.test(t)) return <Event key={m.id} icon="chat">{t}</Event>;
  return <Event key={m.id} icon="dot">{t}</Event>;
}

/* ---------------- time dividers ---------------- */
/** A centred time label goes between two messages when more than this lies between them (or the day changes). */
const GAP = 15 * 60_000;
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
/** „Heute 21:40“, „Gestern 09:12“, otherwise „5. Dez., 21:40“ (with the year if it is not this year). */
export function stampLabel(ts: number, now = Date.now()) {
  const d = new Date(ts), n = new Date(now);
  const hm = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (sameDay(ts, now)) return `${t('Heute')} ${hm}`;
  const y = new Date(n); y.setDate(n.getDate() - 1);
  if (sameDay(ts, y.getTime())) return `${t('Gestern')} ${hm}`;
  const date = d.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(d.getFullYear() !== n.getFullYear() ? { year: 'numeric' as const } : {}) });
  return `${date}, ${hm}`;
}
const needsStamp = (m: MessageT, prev?: MessageT) => !prev || m.ts - prev.ts > GAP || !sameDay(m.ts, prev.ts);

/* ---------------- tool steps as compact lines ---------------- */
const STEP_HEAD: Record<string, string> = {
  WebSearch: t('Websuche'), WebFetch: t('Webseite'), Read: t('Dateien'), Glob: t('Dateien'), Grep: t('Dateien'),
  Write: t('Datei'), Edit: t('Datei'), MultiEdit: t('Datei'), NotebookEdit: t('Datei'), Bash: t('Befehl'),
  hand_off: t('Übergabe'), ask_human: t('Rückfrage'), request_approval: t('Freigabe'), remember: t('Wissen'), set_plan: t('Plan'),
  create_routine: t('Automation'), list_routines: t('Automation'), update_routine: t('Automation'), run_routine: t('Automation'), delete_routine: t('Automation'),
  team_status: t('Team'), update_agent: t('Team'), stop_agent: t('Team'), send_telegram: 'Telegram', hire_agent: t('Einstellung'),
  schedule_message: t('Geplante Nachricht'), scheduled_messages: t('Geplante Nachricht'), call_me: t('Anruf'), offer_connection: t('Verbindung'),
};
const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
/** A step with its own rich card below the answer (mail, message, research): the line opens it. */
const richStep = (x: Step) => !!x.card && x.card.kind !== 'file';
/** „E-Mail · E-Mail verschickt · name@x.de“: what was used (normal), then status and detail (muted). */
function stepParts(x: Step): { head: string; bits: string[] } {
  const c = x.card, no = x.ok === false, label = x.label || x.tool;
  const colon = label.indexOf(': ');
  const after = colon > 0 ? label.slice(colon + 2) : label;
  let head: string, bits: string[];
  if (c?.kind === 'mail') { head = c.via || t('E-Mail'); bits = [c.op === 'draft' ? (no ? t('Entwurf nicht angelegt') : t('E-Mail-Entwurf')) : no ? t('E-Mail nicht verschickt') : c.reply ? t('Antwort verschickt') : t('E-Mail verschickt'), c.to ?? '']; }
  else if (c?.kind === 'message') { head = c.channel; bits = [no ? t('nicht gesendet') : t('Gesendet'), c.to ?? '']; }
  else if (c?.kind === 'search') { head = STEP_HEAD.WebSearch; bits = [c.query]; }
  else if (c?.kind === 'web') { head = STEP_HEAD.WebFetch; bits = [t('gelesen'), c.title || hostOf(c.url)]; }
  else if (c?.kind === 'file') { head = STEP_HEAD.Write; bits = [c.op === 'write' ? t('Neu') : t('Geändert'), baseName(c.path)]; }
  else if (x.tool.startsWith('mcp__') && colon > 0) { head = label.slice(0, colon); bits = [after]; }
  else if (STEP_HEAD[x.tool]) { head = STEP_HEAD[x.tool]; bits = [after]; }
  else { head = label; bits = []; }
  if (no && !(c && (c.kind === 'mail' || c.kind === 'message'))) bits.unshift(t('Nicht ausgeführt'));
  return { head, bits: bits.filter((b) => b && b !== head) };
}
/** Finished steps of an answer: the last three as one line each, the rest behind „＋ N weitere“. Mail and research cards open from their line. */
function StepLines({ s, m, r }: { s: State; m: MessageT; r?: RunT }) {
  const [all, setAll] = useState(false);
  const [rich, setRich] = useState(false);
  const steps = m.steps ?? [];
  if (!steps.length) return null;
  const shown = all ? steps : steps.slice(-3);
  const more = steps.length - shown.length;
  return (
    <div className="step-lines">
      {shown.map((x, i) => {
        const p = stepParts(x), open = richStep(x);
        const body = <><span className={'sl-ic' + (x.ok === false ? ' no' : '')}><Icon n={stepIcon(x)} size={14} /></span><span className="sl-t"><b>{p.head}</b>{p.bits.length > 0 && <span className="sl-m"> · {p.bits.join(' · ')}</span>}</span>{open && <span className="sl-chev"><Icon n="chev" size={12} /></span>}</>;
        return open
          ? <button key={x.ts + ':' + i} className={'step-line' + (rich ? ' open' : '')} title={x.label} aria-expanded={rich} onClick={() => setRich(!rich)}>{body}</button>
          : <div key={x.ts + ':' + i} className="step-line" title={x.label}>{body}</div>;
      })}
      {(steps.length > 3 || r) && (
        <div className="sl-foot">
          {steps.length > 3 && <button onClick={() => setAll(!all)} aria-expanded={all}>{all ? t('Weniger') : '＋ ' + t('{n} weitere', { n: more })}</button>}
          {r && <a href={'#/runs/' + r.id} title={r.endedAt ? dur(r.endedAt - r.startedAt) : undefined}>{t('Lauf ansehen')}</a>}
        </div>
      )}
      {rich && <ActionCards s={s} m={{ ...m, attachments: [] }} handoffs={false} />}
    </div>
  );
}

/** Hand-offs started from one run, live: who works on what, what is done. */
function TeamBlock({ s, runs }: { s: State; runs: RunT[] }) {
  if (!runs.length) return null;
  const done = runs.filter((r) => r.status === 'done').length;
  return (
    <div className="team-block">
      <div className="tb-head"><Icon n="arrow" size={13} /><span>{tn(runs.length, 'Übergabe', '{n} Übergaben')}</span><span className="grow" /><span key={done} className="tb-count">{t('{done} von {n} fertig', { done, n: runs.length })}</span></div>
      {runs.map((r) => {
        const a = s.agents.find((x) => x.id === r.agentId);
        const live = r.status === 'running' || r.status === 'waiting';
        return (
          <button key={r.id} className={'tb-row s-' + r.status + (Date.now() - r.startedAt < 10_000 ? ' fresh' : '')} onClick={() => go('runs/' + r.id)}>
            {a && <Bot color={a.color} seed={a.id} size={22} status={r.status === 'running' ? 'running' : r.status === 'waiting' ? 'waiting' : 'idle'} />}
            <span className="grow"><b>{a?.name ?? t('Agent')}</b><small>{live ? (r.status === 'waiting' ? t('wartet auf dich') : r.steps.at(-1)?.label ?? t('fängt an …')) : r.title}</small></span>
            <span className="tb-st">{live ? <i className="spin" /> : r.status === 'done' ? <Check anim={!!r.endedAt && Date.now() - r.endedAt < 10_000} size={14} /> : r.status === 'error' ? t('Fehler') : t('angehalten')}</span>
            <time>{r.endedAt ? dur(r.endedAt - r.startedAt) : plus(Date.now() - r.startedAt)}</time>
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- files ---------------- */
export type FileRef = { agentId: string; path: string; name: string };
export const isImage = (name: string) => /\.(png|jpe?g|gif|webp|svg)$/i.test(name);
/** Loads an image from the agent's workspace as a blob URL (the raw endpoint needs the auth header, so no plain <img src>). */
function useImage(f: FileRef, on = true): { url?: string; failed?: boolean } {
  const [st, setSt] = useState<{ url?: string; failed?: boolean }>({});
  useEffect(() => {
    if (!on) return;
    let url: string | undefined, dead = false;
    (async () => {
      const r = await fetch(`/api/agents/${f.agentId}/raw?path=${encodeURIComponent(f.path)}`, { headers: await authHeaders() });
      if (!r.ok) throw new Error();
      url = URL.createObjectURL(await r.blob());
      if (dead) URL.revokeObjectURL(url); else setSt({ url });
    })().catch(() => { if (!dead) setSt({ failed: true }); });
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [f.agentId, f.path, on]);
  return st;
}
function ImageCard({ f, open }: { f: FileRef; open: (f: FileRef) => void }) {
  const img = useImage(f);
  if (img.failed) return <FileCard f={f} open={open} plain />;
  return (
    <button className="img-card" onClick={() => open(f)} title={f.name} aria-label={t('Bild ansehen: {name}', { name: f.name })}>
      {img.url ? <img src={img.url} alt={f.name} draggable={false} /> : <span className="img-wait" />}
      <span className="img-name">{f.name}</span>
    </button>
  );
}
export function FileCard({ f, open, note, plain }: { f: FileRef; open: (f: FileRef) => void; note?: string; plain?: boolean }) {
  if (!plain && isImage(f.name)) return <ImageCard f={f} open={open} />;
  const ext = f.name.includes('.') ? f.name.split('.').pop()!.toUpperCase().slice(0, 4) : '';
  return (
    <button className="file-card" onClick={() => open(f)}>
      <span className="fc-ic">{ext || <Icon n="file" size={14} />}</span>
      <span className="grow"><b>{f.name}</b><small>{note && <span className="fc-note">{note} · </span>}{f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : t('Arbeitsordner')}</small></span>
      <span className="fc-open">{t('Ansehen')}</span>
    </button>
  );
}
function ImagePreview({ f, close }: { f: FileRef; close: () => void }) {
  const img = useImage(f);
  return (
    <Sheet title={f.name} close={close} wide>
      <div className="fp-img">
        <div className="fp-bar"><code>{f.path}</code><span className="grow" />{img.url && <a className="btn ghost small" href={img.url} download={f.name}><Icon n="file" size={13} />{t('Sichern')}</a>}</div>
        {img.failed ? <p className="hint">{t('Das Bild lässt sich nicht laden.')}</p> : img.url ? <img src={img.url} alt={f.name} /> : <p className="mut">{t('Lädt …')}</p>}
      </div>
    </Sheet>
  );
}
export function FilePreview({ f, close }: { f: FileRef; close: () => void }) {
  if (isImage(f.name)) return <ImagePreview f={f} close={close} />;
  return <TextPreview f={f} close={close} />;
}
function TextPreview({ f, close }: { f: FileRef; close: () => void }) {
  const [d, setD] = useState<{ text?: string; binary?: boolean; size?: number; error?: string } | null>(null);
  useEffect(() => { call(`GET`, `/agents/${f.agentId}/file?path=${encodeURIComponent(f.path)}`).then(setD, (e) => setD({ error: e.message })); }, [f.agentId, f.path]);
  const md = /\.(md|markdown|txt)$/i.test(f.name);
  return (
    <Sheet title={f.name} close={close} wide>
      <div className="fp-bar"><code>{f.path}</code>{d?.size != null && <small>{(d.size / 1024).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} KB</small>}<span className="grow" />{d?.text != null && <button className="btn ghost small" onClick={() => copy(d.text!)}><Icon n="copy" size={13} />{t('Kopieren')}</button>}</div>
      {!d ? <p className="mut">{t('Lädt …')}</p> : d.error ? <p className="hint">{d.error}</p> : d.binary ? <p className="mut">{t('Diese Datei lässt sich hier nicht anzeigen. Sie liegt im Arbeitsordner des Agenten.')}</p>
        : md ? <div className="fp-doc"><Md text={d.text ?? ''} /></div> : <pre className="fp-pre">{d.text}</pre>}
    </Sheet>
  );
}

/* ---------------- approvals: the work itself, ready to go ---------------- */
/** Decision on an approval or question: the same request for the card in the history, in the inbox and in the input field. */
export const decideApproval = (a: Pick<ApprovalT, 'id'>, decision: 'approve' | 'deny', answer?: string, always?: string) =>
  act(call('POST', `/approvals/${a.id}`, { decision, answer: answer || undefined, always: always || undefined }));
/** inline: sits in the input field (wide view). Note and answer are then typed into the input field, nav pages through several open ones. */
/** Short version of the reviewer's note for the card in the input field; the full sentence is in the tooltip. */
function reviewerLine(note: string) {
  if (/nicht selbst freigeben/.test(note)) return t('Der Prüfer darf das nicht selbst freigeben');
  if (/konnte nicht entscheiden/.test(note)) return t('Der Prüfer konnte nicht entscheiden');
  return t('Deine Regeln decken das nicht ab, darum fragt der Prüfer dich');
}

export function ApprovalCard({ s, a, compact, active, onPick, inline, nav, onEdit }: { s: State; a: ApprovalT; compact?: boolean; active?: boolean; onPick?: () => void; inline?: boolean; nav?: ReactNode; onEdit?: () => void }) {
  const [note, setNote] = useState('');
  // „Immer erlauben“: '' = only now, tool = this tool, read = all reading in the connection, con = everything except deleting.
  const [always, setAlways] = useState<'' | 'tool' | 'read' | 'con'>('');
  const [stamp, setStamp] = useState<'approve' | 'deny' | null>(null);
  const [full, setFull] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const ag = s.agents.find((x) => x.id === a.agentId);
  const answer = (decision: 'approve' | 'deny', text = note) => {
    if (stamp) return;
    setStamp(decision);
    setTimeout(() => decideApproval(a, decision, text, always).then((r) => { if (!r) setStamp(null); }), calm() ? 0 : 420);
  };
  useEffect(() => {
    if (!active) return;
    if (!inline) box.current?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
    const edit = () => (inline ? onEdit?.() : field.current?.focus());
    const f = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (a.kind === 'question') {
        const n = Number(k);
        if (a.options?.length && n >= 1 && n <= a.options.length) { e.preventDefault(); answer('approve', a.options[n - 1]); }
        else if (k === 'a' || k === 'enter') { e.preventDefault(); edit(); }
        else if (k === 'r') { e.preventDefault(); answer('deny', ''); }
        return;
      }
      if (k === 'a') { e.preventDefault(); answer('approve'); } else if (k === 'r') { e.preventDefault(); answer('deny'); } else if (k === 'n' || (inline && k === 'e')) { e.preventDefault(); edit(); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
  const con = a.conId ? s.connectors.find((c) => c.id === a.conId) : undefined;
  const scopes: ['tool' | 'read' | 'con', string][] = con
    ? [['tool', t('Nur diesen Schritt')], ...(a.effect === 'read' ? [['read', t('Alles Lesen in {name}', { name: con.name })] as ['read', string]] : []), ...(a.effect !== 'destructive' ? [['con', t('Alles in {name} außer Löschen', { name: con.name })] as ['con', string]] : [])]
    : [];
  const KIND = { tool: t('möchte ein Werkzeug benutzen'), action: t('braucht dein Ja'), question: t('hat eine Frage'), hire: t('schlägt eine Einstellung vor') }[a.kind];
  const verb = a.verb?.trim() || (a.kind === 'hire' ? t('Einstellen') : t('Freigeben'));
  const kb = !compact || !!inline;
  const draft = a.draft?.trim() || (a.kind === 'action' && a.detail.length > 140 ? a.detail.trim() : '');
  return (
    <div ref={box} className={'approval' + (a.kind === 'question' ? ' q' : '') + (compact ? ' compact' : '') + (inline ? ' inline' : '') + (active && !inline ? ' active' : '') + (stamp ? ' stamped' : '')} onMouseDown={onPick}>
      <div className="approval-head">
        {ag && <Bot color={ag.color} seed={ag.id} status={inline ? 'idle' : 'waiting'} size={inline ? 24 : 30} />}
        <span><b>{ag?.name ?? t('Agent')}</b> {KIND}{a.channel && <span className="chan"><Icon n="arrow" size={11} />{a.channel}</span>}</span>{nav}<time>{ago(a.ts)}</time>
      </div>
      <h3>{a.title}{a.effect && <span className={'ap-effect ' + a.effect}>{a.effect === 'read' ? t('nur lesen') : t('löscht oder überschreibt')}</span>}</h3>
      {a.about && <p className="ap-about">{a.about}</p>}
      {draft ? (
        <div className={'draft-doc' + (full ? ' full' : '')}>
          <div className="dd-head"><Icon n="file" size={13} /><span className="grow">{a.channel ? t('Entwurf für {channel}', { channel: a.channel }) : t('Entwurf')}</span><button className="mini" title={t('Entwurf kopieren')} aria-label={t('Entwurf kopieren')} onClick={() => copy(draft)}><Icon n="copy" size={13} /></button></div>
          <div className="dd-body"><Md text={draft} /></div>
          {draft.length > 520 && <button className="dd-more" onClick={() => setFull(!full)}>{full ? t('Weniger') : t('Ganz lesen')}</button>}
        </div>
      ) : a.detail ? (a.kind === 'question' ? <p className="detail-say">{a.detail}</p> : <pre className="detail">{a.detail}</pre>) : null}
      {draft && a.detail && a.detail.trim() !== draft && <Fold className="detail-note" text={a.detail} />}
      {!!a.vault?.length && <p className="ap-vault"><Icon n="lock" size={13} /><span>{t('Tresor:')} {a.vault.map((v) => <code key={v}>${v}</code>)}</span></p>}
      {a.note && (inline && /^Prüfer/.test(a.note)
        ? <p className="ap-why" title={a.note}><Icon n="shield" size={12} /><span>{reviewerLine(a.note)}</span></p>
        : <p className="hint">{a.note}</p>)}
      {a.kind === 'question' ? (
        <>
          {!!a.options?.length && (
            <div className="ap-opts" role="group" aria-label={t('Antworten')}>
              {a.options.map((o, i) => (
                <button key={o} className="ap-opt" disabled={!!stamp} title={kb ? t('Taste {n}', { n: i + 1 }) : undefined} onClick={() => answer('approve', o)}>
                  <span className="ap-key" aria-hidden="true">{String.fromCharCode(65 + i)}</span><span className="grow">{o}</span>
                </button>
              ))}
            </div>
          )}
          {inline ? (
            <div className="ap-row">
              <button className="ap-skip" disabled={!!stamp} title={t('Der Agent arbeitet ohne diese Angabe weiter')} onClick={() => answer('deny', '')}>{t('Überspringen')}{kb && <kbd>R</kbd>}</button>
            </div>
          ) : <><form className="answer" onSubmit={(e) => { e.preventDefault(); if (note.trim()) answer('approve'); }}>
            <input ref={field} value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()} placeholder={a.options?.length ? t('Oder eigene Antwort …') : t('Deine Antwort …')} aria-label={t('Antwort')} />
            <button className="btn" disabled={!note.trim() || !!stamp}>{t('Antworten')}</button>
            <button type="button" className="btn ghost" disabled={!!stamp} title={t('Der Agent arbeitet ohne diese Angabe weiter')} onClick={() => answer('deny', '')}>{t('Überspringen')}{kb && <kbd>R</kbd>}</button>
          </form></>}
        </>
      ) : (
        <>
          {!inline && <input ref={field} className="note" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()} placeholder={t('Hinweis für den Agenten (optional)')} aria-label={t('Hinweis')} />}
          <div className="actions">
            <button className="btn shine" disabled={!!stamp} onClick={() => answer('approve')}>{verb}{kb && <kbd>{inline ? '⏎' : 'A'}</kbd>}</button>
            {inline && <button className="btn" disabled={!!stamp} title={t('Schreib unten ins Feld, was anders sein soll. Der Agent bekommt es als Hinweis.')} onClick={onEdit}>{t('Ändern')}{kb && <kbd>E</kbd>}</button>}
            <button className="btn ghost" disabled={!!stamp} onClick={() => answer('deny')}>{t('Ablehnen')}{kb && <kbd>R</kbd>}</button>
            {a.kind === 'tool' && !a.vault?.length && <label className="tick"><input type="checkbox" checked={!!always} onChange={(e) => setAlways(e.target.checked ? (scopes.some(([k]) => k === 'read') ? 'read' : 'tool') : '')} />{ag ? t('Für {name} immer erlauben', { name: ag.name }) : t('Für diesen Agenten immer erlauben')}</label>}
          </div>
          {!!always && scopes.length > 1 && (
            <div className="ap-scope" role="radiogroup" aria-label={t('Was immer erlaubt ist')}>
              {scopes.map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={always === k} className={'chip' + (always === k ? ' on' : '')} disabled={!!stamp} onClick={() => setAlways(k)}>{label}</button>)}
            </div>
          )}
        </>
      )}
      {stamp && <span className={'stamp ' + stamp} aria-live="polite">{stamp === 'approve' ? (a.kind === 'question' ? t('Beantwortet') : a.kind === 'hire' ? t('Eingestellt') : a.verb ? t('Erledigt') : t('Freigegeben')) : a.kind === 'question' ? t('Übersprungen') : t('Abgelehnt')} {clock(Date.now())}</span>}
    </div>
  );
}

/* ---------------- suggestions for @ and / ---------------- */
type Item = { key: string; label: string; sub?: string; agent?: AgentT; insert: string; whole?: boolean };
/** Chat composer: @ brings in a teammate, / offers ready-made orders. */
export function useSuggest(s: State, el: RefObject<HTMLTextAreaElement | HTMLInputElement | null>, text: string, setText: (t: string) => void, o: { self?: AgentT; slash?: Item[] }) {
  const [st, setSt] = useState<{ kind: '@' | '/'; q: string; start: number; i: number } | null>(null);
  const items: Item[] = !st ? [] : st.kind === '@'
    ? s.agents.filter((a) => a.id !== o.self?.id && a.name.toLowerCase().includes(st.q.toLowerCase())).slice(0, 6).map((a) => ({ key: a.id, label: a.name, sub: a.role, agent: a, insert: `@${a.name} ` }))
    : (o.slash ?? []).filter((x) => (x.label + ' ' + (x.sub ?? '')).toLowerCase().includes(st.q.toLowerCase())).slice(0, 7);
  const scan = (v: string, caret: number) => {
    const before = v.slice(0, caret);
    const m = before.match(/(?:^|\s)@([\p{L}\p{N}_ -]{0,24})$/u);
    if (m && s.agents.some((a) => a.id !== o.self?.id && a.name.toLowerCase().includes(m[1].toLowerCase()))) return setSt({ kind: '@', q: m[1], start: caret - m[1].length - 1, i: 0 });
    const sl = before.match(/^\/([\p{L}\p{N} -]{0,30})$/u);
    if (sl && o.slash?.length) return setSt({ kind: '/', q: sl[1], start: 0, i: 0 });
    setSt(null);
  };
  const pick = (it?: Item) => {
    if (!it || !st) return;
    const caret = el.current?.selectionStart ?? text.length;
    const next = it.whole ? it.insert : text.slice(0, st.start) + it.insert + text.slice(caret);
    setText(next); setSt(null);
    requestAnimationFrame(() => { const e = el.current; if (!e) return; e.focus(); const pos = it.whole ? next.length : st.start + it.insert.length; e.setSelectionRange(pos, pos); });
  };
  const onKey = (e: RKE) => {
    if (!st || !items.length) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setSt({ ...st, i: (st.i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length }); return true; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(items[st.i]); return true; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSt(null); return true; }
    return false;
  };
  const menu = st && items.length ? (
    <div className="suggest" role="listbox" aria-label={st.kind === '@' ? t('Kollegen') : t('Vorlagen')}>
      <div className="sg-head">{st.kind === '@' ? t('Kollegen dazuholen') : t('Vorlagen')}</div>
      {items.map((it, j) => (
        <button key={it.key} role="option" aria-selected={j === st.i} className={j === st.i ? 'on' : ''} onMouseEnter={() => setSt({ ...st, i: j })} onMouseDown={(e) => { e.preventDefault(); pick(it); }}>
          {it.agent ? <Bot color={it.agent.color} seed={it.agent.id} size={20} /> : <span className="sg-ic">/</span>}<b>{it.label}</b>{it.sub && <small>{it.sub}</small>}
        </button>
      ))}
    </div>
  ) : null;
  return { scan, onKey, menu, close: () => setSt(null) };
}

/* ---------------- composer ---------------- */
type Up = { name: string; path: string; size: number };
/** A file in the input field: first it uploads (p 0…1, no path), then it's attached. fresh = just finished, briefly shows the check mark. */
export type UpItem = { key: string; name: string; size: number; p: number; path?: string; fresh?: boolean };
let upSeq = 0;
export type Voice = { path: string; ms: number };

export type ComposerApi = { fill: (t: string) => void; send: (t: string) => void; upload: (list: FileList) => void; drag: (on: boolean) => void; focus: () => void };
/** The server accepts at most this many files per order. */
export const MAX_FILES = 10;
/** Attach files: upload with progress, cancel, clean up after sending. For both input fields (narrow and wide). */
export function useAttach(agentId: string) {
  const [items, setItems] = useState<UpItem[]>([]);
  const files = items.filter((f): f is UpItem & { path: string } => !!f.path);
  const loading = items.length - files.length;
  const aborts = useRef(new Map<string, AbortController>());
  const patch = (key: string, f: (x: UpItem) => UpItem | null) => setItems((xs) => xs.flatMap((x) => (x.key !== key ? [x] : (f(x) ?? []))));
  const upload = (list: FileList | File[]) => {
    let room = MAX_FILES - items.length;
    for (const f of Array.from(list)) {
      if (f.size > 10 * 1024 * 1024) { toast(t('{name} ist größer als 10 MB.', { name: f.name })); continue; }
      if (room-- <= 0) { toast(t('Höchstens {n} Dateien pro Auftrag.', { n: MAX_FILES })); break; }
      const key = 'u' + ++upSeq, ctl = new AbortController();
      aborts.current.set(key, ctl);
      setItems((xs) => [...xs, { key, name: f.name, size: f.size, p: 0 }]);
      const end = () => aborts.current.delete(key);
      const r = new FileReader();
      r.onload = () => {
        if (ctl.signal.aborted) return end();
        const data = String(r.result).split(',')[1] ?? '';
        // The server hands out unique paths; still, to be safe, never show a path twice (same React key).
        callWithProgress<Up>(`/agents/${agentId}/upload`, { name: f.name, data }, (p) => patch(key, (x) => ({ ...x, p: Math.max(x.p, p) })), ctl.signal)
          .then((u) => {
            setItems((xs) => (xs.some((y) => y.path === u.path) ? xs.filter((y) => y.key !== key) : xs.map((y) => (y.key === key ? { ...y, name: u.name, path: u.path, size: u.size, p: 1, fresh: true } : y))));
            setTimeout(() => patch(key, (x) => ({ ...x, fresh: false })), 1400);
          })
          .catch((e: Error) => { patch(key, () => null); if (e.name !== 'AbortError') toast(e.message); })
          .finally(end);
      };
      r.onerror = () => { toast(t('{name} ließ sich nicht lesen.', { name: f.name })); patch(key, () => null); end(); };
      r.readAsDataURL(f);
    }
  };
  /** After sending, the attached files go along; whatever is still uploading stays. */
  const clearSent = () => setItems((xs) => xs.filter((x) => !x.path));
  /** × on the chip: if the file is still uploading, the upload is cancelled. */
  const drop = (f: UpItem) => { aborts.current.get(f.key)?.abort(); setItems((xs) => xs.filter((y) => y.key !== f.key)); };
  /** Discard everything (e.g. when the recipient changes on the home page: the files belong to the old agent). */
  const reset = () => { for (const c of aborts.current.values()) c.abort(); aborts.current.clear(); setItems([]); };
  return { items, files, loading, upload, clearSent, drop, reset };
}

function Composer({ s, agent, busy, elsewhere, waits, api, onSend, reply, clearReply }: { s: State; agent: AgentT; busy: boolean; elsewhere?: string; waits?: boolean; api: RefObject<ComposerApi | null>; onSend: (text: string, files: string[], voice?: Voice) => Promise<unknown>; reply?: ReplyT | null; clearReply: () => void }) {
  const [text, setText] = useState('');
  const { items, files, loading, upload, clearSent, drop } = useAttach(agent.id);
  const [drag, setDrag] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const slash: Item[] = [
    ...agent.starters.map((t, i) => ({ key: 's' + i, label: t.replace(/\s*…\s*$/, ' …'), insert: t.replace(/…\s*$/, ''), whole: true })),
    { key: 'r', label: t('Automation anlegen'), sub: t('wiederkehrend, z. B. werktags 7 Uhr'), insert: t('Leg eine Automation an: '), whole: true },
    { key: 'h', label: t('Als Wissen notieren'), sub: t('dauerhaft fürs ganze Team'), insert: t('Notier als Wissen: '), whole: true },
  ];
  const sg = useSuggest(s, ta, text, setText, { self: agent, slash });
  useLayoutEffect(() => { const e = ta.current; if (e) { e.style.height = 'auto'; e.style.height = Math.min(e.scrollHeight, 200) + 'px'; } }, [text]);
  /* Voice message: sending sends the recording along with the transcript, „Als Text“ only puts the text into the field. */
  const intoField = (t: string) => { setText((x) => (x ? x.replace(/\s*$/, ' ') : '') + t); requestAnimationFrame(() => requestAnimationFrame(() => ta.current?.focus())); };
  const voiceDone = (sendIt: boolean) => vr.finish(sendIt, async (v) => {
    if (!sendIt || !v.path) return intoField(v.text);
    // If sending fails (agent busy by now), the text isn't lost.
    const ok = await onSend(v.text, files.map((f) => f.path), { path: v.path, ms: v.ms });
    if (ok) clearSent(); else intoField(v.text);
  });
  const vr = useRecorder(agent.id, () => void voiceDone(false), () => void voiceDone(!busy));
  const send = (txt = text) => {
    if (!txt.trim()) return;
    // Enter shouldn't just do nothing: say why it doesn't work right now. The text stays.
    if (busy) { toast(elsewhere ? t('{name} arbeitet gerade in „{chat}“. Schick den Auftrag, sobald das fertig ist.', { name: agent.name, chat: elsewhere }) : waits ? t('{name} wartet oben auf deine Entscheidung. Antworte dort oder halte den Auftrag an.', { name: agent.name }) : t('{name} arbeitet noch. Schick den Auftrag, sobald die Antwort da ist.', { name: agent.name })); return; }
    if (loading || vr.busy) { toast(vr.busy ? t('Die Sprachnachricht wird noch verschriftet.') : t('Warte kurz, die Datei lädt noch hoch.')); return; }
    onSend(txt.trim(), files.map((f) => f.path)).then((ok) => { if (ok) { setText(''); clearSent(); sg.close(); } });
  };
  // The suggestions sit at the top of the empty chat; they fill or send through this interface. Files dropped on the history land here too.
  (api as { current: ComposerApi | null }).current = { fill: (t) => { setText(t); ta.current?.focus(); }, send: (t) => send(t), upload, drag: setDrag, focus: () => ta.current?.focus() };
  return (
    <div className="composer">
      <div className="composer-in">
        <div className={'input' + (drag ? ' drag' : '')}
          onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); }}
          onDrop={(e) => { setDrag(false); if (e.dataTransfer.files.length) { e.preventDefault(); upload(e.dataTransfer.files); } }}>
          {sg.menu}
          {drag && <div className="drop-veil" aria-hidden="true"><span className="drop-ic"><Icon n="file" size={18} /><Icon n="file" size={18} /></span><b>{t('Loslassen zum Anhängen')}</b><span className="mut">{t('bis zu {n} Dateien, je 10 MB', { n: MAX_FILES })}</span></div>}
          {reply && <ReplyBar r={reply} onClose={clearReply} />}
          {items.length > 0 && (
            <div className="up-row">
              {items.map((f) => <UpChip key={f.key} f={f} onRemove={() => drop(f)} />)}
            </div>
          )}
          {vr.show ? <RecordBar vr={vr} canSend={!busy} who={agent.name} onCancel={vr.cancel} onText={() => void voiceDone(false)} onSend={() => void voiceDone(true)} /> : <>
          <textarea ref={ta} rows={1} value={text} placeholder={t('Auftrag für {name} · @ holt Kollegen dazu, / für Vorlagen', { name: agent.name })} aria-label={t('Auftrag für {name}', { name: agent.name })}
            onChange={(e) => { setText(e.target.value); sg.scan(e.target.value, e.target.selectionStart ?? e.target.value.length); }}
            onPaste={(e) => {
              // Text from Word, Excel or web pages often comes with an image; then the text should be pasted, not the image uploaded.
              const d = e.clipboardData;
              if (!d.files.length || (d.types.includes('text/html') && d.getData('text/plain').trim())) return;
              e.preventDefault(); upload(d.files);
            }}
            onKeyDown={(e) => { if (sg.onKey(e)) return; if (e.key === 'Escape' && reply) { e.preventDefault(); clearReply(); return; } if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
            onBlur={() => setTimeout(sg.close, 120)} />
          <div className="input-row">
            <Select variant="bare" placement="up" label={t('Modell')} value={modelShown(s, agent.model)} options={modelOpts(s, true)} onChange={(v) => act(call('PATCH', `/agents/${agent.id}`, { model: v }))} />
            <span className="grow" />
            <input ref={picker} type="file" multiple hidden onChange={(e) => { if (e.target.files) upload(e.target.files); e.target.value = ''; }} />
            <button className="mini lg" title={t('Datei anhängen (oder hineinziehen)')} aria-label={t('Datei anhängen')} onClick={() => picker.current?.click()}><Icon n="clip" size={16} /></button>
            {canRecord && <MicButton vr={vr} className="mini lg" size={16} />}
            {busy ? <button className="round stop" aria-label={t('Anhalten')} title={elsewhere ? t('Anhalten (arbeitet gerade in „{chat}“)', { chat: elsewhere }) : t('Anhalten')} onClick={() => act(call<{ dropped: number }>('POST', `/agents/${agent.id}/stop`)).then((r) => r?.dropped && toast(tn(r.dropped, 'Angehalten. {n} wartender Auftrag verworfen.', 'Angehalten. {n} wartende Aufträge verworfen.')))}><Icon n="stop" size={16} /></button>
              : <button className="round relief" aria-label={t('Abschicken')} title={t('Abschicken (Enter)')} disabled={!text.trim() || loading > 0 || vr.busy} onClick={() => send()}><Icon n="send" size={17} /></button>}
          </div>
          </>}
        </div>
      </div>
    </div>
  );
}

/** File in the input field. While uploading, a dot of light moves along the bottom edge with the real progress; when done, a check mark shows briefly. */
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export function UpChip({ f, onRemove }: { f: UpItem; onRemove: () => void }) {
  const up = !f.path;
  const pct = Math.round(f.p * 100);
  return (
    <span className={'up-chip' + (up ? ' up' : '') + (f.fresh ? ' fresh' : '')} title={f.name} style={{ '--p': f.p } as React.CSSProperties}
      {...(up ? { role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': t('{name} wird hochgeladen', { name: f.name }) } : {})}>
      <span className="up-ic">{f.fresh ? <Icon n="check" size={13} /> : <Icon n="file" size={13} />}</span>
      <span className="up-name">{f.name}</span>
      {up && <span className="up-pct">{pct < 100 ? t('{n} %', { n: pct }) : t('prüft …')}</span>}
      {!up && f.fresh && <span className="up-pct">{kb(f.size)}</span>}
      <button aria-label={up ? t('Hochladen von {name} abbrechen', { name: f.name }) : t('{name} entfernen', { name: f.name })} title={up ? t('Abbrechen') : t('Entfernen')} onClick={onRemove}><Icon n="x" size={12} /></button>
      <i className="up-bar" aria-hidden="true" />
    </span>
  );
}

/* ---------------- base load ---------------- */
/* The server summarizes the growing history by itself from around 117k tokens (CTX_WINDOW in server/runtime.ts).
   A notice is only worth it when the fixed base load of every message is already large; a new conversation doesn't change that. */
const BASE_WARN = 40_000;
const BASE_KEY = 'tw-base-ok';
const baseOk = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(BASE_KEY) || '{}'); } catch { return {}; } };
const kTok = (n: number) => t('{n} Tsd.', { n: Math.max(1, Math.round(n / 1000)) });

/** Shows once per agent what the base load is made of. „Verstanden“ hides it until it grows by half. */
function HeavyBase({ agent, thread }: { agent: AgentT; thread?: ThreadT }) {
  const [ok, setOk] = useState(baseOk);
  const b = thread?.ctxBase;
  const muted = ok[agent.id];
  if (!b || b.total < BASE_WARN || (muted && b.total < muted * 1.5)) return null;
  const later = () => { const next = { ...baseOk(), [agent.id]: b.total }; saveSynced(BASE_KEY, next); setOk(next); };
  const parts = [...b.top.filter((t) => t.tokens >= 3000).map((t) => `${t.name} ${kTok(t.tokens)}`), b.prompt >= 8000 ? t('Anweisungen und Wissen {n}', { n: kTok(b.prompt) }) : ''].filter(Boolean);
  return (
    <div className="long-ctx" role="status">
      <Icon n="spark" size={14} />
      <span className="grow"><b>{t('Jede Nachricht an {name} trägt rund {n} Tokens Grundlast.', { name: agent.name, n: kTok(b.total) })}</b>{parts.length ? ' ' + t('Am meisten: {list}', { list: parts.join(', ') }) + (parts.at(-1)!.endsWith('.') ? '' : '.') : ''} {t('Ein neues Gespräch ändert daran nichts; weniger freigegebene Verbindungen oder kürzeres Wissen schon.')}</span>
      <button className="btn small" onClick={() => { go(thread && !thread.main ? `a/${agent.id}/${thread.id}/setup` : `a/${agent.id}/setup`); openPanelView(agent.id, 'conns'); }}>{t('Verbindungen ansehen')}</button>
      <button className="btn ghost small" onClick={later}>{t('Verstanden')}</button>
    </div>
  );
}

/* ---------------- the conversation ---------------- */
/** What the wide input field (g2-composer.tsx) needs from the chat: agent state, open requests, current run, sending. */
export type ChatComposerCtx = { busy: boolean; busyHere: boolean; elsewhere?: string; asks: ApprovalT[]; run?: RunT; api: RefObject<ComposerApi | null>; onSend: (text: string, files: string[], voice?: Voice) => Promise<unknown>; threadId: string; reply?: ReplyT | null; clearReply: () => void };
/** g2: wide view. Approvals and progress then sit in the input field instead of as cards in the history. */
export function Chat({ s, agent, threadId, g2 }: { s: State; agent: AgentT; threadId: string; g2?: (c: ChatComposerCtx) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [preview, setPreview] = useState<FileRef | null>(null);
  const msgs = s.messages.filter((m) => m.agentId === agent.id && threadOf(m) === threadId);
  const win = useMsgWindow(msgs, box, threadId);
  const agentBusy = s.live[agent.id] !== undefined;
  const cur = [...s.runs].reverse().find((r) => r.agentId === agent.id && (r.status === 'running' || r.status === 'waiting'));
  /* One agent works on one order at a time. If it is busy in another conversation, this one says so instead of showing the live run. */
  const elsewhere = agentBusy && !!cur && threadOf(cur) !== threadId ? s.threads?.find((t) => t.id === threadOf(cur)) ?? null : null;
  const busy = agentBusy && !elsewhere;
  const live = busy ? s.live[agent.id] : undefined;
  const inThread = (runId: string) => { const r = s.runs.find((x) => x.id === runId); return !r || threadOf(r) === threadId; };
  const openAp = s.approvals.filter((a) => a.agentId === agent.id && a.status === 'open' && inThread(a.runId));
  const lastAgent = [...msgs].reverse().find((m) => m.from === 'agent');
  const stickEnd = () => { const b = box.current; if (b && stick.current) b.scrollTop = b.scrollHeight; };
  useLayoutEffect(stickEnd, [msgs.length, live, openAp.length, cur?.steps.length]);
  /* Cards expand with an animation, Markdown and images grow in later: stick to the bottom as long as nobody has scrolled up. Also when the input field grows. */
  useEffect(() => {
    const b = box.current;
    if (!b || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { if (stick.current) b.scrollTop = b.scrollHeight; });
    ro.observe(b); if (b.firstElementChild) ro.observe(b.firstElementChild);
    return () => ro.disconnect();
  }, []);
  /* Far up in the history: a button back to the end, highlighted when something new has come in. */
  const [away, setAway] = useState(false);
  const [unread, setUnread] = useState(false);
  const count = useRef(msgs.length);
  useEffect(() => { if (msgs.length > count.current && !stick.current) setUnread(true); count.current = msgs.length; }, [msgs.length]);
  const onScroll = (b: HTMLDivElement) => {
    win.onScroll(b);
    const d = b.scrollHeight - b.scrollTop - b.clientHeight;
    stick.current = d < 80;
    const far = d > 320;
    if (far !== away) setAway(far);
    if (!far && unread) setUnread(false);
  };
  const toEnd = () => { const b = box.current; if (!b) return; stick.current = true; setUnread(false); b.scrollTo({ top: b.scrollHeight, behavior: calm() ? 'auto' : 'smooth' }); };
  /* Whatever was visible counts as read: also when you come back to the tab and something new has come in meanwhile. */
  const lastTs = msgs.at(-1)?.ts;
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible') markSeen(agent.id, lastTs ?? Date.now()); };
    f(); document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [agent.id, lastTs]);
  const known = s.threads?.some((t) => t.id === threadId);
  const composer = useRef<ComposerApi | null>(null);
  /* Double-click or pressing Enter twice doesn't send twice (the second attempt would otherwise come back as an error). */
  const sending = useRef(false);
  /* Replies: via ⤺ on the message or by swiping on the phone. The reply goes out with the next order. */
  const [reply, setReply] = useState<ReplyT | null>(null);
  const startReply = (id: string) => {
    const m = msgs.find((x) => x.id === id);
    if (!m) return;
    const who = m.from === 'user' ? (m.by && m.by !== s.me?.name ? m.by : 'Du') : m.from === 'agent' ? agent.name : (m.by?.replace(/^Übergabe von /, '') ?? t('Plush'));
    setReply({ id, who, text: snippet(m.from === 'agent' ? splitReplies(m.text).text : m.text) });
    // Focus right away, still inside the touch end or click: only then does iOS open the keyboard (like WhatsApp).
    composer.current?.focus();
    requestAnimationFrame(() => { if (!(document.activeElement instanceof HTMLTextAreaElement)) composer.current?.focus(); });
  };
  useSwipeReply(box, startReply);
  const send = async (text: string, files: string[] = [], voice?: Voice) => {
    if (sending.current) return undefined;
    sending.current = true; stick.current = true;
    try {
      const r = await act(call('POST', `/agents/${agent.id}/message`, { text, ...(files.length ? { files } : {}), ...(voice ? { voice } : {}), ...(known ? { threadId } : {}), ...(reply ? { replyTo: reply.id } : {}) }));
      if (r) setReply(null);
      return r;
    }
    finally { sending.current = false; }
  };
  const replyBtn = (m: MessageT) => <button className="msg-copy msg-reply" title={t('Antworten')} aria-label={t('Auf diese Nachricht antworten')} onClick={() => startReply(m.id)}><Icon n="reply" size={13} /></button>;
  const runOf = (id?: string) => s.runs.find((r) => r.id === id);
  const kids = (runId?: string) => (runId ? s.runs.filter((r) => r.parentRunId === runId) : []);
  const fileRefs = (m: MessageT) => (m.attachments ?? []).filter((a): a is Extract<Attachment, { kind: 'file' }> => a.kind === 'file').map((a) => ({ agentId: m.agentId, path: a.path, name: a.name }));

  const bubble = (m: MessageT) => {
    if (m.from === 'system') return systemEvent(m, s);
    if (m.from === 'user') {
      const fs = fileRefs(m);
      const vo = m.attachments?.find((a): a is Extract<Attachment, { kind: 'voice' }> => a.kind === 'voice');
      return (
        <div key={m.id} className="msg me" data-mid={m.id} data-reply="">
          <SwipeIc />
          {m.by && m.by !== s.me?.name && <span className="msg-by">{m.by}</span>}
          {m.reply && <Quote r={m.reply} me={s.me?.name} />}
          {vo ? <div className="bub voice"><VoiceNote agentId={m.agentId} path={vo.path} ms={vo.ms} /><p className="vn-said" title={t('Automatisch verschriftet')}>{m.text}</p></div>
            : <div className="bub"><Mentions s={s} text={m.text.replace(/\n\nAngehängte Dateien[\s\S]*$/, '')} /></div>}
          {m.reaction && <span className="react" role="img" aria-label={t('Reaktion von {name}: {r}', { name: agent.name, r: m.reaction })} title={t('Reaktion von {name}', { name: agent.name })}>{m.reaction}</span>}
          {fs.length > 0 && <div className="files mine">{fs.map((f) => <FileCard key={f.path} f={f} open={setPreview} />)}</div>}
          {m.attachments?.map((x) => (x.kind === 'run' ? <SharedRunCard key={x.runId} s={s} runId={x.runId} title={x.title} agentId={x.agentId} /> : null))}
          <span className="meta">{replyBtn(m)}{m.text.trim() && <CopyBtn text={m.text.replace(/\n\nAngehängte Dateien[\s\S]*$/, '')} />}</span>
        </div>
      );
    }
    if (m.from === 'handoff' && !m.by?.startsWith('Übergabe')) return <Trigger key={m.id} m={m} />;
    if (m.from === 'handoff') {
      const src = s.agents.find((a) => a.name === m.by?.replace(/^Übergabe von /, ''));
      return (
        <div key={m.id} className="msg" data-mid={m.id} data-reply="">
          <SwipeIc />
          <span className="who-line">{src ? <BotLink agent={src} size={26} /> : <Icon n="arrow" size={14} />}<b>{m.by}</b></span>
          <Fold className="bub ghost" text={m.text} />
          <span className="meta">{replyBtn(m)}<CopyBtn text={m.text} /></span>
        </div>
      );
    }
    const r = runOf(m.runId);
    const { text, options, marked } = splitReplies(m.text ?? '');
    const ask = marked && options.length ? askOf(text) : null;
    const fs = fileRefs(m);
    const children = kids(m.runId);
    const isLast = m === lastAgent && !busy && !openAp.length;
    return (
      <div key={m.id} className="msg agent" data-mid={m.id} {...(text ? { 'data-reply': '' } : {})}>
        {text && <SwipeIc />}
        {/* 1:1 chat: the agent is already named above the chat, so no name or time per message. */}
        <StepLines s={s} m={m} r={r} />
        {(ask ? ask.lead : text) && <div className="bub"><Md text={ask ? ask.lead : text} /></div>}
        {ask && <AskCard question={ask.question} options={options} live={isLast} busy={agentBusy} chosen={msgs[msgs.indexOf(m) + 1]?.from === 'user' ? msgs[msgs.indexOf(m) + 1].text : undefined} pick={(o) => send(o)} other={() => composer.current?.focus()} />}
        {fs.length > 0 && <div className="files">{fs.map((f) => <FileCard key={f.path} f={f} open={setPreview} note={fileNote(m.steps, f.path)} />)}</div>}
        <ActionCards s={s} m={{ ...m, steps: [] }} handoffs={!children.length} />
        <ConnectCards s={s} agent={agent} atts={m.attachments} last={isLast} busy={agentBusy} send={send} />
        <TeamBlock s={s} runs={children} />
        {!ask && isLast && options.length > 0 && <div className="replies">{options.map((o) => <button key={o} className="chip reply" disabled={agentBusy} title={agentBusy ? t('Erst wenn {name} fertig ist', { name: agent.name }) : undefined} onClick={() => send(o)}>{o}</button>)}</div>}
        <span className="meta">{text ? <>{replyBtn(m)}<CopyBtn text={text} /></> : null}{r && !m.steps?.length ? <a href={'#/runs/' + r.id}>{t('Lauf ansehen')}</a> : null}</span>
      </div>
    );
  };

  const steps = cur?.steps ?? [];
  const thread = s.threads?.find((t) => t.id === threadId);
  return (
    <>
      {thread?.task && <TaskPlan s={s} thread={thread} busy={busy} waiting={busy && openAp.length > 0} />}
      <div className={'msgs c-' + (agent.isChief ? 'chief' : agent.color)} data-state={openAp.length ? 'wait' : busy ? 'work' : undefined} ref={box} onScroll={(e) => onScroll(e.currentTarget)}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); composer.current?.drag(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) composer.current?.drag(false); }}
        onDrop={(e) => { composer.current?.drag(false); if (e.dataTransfer.files.length) { e.preventDefault(); composer.current?.upload(e.dataTransfer.files); } }}>
        <div className="msgs-in">
          {!msgs.length && !busy && (
            <div className="empty"><BotLink agent={agent} size={120} /><h2>{agent.name}</h2><p>{agent.role}</p><p className="mut">{t('Gib den ersten Auftrag. {name} arbeitet selbstständig und fragt, bevor etwas nach außen geht. Mit @ holst du Kollegen dazu.', { name: agent.name })}</p>
            </div>
          )}
          {win.hidden > 0 && <button className="msgs-more" onClick={win.more}>{t('Ältere Nachrichten ({n})', { n: win.hidden })}</button>}
          {win.shown.map((m, i) => (
            <Fragment key={m.id}>
              {needsStamp(m, i ? win.shown[i - 1] : msgs[win.hidden - 1]) && <div className="msg-time" role="separator">{stampLabel(m.ts)}</div>}
              {bubble(m)}
            </Fragment>
          ))}
          {busy && (
            <div className="msg agent live">
              {!g2 && <span className="who-line"><BotLink agent={agent} size={26} status={openAp.length ? 'waiting' : 'running'} /><b>{agent.name}</b>{!openAp.length && <span className="typing" aria-label={t('arbeitet')}><i /><i /><i /></span>}</span>}
              {!g2 && (steps.length > 0 || !live || openAp.length > 0) && <LiveNow steps={steps} elapsed={cur ? plus(Date.now() - cur.startedAt) : '0 s'} since={cur?.startedAt} waiting={openAp.length ? (openAp[0].kind === 'question' ? t('wartet auf deine Antwort') : t('wartet auf dein Ja')) : undefined} />}
              {cur && <LiveCards run={cur} hold={openAp.length > 0} />}
              <TeamBlock s={s} runs={kids(cur?.id)} />
              <LiveBubble agentId={agent.id} onGrow={stickEnd} />
              {/* Wide view: one quiet line at the bottom says what is happening; a click opens the details above the input field. */}
              {g2 && (
                <button className="live-line" aria-live="polite" title={t('Details')} onClick={() => dispatchEvent(new window.Event('tw-live-panel'))}>
                  <Bot color={agent.color} seed={agent.id} size={22} status={openAp.length ? 'waiting' : 'running'} />
                  <span className={'ll-t' + (openAp.length ? '' : ' wg-shim')}>{openAp.length ? (openAp[0].kind === 'question' ? t('Wartet auf deine Antwort') : t('Wartet auf dein Ja')) : steps.at(-1)?.label ?? t('fängt an …')}</span>
                </button>
              )}
            </div>
          )}
          {g2 ? openAp.length > 0 && <div className="ev-line wait-here"><span className="ev-ic"><Icon n="inbox" size={13} /></span><span className="ev-tx">{openAp.length === 1 ? (openAp[0].kind === 'question' ? t('Wartet auf deine Antwort') : t('Wartet auf dein Ja')) : t('{n} Anfragen warten auf dich', { n: openAp.length })} · {t('unten im Eingabefeld')}</span></div>
            : openAp.map((a) => <ApprovalCard key={a.id} s={s} a={a} compact />)}
          {away && <div className="to-end"><button className={unread ? 'on' : ''} onClick={toEnd} title={t('Zum Ende des Chats')}><Icon n="chev" size={13} />{unread ? t('Neue Nachrichten') : t('Nach unten')}</button></div>}
        </div>
      </div>
      {elsewhere && <div className="elsewhere"><span className="dot live" /><span className="grow">{t('{name} arbeitet gerade in {chat}. Neue Aufträge hier gehen, sobald das fertig ist.', { name: agent.name }).split('{chat}').map((p, i) => (i ? <span key={i}><b>{t('„{title}“', { title: elsewhere.title })}</b>{p}</span> : p))}</span><button className="btn ghost small" onClick={() => go(elsewhere.groupId ? `g/${elsewhere.groupId}` : `a/${agent.id}/${elsewhere.id}`)}>{t('Ansehen')}</button></div>}
      {!busy && <HeavyBase agent={agent} thread={s.threads?.find((t) => t.id === threadId)} />}
      {g2 ? g2({ busy: agentBusy, busyHere: busy, elsewhere: elsewhere?.title, asks: openAp, run: busy ? cur : undefined, api: composer, onSend: send, threadId, reply, clearReply: () => setReply(null) })
        : <Composer s={s} agent={agent} busy={agentBusy} elsewhere={elsewhere?.title} waits={busy && openAp.length > 0} api={composer} onSend={send} reply={reply} clearReply={() => setReply(null)} />}
      {preview && <FilePreview f={preview} close={() => setPreview(null)} />}
    </>
  );
}

/** The question of a message as a card: lettered answers, the last row lets you write your own. */
function AskCard({ question, options, live, busy, chosen, pick, other }: { question: string; options: string[]; live: boolean; busy: boolean; chosen?: string; pick: (o: string) => void; other: () => void }) {
  const done = !live && !!chosen;
  return (
    <div className={'askcard' + (live ? '' : ' past')}>
      <b className="askcard-q">{question}</b>
      <div className="askcard-opts">
        {options.map((o, i) => (
          <button key={o} className={'askcard-opt' + (done && chosen === o ? ' on' : '')} disabled={!live || busy} onClick={() => pick(o)}><kbd>{LETTERS[i]}</kbd><span>{o}</span></button>
        ))}
        {live && <button className="askcard-opt other" disabled={busy} onClick={other}><kbd>{LETTERS[options.length]}</kbd><span>{t('Etwas anderes')}</span></button>}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ago, clock, mainThreadId, threadOf, threadsOf, type State, type ApprovalT, type MessageT } from './api';
import { Bot, Icon, Md, SearchField, matches } from './ui';
import { ApprovalCard, decideApproval } from './chat';
import { go, agentName, typing, calm, useSeen, seenNow, markSeen } from './bus';
import { getPrefs, confetti } from './prefs';
import { modeLabel } from './freiraum';
import { useNarrow } from './home';
import { t, locale } from './i18n';
import './postfach.css';

/* Postfach: nur, was gerade neu ist, wie in einem Mail-Programm. Offene Freigaben und Fragen plus ungelesene Nachrichten der Agenten.
   Erledigtes verschwindet und steht nur unter „Verlauf“. Links die Liste, rechts die geöffnete Nachricht.
   Neue Anfragen ploppen unten rechts auf (PostfachPop), egal wo man gerade ist. */

const KIND: Record<ApprovalT['kind'], string> = { tool: t('Werkzeug'), action: t('Freigabe'), question: t('Frage'), hire: t('Einstellung') };
const SAYS: Record<ApprovalT['kind'], string> = { tool: t('möchte ein Werkzeug benutzen'), action: t('braucht dein Ja'), question: t('hat eine Frage'), hire: t('schlägt eine Einstellung vor') };
const DONE: Record<string, { label: string; icon: string; tone: string }> = {
  approved: { label: t('Freigegeben'), icon: 'check', tone: 'ok' },
  answered: { label: t('Beantwortet'), icon: 'chat', tone: 'ok' },
  denied: { label: t('Abgelehnt'), icon: 'x', tone: 'bad' },
  expired: { label: t('Verfallen'), icon: 'clock', tone: 'dim' },
};
const SKIPPED = { label: t('Übersprungen'), icon: 'arrow', tone: 'dim' };
const doneOf = (a: ApprovalT) => (a.kind === 'question' && a.status === 'denied' ? SKIPPED : DONE[a.status] ?? DONE.expired);
const decidedTs = (a: ApprovalT) => a.decidedAt ?? a.ts;
const cssVars = (v: Record<string, string | number>) => v as CSSProperties;
const PATH = 'arbeit/postfach';
export const postfachPath = (id?: string) => (id ? `${PATH}/${id}` : PATH);

function dayLabel(ts: number) {
  const diff = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 864e5);
  if (diff === 0) return t('Heute');
  if (diff === 1) return t('Gestern');
  return new Date(ts).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
}
/** Uhrzeit für heute, sonst das Datum, wie in einem Postfach. */
const stamp = (ts: number) => (new Date(ts).setHours(0, 0, 0, 0) === new Date().setHours(0, 0, 0, 0) ? clock(ts) : new Date(ts).toLocaleDateString(locale, { day: 'numeric', month: 'short' }));
/** Eine Zeile Vorschau: Entwurf, Hintergrund oder Detail. */
const preview = (a: ApprovalT) => (a.draft || a.about || a.detail || '').replace(/[#*_>`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);

/** Das Gespräch, in dem die Anfrage steht (für „Zum Gespräch“ und für die Frage, ob man gerade dort ist). */
export function chatOf(s: State, a: ApprovalT): string {
  const r = s.runs.find((x) => x.id === a.runId);
  const threadId = r ? threadOf(r) : mainThreadId(a.agentId);
  const t = (s.threads ?? []).find((x) => x.id === threadId);
  if (t?.groupId) return 'g/' + t.groupId;
  return threadId === threadsOf(s, a.agentId)[0].id ? 'a/' + a.agentId : `a/${a.agentId}/${threadId}`;
}

/* ---------------- Neue Nachrichten ---------------- */
/** Ungelesene Antworten eines Agenten, zusammengefasst wie eine Mail. since = ab wann sie zählen. */
export type Note = { key: string; agentId: string; msgs: MessageT[]; ts: number; unread: boolean; chat: string };
const NOTE = 'm-';
const isNoteMsg = (m: MessageT) => m.from === 'agent' && !m.groupId && !!m.text.trim();
/** Wohin „Zum Gespräch“ bei einer Nachricht führt. */
export function chatOfMsg(s: State, m: MessageT) {
  const tid = threadOf(m);
  return tid === threadsOf(s, m.agentId)[0]?.id ? 'a/' + m.agentId : `a/${m.agentId}/${tid}`;
}
/** keep: Agenten, deren Nachrichten du in diesem Besuch geöffnet hast; sie bleiben (grau) stehen, bis du das Postfach verlässt oder „Erledigt“ sagst. */
export function notesOf(s: State, seen: Record<string, number>, keep: Record<string, number> = {}): Note[] {
  const out: Note[] = [];
  for (const ag of s.agents) {
    const since = keep[ag.id] ?? seen[ag.id];
    if (since === undefined) continue;
    const msgs = s.messages.filter((m) => m.agentId === ag.id && isNoteMsg(m) && m.ts > since).sort((x, y) => x.ts - y.ts);
    if (!msgs.length) continue;
    const last = msgs[msgs.length - 1];
    out.push({ key: NOTE + ag.id, agentId: ag.id, msgs, ts: last.ts, unread: msgs.some((m) => m.ts > (seen[ag.id] ?? 0)), chat: chatOfMsg(s, last) });
  }
  return out.sort((x, y) => y.ts - x.ts);
}
/** [[Antworten: A | B]] am Ende macht der Chat zu Knöpfen; im Postfach weglassen. */
const noMarker = (x: string) => x.replace(/\[\[Antworten:[^\]]*\]\]/g, '').trim();
const msgPreview = (m: MessageT) => noMarker(m.text).replace(/[#*_>`|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);

/* ---------------- Seite ---------------- */
type Tab = 'aktuell' | 'verlauf';
type Item = { kind: 'ask'; key: string; a: ApprovalT } | { kind: 'note'; key: string; n: Note };

export function Postfach({ s, id }: { s: State; id?: string }) {
  const narrow = useNarrow();
  const seen = useSeen();
  const [q, setQ] = useState('');
  const [keep, setKeep] = useState<Record<string, number>>({});
  const open = s.approvals.filter((a) => a.status === 'open').sort((x, y) => y.ts - x.ts);
  const decided = s.approvals.filter((a) => a.status !== 'open').sort((x, y) => decidedTs(y) - decidedTs(x));
  const notes = notesOf(s, seen, keep);
  const unreadN = notes.filter((n) => n.unread).length;
  const [tab, setTab] = useState<Tab>(id === 'verlauf' ? 'verlauf' : 'aktuell');
  useEffect(() => { if (id === 'verlauf') setTab('verlauf'); }, [id]);
  const hit = (a: ApprovalT) => matches(q, a.title, a.detail, agentName(s, a.agentId), a.answer, a.reason, a.note, a.draft, a.about, a.decidedBy, a.channel);
  const noteHit = (n: Note) => matches(q, agentName(s, n.agentId), ...n.msgs.map((m) => m.text));
  const openShown = tab === 'verlauf' ? [] : q ? open.filter(hit) : open;
  const notesShown = tab === 'verlauf' ? [] : q ? notes.filter(noteHit) : notes;
  const doneShown = tab === 'aktuell' ? [] : q ? decided.filter(hit) : decided.slice(0, 80);
  const asItem = (a: ApprovalT): Item => ({ kind: 'ask', key: a.id, a });
  const list: Item[] = [...openShown.map(asItem), ...notesShown.map((n): Item => ({ kind: 'note', key: n.key, n })), ...doneShown.map(asItem)];

  // Auswahl steht in der Adresse (#/arbeit/postfach/<id>), damit Pop-ups und Mitteilungen direkt hinführen.
  const openNote = (agentId: string) => {
    const last = s.messages.filter((m) => m.agentId === agentId && isNoteMsg(m)).reduce((t, m) => Math.max(t, m.ts), 0);
    setKeep((k) => (agentId in k ? k : { ...k, [agentId]: seenNow()[agentId] ?? last - 1 }));
    if (last) markSeen(agentId, last);
  };
  const pick = (x?: Item) => { if (x) location.replace('#/' + postfachPath(x.key)); };
  const selNoteId = id?.startsWith(NOTE) ? id.slice(NOTE.length) : undefined;
  const sel = s.approvals.find((a) => a.id === id);
  const selNote = selNoteId ? notes.find((n) => n.agentId === selNoteId) : undefined;
  // Geöffnet = gelesen, wie im Mail-Programm. Die Zeile bleibt bis zum Verlassen stehen.
  useEffect(() => { if (selNoteId && s.agents.some((a) => a.id === selNoteId)) openNote(selNoteId); }, [selNoteId, selNote?.ts]);
  // Im Reiter „Aktuell“ gehört Erledigtes nicht in die rechte Seite (z. B. alter Link): dann nichts zeigen.
  const selShown = sel && (tab === 'verlauf' || sel.status === 'open') ? sel : undefined;
  const selKey = selShown?.id ?? selNote?.key;
  const idx = list.findIndex((x) => x.key === selKey);
  const lastIdx = useRef(0);
  if (idx >= 0) lastIdx.current = idx;
  // Breit: ohne Auswahl die neueste offene Anfrage öffnen. Nachrichten öffnest du selbst (sonst wären sie sofort gelesen).
  useEffect(() => {
    if (narrow || selKey) return;
    const first = tab === 'verlauf' ? list[0] : list.find((x) => x.kind === 'ask');
    if (first) pick(first);
  }, [narrow, !!selKey, tab, list[0]?.key]);
  // Gerade entschieden: zur nächsten offenen springen, wie beim Abarbeiten von Mails.
  const was = useRef<string | undefined>(sel?.status);
  useEffect(() => {
    const before = was.current;
    was.current = sel?.status;
    if (before !== 'open' || !sel || sel.status === 'open') return;
    const next = openShown[Math.min(lastIdx.current, openShown.length - 1)];
    if (next) pick(asItem(next));
    else if (notesShown[0]) pick({ kind: 'note', key: notesShown[0].key, n: notesShown[0] });
  }, [sel?.status]);

  // Letzte offene erledigt: kurz feiern.
  const had = useRef(open.length);
  const [cleared, setCleared] = useState(false);
  const calmBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if (had.current > 0 && open.length === 0) { setCleared(true); if (getPrefs().confetti) requestAnimationFrame(() => confetti(calmBox.current)); } if (open.length) setCleared(false); had.current = open.length; }, [open.length]);

  // J/K oder Pfeile blättern durch die Liste; A, R, N und Zahlen übernimmt die geöffnete Anfrage.
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || !list.length) return;
      const k = e.key;
      if (k === 'j' || k === 'ArrowDown') { e.preventDefault(); pick(list[Math.min(idx + 1, list.length - 1)]); }
      else if (k === 'k' || k === 'ArrowUp') { e.preventDefault(); pick(list[Math.max(idx - 1, 0)]); }
      else if (k === 'e' && selNote) { e.preventDefault(); done(selNote); }
      else if (k === 'Escape' && narrow && selKey) { e.preventDefault(); go(PATH); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { listRef.current?.querySelector<HTMLElement>('.pf-row.on')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); }, [selKey]);

  /** Nachricht abhaken: verschwindet aus dem Postfach. */
  const done = (n: Note) => {
    const i = list.findIndex((x) => x.key === n.key);
    markSeen(n.agentId, n.ts);
    setKeep((k) => { const c = { ...k }; delete c[n.agentId]; return c; });
    const rest = list.filter((x) => x.key !== n.key);
    const next = rest[Math.min(i, rest.length - 1)];
    if (n.key !== selKey) return;
    if (next && !narrow) pick(next); else location.replace('#/' + PATH);
  };
  const allRead = () => { for (const n of notes) markSeen(n.agentId, n.ts); setKeep({}); if (selNote) location.replace('#/' + PATH); };

  const tabs: [Tab, string, number][] = [['aktuell', t('Aktuell'), open.length + unreadN], ['verlauf', t('Verlauf'), 0]];

  const groups: { label: string; items: Item[] }[] = [];
  if (openShown.length) groups.push({ label: t('Braucht dich'), items: openShown.map(asItem) });
  if (notesShown.length) groups.push({ label: t('Neue Nachrichten'), items: notesShown.map((n) => ({ kind: 'note', key: n.key, n })) });
  for (const a of doneShown) {
    const label = dayLabel(decidedTs(a));
    const g = groups[groups.length - 1];
    if (g?.label === label) g.items.push(asItem(a)); else groups.push({ label, items: [asItem(a)] });
  }
  let i = 0;
  const row = (x: Item) => {
    const on = x.key === selKey;
    const click = () => (narrow ? go(postfachPath(x.key)) : pick(x));
    if (x.kind === 'note') {
      const n = x.n, ag = s.agents.find((y) => y.id === n.agentId), last = n.msgs[n.msgs.length - 1];
      return (
        <div key={x.key} className="pf-rowwrap" style={cssVars({ '--i': i++ })}>
          <button className={'pf-row' + (n.unread ? ' unread' : '') + (on ? ' on' : '')} onClick={click} aria-current={on ? 'true' : undefined}>
            <span className="pf-av">{ag ? <Bot color={ag.color} seed={ag.id} size={30} /> : <Icon n="user" size={18} />}</span>
            <span className="pf-txt">
              <span className="pf-l1"><b>{ag?.name ?? t('Agent')}</b><span className="pf-kind">{n.msgs.length > 1 ? t('{n} Nachrichten', { n: n.msgs.length }) : t('Nachricht')}</span><time>{stamp(n.ts)}</time></span>
              <span className="pf-l2 wrap">{msgPreview(last)}</span>
            </span>
          </button>
          {/* Direkt an der Karte, ohne sie zu öffnen: Antworten im Chat oder abhaken. */}
          <span className="pf-row-acts">
            <button onClick={() => go(n.chat)} title={t('Antworten')} aria-label={t('Antworten')}><Icon n="chat" size={14} /></button>
            <button onClick={() => done(n)} title={t('Erledigt')} aria-label={t('Erledigt')}><Icon n="check" size={14} /></button>
          </span>
        </div>
      );
    }
    const a = x.a, ag = s.agents.find((y) => y.id === a.agentId);
    const isOpen = a.status === 'open';
    const d = isOpen ? null : doneOf(a);
    return (
      <button key={x.key} className={'pf-row' + (isOpen ? ' unread' : '') + (on ? ' on' : '')} style={cssVars({ '--i': i++ })} onClick={click} aria-current={on ? 'true' : undefined}>
        <span className="pf-av">{ag ? <Bot color={ag.color} seed={ag.id} size={30} status={isOpen ? 'waiting' : 'idle'} /> : <Icon n="user" size={18} />}</span>
        <span className="pf-txt">
          <span className="pf-l1"><b>{ag?.name ?? t('Agent')}</b><span className="pf-kind">{KIND[a.kind]}</span><time>{stamp(isOpen ? a.ts : decidedTs(a))}</time></span>
          <span className="pf-l2">{a.title}</span>
          <span className="pf-l3">{d ? <><em className={'pf-st t-' + d.tone}><Icon n={d.icon} size={11} />{d.label}</em>{a.answer ? `„${a.answer}“` : a.reason || preview(a)}</> : preview(a) || SAYS[a.kind]}</span>
        </span>
      </button>
    );
  };

  const empty = !open.length && !notes.length && !decided.length;
  const listPane = (
    <div className="pf-list" ref={listRef}>
      <header className="pf-head">
        <h1>{t('Postfach')}</h1>
        <span className="pf-count">{open.length + unreadN ? <><b>{open.length + unreadN}</b> {t('neu')}</> : t('nichts Neues')}</span>
        {unreadN > 0 && tab === 'aktuell' && <button className="pf-allread" onClick={allRead} title={t('Alle Nachrichten als gelesen markieren')}><Icon n="check" size={12} />{t('Alle gelesen')}</button>}
      </header>
      {!empty && <div className="pf-search"><SearchField q={q} setQ={setQ} label={t('Postfach durchsuchen')} hint="/" /></div>}
      {!empty && (
        <div className="pf-tabs" role="tablist">
          {tabs.map(([k, l, c]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); location.replace('#/' + PATH); }}>{l}{c > 0 && <em>{c}</em>}</button>)}
        </div>
      )}
      <div className="pf-rows" key={tab}>
        {groups.map((g) => (
          <section key={g.label}>
            <div className="pf-day">{g.label}</div>
            {g.items.map(row)}
          </section>
        ))}
        {!empty && !list.length && <p className="pf-none">{q ? t('Nichts gefunden für „{q}“.', { q: q.trim() }) : tab === 'aktuell' ? t('Nichts Neues. Neue Anfragen und Nachrichten ploppen unten rechts auf.') : t('Hier ist noch nichts.')}</p>}
      </div>
      {list.length > 0 && !narrow && <p className="pf-keys"><kbd>J</kbd><kbd>K</kbd> {t('blättern')} · <kbd>A</kbd> {t('freigeben')} · <kbd>E</kbd> {t('erledigt')}</p>}
    </div>
  );

  const readPane = (
    <div className="pf-read">
      {narrow && <button className="pf-back" onClick={() => go(PATH)}><Icon n="chev" size={14} />{t('Postfach')}</button>}
      {selShown ? <Letter s={s} a={selShown} key={selShown.id} /> : selNote ? <NoteLetter s={s} n={selNote} done={() => done(selNote)} key={selNote.key} /> : list.length ? <p className="pf-none pf-pickhint">{t('Wähl links eine Nachricht aus.')}</p> : <Calm s={s} cleared={cleared} boxRef={calmBox} />}
    </div>
  );

  if (empty) return <div className="pf pf-empty"><Calm s={s} cleared={cleared} boxRef={calmBox} /></div>;
  if (narrow) return <div className="pf pf-narrow">{selShown || selNote ? readPane : listPane}</div>;
  return <div className="pf">{listPane}{readPane}</div>;
}

/** Neue Nachrichten eines Agenten, geöffnet: alles seit dem letzten Lesen, darunter Antworten im Gespräch oder abhaken. */
function NoteLetter({ s, n, done }: { s: State; n: Note; done: () => void }) {
  const ag = s.agents.find((x) => x.id === n.agentId);
  return (
    <article className="pf-letter">
      <header className="pf-from">
        {ag && <Bot color={ag.color} seed={ag.id} size={34} />}
        <div className="grow"><b>{ag?.name ?? t('Agent')}</b> <span className="mut">{n.msgs.length > 1 ? t('hat dir {n} Nachrichten geschrieben', { n: n.msgs.length }) : t('hat dir geschrieben')}</span><small>{new Date(n.ts).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></div>
      </header>
      {n.msgs.map((m) => (
        <div key={m.id} className="pf-msg">
          {n.msgs.length > 1 && <time>{clock(m.ts)}</time>}
          <Md text={noMarker(m.text)} />
        </div>
      ))}
      <div className="pf-note-acts">
        <button className="btn small" onClick={() => go(n.chat)}><Icon n="chat" size={13} />{t('Antworten')}</button>
        <button className="btn ghost small" onClick={done}><Icon n="check" size={13} />{t('Erledigt')}</button>
      </div>
    </article>
  );
}

/** Eine geöffnete Nachricht: offen mit allen Knöpfen, erledigt zum Nachlesen. */
function Letter({ s, a }: { s: State; a: ApprovalT }) {
  const ag = s.agents.find((x) => x.id === a.agentId);
  const toChat = <button className="btn ghost small pf-chat" onClick={() => go(chatOf(s, a))}><Icon n="chat" size={13} />{ag ? t('Zum Gespräch mit {name}', { name: ag.name }) : t('Zum Gespräch')}</button>;
  if (a.status === 'open') return <div className="pf-letter open"><ApprovalCard s={s} a={a} active />{toChat}</div>;
  const d = doneOf(a);
  const by = a.decidedBy === 'Autopilot' ? t('vom Prüfer') : a.decidedBy === 'Freie Hand' ? t('mit freier Hand') : a.decidedBy && a.decidedBy !== 'Du' && a.decidedBy !== s.me?.name ? t('von {name}', { name: a.decidedBy }) : a.status === 'expired' ? '' : t('von dir');
  return (
    <article className="pf-letter">
      <header className="pf-from">
        {ag && <Bot color={ag.color} seed={ag.id} size={34} />}
        <div className="grow"><b>{ag?.name ?? t('Agent')}</b> <span className="mut">{SAYS[a.kind]}</span>{a.channel && <span className="chan"><Icon n="arrow" size={11} />{a.channel}</span>}<small>{new Date(a.ts).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></div>
      </header>
      <h2>{a.title}</h2>
      {a.about && <p className="ap-about">{a.about}</p>}
      {a.draft ? <div className="draft-doc full"><div className="dd-head"><Icon n="file" size={13} /><span className="grow">{a.channel ? t('Entwurf für {channel}', { channel: a.channel }) : t('Entwurf')}</span></div><div className="dd-body"><Md text={a.draft} /></div></div>
        : a.detail ? (a.kind === 'question' ? <p className="detail-say">{a.detail}</p> : <pre className="detail">{a.detail}</pre>) : null}
      <div className={'pf-result t-' + d.tone}>
        <span className="pf-st"><Icon n={d.icon} size={12} />{d.label}</span>
        <span className="grow">{by}{a.decidedAt ? ` · ${ago(a.decidedAt)}` : ''}</span>
        {(a.answer || a.reason || a.note) && <p>{a.answer ? `„${a.answer}“` : a.reason || a.note}</p>}
      </div>
      {toChat}
    </article>
  );
}

/** Leeres Postfach: das Team steht bereit. Hüpft einmal, wenn du die letzte Anfrage erledigt hast. */
function Calm({ s, cleared, boxRef }: { s: State; cleared: boolean; boxRef: React.RefObject<HTMLDivElement> }) {
  const crew = [...s.agents].sort((a, b) => Number(b.isChief) - Number(a.isChief)).slice(0, 7);
  const mode = s.settings.mode;
  return (
    <div ref={boxRef} className={'ib-calm pf-calm' + (cleared ? ' cleared' : '')}>
      <div className="ib-crew">{crew.map((a, i) => <span key={a.id} title={a.name} style={cssVars({ '--i': i })}><Bot color={a.color} seed={a.id} size={34} /></span>)}</div>
      <b className="ib-head">
        <span className="ib-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} /></svg></span>
        {cleared ? t('Alles erledigt.') : t('Postfach ist leer')}
      </b>
      <p>{cleared ? t('Dein Team arbeitet weiter.') : t('Braucht ein Agent dein Ja oder eine Antwort, landet es hier und ploppt unten rechts auf.')}</p>
      <button className="ib-auto" onClick={() => go('verwaltung/freiraum')}>
        <span className={'dot' + (mode === 'auto' || mode === 'full' ? ' ok' : '')} /><span>{t('Freiraum: {mode}', { mode: modeLabel(mode) })}</span>
        <span className="faint"><span className="ib-sep">· </span>{mode === 'full' ? t('dein Team arbeitet ohne Rückfrage') : mode === 'auto' ? t('der Prüfer entscheidet nach deinen Regeln') : t('jeder Schritt nach außen landet hier')}</span>
        <Icon n="chev" size={12} />
      </button>
    </div>
  );
}

/* ---------------- Pop-ups ---------------- */
const SHOW_MS = 12000;
type PopT = { kind: 'ask'; id: string } | { kind: 'msg'; id: string };
/** Neue Freigaben, Fragen und Nachrichten ploppen unten rechts auf. Nicht, wenn man schon im Postfach oder im passenden Gespräch ist. */
export function PostfachPop({ s }: { s: State }) {
  const known = useRef<Set<string> | null>(null);
  const knownMsg = useRef<Set<string> | null>(null);
  const [pops, setPops] = useState<PopT[]>([]);
  const [hold, setHold] = useState(false);
  const here = () => location.hash.replace(/^#\//, '');
  useEffect(() => {
    if (!known.current) { known.current = new Set(s.approvals.map((a) => a.id)); return; }
    const k = known.current;
    const fresh = s.approvals.filter((a) => !k.has(a.id));
    for (const a of fresh) k.add(a.id);
    const h = here();
    const add = fresh.filter((a) => a.status === 'open' && !h.startsWith(PATH) && h !== chatOf(s, a)).map((a): PopT => ({ kind: 'ask', id: a.id }));
    if (add.length) setPops((p) => [...add.reverse(), ...p].slice(0, 3));
  }, [s.approvals]);
  useEffect(() => {
    if (!knownMsg.current) { knownMsg.current = new Set(s.messages.map((m) => m.id)); return; }
    const k = knownMsg.current;
    const fresh = s.messages.filter((m) => !k.has(m.id));
    for (const m of fresh) k.add(m.id);
    const h = here();
    // Pro Agent nur die neueste Nachricht; ersetzt ein älteres Pop-up desselben Agenten.
    const byAgent = new Map<string, MessageT>();
    for (const m of fresh) if (isNoteMsg(m) && !h.startsWith(PATH) && h !== chatOfMsg(s, m)) byAgent.set(m.agentId, m);
    if (!byAgent.size) return;
    const add = [...byAgent.values()].map((m): PopT => ({ kind: 'msg', id: m.id }));
    const agents = new Set(byAgent.keys());
    setPops((p) => [...add, ...p.filter((x) => x.kind !== 'msg' || !agents.has(s.messages.find((m) => m.id === x.id)?.agentId ?? ''))].slice(0, 3));
  }, [s.messages]);
  const drop = (id: string) => setPops((p) => p.filter((x) => x.id !== id));
  // Wer ins Postfach geht, braucht die Pop-ups nicht mehr.
  useEffect(() => { const f = () => { if (location.hash.startsWith('#/' + PATH)) setPops([]); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const seen = useSeen();
  const shown = pops.flatMap((p) => {
    if (p.kind === 'ask') { const a = s.approvals.find((x) => x.id === p.id); return a?.status === 'open' ? [<Pop key={a.id} s={s} a={a} hold={hold} close={() => drop(a.id)} />] : []; }
    const m = s.messages.find((x) => x.id === p.id);
    // Schon gelesen (z. B. im Chat oder auf einem anderen Gerät): weg damit.
    return m && !(seen[m.agentId] >= m.ts) ? [<MsgPop key={m.id} s={s} m={m} hold={hold} close={() => drop(m.id)} />] : [];
  });
  if (!shown.length) return null;
  return (
    <div className="pf-pops" aria-live="polite" onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)}>
      {shown}
    </div>
  );
}
function usePopLife(hold: boolean, close: () => void) {
  const [out, setOut] = useState(false);
  const leave = () => { setOut(true); setTimeout(close, calm() ? 0 : 200); };
  useEffect(() => { if (hold) return; const tm = setTimeout(leave, SHOW_MS); return () => clearTimeout(tm); }, [hold]);
  return { out, leave };
}
function MsgPop({ s, m, hold, close }: { s: State; m: MessageT; hold: boolean; close: () => void }) {
  const ag = s.agents.find((x) => x.id === m.agentId);
  const { out, leave } = usePopLife(hold, close);
  const view = () => { go(postfachPath(NOTE + m.agentId)); close(); };
  return (
    <div className={'pf-pop' + (out ? ' out' : '') + (hold ? ' hold' : '')} role="status" style={cssVars({ '--life': SHOW_MS + 'ms' })}>
      <button className="pf-pop-body" onClick={view} title={t('Im Postfach öffnen')}>
        {ag && <Bot color={ag.color} seed={ag.id} size={30} />}
        <span className="pf-pop-txt">
          <small><Icon n="inbox" size={11} />{t('Neue Nachricht')}</small>
          <b>{ag?.name ?? t('Ein Agent')}</b>
          <span>{msgPreview(m)}</span>
        </span>
      </button>
      <button className="pf-pop-x" onClick={leave} aria-label={t('Ausblenden')} title={t('Ausblenden')}><Icon n="x" size={13} /></button>
      <div className="pf-pop-acts">
        <button className="btn small" onClick={view}>{t('Lesen')}</button>
        <button className="btn ghost small" onClick={() => { go(chatOfMsg(s, m)); close(); }}>{t('Antworten')}</button>
      </div>
      <i className="pf-pop-life" aria-hidden="true" />
    </div>
  );
}
function Pop({ s, a, hold, close }: { s: State; a: ApprovalT; hold: boolean; close: () => void }) {
  const ag = s.agents.find((x) => x.id === a.agentId);
  const { out, leave } = usePopLife(hold, close);
  const view = () => { go(postfachPath(a.id)); close(); };
  // Antwortmöglichkeiten einer Frage gehen direkt; was nach außen geht, schaut man sich im Postfach an.
  const quick = a.kind === 'question' && a.options?.length ? a.options.slice(0, 3) : [];
  return (
    <div className={'pf-pop' + (out ? ' out' : '') + (hold ? ' hold' : '')} role="status" style={cssVars({ '--life': SHOW_MS + 'ms' })}>
      <button className="pf-pop-body" onClick={view} title={t('Im Postfach öffnen')}>
        {ag && <Bot color={ag.color} seed={ag.id} size={30} status="waiting" />}
        <span className="pf-pop-txt">
          <small><Icon n="inbox" size={11} />{t('Neu im Postfach')} · {KIND[a.kind]}</small>
          <b>{ag?.name ?? t('Ein Agent')} {SAYS[a.kind]}</b>
          <span>{a.title}</span>
        </span>
      </button>
      <button className="pf-pop-x" onClick={leave} aria-label={t('Ausblenden')} title={t('Ausblenden')}><Icon n="x" size={13} /></button>
      <div className="pf-pop-acts">
        {quick.map((o) => <button key={o} className="chip reply" onClick={() => { void decideApproval(a, 'approve', o); leave(); }}>{o}</button>)}
        <button className="btn small" onClick={view}>{a.kind === 'question' ? (quick.length ? t('Anders antworten') : t('Antworten')) : t('Ansehen')}</button>
        <button className="btn ghost small" onClick={leave}>{t('Später')}</button>
      </div>
      <i className="pf-pop-life" aria-hidden="true" />
    </div>
  );
}

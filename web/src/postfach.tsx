import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ago, clock, mainThreadId, threadOf, threadsOf, type State, type ApprovalT } from './api';
import { Bot, Icon, Md, SearchField, matches } from './ui';
import { ApprovalCard, decideApproval } from './chat';
import { go, agentName, typing, calm } from './bus';
import { getPrefs, confetti } from './prefs';
import { modeLabel } from './freiraum';
import { useNarrow } from './home';
import { t, locale } from './i18n';
import './postfach.css';

/* Postfach: Freigaben und Fragen der Agenten wie Nachrichten in einem Mail-Programm.
   Links die Liste (offen = ungelesen, darunter das Erledigte nach Tagen), rechts die geöffnete Nachricht.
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

/* ---------------- Seite ---------------- */
type Tab = 'offen' | 'erledigt' | 'alle';

export function Postfach({ s, id }: { s: State; id?: string }) {
  const narrow = useNarrow();
  const [q, setQ] = useState('');
  const open = s.approvals.filter((a) => a.status === 'open').sort((x, y) => y.ts - x.ts);
  const decided = s.approvals.filter((a) => a.status !== 'open').sort((x, y) => decidedTs(y) - decidedTs(x));
  const [tab, setTab] = useState<Tab>(open.length ? 'offen' : 'alle');
  const hit = (a: ApprovalT) => matches(q, a.title, a.detail, agentName(s, a.agentId), a.answer, a.reason, a.note, a.draft, a.about, a.decidedBy, a.channel);
  const openShown = (q ? open.filter(hit) : open);
  const doneShown = tab === 'offen' ? [] : q ? decided.filter(hit) : decided.slice(0, 80);
  const list = tab === 'erledigt' ? doneShown : [...openShown, ...doneShown];

  // Auswahl steht in der Adresse (#/arbeit/postfach/<id>), damit Pop-ups und Mitteilungen direkt hinführen.
  const pick = (x?: ApprovalT) => { if (x) location.replace('#/' + postfachPath(x.id)); };
  const sel = s.approvals.find((a) => a.id === id);
  const idx = list.findIndex((a) => a.id === sel?.id);
  const lastIdx = useRef(0);
  if (idx >= 0) lastIdx.current = idx;
  // Breit ist immer etwas geöffnet: ohne Auswahl die neueste offene, sonst die oberste Zeile.
  useEffect(() => { if (!narrow && !sel && list[0]) pick(list[0]); }, [narrow, !!sel, list[0]?.id]);
  // Gerade entschieden: zur nächsten offenen springen, wie beim Abarbeiten von Mails.
  const was = useRef<string | undefined>(sel?.status);
  useEffect(() => {
    const before = was.current;
    was.current = sel?.status;
    if (before !== 'open' || !sel || sel.status === 'open') return;
    const next = openShown[Math.min(lastIdx.current, openShown.length - 1)];
    if (next) pick(next);
    else if (tab === 'offen' && decided.length) setTab('alle');
  }, [sel?.status]);
  // In „Offen“ verschwindet eine entschiedene Anfrage aus der Liste: dann die an derselben Stelle nehmen.
  useEffect(() => { if (!narrow && sel && idx < 0 && list.length && sel.status !== 'open' && tab === 'offen') pick(list[Math.min(lastIdx.current, list.length - 1)]); }, [idx, list.length]);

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
      else if (k === 'Escape' && narrow && sel) { e.preventDefault(); go(PATH); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { listRef.current?.querySelector<HTMLElement>('.pf-row.on')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); }, [sel?.id]);

  const today0 = new Date().setHours(0, 0, 0, 0);
  const todayN = decided.filter((a) => decidedTs(a) >= today0).length;
  const tabs: [Tab, string, number][] = [['offen', t('Offen'), open.length], ['erledigt', t('Erledigt'), decided.length], ['alle', t('Alle'), s.approvals.length]];

  // Erledigtes nach Tagen gruppiert, Offenes als eigener Block oben.
  const groups: { label: string; items: ApprovalT[] }[] = [];
  if (tab !== 'erledigt' && openShown.length) groups.push({ label: t('Offen'), items: openShown });
  for (const a of doneShown) {
    const label = dayLabel(decidedTs(a));
    const g = groups[groups.length - 1];
    if (g?.label === label) g.items.push(a); else groups.push({ label, items: [a] });
  }
  let n = 0;
  const row = (a: ApprovalT) => {
    const ag = s.agents.find((x) => x.id === a.agentId);
    const isOpen = a.status === 'open';
    const d = isOpen ? null : doneOf(a);
    return (
      <button key={a.id} className={'pf-row' + (isOpen ? ' unread' : '') + (a.id === sel?.id ? ' on' : '')} style={cssVars({ '--i': n++ })} onClick={() => (narrow ? go(postfachPath(a.id)) : pick(a))} aria-current={a.id === sel?.id ? 'true' : undefined}>
        <span className="pf-av">{ag ? <Bot color={ag.color} seed={ag.id} size={30} status={isOpen ? 'waiting' : 'idle'} /> : <Icon n="user" size={18} />}</span>
        <span className="pf-txt">
          <span className="pf-l1"><b>{ag?.name ?? t('Agent')}</b><span className="pf-kind">{KIND[a.kind]}</span><time>{stamp(isOpen ? a.ts : decidedTs(a))}</time></span>
          <span className="pf-l2">{a.title}</span>
          <span className="pf-l3">{d ? <><em className={'pf-st t-' + d.tone}><Icon n={d.icon} size={11} />{d.label}</em>{a.answer ? `„${a.answer}“` : a.reason || preview(a)}</> : preview(a) || SAYS[a.kind]}</span>
        </span>
      </button>
    );
  };

  const empty = !s.approvals.length;
  const listPane = (
    <div className="pf-list" ref={listRef}>
      <header className="pf-head">
        <h1>{t('Postfach')}</h1>
        <span className="pf-count">{open.length ? <><b>{open.length}</b> {t('offen')}</> : t('nichts offen')}{todayN > 0 && <> · {t('{n} heute erledigt', { n: todayN })}</>}</span>
      </header>
      {!empty && <div className="pf-search"><SearchField q={q} setQ={setQ} label={t('Postfach durchsuchen')} hint="/" /></div>}
      {!empty && (
        <div className="pf-tabs" role="tablist">
          {tabs.map(([k, l, c]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{c > 0 && <em>{c}</em>}</button>)}
        </div>
      )}
      <div className="pf-rows" key={tab}>
        {groups.map((g) => (
          <section key={g.label}>
            <div className="pf-day">{g.label}</div>
            {g.items.map(row)}
          </section>
        ))}
        {!empty && !list.length && <p className="pf-none">{q ? t('Nichts gefunden für „{q}“.', { q: q.trim() }) : tab === 'offen' ? t('Nichts offen. Neue Nachrichten ploppen unten rechts auf.') : t('Hier ist noch nichts.')}</p>}
      </div>
      {!empty && list.length > 0 && !narrow && <p className="pf-keys"><kbd>J</kbd><kbd>K</kbd> {t('blättern')} · <kbd>A</kbd> {t('freigeben')} · <kbd>R</kbd> {t('ablehnen')}</p>}
    </div>
  );

  const readPane = (
    <div className="pf-read">
      {narrow && <button className="pf-back" onClick={() => go(PATH)}><Icon n="chev" size={14} />{t('Postfach')}</button>}
      {sel ? <Letter s={s} a={sel} key={sel.id} /> : <Calm s={s} cleared={cleared} boxRef={calmBox} />}
    </div>
  );

  if (empty) return <div className="pf pf-empty"><Calm s={s} cleared={cleared} boxRef={calmBox} /></div>;
  if (narrow) return <div className="pf pf-narrow">{sel ? readPane : listPane}</div>;
  return <div className="pf">{listPane}{readPane}</div>;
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
/** Neue Freigaben und Fragen ploppen unten rechts auf. Nicht, wenn man schon im Postfach oder im passenden Gespräch ist. */
export function PostfachPop({ s }: { s: State }) {
  const known = useRef<Set<string> | null>(null);
  const [pops, setPops] = useState<string[]>([]);
  const [hold, setHold] = useState(false);
  useEffect(() => {
    if (!known.current) { known.current = new Set(s.approvals.map((a) => a.id)); return; }
    const k = known.current;
    const fresh = s.approvals.filter((a) => !k.has(a.id));
    for (const a of fresh) k.add(a.id);
    const here = location.hash.replace(/^#\//, '');
    const add = fresh.filter((a) => a.status === 'open' && !here.startsWith(PATH) && here !== chatOf(s, a)).map((a) => a.id);
    if (add.length) setPops((p) => [...add.reverse(), ...p].slice(0, 3));
  }, [s.approvals]);
  const shown = pops.map((id) => s.approvals.find((a) => a.id === id)).filter((a): a is ApprovalT => a?.status === 'open');
  const drop = (id: string) => setPops((p) => p.filter((x) => x !== id));
  // Wer ins Postfach geht, braucht die Pop-ups nicht mehr.
  useEffect(() => { const f = () => { if (location.hash.startsWith('#/' + PATH)) setPops([]); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  if (!shown.length) return null;
  return (
    <div className="pf-pops" aria-live="polite" onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)}>
      {shown.map((a) => <Pop key={a.id} s={s} a={a} hold={hold} close={() => drop(a.id)} />)}
    </div>
  );
}
function Pop({ s, a, hold, close }: { s: State; a: ApprovalT; hold: boolean; close: () => void }) {
  const ag = s.agents.find((x) => x.id === a.agentId);
  const [out, setOut] = useState(false);
  const leave = () => { setOut(true); setTimeout(close, calm() ? 0 : 200); };
  useEffect(() => { if (hold) return; const tm = setTimeout(leave, SHOW_MS); return () => clearTimeout(tm); }, [hold]);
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

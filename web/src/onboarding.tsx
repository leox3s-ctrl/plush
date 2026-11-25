import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import type { State } from './api';
import { Bot, Icon } from './ui';
import { go, typing } from './bus';
import { confetti, getPrefs } from './prefs';
import './onboarding.css';

/* ---------- Fortschritt: pro Browser, wie die übrigen persönlichen Einstellungen ---------- */
type ObState = { done: string[]; hidden?: boolean; seen?: boolean };
const KEY = 'tw-onboarding';
let ob: ObState = (() => { try { return { done: [], ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { done: [] }; } })();
const subs = new Set<() => void>();
function setOb(p: Partial<ObState>) {
  ob = { ...ob, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(ob)); } catch {}
  subs.forEach((f) => f());
}
const useOb = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => ob);

/* ---------- Die Schritte: je ein Satz, eine Seite ---------- */
type StepT = { id: string; title: string; text: string; idea: string; tryIt?: string[]; to: string; cta: string; icon: string; color: string; admin?: boolean; auto?: (s: State) => boolean };
const STEPS: StepT[] = [
  { id: 'ask', icon: 'chat', color: 'ember', to: 'board', cta: 'Zum Dashboard',
    title: 'Sag, was du brauchst', text: 'Schreib auf dem Dashboard einen Auftrag. Die Teamleitung verteilt ihn an den passenden Agenten.',
    idea: 'Probier einen davon aus:',
    tryIt: ['Recherchiere drei Wettbewerber und vergleiche ihre Preise.', 'Schreib einen LinkedIn-Post über unser Angebot.', 'Entwirf eine freundliche Antwort auf eine Kundenbeschwerde.'],
    auto: (s) => s.messages.some((m) => m.from === 'user') },
  { id: 'inbox', icon: 'inbox', color: 'amber', to: 'inbox', cta: 'Zur Inbox',
    title: 'Entscheide in der Inbox', text: 'Bevor etwas nach außen geht, fragt dich ein Agent. Du gibst frei oder lehnst ab.',
    idea: 'Ein Agent hat eine Mail an einen Kunden entworfen. Du liest kurz drüber und gibst sie frei.' },
  { id: 'brain', icon: 'brain', color: 'teal', to: 'brain', cta: 'Wissen öffnen',
    title: 'Erzähl von deinem Betrieb', text: 'Was unter Wissen steht, liest jeder Agent vor jedem Auftrag. Einmal aufschreiben reicht.',
    idea: 'Schreib unter „Ton“: „Wir duzen, kurze Sätze, keine Floskeln.“ Ab dann klingt jeder Text so.',
    auto: (s) => s.pages.filter((p) => p.body.trim()).length >= 2 },
  { id: 'freiraum', icon: 'shield', color: 'mint', to: 'freiraum', cta: 'Freiraum öffnen', admin: true,
    title: 'Leg fest, was ohne dich geht', text: 'Im Freiraum bestimmst du, wie viel deine Agenten ohne Rückfrage dürfen.',
    idea: 'Recherchieren dürfen sie frei, aber jede Nachricht nach außen braucht dein Ja.' },
  { id: 'routine', icon: 'clock', color: 'lime', to: 'routines', cta: 'Zu den Automationen',
    title: 'Lass etwas von selbst laufen', text: 'Automationen starten einen Agenten zu einer festen Zeit, ganz ohne dich.',
    idea: 'Jeden Montag um 7 Uhr liegen die Branchen-News zusammengefasst bereit, bevor du anfängst.',
    auto: (s) => s.routines.length > 0 },
  { id: 'connect', icon: 'plug', color: 'rose', to: 'connections', cta: 'Verbindungen öffnen', admin: true,
    title: 'Verbinde deine Apps', text: 'Über Verbindungen arbeiten Agenten mit deinem Postfach, Kalender oder Mandatswerk.',
    idea: 'Mit deinem Postfach verbunden, liest ein Agent neue Anfragen und legt dir Antwortentwürfe hin.',
    auto: (s) => s.connectors.length > 0 },
];
const stepsFor = (s: State) => STEPS.filter((x) => !x.admin || s.me?.role !== 'member');
const isDone = (s: State, o: ObState, x: StepT) => o.done.includes(x.id) || !!x.auto?.(s);
const vars = (v: Record<string, string | number>) => v as CSSProperties;

/* Eine angeklickte Idee landet als Entwurf im Auftragsfeld des Dashboards. Abschicken tust du selbst. */
let draft = '';
export const takeDraft = () => { const d = draft; draft = ''; return d; };

/* ---------- Seite ---------- */
export function Onboarding({ s }: { s: State }) {
  const o = useOb();
  const steps = stepsFor(s);
  const first = steps.findIndex((x) => !isDone(s, o, x));
  const [i, setI] = useState(first < 0 ? steps.length : first);
  const x = steps[i];
  const end = i >= steps.length;
  const doneN = steps.filter((y) => isDone(s, o, y)).length;

  const next = () => { if (x && !o.done.includes(x.id)) setOb({ done: [...o.done, x.id] }); setI(i + 1); };
  const back = () => setI(Math.max(0, i - 1));

  const calmRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (end && getPrefs().confetti) requestAnimationFrame(() => confetti(calmRef.current)); }, [end]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.sheet-veil, .pal, .wsm')) return;
      if (e.key === 'ArrowRight' && !end) { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
  const chief = s.agents.find((a) => a.isChief);
  const crew = [...s.agents].sort((a, b) => Number(b.isChief) - Number(a.isChief)).slice(0, 7);

  return (
    <div className="page narrow inbox ob-page">
      <div className="ib-glow" aria-hidden="true" />
      <header className="title ib-title">
        <div className="grow"><h1>Erste Schritte</h1><p>{steps.length} kurze Schritte, dann kennst du Teamwerk.</p></div>
        <div className="ib-stats"><span><b key={doneN}>{doneN}</b>von {steps.length}</span></div>
      </header>

      <ol className="ob-dots" aria-label="Fortschritt">
        {steps.map((y, k) => (
          <li key={y.id}>
            <button className={`c-${y.color}` + (k === i ? ' on' : '') + (isDone(s, o, y) ? ' done' : '')} onClick={() => setI(k)} aria-label={`Schritt ${k + 1}: ${y.title}`} aria-current={k === i ? 'step' : undefined}>
              {isDone(s, o, y) && k !== i ? <Icon n="check" size={10} /> : k + 1}
            </button>
          </li>
        ))}
      </ol>

      {!end ? (
        <article key={x.id} className={`ob-card c-${x.color}`}>
          <header className="approval-head">
            {chief && <Bot color={chief.color} seed={chief.id} status="waiting" size={24} />}
            <span><b>{chief?.name ?? 'Teamleitung'}</b> erklärt</span>
            <span className="ob-meta">Schritt {i + 1} von {steps.length}</span>
          </header>
          <span className="ob-ic"><Icon n={x.icon} size={22} /></span>
          <h2>{x.title}</h2>
          <p>{x.text}</p>
          {x.tryIt ? (
            <div className="ob-idea">
              <small><Icon n="spark" size={13} />{x.idea}</small>
              <div className="ob-tries">{x.tryIt.map((t) => <button key={t} onClick={() => { draft = t; next(); go('board'); }}>{t}<Icon n="arrow" size={13} /></button>)}</div>
            </div>
          ) : (
            <p className="ob-idea"><small><Icon n="spark" size={13} />Zum Beispiel</small><span>{x.idea}</span></p>
          )}
          {isDone(s, o, x) && <span className="ib-pill t-ok">schon erledigt</span>}
          <div className="ob-actions">
            <button className="btn ghost" onClick={back} disabled={i === 0}>Zurück</button>
            <span className="grow" />
            <button className="btn ghost" onClick={() => go(x.to)}>{x.cta}</button>
            <button className="btn shine" onClick={next}>{i === steps.length - 1 ? 'Fertig' : 'Weiter'}<Icon n="arrow" size={14} /></button>
          </div>
        </article>
      ) : (
        <div ref={calmRef} className="ib-calm cleared">
          <div className="ib-dots" aria-hidden="true" />
          <div className="ib-crew">{crew.map((a, k) => <span key={a.id} title={a.name} style={vars({ '--i': k })}><Bot color={a.color} seed={a.id} size={34} /></span>)}</div>
          <b className="ib-head"><span className="ib-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} /></svg></span>Geschafft</b>
          <p>Du kennst jetzt das Wichtigste. Mit ⌘K findest du jederzeit jede Seite.</p>
          <div className="ob-actions center">
            <button className="btn ghost" onClick={() => setI(0)}>Nochmal ansehen</button>
            <button className="btn shine" onClick={() => { setOb({ hidden: true }); go('board'); }}>Los geht's</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Seitenleiste ---------- */
export function StartNav({ s, on }: { s: State; on: boolean }) {
  const o = useOb();
  if (o.hidden) return null;
  const steps = stepsFor(s);
  const done = steps.filter((x) => isDone(s, o, x)).length;
  return (
    <button className={'nav ob-nav' + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} onClick={() => go('start')}>
      <Icon n="spark" /><span>Erste Schritte</span>
      <em className="ob-ring" style={vars({ '--p': steps.length ? done / steps.length : 0 })} title={`${done} von ${steps.length} erledigt`}>{done}/{steps.length}</em>
    </button>
  );
}

/** Beim allerersten Besuch eines frischen Teams einmal auf „Erste Schritte“ springen. */
export function useFirstRun(s: State | null) {
  useEffect(() => {
    if (!s || ob.seen) return;
    setOb({ seen: true });
    const fresh = !s.messages.some((m) => m.from === 'user') && s.routines.length === 0;
    if (fresh && (!location.hash || location.hash === '#/board' || location.hash === '#/')) go('start');
  }, [!!s]);
}

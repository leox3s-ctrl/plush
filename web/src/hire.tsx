import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { call, DAYS, type State, type AgentT } from './api';
import { Bot, Icon, TEMPLATES, shapeOf, fitPop } from './ui';
import { go, act, calm, toast } from './bus';

/* Einstellungsgespräch: describe the job in a sentence, the new colleague takes shape while you type,
   Teamwerk drafts a job profile you can still edit, and a stamp seals the hire. */

type Kind = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';
type Idea = { name: string; why: string; sentence: string; tools: string[]; kind: Kind; time: string; color?: string; tpl?: (typeof TEMPLATES)[number] };
type Draft = { name: string; role: string; instructions: string; box: string; starters: string[] };

const COLORS = ['ember', 'amber', 'lime', 'mint', 'teal', 'sky', 'violet', 'rose', 'clay', 'slate'];
const RHYTHM: { value: Kind; label: string; short: string }[] = [
  { value: 'none', label: 'Nur auf Zuruf', short: 'Zeitplan' },
  { value: 'weekdays', label: 'Werktags', short: 'Werktags' },
  { value: 'daily', label: 'Jeden Tag', short: 'Täglich' },
  { value: 'weekly', label: 'Einmal pro Woche', short: 'Wöchentlich' },
  { value: 'monthly', label: 'Am Monatsletzten', short: 'Monatlich' },
];
const TOOLS = [
  { id: 'web', icon: 'globe', label: 'Web', hint: 'Suchen und Seiten lesen' },
  { id: 'files', icon: 'file', label: 'Dateien', hint: 'Im eigenen Arbeitsordner' },
  { id: 'shell', icon: 'term', label: 'Befehle', hint: 'Jeder Befehl braucht ein Ja' },
];
const EXAMPLES = [
  'Jeden Montag prüfst du die Websites unserer Wettbewerber und schickst mir nur, was sich geändert hat.',
  'Du beantwortest Anfragen aus dem Support-Postfach im Ton aus dem Handbuch und legst mir jede Antwort zur Freigabe vor.',
  'Am Monatsende sammelst du offene Rechnungen und entwirfst freundliche Zahlungserinnerungen.',
  'Werktags um sieben fasst du die Branchen-News in fünf Punkten zusammen, jeweils mit Quelle.',
];

const hash = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
/** A free colour for the newcomer, chosen from the text so it stays put while you type. */
const colorFor = (seed: string, taken: string[]) => { const free = COLORS.filter((c) => !taken.includes(c)); const pool = free.length ? free : COLORS; return pool[hash(seed) % pool.length]; };

/** team: aus #/hire/<Team> (z. B. das Plus in einer Schale der Werkstatt), steht dann im Stellenprofil schon drin. */
export function HireDialog({ s, close, team }: { s: State; close: () => void; team?: string }) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [tools, setTools] = useState<string[]>(['web', 'files']);
  const [kind, setKind] = useState<Kind>('none');
  const [time, setTime] = useState('08:00');
  const [weekday, setWeekday] = useState(1);
  const [pop, setPop] = useState<'tools' | 'rhythm' | null>(null);
  const [phase, setPhase] = useState<'write' | 'drafting' | 'draft' | 'hired'>('write');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [browse, setBrowse] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const taken = s.agents.map((a) => a.color);
  const seed = (name || draft?.name || text.split(/\s+/).slice(0, 4).join(' ')).trim();
  const color = useMemo(() => colorFor(seed || 'neu', taken), [seed, taken.join()]);
  const no = String(s.agents.length + 1).padStart(2, '0');

  /* Escape closes the innermost thing; focus comes back to where it was. */
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ta.current?.focus();
    const f = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.stopPropagation(); setPop((p) => { if (p) return null; close(); return p; }); };
    addEventListener('keydown', f, true);
    return () => { removeEventListener('keydown', f, true); prev?.focus?.(); };
  }, []);
  useEffect(() => { if (!pop) return; const f = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.hd-pop, .hd-chip')) setPop(null); }; addEventListener('mousedown', f); return () => removeEventListener('mousedown', f); }, [pop]);

  /* Ideas that fit this team, from the handbook. Templates stand in while they load or if they fail. */
  const have = new Set(s.agents.map((a) => a.name));
  /** A template that works with one service (Recruiting → Mandatswerk) gets that connection right away, if it exists. */
  const consFor = (t: { connect?: string }) => (t.connect ? s.connectors.filter((c) => c.catalogId === t.connect).map((c) => c.id) : undefined);
  const fallback: Idea[] = TEMPLATES.filter((t) => !have.has(t.name)).slice(0, 3).map((t) => ({ name: t.name, why: t.role, sentence: t.instructions, tools: (t as any).tools ?? ['web', 'files'], kind: 'none', time: '08:00', color: t.color, tpl: t }));
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [ideasBusy, setIdeasBusy] = useState(true);
  const loadIdeas = (fresh = false) => {
    setIdeasBusy(true);
    call<{ ideas: Idea[] }>('POST', '/agent-ideas', { fresh }).then((r) => setIdeas(r.ideas), () => { setIdeas((x) => x ?? fallback); if (fresh) toast('Gerade keine neuen Ideen. Versuch es gleich noch mal.'); }).finally(() => setIdeasBusy(false));
  };
  useEffect(() => loadIdeas(), []);

  const useIdea = (i: Idea) => {
    setText(i.sentence); setName(i.name); setTools(i.tools.length ? i.tools : ['web', 'files']); setKind(i.kind); setTime(i.time); setPhase('write'); setDraft(null);
    box.current?.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
    requestAnimationFrame(() => { const t = ta.current; if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } });
  };

  const write = (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || phase === 'drafting') return;
    setPhase('drafting'); setPop(null);
    act(call<Draft>('POST', '/draft-agent', { sentence: text })).then((d) => {
      if (!d) return setPhase('write');
      setDraft({ ...d, name: name.trim() || d.name, box: team && s.settings.boxes.includes(team) ? team : d.box }); setPhase('draft');
    });
  };

  /** Schützt vor Doppelklicks: jeder Klick würde sonst einen weiteren Agenten anlegen. */
  const [hiring, setHiring] = useState(false);
  const hire = async (t: Partial<AgentT> & { name: string }, prompt?: string) => {
    if (hiring) return;
    setHiring(true);
    const a = await act(call<AgentT>('POST', '/agents', { ...t, color: t.color ?? color }));
    if (!a) return setHiring(false);
    if (kind !== 'none' && prompt) {
      const label = RHYTHM.find((r) => r.value === kind)!.label;
      await act(call('POST', '/routines', { name: `${a.name} · ${label}`, agentId: a.id, kind, time, weekday, prompt }));
    }
    setPhase('hired');
    setTimeout(() => go('a/' + a.id), calm() ? 0 : 900);
  };

  const rhythm = RHYTHM.find((r) => r.value === kind)!;
  const rhythmLabel = kind === 'none' ? rhythm.short : `${kind === 'weekly' ? DAYS[weekday % 7] : rhythm.short} · ${time}`;
  const toolLabel = tools.length ? TOOLS.filter((t) => tools.includes(t.id)).map((t) => t.label).join(', ') : 'Keine Werkzeuge';
  const toggle = (id: string) => setTools((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const status = phase === 'drafting' ? 'running' : 'idle';
  const empty = !seed && phase === 'write';
  const shownName = draft?.name || name.trim();

  return (
    <div className="hd-veil" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="hd" role="dialog" aria-modal="true" aria-labelledby="hd-title" ref={box}>
        <button className="mini hd-x" aria-label="Schließen" onClick={close}><Icon n="x" size={17} /></button>

        <header className="hd-head">
          <div className={'hd-figure' + (empty ? ' empty' : '') + (phase === 'hired' ? ' hired' : '')} key={color + (empty ? 'e' : '')}>
            <Bot color={color} seed={seed || 'neu'} shape={seed ? shapeOf(seed) : 'nut'} status={status} size={64} />
          </div>
          <p className="hd-kicker mono">Stelle Nr. {no}{shownName ? ` · ${shownName}` : ''}</p>
          <h1 id="hd-title">{phase === 'hired' ? 'Willkommen im Team' : phase === 'draft' ? 'So würde die Stelle aussehen' : 'Wen holst du ins Team?'}</h1>
        </header>

        {(phase === 'write' || phase === 'drafting') && (
          <form className={'hd-compose' + (phase === 'drafting' ? ' busy' : '')} onSubmit={write}>
            <div className="hd-area">
              <textarea ref={ta} rows={3} value={text} disabled={phase === 'drafting'} aria-label="Stelle beschreiben"
                onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) write(); }} />
              {!text && <Rotor items={EXAMPLES} />}
            </div>
            <div className="hd-bar">
              <label className={'hd-chip name' + (name ? ' set' : '')}>
                <Icon n="tag" size={14} />
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name geben …" aria-label="Name des Agenten" maxLength={40} size={Math.max(10, name.length + 1)} />
              </label>
              <div className="hd-anchor">
                <button type="button" className={'hd-chip' + (pop === 'tools' ? ' open' : '')} aria-expanded={pop === 'tools'} onClick={() => setPop(pop === 'tools' ? null : 'tools')}><Icon n="plug" size={14} />{toolLabel}</button>
                {pop === 'tools' && (
                  <div className="hd-pop" role="menu" ref={fitPop}>
                    {TOOLS.map((t) => (
                      <button type="button" key={t.id} role="menuitemcheckbox" aria-checked={tools.includes(t.id)} className={'hd-opt' + (tools.includes(t.id) ? ' on' : '')} onClick={() => toggle(t.id)}>
                        <i className="check"><Icon n="check" size={12} /></i><Icon n={t.icon} size={15} /><span><b>{t.label}</b><small>{t.hint}</small></span>
                      </button>
                    ))}
                    <p className="hd-pop-note">{s.connectors.length ? 'Verbindungen gibst du danach in seinen Einstellungen frei.' : 'Verbindungen wie CRM oder Kalender legst du unter „Verbindungen“ an.'}</p>
                  </div>
                )}
              </div>
              <div className="hd-anchor">
                <button type="button" className={'hd-chip' + (kind !== 'none' ? ' set' : '') + (pop === 'rhythm' ? ' open' : '')} aria-expanded={pop === 'rhythm'} onClick={() => setPop(pop === 'rhythm' ? null : 'rhythm')}><Icon n="clock" size={14} />{rhythmLabel}</button>
                {pop === 'rhythm' && (
                  <div className="hd-pop" role="menu" ref={fitPop}>
                    {RHYTHM.map((r) => (
                      <button type="button" key={r.value} role="menuitemradio" aria-checked={kind === r.value} className={'hd-opt' + (kind === r.value ? ' on' : '')} onClick={() => setKind(r.value)}>
                        <i className="dotr" /><span><b>{r.label}</b></span>
                      </button>
                    ))}
                    {kind !== 'none' && (
                      <div className="hd-when">
                        {kind === 'weekly' && <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} aria-label="Wochentag">{[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{DAYS[d % 7]}</option>)}</select>}
                        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Uhrzeit" />
                      </div>
                    )}
                    <p className="hd-pop-note">{kind === 'none' ? 'Der Agent arbeitet, wenn du ihm schreibst.' : 'Legt zusätzlich einen Dauerauftrag mit deiner Beschreibung an.'}</p>
                  </div>
                )}
              </div>
              <span className="grow" />
              <button className="btn relief hd-go" disabled={!text.trim() || phase === 'drafting'}>
                {phase === 'drafting' ? <><i className="spin" />Schreibt die Stelle …</> : <>Stelle entwerfen<Icon n="arrow" size={15} /></>}
              </button>
            </div>
          </form>
        )}

        {(phase === 'draft' || phase === 'hired') && draft && (
          <section className={'hd-profile' + (phase === 'hired' ? ' hired' : '')}>
            <div className="hd-profile-head mono"><span>Stellenprofil</span><span className="grow" /><span>{draft.box.trim() && `Team ${draft.box.trim()}`}</span></div>
            <div className="hd-profile-body">
              <div className="hd-row2">
                <label>Name<input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
                <label>Team<input value={draft.box} onChange={(e) => setDraft({ ...draft, box: e.target.value })} list="hd-boxes" /><datalist id="hd-boxes">{s.settings.boxes.map((b) => <option key={b} value={b} />)}</datalist></label>
              </div>
              <label>Aufgabe in einem Satz<input value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} /></label>
              <label>Arbeitsanweisung<textarea rows={5} value={draft.instructions} onChange={(e) => setDraft({ ...draft, instructions: e.target.value })} /></label>
              <div className="hd-facts">
                <span><Icon n="plug" size={13} />{toolLabel}</span>
                <span><Icon n="clock" size={13} />{kind === 'none' ? 'Nur auf Zuruf' : rhythmLabel}</span>
                {draft.starters.slice(0, 2).map((t) => <span key={t} className="faint">„{t}“</span>)}
              </div>
            </div>
            {phase === 'hired' && <span className="stamp approve hd-stamp">Eingestellt</span>}
            <div className="hd-profile-foot">
              <button className="btn ghost" disabled={phase === 'hired'} onClick={() => { setPhase('write'); requestAnimationFrame(() => ta.current?.focus()); }}>Beschreibung ändern</button>
              <span className="grow" />
              <button className="btn relief" disabled={phase === 'hired' || hiring || !draft.name.trim()} onClick={() => hire({ ...draft, name: draft.name.trim(), box: draft.box.trim(), tools }, text.trim())}>{hiring && phase !== 'hired' && <i className="spin" />}{draft.name.trim() ? `${draft.name.trim()} einstellen` : 'Einstellen'}</button>
            </div>
          </section>
        )}

        {(phase === 'write' || phase === 'drafting') && (
          <section className={'hd-ideas' + (phase === 'drafting' ? ' wait' : '')} aria-hidden={phase === 'drafting' || undefined}>
            <div className="hd-ideas-head">
              <span><Icon n="spark" size={14} />Passt zu deinem Betrieb</span>
              <button className="hd-link" onClick={() => loadIdeas(true)} disabled={ideasBusy}><Icon n="shuffle" size={14} />{ideasBusy && ideas ? 'Denkt nach …' : 'Andere Ideen'}</button>
            </div>
            <div className="hd-cards">
              {ideas && !(ideasBusy && !ideas.length) ? ideas.map((i) => <IdeaCard key={i.name} i={i} taken={taken} onPick={() => (i.tpl ? useIdea({ ...i, sentence: i.tpl.instructions }) : useIdea(i))} dim={ideasBusy} />)
                : [0, 1, 2].map((k) => <div key={k} className="hd-card ghost" aria-hidden="true"><span className="sk a" /><span className="sk b" /><span className="sk c" /></div>)}
            </div>
            {!s.pages.some((p) => p.body.trim()) && <p className="hd-tip">Die Vorschläge werden besser, je mehr im <a href="#/brain">Wissen</a> steht.</p>}

            <div className="hd-or"><span>oder</span></div>
            {!browse ? (
              <button className="btn ghost hd-browse" onClick={() => setBrowse(true)}><Icon n="grid" size={15} />Fertige Vorlagen ansehen</button>
            ) : (
              <div className="hd-tpls">
                {TEMPLATES.filter((t) => !have.has(t.name)).map((t) => (
                  <button key={t.name} className="hd-tpl" disabled={hiring} onClick={() => hire({ ...t, tools: (t as any).tools, connectors: consFor(t) })} title="Klick stellt sofort ein">
                    <Bot color={t.color} seed={t.name} size={28} /><span className="grow"><b>{t.name}</b><small>{t.role}</small></span><Icon n="plus" size={15} />
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function IdeaCard({ i, taken, onPick, dim }: { i: Idea; taken: string[]; onPick: () => void; dim: boolean }) {
  const icons: ReactNode[] = [];
  if (i.tools.includes('web')) icons.push(<Icon key="w" n="globe" size={13} />);
  if (i.tools.includes('files')) icons.push(<Icon key="f" n="file" size={13} />);
  if (i.tools.includes('shell')) icons.push(<Icon key="s" n="term" size={13} />);
  if (i.kind !== 'none') icons.push(<Icon key="c" n="clock" size={13} />);
  return (
    <button className={'hd-card' + (dim ? ' dim' : '')} onClick={onPick}>
      <span className="hd-card-top"><Bot color={i.color ?? colorFor(i.name, taken)} seed={i.name} size={34} /><span className="hd-badges">{icons}</span></span>
      <b>{i.name}</b>
      <small>{i.why}</small>
      <span className="hd-use">Übernehmen<Icon n="arrow" size={13} /></span>
    </button>
  );
}

/** Placeholder that cycles through example job descriptions. */
function Rotor({ items }: { items: string[] }) {
  const [n, setN] = useState(0);
  useEffect(() => { if (calm()) return; const t = setInterval(() => setN((x) => x + 1), 4200); return () => clearInterval(t); }, []);
  return <span className="hd-rotor" aria-hidden="true" key={n}>{items[n % items.length]}</span>;
}

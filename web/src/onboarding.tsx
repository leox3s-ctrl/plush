import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { call, cadence, when, DAYS, type State, type AgentT, type CatalogT, type ConnectorT, type RoutineT } from './api';
import { Bot, Icon, TEMPLATES, shapeOf } from './ui';
import { go, typing, act, toast } from './bus';
import { confetti, getPrefs } from './prefs';
import { Select } from './select';
import { Glyph, popup, login } from './connections';
import { MailForm } from './mailbox';
import { saveSynced, onSynced } from './sync';
import './onboarding.css';

/* ---------- Fortschritt: pro Mitglied auf dem Server (sync.ts), wie die übrigen persönlichen Einstellungen ---------- */
type QA = { q: string; a: string };
type Auto = { name: string; kind: string; weekday: number; time: string; prompt: string };
type Profile = { about: string; help: string[]; pages: Record<string, string>; starters: string[]; apps: string[]; automations: Auto[] };
type ObState = { done: string[]; hidden?: boolean; seen?: boolean; agentId?: string; qa?: QA[]; profile?: Profile };
const KEY = 'tw-onboarding-v2';
let ob: ObState = (() => { try { return { done: [], ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { done: [] }; } })();
const subs = new Set<() => void>();
function setOb(p: Partial<ObState>) {
  ob = { ...ob, ...p };
  saveSynced(KEY, ob);
  subs.forEach((f) => f());
}
onSynced(KEY, (v) => { ob = { done: [], ...(v && typeof v === 'object' ? v as Partial<ObState> : {}) }; subs.forEach((f) => f()); });
const markDone = (id: string) => { if (!ob.done.includes(id)) setOb({ done: [...ob.done, id] }); };
const useOb = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => ob);
const ready = (c: ConnectorT) => (c.status ?? 'ready') === 'ready';
const agentOf = (s: State, o: ObState) => s.agents.find((a) => a.id === o.agentId);

/** Standardnamen des Arbeitsbereichs (alt und neu): gelten als „noch nicht benannt“. */
const UNNAMED = ['Mein Team', 'Teamwerk'];

/* ---------- Die fünf Schritte ---------- */
type StepId = 'agent' | 'provider' | 'interview' | 'connect' | 'routine';
type StepT = { id: StepId; icon: string; color: string; title: (n: string) => string; text: (n: string) => string; admin?: boolean; auto?: (s: State, o: ObState) => boolean };
const STEPS: StepT[] = [
  { id: 'agent', icon: 'user', color: 'ember', title: () => 'Erstelle deinen ersten Agenten', text: () => 'Gib ihm einen Namen und eine Rolle. Beides kannst du später jederzeit ändern.',
    auto: (s, o) => !!agentOf(s, o) },
  { id: 'provider', icon: 'cpu', color: 'amber', admin: true, title: () => 'Verbinde deinen KI-Anbieter', text: (n) => `Damit ${n} denken kann, braucht er dein Claude-Abo oder einen API-Key.` },
  { id: 'interview', icon: 'chat', color: 'teal', title: (n) => `${n} lernt dich kennen`, text: (n) => `${n} stellt dir ein paar gezielte Fragen und merkt sich, wie er dir am besten hilft.` },
  { id: 'connect', icon: 'plug', color: 'rose', admin: true, title: () => 'Verbinde deine erste App', text: (n) => `Mit deinen Apps arbeitet ${n} direkt in deinem Postfach, Kalender oder deinen Tools. Was nach außen geht, braucht dein Ja.`,
    auto: (s) => s.connectors.some(ready) },
  { id: 'routine', icon: 'clock', color: 'lime', title: () => 'Richte deine erste Automation ein', text: (n) => `Eine Automation startet ${n} zu einer festen Zeit, ganz ohne dich.`,
    auto: (s) => s.routines.length > 0 },
];
const stepsFor = (s: State) => STEPS.filter((x) => !x.admin || s.me?.role !== 'member');
const isDone = (s: State, o: ObState, x: StepT) => o.done.includes(x.id) || !!x.auto?.(s, o);
const vars = (v: Record<string, string | number>) => v as CSSProperties;

/* Früher holte das Dashboard hier einen vorbereiteten Auftrag ab. Das neue Onboarding legt keinen mehr an; bleibt als Schnittstelle. */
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
  const agent = agentOf(s, o);
  const name = agent?.name ?? 'Dein Agent';
  /** Mitten im Satz klein: „Damit dein Agent denken kann“. Am Satzanfang („dein Agent stellt dir …“) macht cap() es wieder groß. */
  const inText = agent?.name ?? 'dein Agent';
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

  const next = () => { if (x) markDone(x.id); setI((k) => Math.min(steps.length, k + 1)); };
  const skip = () => setI((k) => Math.min(steps.length, k + 1));
  const back = () => setI((k) => Math.max(0, k - 1));

  const calmRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (end && getPrefs().confetti) requestAnimationFrame(() => confetti(calmRef.current)); }, [end]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.sheet-veil, .pal, .wsm')) return;
      if (e.key === 'ArrowRight' && !end) { e.preventDefault(); skip(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
  const crew = [...s.agents].sort((a, b) => Number(b.id === o.agentId) - Number(a.id === o.agentId)).slice(0, 7);
  const host = agent ?? s.agents.find((a) => a.isChief);
  /** Schritte, die einen Agenten brauchen, zeigen ohne ihn nur einen Hinweis. */
  const needsAgent = !agent && x && (x.id === 'interview' || x.id === 'routine');

  let body: ReactNode = null;
  if (x && needsAgent) body = <Gate text="Leg zuerst deinen Agenten an, dann geht es hier weiter." cta="Zu Schritt 1" onClick={() => setI(0)} />;
  else if (x?.id === 'agent') body = <AgentStep s={s} agent={agent} next={next} />;
  else if (x?.id === 'provider') body = <ProviderStep s={s} next={next} />;
  else if (x?.id === 'interview') body = <InterviewStep s={s} agent={agent!} next={next} />;
  else if (x?.id === 'connect') body = <ConnectStep s={s} agent={agent} />;
  else if (x?.id === 'routine') body = <RoutineStep s={s} agent={agent!} />;

  return (
    <div className="page narrow inbox ob-page">
      <div className="ib-glow" aria-hidden="true" />
      <header className="title ib-title">
        <div className="grow"><h1>Erste Schritte</h1><p>In {steps.length} Schritten zu deinem ersten Agenten, der für dich arbeitet.</p></div>
        <div className="ib-stats"><span><b key={doneN}>{doneN}</b>von {steps.length}</span></div>
      </header>

      <ol className="ob-dots" aria-label="Fortschritt">
        {steps.map((y, k) => (
          <li key={y.id}>
            <button className={`c-${y.color}` + (k === i ? ' on' : '') + (isDone(s, o, y) ? ' done' : '')} onClick={() => setI(k)} aria-label={`Schritt ${k + 1}: ${y.title(name)}`} aria-current={k === i ? 'step' : undefined}>
              {isDone(s, o, y) && k !== i ? <Icon n="check" size={10} /> : k + 1}
            </button>
          </li>
        ))}
      </ol>

      {!end ? (
        <article key={x.id} className={`ob-card c-${x.color}`}>
          <header className="approval-head">
            {host && <Bot color={host.color} seed={host.id} status="waiting" size={24} />}
            <span><b>{host?.name ?? 'Koordination'}</b>{agent ? '' : ' erklärt'}</span>
            <span className="ob-meta">Schritt {i + 1} von {steps.length}</span>
          </header>
          <div className="ob-lead">
            <span className="ob-ic"><Icon n={x.icon} size={22} /></span>
            <div><h2>{x.title(name)}</h2><p>{cap(x.text(inText))}</p></div>
          </div>
          {body}
          <div className="ob-actions">
            <button className="btn ghost" onClick={back} disabled={i === 0}>Zurück</button>
            <span className="grow" />
            {isDone(s, o, x) && <span className="ib-pill t-ok">erledigt</span>}
            {isDone(s, o, x)
              ? <button className="btn shine" onClick={next}>{i === steps.length - 1 ? 'Fertig' : 'Weiter'}<Icon n="arrow" size={14} /></button>
              : <button className="btn ghost" onClick={skip}>Überspringen</button>}
          </div>
        </article>
      ) : (
        <div ref={calmRef} className="ib-calm cleared">
          <div className="ib-dots" aria-hidden="true" />
          <div className="ib-crew">{crew.map((a, k) => <span key={a.id} title={a.name} style={vars({ '--i': k })}><Bot color={a.color} seed={a.id} size={34} /></span>)}</div>
          <b className="ib-head"><span className="ib-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} /></svg></span>Geschafft</b>
          <p>{agent ? `${agent.name} ${o.done.includes('interview') ? 'kennt dich jetzt und ist' : 'ist'} startklar.` : 'Du kennst jetzt das Wichtigste.'} {doneN < steps.length ? 'Übersprungene Schritte findest du jederzeit mit ⌘K unter „Erste Schritte“.' : 'Mit ⌘K findest du jederzeit jede Seite.'}</p>
          <div className="ob-actions center">
            <button className="btn ghost" onClick={() => setI(0)}>Nochmal ansehen</button>
            <button className="btn shine" onClick={() => { setOb({ hidden: true }); const chief = s.agents.find((a) => a.isChief); go(agent ? 'a/' + agent.id : chief ? 'a/' + chief.id : 'werkstatt'); }}>{agent ? `Mit ${agent.name} loslegen` : "Los geht's"}<Icon n="arrow" size={14} /></button>
          </div>
        </div>
      )}
    </div>
  );
}

function Gate({ text, cta, onClick }: { text: string; cta: string; onClick: () => void }) {
  return <div className="ob-gate"><Icon n="lock" size={15} /><span className="grow">{text}</span><button className="btn small ghost" onClick={onClick}>{cta}</button></div>;
}

/* ---------- 1 · Agent anlegen: Name und Rolle ---------- */
const COLORS = ['ember', 'amber', 'lime', 'mint', 'teal', 'sky', 'violet', 'rose', 'clay', 'slate'];
const FIRST_NAMES = ['Mia', 'Theo', 'Ida', 'Emil', 'Lina', 'Finn', 'Nora', 'Paul', 'Ella', 'Jonas', 'Mara', 'Leo'];
const hash = (t: string) => { let h = 7; for (const c of t) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
type Tpl = (typeof TEMPLATES)[number] & { tools?: string[]; connect?: string };
const ROLES: Tpl[] = TEMPLATES as Tpl[];

function AgentStep({ s, agent, next }: { s: State; agent?: AgentT; next: () => void }) {
  const [name, setName] = useState(agent?.name ?? '');
  const [role, setRole] = useState(agent?.role ?? '');
  const [tpl, setTpl] = useState<Tpl | null>(null);
  const [busy, setBusy] = useState(false);
  /** Firma oder Projekt: fragt die Einrichtung gleich mit ab, solange noch der Standardname drinsteht. */
  const admin = s.me?.role !== 'member';
  const [org, setOrg] = useState(UNNAMED.includes(s.settings.workspace) ? '' : s.settings.workspace);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!agent) nameRef.current?.focus(); }, []);
  const taken = s.agents.filter((a) => a.id !== agent?.id).map((a) => a.color);
  const free = COLORS.filter((c) => !taken.includes(c));
  const color = agent?.color ?? (tpl && !taken.includes(tpl.color) ? tpl.color : (free.length ? free : COLORS)[hash(name || 'neu') % (free.length || COLORS.length)]);
  const seed = name.trim() || 'neu';
  const dice = () => { const pool = FIRST_NAMES.filter((n) => n !== name && !s.agents.some((a) => a.name === n)); setName(pool[Math.floor(Math.random() * pool.length)] ?? 'Mia'); };
  const pick = (t: Tpl) => { setTpl(t); setRole(t.role); };
  const changed = agent && (name.trim() !== agent.name || role.trim() !== agent.role || (admin && org.trim() && org.trim() !== s.settings.workspace));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !role.trim() || busy) return;
    setBusy(true);
    try {
      if (admin && org.trim() && org.trim() !== s.settings.workspace) await act(call('PATCH', '/settings', { workspace: org.trim() }));
      if (agent) {
        if (changed) await act(call('PATCH', `/agents/${agent.id}`, { name: name.trim(), role: role.trim() }));
        return next();
      }
      const custom = !tpl || role.trim() !== tpl.role;
      const conns = tpl?.connect ? s.connectors.filter((c) => c.catalogId === tpl.connect).map((c) => c.id) : undefined;
      const a = await act(call<AgentT>('POST', '/agents', {
        name: name.trim(), role: role.trim(), color,
        box: tpl?.box ?? s.settings.boxes[0], tools: tpl?.tools ?? ['web', 'files'], connectors: conns,
        instructions: custom ? `${role.trim()} Was du über mich weißt, steht im Wissen. Bevor etwas nach außen geht, etwas gelöscht wird oder Geld kostet, fragst du mich.` : tpl!.instructions,
        starters: custom ? [] : tpl!.starters,
      }));
      if (!a) return;
      setOb({ agentId: a.id, qa: [], profile: undefined, done: ob.done.filter((d) => d !== 'interview') });
      next();
    } finally { setBusy(false); }
  };

  return (
    <form className="ob-body ob-agent" onSubmit={submit}>
      <div className={`ob-figure c-${color}`} key={color}><Bot color={color} seed={agent?.id ?? seed} shape={agent ? undefined : name.trim() ? shapeOf(seed) : 'nut'} status={busy ? 'running' : 'idle'} size={64} /></div>
      <div className="ob-fields">
        {admin && (
          <label className="ob-label">Firma oder Projekt
            <input value={org} onChange={(e) => setOrg(e.target.value)} placeholder="z. B. Beispiel GmbH" maxLength={60} aria-label="Firma oder Projekt" />
          </label>
        )}
        <label className="ob-label">Name
          <span className="ob-namebox">
            <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} placeholder="Wie soll er heißen?" maxLength={40} aria-label="Name des Agenten" />
            <button type="button" className="mini" onClick={dice} title="Namen vorschlagen" aria-label="Namen vorschlagen"><Icon n="shuffle" size={15} /></button>
          </span>
        </label>
        <div className="ob-label">Rolle
          <div className="ob-roles" role="listbox" aria-label="Vorschläge für die Rolle">
            {ROLES.map((t) => (
              <button type="button" key={t.name} role="option" aria-selected={tpl?.name === t.name} className={`ob-role c-${t.color}` + (tpl?.name === t.name ? ' on' : '')} onClick={() => pick(t)} title={t.role}>
                <i />{t.name}
              </button>
            ))}
          </div>
          <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Oder in einem Satz: Was soll er für dich tun?" maxLength={160} aria-label="Rolle in einem Satz" />
        </div>
        <div className="ob-row">
          <small className="faint">{agent ? 'Werkzeuge, Modell und Freiraum stellst du im Chat mit ihm unter „Einstellungen“ ein.' : 'Startet mit Web und Dateien. Nach außen geht nichts ohne dein Ja.'}</small>
          <span className="grow" />
          <button className="btn relief" disabled={!name.trim() || !role.trim() || busy}>{busy ? <i className="spin" /> : null}{agent ? (changed ? 'Speichern' : 'Passt so') : `${name.trim() || 'Agent'} erstellen`}<Icon n="arrow" size={14} /></button>
        </div>
      </div>
    </form>
  );
}

/* ---------- 2 · KI-Anbieter: Claude-Abo oder API-Key ---------- */
function ProviderStep({ s, next }: { s: State; next: () => void }) {
  const p = s.settings;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const [kind, setKind] = useState<'abo' | 'apikey'>(p.provider === 'apikey' ? 'apikey' : 'abo');
  const [where, setWhere] = useState<'local' | 'server'>(p.provider === 'token' ? 'server' : p.provider === 'subscription' ? 'local' : local ? 'local' : 'server');
  const [secret, setSecret] = useState('');
  const [test, setTest] = useState<{ ok: boolean; model: string; error: string } | 'run' | null>(null);
  const provider = kind === 'apikey' ? 'apikey' : where === 'server' ? 'token' : 'subscription';
  const stored = provider === 'apikey' ? p.hasApiKey : provider === 'token' ? p.hasToken : true;
  const tail = provider === 'apikey' ? p.apiKeyTail : p.tokenTail;
  const canGo = stored || !!secret.trim();
  /* Automatisch weiter nach erfolgreichem Test; wer vorher selbst auf „Weiter“ klickt, soll keinen Schritt übersprungen bekommen. */
  const auto = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(auto.current), []);

  const connect = async (e: FormEvent) => {
    e.preventDefault();
    if (!canGo || test === 'run') return;
    setTest('run');
    try {
      const b: Record<string, string> = { provider };
      if (secret.trim()) b[provider === 'apikey' ? 'apiKey' : 'oauthToken'] = secret.trim();
      await call('PATCH', '/settings', b);
      setSecret('');
      const r = await call<{ ok: boolean; model: string; error: string }>('POST', '/provider/test');
      setTest(r);
      if (r.ok) { markDone('provider'); auto.current = setTimeout(next, 900); }
    } catch (err: any) { setTest({ ok: false, model: '', error: err.message }); }
  };

  const card = (id: 'abo' | 'apikey', icon: string, title: string, sub: string, children: ReactNode) => (
    <div className={'ob-pv' + (kind === id ? ' on' : '')}>
      <button type="button" className="ob-pv-head" aria-pressed={kind === id} onClick={() => { setKind(id); setTest(null); setSecret(''); }}>
        <span className="ob-pv-ic"><Icon n={icon} size={18} /></span>
        <span className="grow"><b>{title}</b><small>{sub}</small></span>
        <i className="ob-radio" />
      </button>
      {kind === id && <div className="ob-pv-body">{children}</div>}
    </div>
  );

  return (
    <form className="ob-body ob-provider" onSubmit={connect}>
      {card('abo', 'laptop', 'Claude-Abo', 'Pro oder Max, ohne Zusatzkosten pro Auftrag.', <>
        <div className="cx-seg ob-seg" role="radiogroup" aria-label="Wo läuft Teamwerk?">
          <button type="button" role="radio" aria-checked={where === 'local'} className={where === 'local' ? 'on' : ''} onClick={() => { setWhere('local'); setTest(null); }}>Auf diesem Rechner</button>
          <button type="button" role="radio" aria-checked={where === 'server'} className={where === 'server' ? 'on' : ''} onClick={() => { setWhere('server'); setTest(null); }}>Auf einem Server</button>
        </div>
        {where === 'local'
          ? <p className="ob-note">Nutzt die Anmeldung von Claude Code auf diesem Rechner. Nichts einzutragen, einfach testen.</p>
          : <>
            <p className="ob-note">Führ auf deinem Rechner <code>claude setup-token</code> aus und füg den Token hier ein.</p>
            <input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={p.hasToken ? `Gespeichert ${tail} · neuen Token einfügen` : 'Abo-Token einfügen'} aria-label="Abo-Token" />
          </>}
      </>)}
      {card('apikey', 'key', 'Anthropic API-Key', 'Abrechnung pro Token über die Anthropic Console.', <>
        <input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={p.hasApiKey ? `Gespeichert ${tail} · neuen Key einfügen` : 'sk-ant-…'} aria-label="API-Key" />
        <p className="ob-note">Einen Key bekommst du unter <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a>.</p>
      </>)}
      <div className="ob-row">
        {test && test !== 'run'
          ? <p className={'ob-result ' + (test.ok ? 'ok' : 'bad')}><Icon n={test.ok ? 'check' : 'x'} size={14} />{test.ok ? `Verbunden · ${test.model}` : test.error || 'Keine Antwort erhalten.'}</p>
          : <small className="faint"><Icon n="lock" size={12} /> Schlüssel bleiben auf dem Server und kommen nie zurück in den Browser.</small>}
        <span className="grow" />
        <button className="btn relief" disabled={!canGo || test === 'run'}>{test === 'run' ? <><i className="spin" />Prüft …</> : <>Verbinden und testen<Icon n="play" size={13} /></>}</button>
      </div>
    </form>
  );
}

/* ---------- 3 · Kennenlernen: der Agent fragt, du antwortest ---------- */
const FIRST_Q = 'Erzähl kurz von dir: Was machst du, und wobei soll ich dir vor allem helfen?';
const MAX_Q = 5;

function InterviewStep({ s, agent, next }: { s: State; agent: AgentT; next: () => void }) {
  const o = useOb();
  const qa = o.qa ?? [];
  const [cur, setCur] = useState<{ question: string; options: string[] } | null>(qa.length ? null : { question: FIRST_Q, options: [] });
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState<'' | 'ask' | 'sum' | 'save'>('');
  const [err, setErr] = useState('');
  const [about, setAbout] = useState(o.profile?.about ?? '');
  const ta = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const profile = o.profile;
  const saved = o.done.includes('interview');

  const last = useRef<'ask' | 'sum'>('ask');
  const ask = async (list: QA[]) => {
    setErr(''); last.current = 'ask';
    if (list.length >= MAX_Q) return summarize(list);
    setBusy('ask');
    try {
      const r = await call<{ done: boolean; question?: string; options?: string[] }>('POST', '/onboarding/question', { agentId: agent.id, qa: list });
      if (r.done) return summarize(list);
      setCur({ question: r.question!, options: r.options ?? [] });
    } catch (e: any) { setErr(e.message); } finally { setBusy((b) => (b === 'ask' ? '' : b)); }
  };
  const summarize = async (list: QA[]) => {
    setErr(''); setCur(null); setBusy('sum'); last.current = 'sum';
    try {
      const r = await call<Profile>('POST', '/onboarding/summary', { agentId: agent.id, qa: list });
      setOb({ profile: r }); setAbout(r.about);
    } catch (e: any) { setErr(e.message); } finally { setBusy(''); }
  };
  // Nach einem Neuladen mitten im Gespräch: dort weitermachen, wo es aufgehört hat.
  useEffect(() => { if (qa.length && !cur && !profile) void ask(qa); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); if (cur && !busy) ta.current?.focus(); }, [qa.length, cur, busy]);

  const send = (a: string) => {
    if (!cur || busy) return;
    const list = [...qa, { q: cur.question, a: a.trim() }];
    setOb({ qa: list }); setAnswer(''); setCur(null);
    void ask(list);
  };
  const restart = () => { setOb({ qa: [], profile: undefined, done: o.done.filter((d) => d !== 'interview') }); setAbout(''); setErr(''); setCur({ question: FIRST_Q, options: [] }); };

  const save = async () => {
    if (!profile || !about.trim()) return;
    setBusy('save');
    try {
      const mine = s.pages.find((p) => p.title.toLowerCase() === 'über mich');
      if (mine) await call('PATCH', `/pages/${mine.id}`, { body: about.trim() });
      else await call('POST', '/pages', { title: 'Über mich', body: about.trim() });
      // Leere Wissensseiten füllen, beschriebene bleiben unangetastet.
      for (const [title, body] of Object.entries(profile.pages)) {
        const p = s.pages.find((x) => x.title === title);
        if (p && !p.body.trim()) await call('PATCH', `/pages/${p.id}`, { body });
        else if (!p) await call('POST', '/pages', { title, body });
      }
      if (profile.starters.length) await call('PATCH', `/agents/${agent.id}`, { starters: profile.starters });
      markDone('interview');
      toast(`${agent.name} hat sich das gemerkt. Du findest es unter Wissen › Über mich.`);
      next();
    } catch (e: any) { toast(e.message); } finally { setBusy(''); }
  };
  const fill = Object.keys(profile?.pages ?? {}).filter((t) => { const p = s.pages.find((x) => x.title === t); return !p || !p.body.trim(); });

  if (profile) return (
    <div className="ob-body ob-mem">
      <div className="ob-mem-head"><Bot color={agent.color} seed={agent.id} size={30} /><b>Das merke ich mir</b><span className="grow" /><button className="btn ghost small" onClick={restart}>Neu anfangen</button></div>
      <textarea className="ob-about" value={about} onChange={(e) => setAbout(e.target.value)} rows={Math.min(12, Math.max(5, about.split('\n').length + 1))} aria-label="Notiz über dich" />
      {profile.help.length > 0 && (
        <div className="ob-help"><small><Icon n="spark" size={13} />So helfe ich dir</small><ul>{profile.help.map((h) => <li key={h}>{h}</li>)}</ul></div>
      )}
      <div className="ob-row">
        <small className="faint">Landet im Wissen unter „Über mich“{fill.length ? `, dazu ${fill.join(', ')}` : ''}. Jeder Agent liest es vor jedem Auftrag.</small>
        <span className="grow" />
        <button className="btn relief" onClick={save} disabled={!!busy || !about.trim()}>{busy === 'save' ? <i className="spin" /> : <Icon n="brain" size={14} />}{saved ? 'Erneut merken' : 'Merken'}</button>
      </div>
    </div>
  );

  return (
    <div className="ob-body ob-talk">
      <div className="ob-thread" aria-live="polite">
        {qa.map((x, k) => (
          <div key={k} className="ob-pair">
            <div className="ob-q"><Bot color={agent.color} seed={agent.id} size={26} /><p>{x.q}</p></div>
            <div className={'ob-a' + (x.a ? '' : ' skipped')}><p>{x.a || 'übersprungen'}</p></div>
          </div>
        ))}
        {cur && <div className="ob-q fresh" key={cur.question}><Bot color={agent.color} seed={agent.id} size={26} /><p>{cur.question}</p></div>}
        {busy === 'ask' && <div className="ob-q"><Bot color={agent.color} seed={agent.id} status="running" size={26} /><p className="ob-typing"><i /><i /><i /></p></div>}
        {busy === 'sum' && <div className="ob-q"><Bot color={agent.color} seed={agent.id} status="running" size={26} /><p className="mut">Ich fasse zusammen, was ich mir merke …</p></div>}
        {err && <div className="ob-err"><Icon n="x" size={14} /><span className="grow">{err}</span><button className="btn small ghost" onClick={() => (last.current === 'sum' ? summarize(qa) : ask(qa))}>Nochmal</button></div>}
        <div ref={end} />
      </div>
      {cur && (
        <form className="ob-reply" onSubmit={(e) => { e.preventDefault(); if (answer.trim()) send(answer); }}>
          {cur.options.length > 0 && <div className="ob-opts">{cur.options.map((t) => <button type="button" key={t} className="chip reply" onClick={() => send(t)} disabled={!!busy}>{t}</button>)}</div>}
          <div className="ob-input">
            <textarea ref={ta} rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Deine Antwort …" aria-label="Deine Antwort"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (answer.trim()) send(answer); } }} />
            <button className="btn relief" disabled={!answer.trim() || !!busy} aria-label="Antwort senden"><Icon n="send" size={15} /></button>
          </div>
          <div className="ob-row">
            <small className="faint mono">Frage {qa.length + 1} von höchstens {MAX_Q}</small>
            <span className="grow" />
            <button type="button" className="btn ghost small" onClick={() => send('')} disabled={!!busy}>Frage überspringen</button>
            {qa.some((x) => x.a) && <button type="button" className="btn ghost small" onClick={() => summarize(qa)} disabled={!!busy}>Das reicht, fass zusammen</button>}
          </div>
        </form>
      )}
    </div>
  );
}

/* ---------- 4 · Erste App verbinden ---------- */
const DEFAULT_APPS = ['gmail-imap', 'gcal', 'gdrive', 'notion', 'slack', 'imap', 'todoist', 'calendly'];

function ConnectStep({ s, agent }: { s: State; agent?: AgentT }) {
  const o = useOb();
  const [mail, setMail] = useState<CatalogT | null>(null);
  const [busy, setBusy] = useState('');
  const wanted = [...(agent?.box === 'Recruiting' ? ['mandatswerk'] : []), ...(o.profile?.apps ?? []), ...DEFAULT_APPS];
  const ids = [...new Set(wanted)].filter((id) => s.catalog.some((e) => e.id === id && !e.soon)).slice(0, 8);
  const tips = new Set(o.profile?.apps ?? []);
  /* Was in diesem Schritt neu verbunden wird, bekommt der erste Agent gleich freigegeben. */
  const before = useRef(new Set(s.connectors.map((c) => c.id)));
  const granted = useRef(new Set<string>());
  useEffect(() => {
    if (!agent) return;
    const fresh = s.connectors.filter((c) => !before.current.has(c.id) && !agent.connectors.includes(c.id) && !granted.current.has(c.id));
    if (!fresh.length) return;
    fresh.forEach((c) => granted.current.add(c.id));
    void act(call('PATCH', `/agents/${agent.id}`, { connectors: [...agent.connectors, ...fresh.map((c) => c.id)] }));
  }, [s.connectors, agent]);
  useEffect(() => {
    const f = (e: MessageEvent) => { if (e.origin === location.origin && e.data?.type === 'teamwerk-oauth' && e.data.ok) toast(`Verbunden${agent ? `. ${agent.name} darf es jetzt benutzen.` : '.'}`); };
    addEventListener('message', f); return () => removeEventListener('message', f);
  }, []);

  const pick = async (e: CatalogT) => {
    if (e.auth === 'google' || e.auth === 'composio') return popup(() => call<{ url: string }>('POST', '/connectors', { catalogId: e.id }));
    if (e.auth === 'mailbox') return setMail(e);
    if (e.auth === 'app' || e.auth === 'fields') { toast(`${e.name} braucht eine eigene App. Das richtest du unter Verbindungen ein.`); return go('connections'); }
    setBusy(e.id);
    const con = await act(call<ConnectorT>('POST', '/connectors', { catalogId: e.id }));
    setBusy('');
    if (!con) return;
    if (con.status === 'login') await login(con);
    else if (ready(con)) toast(`${e.name} ist verbunden.`);
  };
  const conOf = (id: string) => s.connectors.find((c) => c.catalogId === id);

  return (
    <div className="ob-body ob-apps">
      {mail ? (
        <MailForm entry={mail} done={() => setMail(null)} cancel={() => setMail(null)} />
      ) : (
        <div className="ob-grid">
          {ids.map((id) => {
            const e = s.catalog.find((x) => x.id === id)!;
            const con = conOf(id);
            const st = con ? (ready(con) ? 'ok' : 'login') : '';
            return (
              <button key={id} className={'ob-app' + (st ? ' ' + st : '')} disabled={busy === id} title={e.does}
                onClick={() => (con && !ready(con) && con.status === 'login' ? login(con) : con && ready(con) ? null : pick(e))}>
                <Glyph name={e.name} tone="slate" logo={e.id} />
                <span className="grow"><b>{e.name}</b><small>{st === 'ok' ? 'verbunden' : st === 'login' ? 'Anmeldung fehlt' : <>{tips.has(id) && <em className="ob-tip">passt zu dir</em>}{e.short}</>}</small></span>
                {busy === id ? <i className="spin" /> : st === 'ok' ? <Icon n="check" size={15} /> : <Icon n="plus" size={15} />}
              </button>
            );
          })}
        </div>
      )}
      <div className="ob-row">
        <small className="faint">{s.catalog.length} Dienste insgesamt, von Stripe bis Canva.</small>
        <span className="grow" />
        <button className="btn ghost small" onClick={() => go('connections')}>Alle Verbindungen<Icon n="arrow" size={13} /></button>
      </div>
    </div>
  );
}

/* ---------- 5 · Erste Automation ---------- */
const KINDS = [{ value: 'weekdays', label: 'Werktags' }, { value: 'daily', label: 'Täglich' }, { value: 'weekly', label: 'Einmal pro Woche' }, { value: 'monthly', label: 'Am Monatsletzten' }];
const GENERIC: Auto[] = [
  { name: 'Branchen-News am Morgen', kind: 'weekdays', weekday: 1, time: '07:00', prompt: 'Fasse die wichtigsten Neuigkeiten aus meiner Branche seit gestern in höchstens fünf Punkten zusammen, jeweils mit Quelle.' },
  { name: 'Wochenplan', kind: 'weekly', weekday: 1, time: '08:00', prompt: 'Schlag mir die drei wichtigsten Aufgaben für diese Woche vor, passend zu dem, was du über mich weißt, und sag kurz, warum.' },
  { name: 'Wochenrückblick', kind: 'weekly', weekday: 5, time: '16:00', prompt: 'Fasse zusammen, was diese Woche erledigt wurde, was offen ist und was nächste Woche ansteht.' },
];

function RoutineStep({ s, agent }: { s: State; agent: AgentT }) {
  const o = useOb();
  const ideas = [...(o.profile?.automations ?? []).map((a) => ({ ...a, mine: true })), ...GENERIC.map((a) => ({ ...a, mine: false }))].slice(0, 4);
  const [f, setF] = useState<Auto & { agentId: string }>({ ...ideas[0], agentId: agent.id });
  const [picked, setPicked] = useState(ideas[0]?.name ?? '');
  const [made, setMade] = useState<RoutineT | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const live = made ? s.routines.find((r) => r.id === made.id) ?? made : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!f.name.trim() || !f.prompt.trim() || !f.time || busy) return;
    setBusy(true);
    const r = await act(call<RoutineT>('POST', '/routines', { name: f.name.trim(), agentId: f.agentId, kind: f.kind, weekday: f.weekday, time: f.time, prompt: f.prompt.trim() }));
    setBusy(false);
    if (r) { setMade(r); markDone('routine'); }
  };
  const tryNow = async () => {
    if (!live || busy) return;
    setBusy(true);
    const r = await act(call('POST', `/routines/${live.id}/run`));
    setBusy(false);
    if (r) { setOb({ hidden: true }); go('a/' + live.agentId); }
  };

  if (live) return (
    <div className="ob-body ob-made">
      <span className="ob-made-ic"><Icon n="check" size={18} /></span>
      <div className="grow"><b>{live.name}</b><small>{cadence(live)}{live.nextAt ? ` · nächster Lauf ${when(live.nextAt)}` : ''}</small></div>
      <button className="btn ghost small" onClick={tryNow} disabled={busy}>{busy ? <i className="spin" /> : <Icon n="play" size={13} />}Jetzt einmal ausprobieren</button>
    </div>
  );

  return (
    <form className="ob-body ob-routine" onSubmit={submit}>
      <div className="ob-ideas">
        {ideas.map((x) => (
          <button type="button" key={x.name} className={'ob-idea-card' + (picked === x.name ? ' on' : '')} onClick={() => { setPicked(x.name); setF({ ...x, agentId: f.agentId }); }}>
            <b>{x.name}</b>
            <small>{x.mine && <em className="ob-tip">für dich</em>}{x.kind === 'weekly' ? `${DAYS[x.weekday % 7]}s` : KINDS.find((k) => k.value === x.kind)?.label} · {x.time}</small>
          </button>
        ))}
      </div>
      <label className="ob-label">Name<input value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={80} /></label>
      <label className="ob-label">Auftrag<textarea rows={3} value={f.prompt} onChange={(e) => set('prompt', e.target.value)} /></label>
      <div className="ob-when">
        <div className="ob-label">Wer<Select label="Agent" value={f.agentId} options={s.agents.map((a) => ({ value: a.id, label: a.name }))} onChange={(v) => set('agentId', v)} /></div>
        <div className="ob-label">Wann<Select label="Rhythmus" value={f.kind} options={KINDS} onChange={(v) => set('kind', v)} /></div>
        {f.kind === 'weekly' && <div className="ob-label">Tag<Select label="Wochentag" value={String(f.weekday)} options={[1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: String(d), label: DAYS[d % 7] }))} onChange={(v) => set('weekday', Number(v))} /></div>}
        <label className="ob-label">Uhrzeit<input type="time" value={f.time} onChange={(e) => set('time', e.target.value)} /></label>
      </div>
      <div className="ob-row">
        <small className="faint">Du kannst sie unter Automationen jederzeit pausieren oder ändern.</small>
        <span className="grow" />
        <button className="btn relief" disabled={!f.name.trim() || !f.prompt.trim() || !f.time || busy}>{busy ? <i className="spin" /> : <Icon n="clock" size={14} />}Automation anlegen</button>
      </div>
    </form>
  );
}

/* ---------- Seitenleiste ---------- */
export function StartNav({ s, on }: { s: State; on: boolean }) {
  const o = useOb();
  const steps = stepsFor(s);
  const done = steps.filter((x) => isDone(s, o, x)).length;
  const complete = steps.length > 0 && done === steps.length;
  /* Alles erledigt: Eintrag verschwindet, sobald man die Seite verlässt (auf der Seite bleibt er für „Geschafft“ sichtbar). */
  useEffect(() => { if (complete && !on && !o.hidden) setOb({ hidden: true }); }, [complete, on, o.hidden]);
  if (o.hidden || (complete && !on)) return null;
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

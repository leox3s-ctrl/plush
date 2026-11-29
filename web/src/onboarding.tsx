import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { call, DAYS, type State, type AgentT, type CatalogT, type ConnectorT, type ModeT, type RoutineT } from './api';
import { Bot, Icon, TEMPLATES, AppMark } from './ui';
import { go } from './bus';
import { confetti, getPrefs, setPrefs, usePrefs, ACCENTS, askDesktop, chime, type Theme } from './prefs';
import { Glyph, popup, login } from './connections';
import { MailForm } from './mailbox';
import { MODES } from './freiraum';
import { authEnabled, signOut } from './auth';
import { saveSynced, onSynced } from './sync';
import { t, tn } from './i18n';
import './onboarding.css';

/* Einrichtung direkt nach der Registrierung, als eigener Bildschirm vor der App.
   Ablauf: Business (bzw. „Über dich“ für neue Mitglieder) → KI-Anbieter (nur wenn noch keiner läuft) →
   Vorschläge (server/onboarding.ts) → Einstellungen → Übernehmen.
   Der Stand liegt pro Mitglied auf dem Server (sync.ts), ein Neuladen macht dort weiter, wo man war. */

type Biz = { company: string; industry: string; about: string; size: string; website: string; focus: string[]; tools: string[]; name: string; role: string; pain: string };
type NewAgent = { name: string; role: string; instructions: string; why: string; starters: string[]; color: string };
type Auto = { name: string; agent: string; kind: string; weekday: number; time: string; prompt: string; why: string };
type Plan = { summary: string; agents: NewAgent[]; drop: string[]; automations: Auto[]; tips: { agent: string; text: string }[]; apps: string[]; mode: ModeT; pages: Record<string, string>; fallback?: boolean };
type Pick = { agents: string[]; drop: string[]; autos: string[]; mode?: ModeT };
type Scope = 'team' | 'me';
type StepId = 'business' | 'provider' | 'plan' | 'settings' | 'finish';
type ObState = {
  setup?: 'done'; scope?: Scope; step?: StepId; biz?: Biz; plan?: Plan; planKey?: string; pick?: Pick;
  /** Felder des früheren In-App-Onboardings: wer die schon hat, war vor der Umstellung da und wird nicht nachträglich eingerichtet. */
  seen?: boolean; hidden?: boolean; done?: string[];
};

const KEY = 'tw-onboarding-v2';
let ob: ObState = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') ?? {}; } catch { return {}; } })();
const subs = new Set<() => void>();
function setOb(p: Partial<ObState>) { ob = { ...ob, ...p }; saveSynced(KEY, ob); subs.forEach((f) => f()); }
onSynced(KEY, (v) => { ob = v && typeof v === 'object' ? (v as ObState) : {}; subs.forEach((f) => f()); });
const useOb = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => ob);
const legacy = (o: ObState) => !!(o.seen || o.hidden || o.done?.length);

/** true, solange dieses Mitglied die Einrichtung noch nicht abgeschlossen (oder auf später verschoben) hat. */
export function useSetupNeeded(s: State | null) {
  const o = useOb();
  return !!s && o.setup !== 'done' && !legacy(o);
}
/** Einrichtung noch einmal durchgehen (⌘K › Einrichtung). Admins bekommen wieder die Team-Einrichtung; die bisherigen Angaben bleiben vorausgefüllt. */
export const restartSetup = (s: State) => setOb({ setup: undefined, seen: undefined, hidden: undefined, done: undefined, scope: s.me.role !== 'member' ? 'team' : 'me', step: 'business' });

const UNNAMED = ['Mein Team', 'Plush', 'Plüsch', 'Teamwerk'];
/* Seitentitel im Wissen: in der jeweiligen Sprache angelegt, gefunden wird auch die deutsche Fassung. */
const ABOUT = t('Über uns');
const isAbout = (title: string) => title === ABOUT || title === 'Über uns';
const vars = (v: Record<string, string | number>) => v as CSSProperties;
const ready = (c: ConnectorT) => (c.status ?? 'ready') === 'ready';
const emptyBiz = (s: State): Biz => ({ company: UNNAMED.includes(s.settings.workspace) ? '' : s.settings.workspace, industry: '', about: '', size: '', website: '', focus: [], tools: [], name: s.me.name || getPrefs().name, role: '', pain: '' });

const INDUSTRIES = ['Agentur & Beratung', 'Handwerk', 'Handel & E-Commerce', 'Personal & Recruiting', 'IT & Software', 'Immobilien', 'Gesundheit & Pflege', 'Gastro & Tourismus', 'Industrie & Produktion', 'Finanzen & Recht', 'Bildung & Coaching'];
const SIZES = ['Nur ich', '2–10', '11–50', '51–250', 'über 250'];
const FOCUS = ['Vertrieb & Akquise', 'Marketing & Social Media', 'Kundenservice', 'Angebote & Rechnungen', 'Recruiting', 'Recherche & Markt', 'Organisation & Termine', 'Auswertungen & Berichte'];
const TOOLS = ['gmail-imap', 'imap', 'gcal', 'gdrive', 'notion', 'slack', 'pipedrive', 'todoist', 'asana', 'clickup', 'monday', 'trello', 'airtable', 'stripe', 'qonto', 'linkedin', 'canva', 'wordpress', 'calendly', 'zoom', 'mandatswerk'];
const DEFAULT_APPS = ['gmail-imap', 'gcal', 'gdrive', 'notion', 'slack', 'imap'];

/* ---------- Bildschirm ---------- */
export function Setup({ s }: { s: State }) {
  const o = useOb();
  const admin = s.me.role !== 'member';
  /* Team-Einrichtung nur für Admins, solange das Team noch nicht beschrieben ist; alle anderen richten nur sich selbst ein. */
  const scope: Scope = o.scope ?? (admin && (UNNAMED.includes(s.settings.workspace) || !s.pages.some((p) => p.title === ABOUT && p.body.trim())) ? 'team' : 'me');
  useEffect(() => { if (!o.scope) setOb({ scope }); }, []);
  const biz = o.biz ?? emptyBiz(s);

  /* KI-Anbieter: Schritt nur, wenn die Verbindung nicht schon steht (bei gehosteten Instanzen richten wir sie vorab ein). */
  const [prov, setProv] = useState<'?' | 'ok' | 'bad'>(admin ? '?' : 'ok');
  useEffect(() => { if (admin) call<{ ok: boolean }>('GET', '/provider/status').then((r) => setProv(r.ok ? 'ok' : 'bad'), () => setProv('bad')); }, []);

  const steps: { id: StepId; label: string }[] = [
    { id: 'business', label: scope === 'team' ? t('Business') : t('Über dich') },
    ...(admin && prov !== 'ok' ? [{ id: 'provider' as StepId, label: t('KI') }] : []),
    { id: 'plan', label: t('Vorschläge') },
    { id: 'settings', label: t('Einstellungen') },
  ];
  const cur: StepId = o.step && (o.step === 'finish' || steps.some((x) => x.id === o.step)) ? o.step : o.step === 'provider' ? 'plan' : 'business';
  const i = steps.findIndex((x) => x.id === cur);
  const to = (id: StepId) => { setOb({ step: id }); document.querySelector('.su')?.scrollTo({ top: 0 }); };
  const next = () => to(steps[i + 1]?.id ?? 'finish');
  const back = () => i > 0 && to(steps[i - 1].id);
  const later = () => { setOb({ setup: 'done' }); go(chiefRoute(s)); };

  let body: ReactNode;
  if (cur === 'business') body = <BusinessStep s={s} scope={scope} biz={biz} next={next} />;
  else if (cur === 'provider') body = <ProviderStep s={s} next={next} back={back} />;
  else if (cur === 'plan') body = <PlanStep s={s} scope={scope} biz={biz} next={next} back={back} />;
  else if (cur === 'settings') body = <SettingsStep s={s} scope={scope} admin={admin} next={next} back={back} />;
  else body = <FinishStep s={s} scope={scope} admin={admin} />;

  return (
    <div className="su">
      <header className="su-top">
        <div className="su-brand"><AppMark size={28} /><span>{t('Plush')}</span></div>
        {cur !== 'finish' && (
          <ol className="su-steps" aria-label={t('Schritt {n} von {m}', { n: i + 1, m: steps.length })}>
            {steps.map((x, k) => (
              <li key={x.id} className={(k === i ? 'on' : '') + (k < i ? ' done' : '')} aria-current={k === i ? 'step' : undefined}>
                <span>{x.label}{k < i && <span className="sr-only"> ({t('erledigt')})</span>}</span>
              </li>
            ))}
          </ol>
        )}
        <span className="grow" />
        {cur !== 'finish' && <button className="su-link" onClick={later} title={t('Du findest die Einrichtung jederzeit mit ⌘K')}>{t('Später einrichten')}</button>}
        {authEnabled && <button className="su-link" onClick={() => void signOut()}>{t('Abmelden')}</button>}
      </header>
      <div className={'su-body' + (cur === 'finish' ? ' end' : cur === 'business' ? ' solo' : ' wide')}>
        <main className="su-main" key={cur}>{body}</main>
      </div>
    </div>
  );
}
const chiefRoute = (s: State) => { const c = s.agents.find((a) => a.isChief); return c ? 'a/' + c.id : 'chats'; };

function Head({ kicker, title, sub }: { kicker: string; title: ReactNode; sub?: ReactNode }) {
  return <div className="su-head"><small>{kicker}</small><h1>{title}</h1>{sub && <p>{sub}</p>}</div>;
}
function Foot({ back, children, note }: { back?: () => void; children: ReactNode; note?: ReactNode }) {
  return <div className="su-foot">{back ? <button type="button" className="btn ghost" onClick={back}>{t('Zurück')}</button> : null}<span className="grow">{note}</span>{children}</div>;
}
function Chips({ label, options, value, onChange, multi }: { label: string; options: { id: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; multi?: boolean }) {
  return (
    <div className="su-chips" role="group" aria-label={label}>
      {options.map((x) => {
        const on = value.includes(x.id);
        return <button type="button" key={x.id} aria-pressed={on} className={'su-chip' + (on ? ' on' : '')}
          onClick={() => onChange(multi ? (on ? value.filter((v) => v !== x.id) : [...value, x.id]) : on ? [] : [x.id])}>{multi && <i aria-hidden="true">{on ? <Icon n="check" size={11} /> : null}</i>}{x.label}</button>;
      })}
    </div>
  );
}
/** Übersetzter Satz mit einem hervorgehobenen Namen: t('… {company} …', { company: '§' }) und der Name kommt fett an die Stelle. */
const withBold = (text: string, value: string): ReactNode => text.split('§').map((x, k) => (k ? [<b key={k}>{value}</b>, x] : x));
const opts = (l: string[]) => l.map((x) => ({ id: x, label: t(x) }));

/* ---------- 1 · Business bzw. Über dich: eine Frage pro Bildschirm ----------
   Die Koordination stellt die Fragen, unten steht dein Team auf der Bühne. Einzelauswahl geht nach dem Tippen
   von selbst weiter, Enter auch. Wer zu einem Schwerpunkt passt, hüpft beim Antippen auf die Bühne. */
type Ask = { id: string; ask: ReactNode; hint?: string; ok: boolean; body: ReactNode; cta?: string };
const tplFor = (focus: string) => (FOCUS_TPL[focus] ?? []).map((n) => TEMPLATES.find((x) => x.key === n)).filter((x): x is (typeof TEMPLATES)[number] => !!x);

function BusinessStep({ s, scope, biz, next }: { s: State; scope: Scope; biz: Biz; next: () => void }) {
  const [f, setF] = useState<Biz>(biz);
  const set = <K extends keyof Biz>(k: K, v: Biz[K]) => setF((x) => ({ ...x, [k]: v }));
  const team = scope === 'team';
  const [custom, setCustom] = useState(!!f.industry && !INDUSTRIES.includes(f.industry));
  const [q, setQ] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [site, setSite] = useState(!!f.website);
  const auto = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(auto.current), []);
  const chief = s.agents.find((a) => a.isChief) ?? s.agents[0];
  const co = f.company.trim() || t('ihr');
  const tools = TOOLS.map((id) => s.catalog.find((e) => e.id === id && !e.soon)).filter((e): e is CatalogT => !!e);

  const done = () => { setOb({ biz: { ...f, company: f.company.trim(), about: f.about.trim(), website: f.website.trim(), name: f.name.trim(), role: f.role.trim(), pain: f.pain.trim() } }); next(); };
  const tile = (on: boolean, label: ReactNode, onClick: () => void, key: string, extra?: ReactNode) => (
    <button type="button" key={key} aria-pressed={on} className={'su-tile' + (on ? ' on' : '')} onClick={onClick}>{extra}<span>{typeof label === 'string' ? t(label) : label}</span>{on && <i className="su-tick" aria-hidden="true"><Icon n="check" size={11} /></i>}</button>
  );
  const pickOne = (k: 'industry' | 'size', v: string) => { set(k, v); clearTimeout(auto.current); auto.current = setTimeout(() => go1(1), 260); };
  const focusTiles = (
    <div className="su-tiles wide">
      {FOCUS.map((x) => { const on = f.focus.includes(x); const tp = tplFor(x)[0];
        return tile(on, x, () => set('focus', on ? f.focus.filter((v) => v !== x) : [...f.focus, x]), x, tp && team ? <span className="su-tile-bot"><Bot color={tp.color} seed={tp.key} size={26} /></span> : undefined); })}
    </div>
  );
  const toolTiles = (
    <div className="su-tiles tools">
      {tools.map((e) => { const on = f.tools.includes(e.id); return tile(on, e.name, () => set('tools', on ? f.tools.filter((v) => v !== e.id) : [...f.tools, e.id]), e.id, <Glyph name={e.name} tone="slate" logo={e.id} />); })}
    </div>
  );

  const asks: Ask[] = team ? [
    { id: 'company', ask: <>{t('Schön, dass du da bist.')}<br />{t('Wie heißt euer Business?')}</>, hint: t('So heißt dann auch euer Arbeitsbereich.'), ok: !!f.company.trim(), body: <>
      <input className="su-big" aria-label={t('Firma oder Projekt')} value={f.company} onChange={(e) => set('company', e.target.value)} placeholder={t('Firma oder Projekt')} maxLength={60} autoFocus />
      {site ? <input aria-label={t('Website')} value={f.website} onChange={(e) => set('website', e.target.value)} placeholder={t('beispiel.de')} maxLength={200} inputMode="url" autoFocus />
        : <button type="button" className="su-link" onClick={() => setSite(true)}><Icon n="plus" size={13} />{t('Website angeben')}</button>}
    </> },
    { id: 'industry', ask: withBold(t('In welcher Branche ist {company} unterwegs?', { company: '§' }), co), ok: !!f.industry.trim(), body: <>
      <div className="su-tiles">
        {INDUSTRIES.map((x) => tile(!custom && f.industry === x, x, () => { setCustom(false); pickOne('industry', x); }, x))}
        {tile(custom, t('Andere'), () => { setCustom(true); set('industry', ''); }, '__other')}
      </div>
      {custom && <input aria-label={t('Deine Branche')} value={f.industry} onChange={(e) => set('industry', e.target.value)} placeholder={t('Deine Branche')} maxLength={60} autoFocus />}
    </> },
    { id: 'about', ask: withBold(t('Was macht {company} genau?', { company: '§' }), co), hint: t('Zwei, drei Sätze: was ihr anbietet, für wen und was euch ausmacht. Daraus lernt dein Team euch kennen.'), ok: f.about.trim().length >= 10, body:
      <textarea className="su-big" aria-label={t('Was macht ihr?')} rows={4} value={f.about} onChange={(e) => set('about', e.target.value)} maxLength={1500} placeholder={t('Wir bauen …')} autoFocus
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } }} /> },
    { id: 'size', ask: t('Wie viele seid ihr?'), ok: true, body: <div className="su-tiles">{SIZES.map((x) => tile(f.size === x, x, () => pickOne('size', x), x))}</div> },
    { id: 'focus', ask: t('Wobei soll dein Team helfen?'), hint: t('Tipp alles an, was passt. Wer dafür infrage kommt, stellt sich unten schon mal auf.'), ok: true, body: focusTiles },
    { id: 'tools', ask: t('Womit arbeitet ihr schon?'), hint: t('Optional. Hilft uns, passende Apps vorzuschlagen.'), ok: true, body: toolTiles, cta: t('Vorschläge ansehen') },
  ] : [
    { id: 'me', ask: f.name.trim() ? t('Hi {name}! Was machst du im Team?', { name: f.name.trim().split(' ')[0] }) : t('Hi! Was machst du im Team?'), hint: t('Damit dir das Team von {name} richtig zuarbeitet.', { name: s.settings.workspace }), ok: !!f.role.trim() || !!f.name.trim(), body: <>
      {s.me.id && <input aria-label={t('Dein Name')} value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={40} placeholder={t('Dein Vorname')} />}
      <input className="su-big" aria-label={t('Deine Rolle')} value={f.role} onChange={(e) => set('role', e.target.value)} maxLength={120} placeholder={t('z. B. Vertrieb, Teamleitung')} autoFocus />
    </> },
    { id: 'focus', ask: t('Wobei soll dir das Team helfen?'), hint: t('Tipp alles an, was passt.'), ok: true, body: focusTiles },
    { id: 'pain', ask: t('Was kostet dich gerade am meisten Zeit?'), hint: t('Optional, aber je konkreter, desto besser die Vorschläge.'), ok: true, body:
      <textarea className="su-big" aria-label={t('Was kostet dich Zeit?')} rows={3} value={f.pain} onChange={(e) => set('pain', e.target.value)} maxLength={800} placeholder={t('z. B. Angebote schreiben, Mails sortieren')} autoFocus /> },
    { id: 'tools', ask: t('Womit arbeitest du?'), hint: t('Optional.'), ok: !!f.role.trim() || f.focus.length > 0, body: toolTiles, cta: t('Vorschläge ansehen') },
  ];
  const cur = asks[Math.min(q, asks.length - 1)];
  const last = q >= asks.length - 1;
  function go1(d: 1 | -1) { setDir(d); setQ((n) => Math.max(0, Math.min(asks.length - 1, n + d))); }
  const submit = (e: FormEvent) => { e.preventDefault(); if (!cur.ok) return; if (last) done(); else go1(1); };

  return (
    <form className="su-q" onSubmit={submit}>
      <div className="su-q-bar" role="progressbar" aria-label={t('Fragen')} aria-valuemin={1} aria-valuemax={asks.length} aria-valuenow={q + 1}>
        {asks.map((x, k) => <i key={x.id} className={k < q ? 'done' : k === q ? 'on' : ''} />)}
      </div>
      <div className={'su-q-in ' + (dir > 0 ? 'fwd' : 'back')} key={cur.id}>
        {chief && <div className="su-asker"><span className="su-asker-bot"><Bot color={chief.color} seed={chief.id} size={44} /></span><small>{t('{name} fragt', { name: chief.name })}</small></div>}
        <h1 className="su-ask">{cur.ask}</h1>
        {cur.hint && <p className="su-ask-hint">{cur.hint}</p>}
        <div className="su-answer">{cur.body}</div>
      </div>
      <div className="su-q-foot">
        {q > 0 ? <button type="button" className="su-link" onClick={() => go1(-1)}><Icon n="chevl" size={13} />{t('Zurück')}</button> : <small className="faint"><Icon n="lock" size={12} /> {t('Angelegt wird erst auf dein Ja.')}</small>}
        <span className="grow" />
        <button className="btn shine su-next" disabled={!cur.ok}>{cur.cta ?? t('Weiter')}<Icon n="arrow" size={14} /></button>
      </div>
      <Floor s={s} team={team} biz={f} />
    </form>
  );
}

/** Bühne unter den Fragen: Schild mit dem Namen, das Team, und wer zu den Schwerpunkten dazukommen kann. */
function Floor({ s, team, biz }: { s: State; team: boolean; biz: Biz }) {
  const names = new Set(s.agents.map((a) => a.name));
  const here = [...s.agents].sort((a, b) => Number(!a.isChief) - Number(!b.isChief)).slice(0, 6);
  const extra = team ? [...new Set(biz.focus.flatMap((x) => FOCUS_TPL[x] ?? []))].map((n) => TEMPLATES.find((x) => x.key === n)).filter((x): x is (typeof TEMPLATES)[number] => !!x && !names.has(x.name)).slice(0, 5) : [];
  const name = team ? biz.company.trim() : biz.name.trim();
  return (
    <div className="su-floor" aria-label={t('Dein Team')}>
      <div className={'su-sign' + (name ? '' : ' is-empty')}>{name || (team ? t('Euer Team') : t('Dein Team'))}{team && biz.industry && <small>{t(biz.industry)}</small>}</div>
      <ul>
        {here.map((a) => <li key={a.id}><Bot color={a.color} seed={a.id} size={52} /><span>{a.name}</span></li>)}
        {extra.map((x) => <li key={x.key} className="joins"><Bot color={x.color} seed={x.key} size={52} /><span>{x.name}</span><em>{t('kommt dazu')}</em></li>)}
      </ul>
    </div>
  );
}

/* ---------- 2 · KI-Anbieter: Claude-Abo oder API-Key (nur, wenn noch keiner läuft) ---------- */
function ProviderStep({ s, next, back }: { s: State; next: () => void; back: () => void }) {
  const p = s.settings;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  // Weitere Teams auf einem geteilten Server: nur eigener API-Key (kein Claude-Abo).
  const [kind, setKind] = useState<'abo' | 'apikey'>(p.provider === 'apikey' || p.apiKeyOnly ? 'apikey' : 'abo');
  // Selbst gehostet (Docker) gibt es keine Claude-Code-Anmeldung im Container: immer der Token aus `claude setup-token`.
  const [where, setWhere] = useState<'local' | 'server'>(p.selfhost ? 'server' : p.provider === 'token' ? 'server' : p.provider === 'subscription' ? 'local' : local ? 'local' : 'server');
  const [secret, setSecret] = useState('');
  const [test, setTest] = useState<{ ok: boolean; model: string; error: string } | 'run' | null>(null);
  const provider = kind === 'apikey' ? 'apikey' : where === 'server' ? 'token' : 'subscription';
  const stored = provider === 'apikey' ? p.hasApiKey : provider === 'token' ? p.hasToken : true;
  const tail = provider === 'apikey' ? p.apiKeyTail : p.tokenTail;
  const canGo = stored || !!secret.trim();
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
      if (r.ok) auto.current = setTimeout(next, 900);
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
    <form className="su-card" onSubmit={connect}>
      <Head kicker={t('Damit deine Agenten denken können')} title={t('Verbinde deinen KI-Anbieter')} sub={p.apiKeyOnly ? t('Plush arbeitet mit Claude. Dein Team läuft mit deinem eigenen API-Key von Anthropic, abgerechnet pro Nutzung. Die Vorschläge im nächsten Schritt brauchen ihn schon.') : t('Plush arbeitet mit Claude. Nutze dein Abo oder einen API-Key. Die Vorschläge im nächsten Schritt brauchen das schon.')} />
      {!p.apiKeyOnly && card('abo', 'laptop', t('Claude-Abo'), t('Pro oder Max, ohne Zusatzkosten pro Auftrag.'), <>
        {!p.selfhost && <div className="cx-seg ob-seg" role="radiogroup" aria-label={t('Wo läuft Plush?')}>
          <button type="button" role="radio" aria-checked={where === 'local'} className={where === 'local' ? 'on' : ''} onClick={() => { setWhere('local'); setTest(null); }}>{t('Auf diesem Rechner')}</button>
          <button type="button" role="radio" aria-checked={where === 'server'} className={where === 'server' ? 'on' : ''} onClick={() => { setWhere('server'); setTest(null); }}>{t('Auf einem Server')}</button>
        </div>}
        {where === 'local'
          ? <p className="ob-note">{t('Nutzt die Anmeldung von Claude Code auf diesem Rechner. Nichts einzutragen, einfach testen.')}</p>
          : <>
            <p className="ob-note">{t('Führ auf deinem Rechner {cmd} aus und füg den Token hier ein.', { cmd: '§' }).split('§').map((x, k) => (k ? [<code key={k}>claude setup-token</code>, x] : x))}</p>
            <input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={p.hasToken ? t('Gespeichert {tail} · neuen Token einfügen', { tail }) : t('Abo-Token einfügen')} aria-label={t('Abo-Token')} />
          </>}
      </>)}
      {card('apikey', 'key', t('Anthropic API-Key'), t('Abrechnung pro Token über die Anthropic Console.'), <>
        <input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={p.hasApiKey ? t('Gespeichert {tail} · neuen Key einfügen', { tail }) : 'sk-ant-…'} aria-label={t('API-Key')} />
        <p className="ob-note">{t('Einen Key bekommst du unter {link}.', { link: '§' }).split('§').map((x, k) => (k ? [<a key={k} href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a>, x] : x))}</p>
      </>)}
      {test && test !== 'run' && <p className={'ob-result ' + (test.ok ? 'ok' : 'bad')}><Icon n={test.ok ? 'check' : 'x'} size={14} />{test.ok ? t('Verbunden · {model}', { model: test.model }) : test.error || t('Keine Antwort erhalten.')}</p>}
      <Foot back={back} note={<small className="faint"><Icon n="lock" size={12} /> {t('Schlüssel bleiben auf dem Server.')}</small>}>
        <button type="button" className="btn ghost" onClick={next}>{t('Überspringen')}</button>
        <button className="btn shine" disabled={!canGo || test === 'run'}>{test === 'run' ? <><i className="spin" />{t('Prüft …')}</> : <>{t('Verbinden und testen')}<Icon n="play" size={13} /></>}</button>
      </Foot>
    </form>
  );
}

/* ---------- 3 · Vorschläge ---------- */
/** Ohne KI (Anbieter fehlt oder Fehler): Vorschläge aus den Vorlagen, passend zu den gewählten Schwerpunkten. */
const FOCUS_TPL: Record<string, string[]> = {
  'Vertrieb & Akquise': ['Angebote'], 'Marketing & Social Media': ['Social Media', 'SEO'], 'Kundenservice': ['Support'], 'Angebote & Rechnungen': ['Angebote', 'Rechnungen'],
  'Recruiting': ['Recruiting'], 'Recherche & Markt': ['Marktbeobachtung'], 'Organisation & Termine': ['Assistenz'], 'Auswertungen & Berichte': ['Analyse'],
};
function fallbackPlan(s: State, scope: Scope, biz: Biz): Plan {
  const chief = s.agents.find((a) => a.isChief)?.name ?? 'Koordination';
  const names = new Set(s.agents.map((a) => a.name));
  const tpl = scope === 'me' ? [] : [...new Set((biz.focus.length ? biz.focus : ['Organisation & Termine', 'Recherche & Markt']).flatMap((f) => FOCUS_TPL[f] ?? []))]
    .map((n) => TEMPLATES.find((x) => x.key === n)!).filter((x) => x && !names.has(x.name)).slice(0, 4);
  const agents: NewAgent[] = tpl.map((x) => ({ name: x.name, role: x.role, instructions: x.instructions, starters: x.starters, color: x.color, why: t('Passt zu deinem Schwerpunkt.') }));
  const lead = agents[0]?.name ?? chief;
  return {
    summary: scope === 'team' ? (biz.company ? t('Für {company} haben wir Agenten aus unseren Vorlagen zusammengestellt, passend zu euren Schwerpunkten.', { company: biz.company }) : t('Für euch haben wir Agenten aus unseren Vorlagen zusammengestellt, passend zu euren Schwerpunkten.')) : t('Hier sind ein paar Ideen, wie du mit dem Team startest.'),
    agents, drop: [], fallback: true,
    automations: [
      { name: t('Branchen-News am Morgen'), agent: s.agents.find((a) => a.name === 'Recherche' || a.name === 'Research')?.name ?? chief, kind: 'weekdays', weekday: 1, time: '07:30', prompt: t('Fasse die wichtigsten Neuigkeiten aus meiner Branche seit gestern in höchstens fünf Punkten zusammen, jeweils mit Quelle.'), why: t('Du startest informiert in den Tag.') },
      { name: t('Wochenplan'), agent: chief, kind: 'weekly', weekday: 1, time: '08:00', prompt: t('Schlag mir die drei wichtigsten Aufgaben für diese Woche vor, passend zu dem, was du über uns weißt, und sag kurz, warum.'), why: t('Ein klarer Fokus zum Wochenstart.') },
    ],
    tips: [...agents.flatMap((a) => a.starters.slice(0, 1).map((text) => ({ agent: a.name, text }))), { agent: chief, text: t('Was kannst du für mich übernehmen?') }].slice(0, 3),
    apps: biz.tools.filter((id) => s.catalog.some((e) => e.id === id)).slice(0, 5),
    mode: 'edits', pages: {},
  };
}
const toolNames = (s: State, ids: string[]) => ids.map((id) => s.catalog.find((e) => e.id === id)?.name ?? id);
const cadenceOf = (a: { kind: string; weekday: number; time: string }) => `${a.kind === 'weekly' ? DAYS[a.weekday % 7] + 's' : a.kind === 'daily' ? t('Täglich') : a.kind === 'monthly' ? t('Am Monatsletzten') : t('Werktags')} · ${a.time}`;
const LOADING = [t('Schaue mir euer Business an …'), t('Suche Aufgaben, die sich wiederholen …'), t('Stelle passende Agenten zusammen …'), t('Plane erste Automationen …')];

function PlanStep({ s, scope, biz, next, back }: { s: State; scope: Scope; biz: Biz; next: () => void; back: () => void }) {
  const o = useOb();
  const key = JSON.stringify([scope, biz]);
  const plan = o.planKey === key ? o.plan : undefined;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => { if (!busy) return; const t = setInterval(() => setTick((n) => n + 1), 1800); return () => clearInterval(t); }, [busy]);

  const take = (p: Plan) => setOb({ plan: p, planKey: key, pick: { agents: p.agents.map((a) => a.name), drop: p.drop, autos: p.automations.map((a) => a.name), mode: p.mode } });
  const load = async () => {
    setBusy(true); setErr(''); setTick(0);
    try {
      take(await call<Plan>('POST', '/onboarding/plan', { scope, ...biz, tools: toolNames(s, biz.tools) }));
    } catch (e: any) { setErr(e.message || t('Keine Antwort erhalten.')); } finally { setBusy(false); }
  };
  useEffect(() => { if (!plan) void load(); }, []);

  const lead = (title: ReactNode, sub?: ReactNode) => <Asker s={s} title={title} sub={sub} />;
  if (!plan) return (
    <div className="su-fit">
      {lead(scope === 'team' ? (biz.company ? withBold(t('Ich überlege, wie wir {company} helfen', { company: '§' }), biz.company) : t('Ich überlege, wie wir euch helfen')) : t('Ich überlege, wie wir dir helfen'))}
      {busy && <div className="su-think" aria-live="polite"><span className="su-orbit">{s.agents.slice(0, 5).map((a, k) => <span key={a.id} style={vars({ '--i': k })}><Bot color={a.color} seed={a.id} status="running" size={44} /></span>)}</span><p key={tick}>{LOADING[tick % LOADING.length]}</p></div>}
      {err && (
        <div className="su-err">
          <p><Icon n="x" size={14} />{t('Die Vorschläge kamen nicht zustande: {err}', { err })}</p>
          <div className="su-row"><button className="btn ghost small" onClick={() => void load()}>{t('Nochmal versuchen')}</button><button className="btn small" onClick={() => take(fallbackPlan(s, scope, biz))}>{t('Mit Vorlagen weiter')}</button></div>
        </div>
      )}
      <div className="su-fit-foot"><button type="button" className="su-link" onClick={back}><Icon n="chevl" size={13} />{t('Zurück')}</button></div>
    </div>
  );

  const pick = o.pick ?? { agents: [], drop: [], autos: [] };
  const toggle = (k: 'agents' | 'drop' | 'autos', id: string) => setOb({ pick: { ...pick, [k]: pick[k].includes(id) ? pick[k].filter((x) => x !== id) : [...pick[k], id] } });
  /** Agent steht nach dem Übernehmen zur Verfügung: vorhanden und nicht entfernt, oder neu und abgehakt. */
  const avail = (name: string) => (s.agents.some((a) => a.name === name) && !pick.drop.includes(name)) || pick.agents.includes(name);
  const agentOf = (name: string) => s.agents.find((a) => a.name === name) ?? plan.agents.find((a) => a.name === name);
  const nA = pick.agents.length;
  const nR = pick.autos.filter((x) => { const a = plan.automations.find((y) => y.name === x); return a && avail(a.agent); }).length;
  const drops = plan.drop.map((n) => s.agents.find((a) => a.name === n)).filter((a): a is AgentT => !!a);

  return (
    <div className="su-fit">
      {lead(scope === 'team' ? (biz.company ? withBold(t('Das schlage ich für {company} vor', { company: '§' }), biz.company) : t('Das schlage ich für euch vor')) : t('Das schlage ich dir vor'), <Summary text={plan.summary} />)}

      {plan.agents.length > 0 && (
        <section className="su-sec">
          <h2>{t('Neu im Team')} <em>{t('antippen zum Dazuholen oder Weglassen')}</em></h2>
          <div className="su-ags">
            {plan.agents.map((a) => {
              const on = pick.agents.includes(a.name);
              return (
                <button key={a.name} className={'su-ag' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggle('agents', a.name)}>
                  <span className="su-ag-fig"><Bot color={a.color} seed={a.name} size={52} /></span>
                  <b>{a.name}</b>
                  <span className="su-ag-role">{a.role}</span>
                  {a.why && <small className="su-ag-why">{a.why}</small>}
                  <i className="su-ag-st">{on ? <><Icon n="check" size={12} />{t('Im Team')}</> : <><Icon n="plus" size={12} />{t('Dazuholen')}</>}</i>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {plan.automations.length > 0 && (
        <section className="su-sec">
          <h2>{t('Läuft von allein')}</h2>
          <div className="su-runs2">
            {plan.automations.map((x) => {
              const ok = avail(x.agent);
              const on = ok && pick.autos.includes(x.name);
              const ag = agentOf(x.agent);
              return (
                <button key={x.name} className={'su-run' + (on ? ' on' : '')} aria-pressed={on} disabled={!ok} title={x.prompt} onClick={() => toggle('autos', x.name)}>
                  <i className="su-box" aria-hidden="true">{on && <Icon n="check" size={11} />}</i>
                  <span className="grow"><b>{x.name}</b>
                    <small>{ok ? <>{cadenceOf(x)} · {ag && <Bot color={ag.color} seed={'id' in ag ? ag.id : ag.name} size={14} />}{x.agent}</> : <>{t('Braucht {name}', { name: x.agent })}</>}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {drops.length > 0 && (
        <section className="su-sec su-drops">
          <h2>{t('Passen eher nicht')} <em>{t('noch nie benutzt, angetippt werden sie entfernt')}</em></h2>
          <div className="su-row wrap">
            {drops.map((a) => { const on = pick.drop.includes(a.name); return (
              <button key={a.id} className={'su-dropchip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggle('drop', a.name)}>
                <Bot color={a.color} seed={a.id} size={20} /><span>{a.name}</span><small>{on ? t('wird entfernt') : t('bleibt')}</small>
              </button>
            ); })}
          </div>
        </section>
      )}

      <div className="su-fit-foot">
        <button type="button" className="su-link" onClick={back}><Icon n="chevl" size={13} />{t('Zurück')}</button>
        <button className="su-link" onClick={() => void load()} disabled={busy}>{busy ? <i className="spin" /> : <Icon n="shuffle" size={13} />}{t('Neu vorschlagen')}</button>
        <span className="grow" />
        <small className="su-count">{nA ? tn(nA, '{n} Agent', '{n} Agenten') : t('Keine neuen Agenten')}{nR ? ' · ' + tn(nR, '{n} Automation', '{n} Automationen') : ''}</small>
        <button className="btn shine su-next" onClick={next}>{t('Weiter')}<Icon n="arrow" size={14} /></button>
      </div>
    </div>
  );
}

/** Kopf der späteren Schritte: die Koordination spricht, wie bei den Fragen. */
function Asker({ s, title, sub }: { s: State; title: ReactNode; sub?: ReactNode }) {
  const chief = s.agents.find((a) => a.isChief) ?? s.agents[0];
  return (
    <div className="su-q-in fwd su-lead">
      {chief && <div className="su-asker"><span className="su-asker-bot"><Bot color={chief.color} seed={chief.id} size={40} /></span><small>{chief.name}</small></div>}
      <h1 className="su-ask sm">{title}</h1>
      {sub && <div className="su-ask-hint">{sub}</div>}
    </div>
  );
}
function Summary({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 180;
  return <><p className={'su-sum' + (long && !open ? ' clamp' : '')}>{text}</p>{long && <button type="button" className="su-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t('Weniger') : t('Mehr lesen')}</button>}</>;
}

/* ---------- 4 · Einstellungen ---------- */
function SettingsStep({ s, scope, admin, next, back }: { s: State; scope: Scope; admin: boolean; next: () => void; back: () => void }) {
  const o = useOb();
  const p = usePrefs();
  const plan = o.plan;
  const pick = o.pick ?? { agents: [], drop: [], autos: [] };
  const mode = pick.mode ?? s.settings.mode;
  const team = scope === 'team';
  const perm = typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  const [, force] = useState(0);
  const toggleDesktop = async () => { if (p.desktop) return setPrefs({ desktop: false }); const ok = await askDesktop(); force((n) => n + 1); if (ok) setPrefs({ desktop: true }); };
  const THEMES: [Theme, string, string][] = [['system', 'Wie das System', 'laptop'], ['light', 'Hell', 'sun'], ['dark', 'Dunkel', 'moon']];

  return (
    <div className="su-fit narrow">
      <Asker s={s} title={t('Noch kurz einstellen')} sub={t('Geht alles auch später unter Einstellungen.')} />
      <div className="su-list">
        {admin && team && (
          <div className="su-li col">
            <div className="su-li-t"><b>{t('Freiraum')}</b><small>{t('Was ohne Rückfrage geht')}</small></div>
            <div className="su-free" role="radiogroup" aria-label={t('Freiraum')}>
              {MODES.map((m, k) => (
                <button key={m.id} role="radio" aria-checked={mode === m.id} className={(mode === m.id ? 'on' : '') + (m.id === 'full' ? ' warn' : '')} onClick={() => setOb({ pick: { ...pick, mode: m.id } })}>
                  <span className="fr-level" aria-hidden="true">{[0, 1, 2, 3].map((x) => <i key={x} className={x <= k ? 'on' : ''} />)}</span>{m.label}
                </button>
              ))}
            </div>
            <p className="su-li-note">{MODES.find((m) => m.id === mode)?.short}{plan?.mode === mode && <em className="su-rec">{t('empfohlen')}</em>}</p>
          </div>
        )}
        {admin && <AppsSection s={s} want={[...(plan?.apps ?? []), ...(o.biz?.tools ?? [])]} />}
        <div className="su-li">
          <div className="su-li-t"><b>{t('Aussehen')}</b></div>
          <div className="su-row wrap su-li-c">
            <div className="cx-seg" role="radiogroup" aria-label={t('Farbschema')}>
              {THEMES.map(([id, label, icon]) => <button key={id} role="radio" aria-checked={p.theme === id} className={p.theme === id ? 'on' : ''} onClick={() => setPrefs({ theme: id })}><Icon n={icon} size={13} />{label}</button>)}
            </div>
            <div className="su-swatches" role="radiogroup" aria-label={t('Akzentfarbe')}>
              {ACCENTS.map((a) => <button key={a.id} role="radio" aria-checked={p.accent === a.id} title={a.label} aria-label={a.label} className={p.accent === a.id ? 'on' : ''} style={vars({ '--sw': a.hex })} onClick={() => setPrefs({ accent: a.id })} />)}
            </div>
          </div>
        </div>
        <div className="su-li">
          <div className="su-li-t"><b>{t('Mitteilungen')}</b>{perm === 'denied' && <small>{t('Im Browser blockiert')}</small>}</div>
          <div className="su-row wrap su-li-c">
            <button className={'su-tg' + (p.desktop && perm === 'granted' ? ' on' : '')} aria-pressed={p.desktop && perm === 'granted'} onClick={() => void toggleDesktop()} disabled={perm === 'unsupported' || perm === 'denied'} title={t('Wenn ein Agent dein Ja braucht oder fertig ist')}>
              <i className="su-sw" aria-hidden="true" />{t('Desktop')}
            </button>
            <button className={'su-tg' + (p.sound ? ' on' : '')} aria-pressed={p.sound} onClick={() => { setPrefs({ sound: !p.sound }); if (!p.sound) chime(); }} title={t('Kurzer Zweiklang bei neuer Freigabe')}>
              <i className="su-sw" aria-hidden="true" />{t('Ton')}
            </button>
          </div>
        </div>
      </div>

      <div className="su-fit-foot">
        <button type="button" className="su-link" onClick={back}><Icon n="chevl" size={13} />{t('Zurück')}</button>
        <span className="grow" />
        <button className="btn shine su-next" onClick={next}>{t('Einrichtung abschließen')}<Icon n="check" size={14} /></button>
      </div>
    </div>
  );
}

function AppsSection({ s, want }: { s: State; want: string[] }) {
  const [mail, setMail] = useState<CatalogT | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const tips = new Set(want);
  const ids = [...new Set([...want, ...DEFAULT_APPS])].filter((id) => s.catalog.some((e) => e.id === id && !e.soon)).slice(0, 8);
  useEffect(() => {
    const f = (e: MessageEvent) => { if (e.origin === location.origin && e.data?.type === 'teamwerk-oauth') setMsg(e.data.ok ? 'Verbunden.' : 'Die Verbindung hat nicht geklappt.'); };
    addEventListener('message', f); return () => removeEventListener('message', f);
  }, []);
  const conOf = (id: string) => s.connectors.find((c) => c.catalogId === id);
  const pick = async (e: CatalogT) => {
    setMsg('');
    try {
      if (e.auth === 'google' || e.auth === 'composio') return popup(() => call<{ url: string }>('POST', '/connectors', { catalogId: e.id }));
      if (e.auth === 'mailbox') return setMail(e);
      if (e.auth === 'app' || e.auth === 'fields') return setMsg(`${e.name} braucht eine eigene App. Das richtest du danach unter Verbindungen ein.`);
      setBusy(e.id);
      const con = await call<ConnectorT>('POST', '/connectors', { catalogId: e.id });
      if (con.status === 'login') await login(con);
      else if (ready(con)) setMsg(`${e.name} ist verbunden.`);
    } catch (err: any) { setMsg(err.message); } finally { setBusy(''); }
  };
  return (
    <div className="su-li col">
      <div className="su-li-t"><b>{t('Apps')}</b><small>{t('Optional, auch später')}</small></div>
      {mail ? <MailForm entry={mail} done={() => setMail(null)} cancel={() => setMail(null)} /> : (
        <div className="su-apps">
          {ids.slice(0, 6).map((id) => {
            const e = s.catalog.find((x) => x.id === id)!;
            const con = conOf(id);
            const st = con ? (ready(con) ? 'ok' : 'login') : '';
            return (
              <button key={id} className={'su-app' + (st ? ' ' + st : '')} disabled={busy === id} title={e.does}
                aria-label={st === 'ok' ? t('{name}, verbunden', { name: e.name }) : st === 'login' ? t('{name}, Anmeldung fehlt', { name: e.name }) : t('{name} verbinden', { name: e.name })}
                onClick={() => (con && con.status === 'login' ? login(con) : con && ready(con) ? null : pick(e))}>
                <span className="su-app-ic"><Glyph name={e.name} tone="slate" logo={e.id} />{busy === id ? <i className="spin" /> : st === 'ok' ? <i className="su-app-b"><Icon n="check" size={10} /></i> : null}</span>
                <span>{e.name}{st === 'ok' && <small> · {t('verbunden')}</small>}</span>
              </button>
            );
          })}
        </div>
      )}
      {msg && <p className="su-li-note" role="status">{msg}</p>}
    </div>
  );
}

/* ---------- 5 · Übernehmen und loslegen ---------- */
type Job = { label: string; run: () => Promise<unknown> };
type JobState = 'wait' | 'run' | 'ok' | 'bad';

function FinishStep({ s, scope, admin }: { s: State; scope: Scope; admin: boolean }) {
  const o = useOb();
  const sRef = useRef(s); sRef.current = s;
  const [jobs, setJobs] = useState<{ label: string; st: JobState; err?: string }[]>([]);
  const [made, setMade] = useState<Record<string, string>>({});
  const [end, setEnd] = useState(false);
  const calm = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const list = buildJobs(s, scope, admin, o, (name, id) => setMade((m) => ({ ...m, [name]: id })));
    setJobs(list.map((j) => ({ label: j.label, st: 'wait' })));
    (async () => {
      for (let k = 0; k < list.length; k++) {
        setJobs((js) => js.map((j, x) => (x === k ? { ...j, st: 'run' } : j)));
        try { await list[k].run(); setJobs((js) => js.map((j, x) => (x === k ? { ...j, st: 'ok' } : j))); }
        catch (e: any) { setJobs((js) => js.map((j, x) => (x === k ? { ...j, st: 'bad', err: e?.message } : j))); }
      }
      setEnd(true);
    })();
  }, []);
  useEffect(() => { if (end && getPrefs().confetti) requestAnimationFrame(() => confetti(calm.current)); }, [end]);

  const finish = (route: string) => { setOb({ setup: 'done', step: undefined }); go(route); };
  const idOf = (name: string) => made[name] ?? sRef.current.agents.find((a) => a.name === name)?.id;
  const tips = o.plan?.tips ?? [];
  const bad = jobs.filter((j) => j.st === 'bad');

  return (
    <div className="su-card su-finish" ref={calm}>
      <ul className="su-cast big su-final" aria-hidden="true">
        {sRef.current.agents.slice(0, 7).map((a) => <li key={a.id}><Bot color={a.color} seed={a.id} size={52} status={end ? 'idle' : 'running'} /><span>{a.name}</span></li>)}
      </ul>
      <Head kicker={end ? t('Geschafft') : t('Einen Moment')} title={end ? (scope === 'team' ? t('Dein Team ist bereit') : t('Du bist startklar')) : t('Wir richten alles ein')} sub={end ? (bad.length ? t('Fast alles hat geklappt. Was fehlt, kannst du später nachholen.') : t('Deine Agenten kennen jetzt euer Business. Gib ihnen einfach einen Auftrag.')) : undefined} />
      <ul className="su-jobs" aria-live="polite">
        {jobs.map((j) => (
          <li key={j.label} className={j.st}>
            <i>{j.st === 'run' ? <span className="spin" /> : j.st === 'ok' ? <Icon n="check" size={12} /> : j.st === 'bad' ? <Icon n="x" size={12} /> : null}</i>
            <span>{j.label}{j.err && <small>{j.err}</small>}</span>
          </li>
        ))}
        {!jobs.length && <li className="ok"><i><Icon n="check" size={12} /></i><span>{t('Alles beim Alten, nichts zu übernehmen')}</span></li>}
      </ul>
      {end && tips.length > 0 && (
        <section className="su-sec">
          <h2>{t('Probier gleich einen ersten Auftrag')}</h2>
          <div className="su-starts">
            {tips.map((t) => { const id = idOf(t.agent); const a = sRef.current.agents.find((x) => x.id === id); return (
              <button key={t.text} className="su-start" onClick={() => finish(id ? 'a/' + id : chiefRoute(sRef.current))}>
                {a && <Bot color={a.color} seed={a.id} size={22} />}<span className="grow"><small>{t.agent}</small>{t.text}</span><Icon n="arrow" size={13} />
              </button>
            ); })}
          </div>
        </section>
      )}
      <Foot>
        <button className="btn shine" disabled={!end} onClick={() => finish(chiefRoute(sRef.current))}>{end ? t('Zu Plush') : <><i className="spin" />{t('Richtet ein …')}</>}<Icon n="arrow" size={14} /></button>
      </Foot>
    </div>
  );
}

/** Was „Übernehmen“ anlegt, als Liste einzelner Schritte. Wiederholbar: Vorhandenes (gleicher Name) wird nicht doppelt angelegt. */
function buildJobs(s: State, scope: Scope, admin: boolean, o: ObState, onAgent: (name: string, id: string) => void): Job[] {
  const biz = o.biz, plan = o.plan, pick = o.pick ?? { agents: [], drop: [], autos: [] };
  const jobs: Job[] = [];
  const team = scope === 'team' && admin;
  const ids: Record<string, string> = Object.fromEntries(s.agents.map((a) => [a.name, a.id]));

  if (biz && s.me.id && biz.name && biz.name !== s.me.name) jobs.push({ label: t('Dein Name: {name}', { name: biz.name }), run: () => call('PATCH', `/members/${s.me.id}`, { name: biz.name }) });
  if (biz && !s.me.id && biz.name && biz.name !== getPrefs().name) setPrefs({ name: biz.name });

  if (team && biz) {
    if (biz.company && biz.company !== s.settings.workspace) jobs.push({ label: t('Arbeitsbereich heißt jetzt „{name}“', { name: biz.company }), run: () => call('PATCH', '/settings', { workspace: biz.company }) });
    const body = [
      `- **${t('Firma')}:** ${biz.company}`, biz.industry && `- **${t('Branche')}:** ${t(biz.industry)}`, biz.size && `- **${t('Größe')}:** ${t(biz.size)}`, biz.website && `- **${t('Website')}:** ${biz.website}`,
      '', biz.about, '',
      biz.focus.length ? `**${t('Wobei Plush helfen soll')}:** ${biz.focus.map((x) => t(x)).join(', ')}` : '',
      biz.tools.length ? `**${t('Tools')}:** ${toolNames(s, biz.tools).join(', ')}` : '',
    ].join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const fill = Object.entries(plan?.pages ?? {}).filter(([title]) => { const p = s.pages.find((x) => x.title === title); return !p || !p.body.trim(); });
    jobs.push({ label: t('Wissen angelegt: {pages}', { pages: [ABOUT, ...fill.map(([title]) => title)].join(', ') }), run: async () => {
      const mine = s.pages.find((p) => isAbout(p.title));
      if (mine) await call('PATCH', `/pages/${mine.id}`, { body }); else await call('POST', '/pages', { title: ABOUT, body });
      for (const [title, text] of fill) { const p = s.pages.find((x) => x.title === title); if (p) await call('PATCH', `/pages/${p.id}`, { body: text }); else await call('POST', '/pages', { title, body: text }); }
    } });
  }

  if (team && plan) {
    for (const name of pick.drop.filter((n) => plan.drop.includes(n))) {
      const a = s.agents.find((x) => x.name === name && !x.isChief);
      if (a) jobs.push({ label: t('{name} entfernt', { name }), run: async () => { await call('DELETE', `/agents/${a.id}`); delete ids[name]; } });
    }
    /* Neue Agenten bekommen die Apps, die zu euch passen und schon verbunden sind. */
    const fit = new Set([...plan.apps, ...(biz?.tools ?? [])]);
    for (const a of plan.agents.filter((x) => pick.agents.includes(x.name))) {
      if (ids[a.name]) continue;
      jobs.push({ label: t('{name} eingestellt', { name: a.name }), run: async () => {
        const conns = s.connectors.filter((c) => c.catalogId && fit.has(c.catalogId) && ready(c)).map((c) => c.id);
        const r = await call<AgentT>('POST', '/agents', {
          name: a.name, role: a.role, color: a.color, box: s.settings.boxes[0] ?? '', tools: ['web', 'files'], connectors: conns,
          instructions: `${a.instructions} Was du über uns weißt, steht im Wissen unter „${ABOUT}“.`, starters: a.starters,
        });
        ids[a.name] = r.id; onAgent(a.name, r.id);
      } });
    }
  }

  if (plan) {
    const routines = new Set(s.routines.map((r) => r.name));
    for (const x of plan.automations.filter((y) => pick.autos.includes(y.name) && !routines.has(y.name))) {
      const usable = (s.agents.some((a) => a.name === x.agent) && !pick.drop.includes(x.agent)) || pick.agents.includes(x.agent);
      if (!usable) continue;
      jobs.push({ label: t('Automation „{name}“ ({when})', { name: x.name, when: cadenceOf(x) }), run: async () => {
        const agentId = ids[x.agent];
        if (!agentId) throw new Error(t('{name} fehlt.', { name: x.agent }));
        await call<RoutineT>('POST', '/routines', { name: x.name, agentId, kind: x.kind, weekday: x.weekday, time: x.time, prompt: x.prompt });
      } });
    }
  }

  if (team && pick.mode && pick.mode !== s.settings.mode) jobs.push({ label: t('Freiraum: {mode}', { mode: MODES.find((m) => m.id === pick.mode)?.label }), run: () => call('PATCH', '/settings', { mode: pick.mode }) });
  return jobs;
}

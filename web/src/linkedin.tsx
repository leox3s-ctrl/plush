import { useState, type FormEvent } from 'react';
import { call, ago, type State, type ConnectorT, type LiActionT, type LiModeT, type LiSettingsT } from './api';
import { Icon } from './ui';
import { Select } from './select';
import { act, toast } from './bus';
import './linkedin.css';

/** Same order and wording as LI_ACTIONS in server/linkedin.ts. */
const ACTIONS: { id: LiActionT; label: string; write: boolean; hint: string }[] = [
  { id: 'inbox', label: 'Nachrichten lesen', write: false, hint: 'Gespräche und Nachrichten im Postfach' },
  { id: 'search', label: 'Personensuche', write: false, hint: 'Kostenlose Konten haben ein Monatslimit' },
  { id: 'profile', label: 'Profile ansehen', write: false, hint: 'Die Person sieht ggf. deinen Besuch' },
  { id: 'message', label: 'Nachricht senden', write: true, hint: 'An Kontakte und in bestehende Gespräche' },
  { id: 'invite', label: 'Einladung mit Notiz', write: true, hint: 'LinkedIn begrenzt Einladungen pro Woche' },
  { id: 'comment', label: 'Kommentar', write: true, hint: 'Öffentlich unter einem Beitrag' },
  { id: 'react', label: 'Reaktion', write: true, hint: 'Gefällt mir, Applaus, Interessant …' },
  { id: 'post', label: 'Beitrag', write: true, hint: 'Auf deinem Profil' },
];
const MODES: { value: LiModeT; label: string }[] = [
  { value: 'ask', label: 'Immer fragen' }, { value: 'auto', label: 'Ohne Rückfrage' }, { value: 'off', label: 'Aus' },
];
const EVERY = [5, 10, 15, 30, 60, 120].map((m) => ({ value: String(m), label: m < 60 ? `alle ${m} Min.` : m === 60 ? 'jede Stunde' : `alle ${m / 60} Std.` }));

/** LinkedIn-Konto: login (or cookie), status, rules per action and waking an agent on replies. Lives inside the connection row. */
export function LinkedInPanel({ s, c }: { s: State; c: ConnectorT }) {
  const li = c.linkedin;
  const ready = (c.status ?? 'ready') === 'ready';
  const [form, setForm] = useState(!ready);
  const [checking, setChecking] = useState(false);
  const patch = (linkedin: object) => act(call<ConnectorT>('PATCH', `/connectors/${c.id}`, { linkedin }));

  const check = async () => {
    setChecking(true);
    const r = await act(call<ConnectorT>('POST', `/connectors/${c.id}/test`));
    setChecking(false);
    if (r) toast(`Sitzung funktioniert: ${r.linkedin?.me?.name ?? r.account ?? 'dein Konto'}.`);
  };

  return (
    <div className="li-panel">
      <div className={'li-status' + (c.status === 'login' ? ' bad' : '')}>
        {ready && li?.me ? (
          <span className="grow">Angemeldet als <b>{li.me.name}</b>{li.me.headline ? <small className="faint"> · {li.me.headline}</small> : null}<br />
            <small className="faint">Sitzungs-Cookie gespeichert {li.cookieTail ?? ''}{c.connectedAt ? ` · seit ${ago(c.connectedAt)}` : ''}</small></span>
        ) : c.status === 'login' ? (
          <span className="grow" role="alert"><b>Verbindung angehalten.</b> {c.error ?? 'Die Sitzung gilt nicht mehr.'}</span>
        ) : (
          <span className="grow">Noch nicht angemeldet.</span>
        )}
        {li?.cookieTail && <button className="btn ghost small" disabled={checking} onClick={check}>{checking ? 'Prüfe…' : 'Prüfen'}</button>}
        {!form && <button className="btn ghost small" onClick={() => setForm(true)}><Icon n="key" size={13} />Neu anmelden</button>}
      </div>

      {form && <SignIn c={c} done={() => setForm(false)} cancel={ready ? () => setForm(false) : undefined} />}

      <p className="cx-hint li-risk">
        Das ist nicht die offizielle Schnittstelle, sondern deine eigene Sitzung. LinkedIn verbietet automatisierten Zugriff in seinen Nutzungsbedingungen und kann das Konto einschränken oder sperren; Teamwerk läuft auf einem Server, LinkedIn sieht also dessen Adresse. Profile und Nachrichten anderer sind personenbezogene Daten (DSGVO). Captchas löst Teamwerk nicht selbst: Dann hält die Verbindung an, bis du dich neu anmeldest. Dein Passwort speichert Teamwerk nicht, nur die Sitzung.
        {' '}Nur posten, ohne dieses Risiko: die Kachel „LinkedIn“ (offizielle Schnittstelle).
      </p>

      {li && <Rules c={c} li={li} patch={patch} />}
      {li && <Watch s={s} c={c} li={li} patch={patch} />}
    </div>
  );
}

function Rules({ c, li, patch }: { c: ConnectorT; li: LiSettingsT; patch: (b: object) => Promise<unknown> }) {
  const setMode = (id: LiActionT, mode: string) => patch({ actions: { [id]: { mode } } });
  const setLimit = (id: LiActionT, raw: string) => {
    const n = raw.trim() === '' ? 0 : Number(raw);
    if (!Number.isFinite(n) || n < 0) return toast('Das Tageslimit muss eine Zahl ab 0 sein.');
    if (n !== li.actions[id].limit) patch({ actions: { [id]: { limit: n } } });
  };
  const today = li.usage.day === new Date().toLocaleDateString('sv-SE') ? li.usage.counts : {};
  return (
    <section className="li-rules" aria-label="Freigaben und Limits">
      <div className="li-sh"><b>Was Agenten dürfen</b><small className="faint">Gilt für jeden Agenten mit dieser Verbindung, unabhängig von seinem Freiraum. „Immer fragen“ wartet immer auf dich, auch bei Freier Hand.</small></div>
      <div className="li-table" role="table">
        <div className="li-tr li-th" role="row"><span role="columnheader">Aktion</span><span role="columnheader">Freigabe</span><span role="columnheader">pro Tag</span><span role="columnheader">heute</span></div>
        {ACTIONS.map((a) => {
          const r = li.actions[a.id], n = today[a.id] ?? 0;
          return (
            <div key={a.id} className={'li-tr' + (r.mode === 'off' ? ' off' : '')} role="row">
              <span className="li-act" role="cell"><b>{a.label}</b><small className="faint">{a.hint}</small></span>
              <span role="cell"><Select variant="bare" label={`Freigabe für ${a.label}`} value={r.mode} options={MODES} onChange={(v) => setMode(a.id, v)} /></span>
              <span role="cell"><input key={`${c.id}-${a.id}-${r.limit}`} className="li-limit" type="number" min={0} max={1000} inputMode="numeric" defaultValue={r.limit || ''} placeholder="ohne"
                aria-label={`Tageslimit für ${a.label}`} onBlur={(e) => setLimit(a.id, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></span>
              <span role="cell" className={'li-used' + (r.limit && n >= r.limit ? ' full' : '')}>{r.limit ? `${n}/${r.limit}` : n || '–'}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Watch({ s, c, li, patch }: { s: State; c: ConnectorT; li: LiSettingsT; patch: (b: object) => Promise<unknown> }) {
  const w = li.watch;
  const agent = s.agents.find((a) => a.id === w.agentId);
  const fallback = s.agents.find((a) => a.connectors.includes(c.id)) ?? s.agents.find((a) => a.isChief) ?? s.agents[0];
  const toggle = () => patch({ watch: { on: !w.on, ...(!w.on && !agent && fallback ? { agentId: fallback.id } : {}) } });
  const off = li.actions.inbox.mode === 'off';
  return (
    <section className="li-watch">
      <button className="tg-switch" role="switch" aria-checked={w.on} disabled={off} onClick={toggle}>
        <span className="grow"><b>Bei Antworten aufwachen</b><small>{off ? '„Nachrichten lesen“ ist aus.' : 'Teamwerk fragt das Postfach regelmäßig ab und startet einen Agenten mit jeder neuen Nachricht, in einem eigenen Gespräch pro Kontakt.'}</small></span>
        <i className={'switch sm' + (w.on ? ' on' : '')} />
      </button>
      {w.on && (
        <div className="li-watchrow">
          <small className="faint">Agent</small>
          <Select variant="bare" label="Agent, der bei Antworten startet" value={agent?.id ?? ''} options={s.agents.map((a) => ({ value: a.id, label: a.name }))} onChange={(v) => patch({ watch: { agentId: v } })} />
          <small className="faint">abfragen</small>
          <Select variant="bare" label="Abfrage-Abstand" value={String(w.minutes)} options={EVERY.some((e) => e.value === String(w.minutes)) ? EVERY : [...EVERY, { value: String(w.minutes), label: `alle ${w.minutes} Min.` }]} onChange={(v) => patch({ watch: { minutes: Number(v) } })} />
          <small className="faint grow li-poll">{li.pollError ? <span className="bad">{li.pollError}</span> : li.lastPoll ? `zuletzt ${ago(Math.min(li.lastPoll, Date.now()))}` : 'noch nicht abgefragt'}</small>
        </div>
      )}
      {w.on && !agent && <p className="cx-hint bad">Wähle einen Agenten, sonst weckt Teamwerk niemanden.</p>}
      {w.on && agent && <p className="cx-hint">{agent.name} bekommt diese Verbindung automatisch, damit er antworten kann. Ob eine Antwort vorher gefragt wird, bestimmt „Nachricht senden“ oben.</p>}
    </section>
  );
}

type Step = { need: 'code'; via: 'email' | 'sms' | 'totp' } | { need: 'app' };
const VIA = { email: 'per E-Mail', sms: 'per SMS', totp: 'in deiner Authenticator-App' };

/** Log in like on linkedin.com (e-mail, password, then the code LinkedIn sends), or paste the cookie as a fallback. */
function SignIn({ c, done, cancel }: { c: ConnectorT; done: () => void; cancel?: () => void }) {
  const li = c.linkedin;
  const [way, setWay] = useState<'login' | 'cookie'>('login');
  const [step, setStep] = useState<Step | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `/connectors/${c.id}/linkedin-login`;
  const ok = (r: ConnectorT | undefined) => { toast(`Verbunden als ${r?.linkedin?.me?.name ?? r?.account ?? 'dein Konto'}.`); done(); };
  const answer = (r: any) => { if (!r) return; if (r.done) ok(r.connector); else setStep(r); };
  /** Errors without retry end LinkedIn's login flow (expired, captcha, blocked): back to the start instead of a dead code field. */
  const run = async (p: Promise<any>) => {
    setBusy(true);
    try { answer(await p); }
    // Without e.data the server never answered (network): its login flow may still be alive, so the step stays.
    catch (e: any) { toast(e.message); if (e.data && !e.data.retry) setStep(null); }
    finally { setBusy(false); }
  };

  const login = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget, v = Object.fromEntries(new FormData(f)) as Record<string, string>;
    // Das Passwort bleibt nicht im Formular stehen, auch wenn LinkedIn danach einen Code will.
    (f.elements.namedItem('password') as HTMLInputElement).value = '';
    run(call('POST', url, { email: v.email, password: v.password }));
  };
  const code = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    run(call('POST', url, { code: v.code }));
  };
  const cookie = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget, v = Object.fromEntries(new FormData(f)) as Record<string, string>;
    setBusy(true);
    const r = await act(call<ConnectorT>('PATCH', `/connectors/${c.id}`, { cookie: { liAt: v.liAt, jsession: v.jsession } }));
    setBusy(false);
    if (r) { f.reset(); ok(r); }
  };
  const back = () => { act(call('POST', url, { cancel: true })); setStep(null); };

  if (step) return (
    <div className="cx-app li-cookie">
      {step.need === 'code' ? (
        <form onSubmit={code} className="li-code">
          <p>LinkedIn hat dir einen Bestätigungscode {VIA[step.via]} geschickt. Gib ihn hier ein.</p>
          <div className="cx-fields">
            <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{3} ?\d{3}" maxLength={7} title="Sechs Ziffern" required placeholder="6-stelliger Code" aria-label="Bestätigungscode" autoFocus />
            <button className="btn small" disabled={busy}>{busy ? 'Prüfe…' : 'Bestätigen'}</button>
            <button type="button" className="btn ghost small" onClick={back}>Abbrechen</button>
          </div>
        </form>
      ) : (
        <div className="li-code">
          <p>LinkedIn möchte die Anmeldung in der LinkedIn-App auf deinem Handy bestätigen lassen. Tipp dort auf „Ja, ich bin es“ und dann hier auf „Bestätigt“.</p>
          <div className="cx-fields">
            <button className="btn small" disabled={busy} onClick={() => run(call('POST', url, { confirm: true }))}>{busy ? 'Prüfe…' : 'Bestätigt'}</button>
            <button type="button" className="btn ghost small" onClick={back}>Abbrechen</button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="cx-app li-cookie">
      {way === 'login' ? (
        <form onSubmit={login}>
          <p>Melde dich mit deinem LinkedIn-Konto an. Schickt LinkedIn danach einen Code per E-Mail, gibst du ihn im nächsten Schritt ein. Das Passwort geht nur an LinkedIn und wird nicht gespeichert.</p>
          <div className="cx-fields">
            <input name="email" type="email" autoComplete="username" required placeholder="E-Mail" aria-label="LinkedIn-E-Mail" autoFocus />
            <input name="password" type="password" autoComplete="current-password" required placeholder="Passwort" aria-label="LinkedIn-Passwort" />
            <button className="btn small" disabled={busy}>{busy ? 'Melde an…' : 'Anmelden'}</button>
            {cancel && <button type="button" className="btn ghost small" onClick={cancel}>Abbrechen</button>}
          </div>
          <button type="button" className="li-alt" onClick={() => setWay('cookie')}>Klappt nicht (z. B. Captcha)? Sitzungs-Cookie aus dem Browser einfügen</button>
        </form>
      ) : (
        <form onSubmit={cookie}>
          <p>Öffne <a href="https://www.linkedin.com/feed/" target="_blank" rel="noreferrer">linkedin.com ↗</a> im Browser und melde dich an. Dann Entwicklertools (Rechtsklick → Untersuchen) → <b>Anwendung</b> bzw. <b>Speicher</b> → Cookies → www.linkedin.com und den Wert von <code>li_at</code> kopieren. Teamwerk prüft das Cookie bei LinkedIn und speichert es nur, wenn es funktioniert.</p>
          <div className="cx-fields">
            <input name="liAt" type="password" autoComplete="off" required placeholder={li?.cookieTail ? `li_at · gespeichert ${li.cookieTail}` : 'li_at'} aria-label="li_at-Cookie" autoFocus />
            <input name="jsession" type="password" autoComplete="off" placeholder="JSESSIONID (optional)" aria-label="JSESSIONID-Cookie, optional" />
            <button className="btn small" disabled={busy}>{busy ? 'Prüfe…' : 'Verbinden'}</button>
            {cancel && <button type="button" className="btn ghost small" onClick={cancel}>Abbrechen</button>}
          </div>
          <button type="button" className="li-alt" onClick={() => setWay('login')}>Lieber mit E-Mail und Passwort anmelden</button>
        </form>
      )}
    </div>
  );
}

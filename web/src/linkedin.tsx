import { Fragment, useState, type FormEvent, type ReactNode } from 'react';
import { call, ago, type State, type ConnectorT, type LiActionT, type LiModeT, type LiSettingsT } from './api';
import { Icon } from './ui';
import { Select } from './select';
import { act, toast } from './bus';
import { t } from './i18n';
import './linkedin.css';

/** Übersetzter Satz mit Auszeichnung: {name} im Text wird durch parts.name ersetzt. */
const rich = (s: string, parts: Record<string, ReactNode>) => s.split(/\{(\w+)\}/).map((x, k) => (k % 2 ? <Fragment key={k}>{parts[x]}</Fragment> : x));

/** Same order and wording as LI_ACTIONS in server/linkedin.ts. */
const ACTIONS: { id: LiActionT; label: string; write: boolean; hint: string }[] = [
  { id: 'inbox', label: t('Nachrichten lesen'), write: false, hint: t('Gespräche und Nachrichten im Postfach') },
  { id: 'search', label: t('Personensuche'), write: false, hint: t('Kostenlose Konten haben ein Monatslimit') },
  { id: 'profile', label: t('Profile ansehen'), write: false, hint: t('Die Person sieht ggf. deinen Besuch') },
  { id: 'message', label: t('Nachricht senden'), write: true, hint: t('An Kontakte und in bestehende Gespräche') },
  { id: 'invite', label: t('Einladung mit Notiz'), write: true, hint: t('LinkedIn begrenzt Einladungen pro Woche') },
  { id: 'comment', label: t('Kommentar'), write: true, hint: t('Öffentlich unter einem Beitrag') },
  { id: 'react', label: t('Reaktion'), write: true, hint: t('Gefällt mir, Applaus, Interessant …') },
  { id: 'post', label: t('Beitrag'), write: true, hint: t('Auf deinem Profil') },
];
const MODES: { value: LiModeT; label: string }[] = [
  { value: 'ask', label: t('Immer fragen') }, { value: 'auto', label: t('Ohne Rückfrage') }, { value: 'off', label: t('Aus') },
];
const EVERY = [5, 10, 15, 30, 60, 120].map((m) => ({ value: String(m), label: m < 60 ? t('alle {n} Min.', { n: m }) : m === 60 ? t('jede Stunde') : t('alle {n} Std.', { n: m / 60 }) }));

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
    if (r) toast(t('Sitzung funktioniert: {name}.', { name: r.linkedin?.me?.name ?? r.account ?? t('dein Konto') }));
  };

  return (
    <div className="li-panel">
      <div className={'li-status' + (c.status === 'login' ? ' bad' : '')}>
        {ready && li?.me ? (
          <span className="grow">{rich(t('Angemeldet als {name}'), { name: <b>{li.me.name}</b> })}{li.me.headline ? <small className="faint"> · {li.me.headline}</small> : null}<br />
            <small className="faint">{t('Sitzungs-Cookie gespeichert {tail}', { tail: li.cookieTail ?? '' })}{c.connectedAt ? ' · ' + t('seit {when}', { when: ago(c.connectedAt) }) : ''}</small></span>
        ) : c.status === 'login' ? (
          <span className="grow" role="alert"><b>{t('Verbindung angehalten.')}</b> {c.error ?? t('Die Sitzung gilt nicht mehr.')}</span>
        ) : (
          <span className="grow">{t('Noch nicht angemeldet.')}</span>
        )}
        {li?.cookieTail && <button className="btn ghost small" disabled={checking} onClick={check}>{checking ? t('Prüfe…') : t('Prüfen')}</button>}
        {!form && <button className="btn ghost small" onClick={() => setForm(true)}><Icon n="key" size={13} />{t('Neu anmelden')}</button>}
      </div>

      {form && <SignIn c={c} done={() => setForm(false)} cancel={ready ? () => setForm(false) : undefined} />}

      <p className="cx-hint li-risk">
        {t('Das ist nicht die offizielle Schnittstelle, sondern deine eigene Sitzung. LinkedIn verbietet automatisierten Zugriff in seinen Nutzungsbedingungen und kann das Konto einschränken oder sperren; Teamwerk läuft auf einem Server, LinkedIn sieht also dessen Adresse. Profile und Nachrichten anderer sind personenbezogene Daten (DSGVO). Captchas löst Teamwerk nicht selbst: Dann hält die Verbindung an, bis du dich neu anmeldest. Dein Passwort speichert Teamwerk nicht, nur die Sitzung.')}
        {' '}{t('Nur posten, ohne dieses Risiko: die Kachel „LinkedIn“ (offizielle Schnittstelle).')}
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
    if (!Number.isFinite(n) || n < 0) return toast(t('Das Tageslimit muss eine Zahl ab 0 sein.'));
    if (n !== li.actions[id].limit) patch({ actions: { [id]: { limit: n } } });
  };
  const today = li.usage.day === new Date().toLocaleDateString('sv-SE') ? li.usage.counts : {};
  return (
    <section className="li-rules" aria-label={t('Freigaben und Limits')}>
      <div className="li-sh"><b>{t('Was Agenten dürfen')}</b><small className="faint">{t('Gilt für jeden Agenten mit dieser Verbindung, unabhängig von seinem Freiraum. „Immer fragen“ wartet immer auf dich, auch bei Freier Hand.')}</small></div>
      <div className="li-table" role="table">
        <div className="li-tr li-th" role="row"><span role="columnheader">{t('Aktion')}</span><span role="columnheader">{t('Freigabe')}</span><span role="columnheader">{t('pro Tag')}</span><span role="columnheader">{t('heute')}</span></div>
        {ACTIONS.map((a) => {
          const r = li.actions[a.id], n = today[a.id] ?? 0;
          return (
            <div key={a.id} className={'li-tr' + (r.mode === 'off' ? ' off' : '')} role="row">
              <span className="li-act" role="cell"><b>{a.label}</b><small className="faint">{a.hint}</small></span>
              <span role="cell"><Select variant="bare" label={t('Freigabe für {action}', { action: a.label })} value={r.mode} options={MODES} onChange={(v) => setMode(a.id, v)} /></span>
              <span role="cell"><input key={`${c.id}-${a.id}-${r.limit}`} className="li-limit" type="number" min={0} max={1000} inputMode="numeric" defaultValue={r.limit || ''} placeholder={t('ohne')}
                aria-label={t('Tageslimit für {action}', { action: a.label })} onBlur={(e) => setLimit(a.id, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></span>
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
        <span className="grow"><b>{t('Bei Antworten aufwachen')}</b><small>{off ? t('„Nachrichten lesen“ ist aus.') : t('Teamwerk fragt das Postfach regelmäßig ab und startet einen Agenten mit jeder neuen Nachricht, in einem eigenen Gespräch pro Kontakt.')}</small></span>
        <i className={'switch sm' + (w.on ? ' on' : '')} />
      </button>
      {w.on && (
        <div className="li-watchrow">
          <small className="faint">{t('Agent')}</small>
          <Select variant="bare" label={t('Agent, der bei Antworten startet')} value={agent?.id ?? ''} options={s.agents.map((a) => ({ value: a.id, label: a.name }))} onChange={(v) => patch({ watch: { agentId: v } })} />
          <small className="faint">{t('abfragen')}</small>
          <Select variant="bare" label={t('Abfrage-Abstand')} value={String(w.minutes)} options={EVERY.some((e) => e.value === String(w.minutes)) ? EVERY : [...EVERY, { value: String(w.minutes), label: t('alle {n} Min.', { n: w.minutes }) }]} onChange={(v) => patch({ watch: { minutes: Number(v) } })} />
          <small className="faint grow li-poll">{li.pollError ? <span className="bad">{li.pollError}</span> : li.lastPoll ? t('zuletzt {when}', { when: ago(Math.min(li.lastPoll, Date.now())) }) : t('noch nicht abgefragt')}</small>
        </div>
      )}
      {w.on && !agent && <p className="cx-hint bad">{t('Wähle einen Agenten, sonst weckt Teamwerk niemanden.')}</p>}
      {w.on && agent && <p className="cx-hint">{t('{name} bekommt diese Verbindung automatisch, damit er antworten kann. Ob eine Antwort vorher gefragt wird, bestimmt „Nachricht senden“ oben.', { name: agent.name })}</p>}
    </section>
  );
}

type Step = { need: 'code'; via: 'email' | 'sms' | 'totp' } | { need: 'app' };
const VIA = { email: t('per E-Mail'), sms: t('per SMS'), totp: t('in deiner Authenticator-App') };

/** Log in like on linkedin.com (e-mail, password, then the code LinkedIn sends), or paste the cookie as a fallback. */
function SignIn({ c, done, cancel }: { c: ConnectorT; done: () => void; cancel?: () => void }) {
  const li = c.linkedin;
  const [way, setWay] = useState<'login' | 'cookie'>('login');
  const [step, setStep] = useState<Step | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `/connectors/${c.id}/linkedin-login`;
  const ok = (r: ConnectorT | undefined) => { toast(t('Verbunden als {name}.', { name: r?.linkedin?.me?.name ?? r?.account ?? t('dein Konto') })); done(); };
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
          <p>{t('LinkedIn hat dir einen Bestätigungscode {via} geschickt. Gib ihn hier ein.', { via: VIA[step.via] })}</p>
          <div className="cx-fields">
            <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{3} ?\d{3}" maxLength={7} title={t('Sechs Ziffern')} required placeholder={t('6-stelliger Code')} aria-label={t('Bestätigungscode')} autoFocus />
            <button className="btn small" disabled={busy}>{busy ? t('Prüfe…') : t('Bestätigen')}</button>
            <button type="button" className="btn ghost small" onClick={back}>{t('Abbrechen')}</button>
          </div>
        </form>
      ) : (
        <div className="li-code">
          <p>{t('LinkedIn möchte die Anmeldung in der LinkedIn-App auf deinem Handy bestätigen lassen. Tipp dort auf „Ja, ich bin es“ und dann hier auf „Bestätigt“.')}</p>
          <div className="cx-fields">
            <button className="btn small" disabled={busy} onClick={() => run(call('POST', url, { confirm: true }))}>{busy ? t('Prüfe…') : t('Bestätigt')}</button>
            <button type="button" className="btn ghost small" onClick={back}>{t('Abbrechen')}</button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="cx-app li-cookie">
      {way === 'login' ? (
        <form onSubmit={login}>
          <p>{t('Melde dich mit deinem LinkedIn-Konto an. Schickt LinkedIn danach einen Code per E-Mail, gibst du ihn im nächsten Schritt ein. Das Passwort geht nur an LinkedIn und wird nicht gespeichert.')}</p>
          <div className="cx-fields">
            <input name="email" type="email" autoComplete="username" required placeholder={t('E-Mail')} aria-label={t('LinkedIn-E-Mail')} autoFocus />
            <input name="password" type="password" autoComplete="current-password" required placeholder={t('Passwort')} aria-label={t('LinkedIn-Passwort')} />
            <button className="btn small" disabled={busy}>{busy ? t('Melde an…') : t('Anmelden')}</button>
            {cancel && <button type="button" className="btn ghost small" onClick={cancel}>{t('Abbrechen')}</button>}
          </div>
          <button type="button" className="li-alt" onClick={() => setWay('cookie')}>{t('Klappt nicht (z. B. Captcha)? Sitzungs-Cookie aus dem Browser einfügen')}</button>
        </form>
      ) : (
        <form onSubmit={cookie}>
          <p>{rich(t('Öffne {link} im Browser und melde dich an. Dann Entwicklertools (Rechtsklick → Untersuchen) → {app} bzw. {storage} → Cookies → www.linkedin.com und den Wert von {cookie} kopieren. Teamwerk prüft das Cookie bei LinkedIn und speichert es nur, wenn es funktioniert.'), {
            link: <a href="https://www.linkedin.com/feed/" target="_blank" rel="noreferrer">linkedin.com ↗</a>, app: <b>{t('Anwendung')}</b>, storage: <b>{t('Speicher')}</b>, cookie: <code>li_at</code>,
          })}</p>
          <div className="cx-fields">
            <input name="liAt" type="password" autoComplete="off" required placeholder={li?.cookieTail ? t('li_at · gespeichert {tail}', { tail: li.cookieTail }) : 'li_at'} aria-label={t('li_at-Cookie')} autoFocus />
            <input name="jsession" type="password" autoComplete="off" placeholder={t('JSESSIONID (optional)')} aria-label={t('JSESSIONID-Cookie, optional')} />
            <button className="btn small" disabled={busy}>{busy ? t('Prüfe…') : t('Verbinden')}</button>
            {cancel && <button type="button" className="btn ghost small" onClick={cancel}>{t('Abbrechen')}</button>}
          </div>
          <button type="button" className="li-alt" onClick={() => setWay('login')}>{t('Lieber mit E-Mail und Passwort anmelden')}</button>
        </form>
      )}
    </div>
  );
}

/**
 * Anrufe (server/calls.ts): Plush ruft dich über Twilio an, wenn eine Freigabe wartet. Du gibst deinen PIN ein und
 * entscheidest per Taste. Agenten können dich auch selbst anrufen (Werkzeug call_me).
 * Zwei Orte: Twilio-Zugang und Testanruf stehen in den Verbindungen (PhoneCard), die Regeln unter
 * Einstellungen → Benachrichtigungen (PhoneSection).
 */
import { useEffect, useState, type FormEvent } from 'react';
import { call, type State } from './api';
import { go, toast } from './bus';
import { Select } from './select';
import { AdminOnly, canAdmin } from './members';
import { Toggle } from './settings';
import { Icon } from './ui';
import { t } from './i18n';
import './phone.css';

type Phone = { on: boolean; to: string; mode: 'immediate' | 'delay' | 'agent'; delayMin: number; maxPerHour: number; sid: string; from: string; base?: string; hasToken: boolean; hasPin: boolean; missing: string[] };
const DEF: Phone = { on: false, to: '', mode: 'delay', delayMin: 10, maxPerHour: 3, sid: '', from: '', hasToken: false, hasPin: false, missing: [] };
const phoneOf = (s: State): Phone => ({ ...DEF, ...(s.settings as { phone?: Phone }).phone });
/** Twilio-Zugang komplett: SID, Token, Nummer und die Adresse, unter der Twilio diesen Server erreicht. */
const twilioReady = (p: Phone) => !!p.sid && p.hasToken && !!p.from && !!p.base;
/** Für die Kopfzeile „Kanäle“ in den Verbindungen: Twilio-Zugang vollständig? */
export const phoneReady = (s: State) => twilioReady(phoneOf(s));
const savePhone = (b: Record<string, unknown>, ok?: string) => call<Phone>('PATCH', '/settings/phone', b).then(() => { if (ok) toast(ok); return true; }, (e) => { toast(e.message); return false; });

/** Link aus einer Einstellung zu dem, was erst eingerichtet werden muss: Verbindungen, Eintrag aufgeklappt. */
export function SetupLink({ to }: { to: 'telefon' | 'telegram' }) {
  return <button type="button" className="btn ghost small set-link" onClick={() => go('connections/' + to)}><Icon n="plug" size={13} />{t('In Verbindungen einrichten')}</button>;
}

/** Verbindungen → Telefon: Twilio-Zugang eintragen und Testanruf. */
export function PhoneCard({ s, focus }: { s: State; focus?: boolean }) {
  const p = phoneOf(s);
  const admin = canAdmin(s);
  const [open, setOpen] = useState(!!focus);
  useEffect(() => { if (focus) setOpen(true); }, [focus]);
  // Eigene Kopie der Felder, damit nichts beim Tippen zurückspringt; der Token wird nie angezeigt.
  const [f, setF] = useState({ sid: p.sid, from: p.from, token: '' });
  useEffect(() => setF((x) => ({ ...x, sid: p.sid, from: p.from })), [p.sid, p.from]);
  const [busy, setBusy] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const b: Record<string, unknown> = { sid: f.sid, from: f.from };
    if (f.token.trim()) b.token = f.token.trim();
    setBusy('save');
    void savePhone(b, t('Twilio-Zugang gespeichert.')).then((ok) => { if (ok) setF((x) => ({ ...x, token: '' })); }).finally(() => setBusy(''));
  };
  const test = () => { setBusy('test'); call<{ ok: boolean }>('POST', '/settings/phone/test').then(() => toast(t('Testanruf ist unterwegs. Halte deinen PIN bereit.')), (e) => toast(e.message)).finally(() => setBusy('')); };
  const ok = twilioReady(p);
  /** Für den Testanruf fehlen noch Handynummer oder PIN: die stehen bei den Regeln. */
  const rules = !p.to || !p.hasPin;

  return (
    <section id="cx-telefon" className="card cx-mine phone-card">
      <div className={'cx-row' + (open ? ' open' : '')}>
        <div className="cx-line">
          <span className="cx-glyph logo ph-glyph" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" strokeWidth="2.2" /><circle cx="9.2" cy="9.2" r="1.9" fill="currentColor" /><circle cx="14.8" cy="9.2" r="1.9" fill="currentColor" /><circle cx="9.2" cy="14.8" r="1.9" fill="currentColor" /><circle cx="14.8" cy="14.8" r="1.9" fill="currentColor" /></svg></span>
          <button className="grow cx-name" onClick={() => setOpen(!open)} aria-expanded={open}>
            <b>{t('Anrufe über Twilio')}</b>
            <small className="faint">{ok ? (p.on ? t('Ruft dich bei Freigaben an') : t('Eingerichtet, Anrufe aus')) : t('Plush ruft dich an, wenn eine Freigabe wartet')}</small>
          </button>
          <span className={'cx-light ' + (ok ? 'ok' : 'warn')}><i />{ok ? t('bereit') : t('Einrichtung fehlt')}</span>
          <button className="mini cx-chev" title={t('Details')} aria-label={t('Anrufe Details')} onClick={() => setOpen(!open)}><Icon n="chev" size={15} /></button>
        </div>
        {open && (
          <div className="cx-more ph-more">
            <AdminOnly s={s} what="die Anrufe" />
            {admin && (
              <form className="ph-form" onSubmit={submit}>
                <p className="cx-hint">{t('Konto auf twilio.com anlegen. Das Testkonto bringt eine Nummer und Freiminuten mit (vor dem Anruf kommt eine kurze Ansage, dann eine Taste drücken). Später kostet eine eigene Nummer etwa 1 bis 2 € im Monat, dazu wenige Cent pro Minute. Account SID und Auth Token stehen auf der Startseite der Console.')}</p>
                <div className="ph-grid">
                  <label><span className="ph-l"><Icon n="user" size={13} />Account SID</span><input value={f.sid} onChange={set('sid')} placeholder="AC…" autoComplete="off" spellCheck={false} /></label>
                  <label><span className="ph-l"><Icon n="key" size={13} />Auth Token</span><input type="password" value={f.token} onChange={set('token')} placeholder={p.hasToken ? t('gespeichert, neu eingeben zum Ändern') : t('32 Zeichen')} autoComplete="off" /></label>
                  <label><span className="ph-l"><Icon n="send" size={13} />{t('Twilio-Nummer')}</span><input type="tel" value={f.from} onChange={set('from')} placeholder={t('+49 30 1234567')} autoComplete="off" /></label>
                </div>
                <div className="ph-actions">
                  <button className="btn small" disabled={busy !== ''}><Icon n="check" size={13} />{busy === 'save' ? t('Speichert …') : t('Speichern')}</button>
                  <button type="button" className="btn ghost small" disabled={!!p.missing.length || busy !== ''} onClick={test} title={p.missing.length ? t('Es fehlt: {list}.', { list: p.missing.join(', ') }) : undefined}><Icon n="phone" size={13} />{busy === 'test' ? t('Ruft an …') : t('Testanruf')}</button>
                  {p.base && <span className="mut small ph-base"><Icon n="globe" size={12} />{t('Twilio erreicht Plush unter {host}', { host: p.base.replace(/^https?:\/\//, '') })}</span>}
                </div>
                {rules && (
                  <p className="cx-hint ph-rules">
                    {t('Für den Testanruf fehlen noch deine Handynummer und der PIN. Die trägst du bei den Regeln unter Benachrichtigungen ein.')}{' '}
                    <button type="button" className="ph-link" onClick={() => go('settings/benachrichtigungen')}>{t('Zu den Benachrichtigungen')}</button>
                  </p>
                )}
              </form>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** Einstellungen → Benachrichtigungen: wann und wie oft Plush anruft. Der Twilio-Zugang steht in den Verbindungen. */
export function PhoneSection({ s }: { s: State }) {
  const p = phoneOf(s);
  const admin = canAdmin(s);
  // Eigene Kopie der Felder, damit nichts beim Tippen zurückspringt; der PIN wird nie angezeigt.
  const [f, setF] = useState({ to: p.to, pin: '', delayMin: String(p.delayMin), maxPerHour: String(p.maxPerHour) });
  useEffect(() => setF((x) => ({ ...x, to: p.to, delayMin: String(p.delayMin), maxPerHour: String(p.maxPerHour) })), [p.to, p.delayMin, p.maxPerHour]);
  const [busy, setBusy] = useState(false);
  const save = (b: Record<string, unknown>, ok?: string) => { setBusy(true); return savePhone(b, ok).finally(() => setBusy(false)); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const b: Record<string, unknown> = { to: f.to, delayMin: Number(f.delayMin), maxPerHour: Number(f.maxPerHour) };
    if (f.pin.trim()) b.pin = f.pin.trim();
    void save(b, t('Anrufe gespeichert.')).then((ok) => { if (ok) setF((x) => ({ ...x, pin: '' })); });
  };
  const ready = !p.missing.length;
  const twilio = twilioReady(p);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <section className="card phone">
      <h3 className="ph-h"><Icon n="phone" size={16} />{t('Anrufe aufs Handy')}</h3>
      <AdminOnly s={s} what="die Anrufe" />
      <Toggle icon="bell" on={p.on && ready} disabled={!admin || (!ready && !p.on)} title={t('Bei Freigaben anrufen')} onClick={() => void save({ on: !p.on })}
        sub={ready ? t('Du gibst deinen PIN ein und entscheidest per Taste: 1 Ja, 2 Nein, 3 Wiederholen, 0 Später. Nie in den Ruhezeiten.') : t('Erst einrichten. Es fehlt: {list}.', { list: p.missing.join(', ') })} />
      {!twilio && <div className="set-need"><SetupLink to="telefon" /></div>}

      {admin && (
        <form className="ph-form" onSubmit={submit}>
          <div className="ph-grid">
            <label className="ph-wide"><span className="ph-l"><Icon n="clock" size={13} />{t('Wann anrufen')}</span>
              <Select label={t('Wann anrufen')} value={p.mode} onChange={(v) => void save({ mode: v })}
                options={[
                  { value: 'delay', label: t('Wenn ich nicht reagiere'), hint: t('Erst die Mitteilung, nach der Wartezeit der Anruf') },
                  { value: 'immediate', label: t('Sofort bei jeder Freigabe') },
                  { value: 'agent', label: t('Nur wenn ein Agent es für nötig hält'), hint: t('Oder wenn du ihm sagst „ruf mich an, wenn …“') },
                ]} />
            </label>
            {p.mode === 'delay' && <label><span className="ph-l"><Icon n="hourglass" size={13} />{t('Wartezeit in Minuten')}</span><input type="number" min={1} max={240} value={f.delayMin} onChange={set('delayMin')} /></label>}
            <label><span className="ph-l"><Icon n="pulse" size={13} />{t('Höchstens Anrufe pro Stunde')}</span><input type="number" min={1} max={10} value={f.maxPerHour} onChange={set('maxPerHour')} /></label>
            <label><span className="ph-l"><Icon n="phone" size={13} />{t('Deine Handynummer')}</span><input type="tel" autoComplete="tel" value={f.to} onChange={set('to')} placeholder={t('+49 170 1234567')} /></label>
            <label><span className="ph-l"><Icon n="lock" size={13} />{t('PIN fürs Telefon')}</span><input type="password" inputMode="numeric" autoComplete="off" value={f.pin} onChange={set('pin')} placeholder={p.hasPin ? t('gesetzt, neu eingeben zum Ändern') : t('4 bis 8 Ziffern')} /></label>
          </div>
          <div className="ph-actions">
            <button className="btn small" disabled={busy}><Icon n="check" size={13} />{busy ? t('Speichert …') : t('Speichern')}</button>
          </div>
        </form>
      )}
    </section>
  );
}

/**
 * Einstellungen → Benachrichtigungen → Anrufe (server/calls.ts): Teamwerk ruft dich über Twilio an, wenn eine Freigabe
 * wartet. Du gibst deinen PIN ein und entscheidest per Taste. Agenten können dich auch selbst anrufen (Werkzeug call_me).
 */
import { useEffect, useState, type FormEvent } from 'react';
import { call, type State } from './api';
import { toast } from './bus';
import { Select } from './select';
import { AdminOnly, canAdmin } from './members';
import { Toggle } from './settings';
import './phone.css';

type Phone = { on: boolean; to: string; mode: 'immediate' | 'delay' | 'agent'; delayMin: number; maxPerHour: number; sid: string; from: string; base?: string; hasToken: boolean; hasPin: boolean; missing: string[] };
const DEF: Phone = { on: false, to: '', mode: 'delay', delayMin: 10, maxPerHour: 3, sid: '', from: '', hasToken: false, hasPin: false, missing: [] };

export function PhoneSection({ s }: { s: State }) {
  const p: Phone = { ...DEF, ...(s.settings as { phone?: Phone }).phone };
  const admin = canAdmin(s);
  // Eigene Kopie der Felder, damit nichts beim Tippen zurückspringt; Token und PIN werden nie angezeigt.
  const [f, setF] = useState({ to: p.to, sid: p.sid, from: p.from, token: '', pin: '', delayMin: String(p.delayMin), maxPerHour: String(p.maxPerHour) });
  useEffect(() => setF((x) => ({ ...x, to: p.to, sid: p.sid, from: p.from, delayMin: String(p.delayMin), maxPerHour: String(p.maxPerHour) })), [p.to, p.sid, p.from, p.delayMin, p.maxPerHour]);
  const [busy, setBusy] = useState('');
  const save = (b: Record<string, unknown>, ok?: string) => { setBusy('save'); return call<Phone>('PATCH', '/settings/phone', b).then(() => { if (ok) toast(ok); return true; }, (e) => { toast(e.message); return false; }).finally(() => setBusy('')); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const b: Record<string, unknown> = { to: f.to, sid: f.sid, from: f.from, delayMin: Number(f.delayMin), maxPerHour: Number(f.maxPerHour) };
    if (f.token.trim()) b.token = f.token.trim();
    if (f.pin.trim()) b.pin = f.pin.trim();
    void save(b, 'Anrufe gespeichert.').then((ok) => { if (ok) setF((x) => ({ ...x, token: '', pin: '' })); });
  };
  const test = () => { setBusy('test'); call<{ ok: boolean }>('POST', '/settings/phone/test').then(() => toast('Testanruf ist unterwegs. Halte deinen PIN bereit.'), (e) => toast(e.message)).finally(() => setBusy('')); };
  const ready = !p.missing.length;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <section className="card phone">
      <h3>Anrufe aufs Handy</h3>
      <AdminOnly s={s} what="die Anrufe" />
      <Toggle on={p.on && ready} disabled={!admin || (!ready && !p.on)} title="Bei Freigaben anrufen" onClick={() => void save({ on: !p.on })}
        sub={ready ? 'Du gibst deinen PIN ein und entscheidest per Taste: 1 Ja, 2 Nein, 3 Wiederholen, 0 Später. Nie in den Ruhezeiten.' : `Erst einrichten. Es fehlt: ${p.missing.join(', ')}.`} />

      {admin && (
        <form className="ph-form" onSubmit={submit}>
          <div className="ph-grid">
            <label className="ph-wide">Wann anrufen
              <Select label="Wann anrufen" value={p.mode} onChange={(v) => void save({ mode: v })}
                options={[
                  { value: 'delay', label: 'Wenn ich nicht reagiere', hint: 'Erst die Mitteilung, nach der Wartezeit der Anruf' },
                  { value: 'immediate', label: 'Sofort bei jeder Freigabe' },
                  { value: 'agent', label: 'Nur wenn ein Agent es für nötig hält', hint: 'Oder wenn du ihm sagst „ruf mich an, wenn …“' },
                ]} />
            </label>
            {p.mode === 'delay' && <label>Wartezeit in Minuten<input type="number" min={1} max={240} value={f.delayMin} onChange={set('delayMin')} /></label>}
            <label>Höchstens Anrufe pro Stunde<input type="number" min={1} max={10} value={f.maxPerHour} onChange={set('maxPerHour')} /></label>
            <label>Deine Handynummer<input type="tel" autoComplete="tel" value={f.to} onChange={set('to')} placeholder="+49 170 1234567" /></label>
            <label>PIN fürs Telefon<input type="password" inputMode="numeric" autoComplete="off" value={f.pin} onChange={set('pin')} placeholder={p.hasPin ? 'gesetzt, neu eingeben zum Ändern' : '4 bis 8 Ziffern'} /></label>
          </div>
          <div className="ph-sub">Twilio</div>
          <p className="mut small">Konto auf twilio.com anlegen. Das Testkonto bringt eine Nummer und Freiminuten mit (vor dem Anruf kommt eine kurze Ansage, dann eine Taste drücken). Später kostet eine eigene Nummer etwa 1 bis 2 € im Monat, dazu wenige Cent pro Minute. Account SID und Auth Token stehen auf der Startseite der Console.</p>
          <div className="ph-grid">
            <label>Account SID<input value={f.sid} onChange={set('sid')} placeholder="AC…" autoComplete="off" spellCheck={false} /></label>
            <label>Auth Token<input type="password" value={f.token} onChange={set('token')} placeholder={p.hasToken ? 'gespeichert, neu eingeben zum Ändern' : '32 Zeichen'} autoComplete="off" /></label>
            <label>Twilio-Nummer<input type="tel" value={f.from} onChange={set('from')} placeholder="+49 30 1234567" autoComplete="off" /></label>
          </div>
          <div className="ph-actions">
            <button className="btn small" disabled={busy !== ''}>{busy === 'save' ? 'Speichert …' : 'Speichern'}</button>
            <button type="button" className="btn ghost small" disabled={!ready || busy !== ''} onClick={test}>{busy === 'test' ? 'Ruft an …' : 'Testanruf'}</button>
            {p.base && <span className="mut small">Twilio erreicht Teamwerk unter {p.base.replace(/^https?:\/\//, '')}</span>}
          </div>
        </form>
      )}
    </section>
  );
}

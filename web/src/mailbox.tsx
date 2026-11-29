import { useState, type FormEvent } from 'react';
import { call, type CatalogT, type ConnectorT, type MailT } from './api';
import { Icon } from './ui';
import { act, toast } from './bus';
import { t } from './i18n';

/** Known providers by address domain. Everything else: imap.<domain> / smtp.<domain>. */
type Preset = { host: string; port: number; smtpHost: string; smtpPort: number; hint?: string; blocked?: string };
const APP_PW = t('Braucht ein App-Passwort (in den Kontoeinstellungen, setzt Zwei-Faktor-Anmeldung voraus).');
const PRESETS: [RegExp, Preset][] = [
  [/^gmx\.(de|net|at|ch|com)$/, { host: 'imap.gmx.net', port: 993, smtpHost: 'mail.gmx.net', smtpPort: 465, hint: t('IMAP muss bei GMX unter E-Mail › Einstellungen › POP3/IMAP Abruf eingeschaltet sein.') }],
  [/^web\.de$/, { host: 'imap.web.de', port: 993, smtpHost: 'smtp.web.de', smtpPort: 587, hint: t('IMAP muss bei Web.de unter Einstellungen › POP3/IMAP Abruf eingeschaltet sein.') }],
  [/^t-online\.de$/, { host: 'secureimap.t-online.de', port: 993, smtpHost: 'securesmtp.t-online.de', smtpPort: 465, hint: t('Nimm das E-Mail-Passwort aus dem Telekom-Kundencenter, nicht das Login-Passwort.') }],
  [/^(gmail|googlemail)\.com$/, { host: 'imap.gmail.com', port: 993, smtpHost: 'smtp.gmail.com', smtpPort: 465, hint: `${APP_PW} ${t('Ist der Eintrag „Gmail“ freigeschaltet, geht es dort einfacher: ein Klick mit deinem Google-Konto, kein Passwort.')}` }],
  [/^(icloud|me|mac)\.com$/, { host: 'imap.mail.me.com', port: 993, smtpHost: 'smtp.mail.me.com', smtpPort: 587, hint: APP_PW }],
  [/^yahoo\.(com|de)$/, { host: 'imap.mail.yahoo.com', port: 993, smtpHost: 'smtp.mail.yahoo.com', smtpPort: 465, hint: APP_PW }],
  [/^posteo\.(de|net)$/, { host: 'posteo.de', port: 993, smtpHost: 'posteo.de', smtpPort: 465 }],
  [/^mailbox\.org$/, { host: 'imap.mailbox.org', port: 993, smtpHost: 'smtp.mailbox.org', smtpPort: 465 }],
  [/^(outlook|hotmail|live|msn)\.(com|de)$/, { host: 'outlook.office365.com', port: 993, smtpHost: 'smtp.office365.com', smtpPort: 587, blocked: t('Microsoft erlaubt für Outlook.com keine Anmeldung per Passwort mehr. Das klappt hier deshalb nicht.') }],
];
function guess(email: string): Preset | null {
  const d = email.split('@')[1]?.trim().toLowerCase();
  if (!d || !d.includes('.')) return null;
  return PRESETS.find(([re]) => re.test(d))?.[1] ?? { host: `imap.${d}`, port: 993, smtpHost: `smtp.${d}`, smtpPort: 465, hint: t('Server geraten. Steht bei deinem Anbieter etwas anderes (z. B. IONOS: imap.ionos.de, Strato: imap.strato.de, Hostinger: imap.hostinger.com), trag es unter „Server“ ein.') };
}

/**
 * Add an e-mail account, or change one (con). The server only saves it after a working login,
 * so a wrong password shows up here and never as a broken connection later.
 * Gmail has its own entry with Google-Login (server/google.ts); this form is for every other provider.
 */
export function MailForm({ con, entry, done, cancel }: { con?: ConnectorT; entry?: CatalogT; done: (c: ConnectorT) => void; cancel?: () => void }) {
  const m = con?.mail;
  const [user, setUser] = useState(m?.user ?? '');
  const [server, setServer] = useState<MailT>(m ?? { host: '', port: 993, user: '', smtpHost: '', smtpPort: 465 });
  const [send, setSend] = useState(m ? !!m.smtpHost : true);
  const [showServer, setShowServer] = useState(!!con);
  const [touched, setTouched] = useState(!!con); // server fields edited by hand: stop guessing
  const [busy, setBusy] = useState(false);
  const preset = !con ? guess(user) : null;

  const onUser = (v: string) => {
    setUser(v);
    const p = guess(v);
    if (p && !touched) setServer({ host: p.host, port: p.port, user: '', smtpHost: p.smtpHost, smtpPort: p.smtpPort });
  };
  const edit = (k: keyof MailT, v: string) => { setTouched(true); setServer({ ...server, [k]: k.endsWith('ort') ? Number(v) || 0 : v.trim() }); };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    // Google shows app passwords in groups of four ("abcd efgh ijkl mnop"); the spaces are not part of it.
    const password = /gmail\.com$/.test(server.host) ? (f.password ?? '').replace(/\s+/g, '') : f.password;
    const body = { kind: 'imap', catalogId: entry?.id, name: f.name, user: user.trim(), password, host: server.host, port: server.port,
      smtpHost: send ? server.smtpHost : '', smtpPort: server.smtpPort, from: send ? f.from ?? '' : '' };
    setBusy(true);
    const r = await act(call<ConnectorT>(con ? 'PATCH' : 'POST', con ? `/connectors/${con.id}` : '/connectors', body));
    setBusy(false);
    if (!r) return;
    toast(con ? t('Zugang geprüft und gespeichert.') : t('Postfach {account} verbunden. Gib es jetzt einem Agenten frei.', { account: r.account ?? '' }));
    done(r);
  };

  return (
    <form className="card form cx-form" onSubmit={submit}>
      <label>{t('E-Mail-Adresse')}<input value={user} onChange={(e) => onUser(e.target.value)} type="email" autoComplete="off" placeholder={t('du@firma.de')} required autoFocus={!con} /></label>
      <label>{t('Passwort')}<input name="password" type="password" autoComplete="new-password" required={!con} placeholder={con ? t('gespeichert, leer lassen') : t('Passwort oder App-Passwort')} /></label>
      {preset?.blocked ? <p className="wide cx-hint bad">{preset.blocked}</p> : preset?.hint ? <p className="wide cx-hint">{preset.hint}</p> : null}
      <label className="wide cx-check"><input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} />{t('Senden erlauben (SMTP). Jede E-Mail wartet vorher auf dein Ja.')}</label>

      {showServer ? (
        <>
          <label>{t('IMAP-Server')}<input value={server.host} onChange={(e) => edit('host', e.target.value)} required placeholder={t('imap.anbieter.de')} /></label>
          <label>{t('IMAP-Port')}<input value={server.port || ''} onChange={(e) => edit('port', e.target.value)} inputMode="numeric" required placeholder="993" /></label>
          {send && <>
            <label>{t('SMTP-Server')}<input value={server.smtpHost ?? ''} onChange={(e) => edit('smtpHost', e.target.value)} required placeholder={t('smtp.anbieter.de')} /></label>
            <label>{t('SMTP-Port')}<input value={server.smtpPort || ''} onChange={(e) => edit('smtpPort', e.target.value)} inputMode="numeric" required placeholder={t('465 oder 587')} /></label>
            <label>{t('Absender')}<input name="from" defaultValue={m?.from ?? ''} placeholder={t('optional, Standard: die E-Mail-Adresse')} /></label>
          </>}
          <label>{t('Name')}<input name="name" defaultValue={con?.name ?? ''} placeholder={t('optional, z. B. Büro')} /></label>
          <p className="wide cx-hint">{t('Nur verschlüsselt: Port 993 bzw. 465 mit TLS, andere Ports nur mit STARTTLS.')}</p>
        </>
      ) : (
        <p className="wide cx-hint">{server.host ? <>{t('Server: {host}', { host: server.host })}{send && server.smtpHost ? ` · ${server.smtpHost}` : ''}. </> : null}
          <button type="button" className="cx-linkbtn" onClick={() => setShowServer(true)}>{t('Server und Name anpassen')}</button></p>
      )}

      <div className="wide actions">
        <button className="btn small" disabled={busy || !!preset?.blocked}>{busy ? t('Prüfe Zugang…') : con ? t('Prüfen und speichern') : t('Verbinden')}</button>
        {cancel && <button type="button" className="btn ghost small" onClick={cancel}>{t('Abbrechen')}</button>}
        <span className="cx-hint"><Icon n="key" size={12} /> {t('Das Passwort liegt nur auf dem Teamwerk-Server. Agenten sehen es nie.')}</span>
      </div>
    </form>
  );
}

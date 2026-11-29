import { useEffect, useRef, useState } from 'react';
import { call, type State } from './api';
import { canAdmin } from './members';
import { Icon } from './ui';
import { t } from './i18n';
import { BUY_URL, date } from './license';

/** Selbst gehostet: Stand der Update-Prüfung (server/update.ts). canRun: Update per Klick möglich (Installation über install.sh). */
export type UpdateT = {
  on: boolean; current: string; latest?: string; latestAt?: string; available: boolean; canRun?: boolean;
  /** expired: neuere Version erschienen, aber nach dem Update-Jahr (updatesUntil) – wird nicht angeboten. */
  expired?: boolean; updatesUntil?: number;
  run?: { step: 'pull' | 'restart' | 'error'; failed?: 'pull' | 'restart'; error?: string };
};
const CMD = 'sudo plush update';
const KEY = 'tw-update-dismissed';

export function useUpdate(enabled: boolean): [UpdateT | null, (u: UpdateT) => void] {
  const [u, setU] = useState<UpdateT | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let off = false;
    const load = () => void call<UpdateT>('GET', '/update').then((r) => { if (!off && typeof r?.available === 'boolean') setU(r); }, () => {});
    load();
    const iv = setInterval(load, 3 * 3600_000);
    return () => { off = true; clearInterval(iv); };
  }, [enabled]);
  return [u, setU];
}

/** Leiste „Neue Version verfügbar“ für Admins: Update per Klick, sonst Befehl zum Kopieren. Pro Version wegklickbar. */
export function UpdateBanner({ s }: { s: State }) {
  const [u, setU] = useUpdate(!!s.settings.selfhost && canAdmin(s));
  const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) ?? '');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const from = useRef('');

  // Während des Updates alle 2 s nachfragen. Ist der Server weg, startet er gerade neu; meldet er eine neue Version: neu laden.
  const running = busy || u?.run?.step === 'pull' || u?.run?.step === 'restart';
  useEffect(() => {
    if (!running) return;
    const iv = setInterval(() => {
      void fetch('/api/update', { headers: authHeader() }).then((r) => r.json()).then((r: UpdateT) => {
        if (from.current && r.current && r.current !== from.current) location.reload();
        else setU(r);
      }, () => { /* startet gerade neu */ });
    }, 2000);
    return () => clearInterval(iv);
  }, [running, setU]);

  if (u?.expired && u.latest && hidden !== u.latest && !running) return (
    <div className="upd-banner" role="status">
      <span className="upd-dot" />
      <span className="upd-text"><b>{t('Neue Plush-Version erschienen.')}</b> {t('Dein Update-Jahr ist am {date} abgelaufen, deine Version läuft unbefristet weiter. Für neue Versionen brauchst du einen neuen Schlüssel.', { date: u.updatesUntil ? date(u.updatesUntil) : '' })}</span>
      <a className="upd-btn upd-go" href={BUY_URL} target="_blank" rel="noopener">{t('Neuer Schlüssel')}</a>
      <button type="button" className="upd-x" onClick={() => { localStorage.setItem(KEY, u.latest!); setHidden(u.latest!); }} aria-label={t('Ausblenden')} title={t('Bis zur nächsten Version ausblenden')}><Icon n="x" size={14} /></button>
    </div>
  );
  if (!u?.available || !u.latest || (hidden === u.latest && !running)) return null;
  const copy = () => { void navigator.clipboard?.writeText(CMD).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }); };
  const close = () => { localStorage.setItem(KEY, u.latest!); setHidden(u.latest!); };
  const go = () => {
    from.current = u.current; setBusy(true); setErr('');
    call<UpdateT>('POST', '/update').then((r) => setU(r), (e: Error) => { setErr(e.message); setBusy(false); });
  };
  const failed = u.run?.step === 'error' ? (u.run.failed === 'pull' ? t('Die neue Version ließ sich nicht laden.') : t('Der Neustart ließ sich nicht anstoßen.')) : '';
  const step = u.run?.step === 'restart' ? t('Plush startet neu … gleich geht es weiter.') : t('Neue Version wird geladen … das kann ein paar Minuten dauern.');

  if (running) return (
    <div className="upd-banner" role="status"><i className="spin upd-spin" /><span className="upd-text"><b>{t('Plush wird aktualisiert.')}</b> {step}</span></div>
  );
  return (
    <div className="upd-banner" role="status">
      <span className="upd-dot" />
      <span className="upd-text">
        <b>{t('Neue Plush-Version verfügbar.')}</b>{' '}
        {failed || err ? <span className="upd-err">{failed || err}{u.run?.error ? ` (${u.run.error.slice(0, 160)})` : ''} {t('Alternativ auf dem Server:')}</span>
          : u.canRun ? t('Aktualisieren dauert ein paar Minuten, Plush startet dabei kurz neu.') : t('Auf dem Server ausführen:')}
      </span>
      {(!u.canRun || failed || err) && <><code>{CMD}</code><button type="button" className="upd-btn" onClick={copy}>{copied ? t('Kopiert') : t('Kopieren')}</button></>}
      {u.canRun && <button type="button" className="upd-btn upd-go" onClick={go}>{failed || err ? t('Nochmal versuchen') : t('Jetzt aktualisieren')}</button>}
      <button type="button" className="upd-x" onClick={close} aria-label={t('Ausblenden')} title={t('Bis zur nächsten Version ausblenden')}><Icon n="x" size={14} /></button>
    </div>
  );
}

/** Anmeldung für die Nachfragen während des Neustarts (fetch statt call: Fehler sollen hier keine Hinweise auslösen). */
function authHeader(): Record<string, string> {
  try { const s = JSON.parse(localStorage.getItem('tw-auth-local') ?? 'null') as { access_token?: string } | null; return s?.access_token ? { authorization: `Bearer ${s.access_token}` } : {}; } catch { return {}; }
}

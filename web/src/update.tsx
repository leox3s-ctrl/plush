import { useEffect, useRef, useState } from 'react';
import { call, type State } from './api';
import { canAdmin } from './members';
import { Icon } from './ui';
import { t, locale } from './i18n';
import { BUY_URL, date } from './license';
import { Toggle } from './settings';

/** Selbst gehostet: Stand der Update-Prüfung (server/update.ts). canRun: Update per Klick möglich (Installation über install.sh). */
export type UpdateT = {
  on: boolean; current: string; latest?: string; latestAt?: string; available: boolean; canRun?: boolean;
  /** expired: neuere Version erschienen, aber nach dem Update-Jahr (updatesUntil) – wird nicht angeboten. */
  expired?: boolean; updatesUntil?: number;
  run?: { step: 'pull' | 'restart' | 'error'; failed?: 'pull' | 'restart'; error?: string };
  /** auto: spielt neue Versionen selbst ein; autoLocked: auf dem Server abgeschaltet (PLUSH_AUTO_UPDATE=0). */
  auto?: boolean; autoLocked?: boolean;
};
const CMD = 'sudo plush update';
const KEY = 'tw-update-dismissed';

/* Ein Stand für alle: Leiste, Karte und die Punkte an Plush-Menü und Einstellungen fragen nicht jede für sich nach. */
let shared: UpdateT | null = null;
const subs = new Set<(u: UpdateT | null) => void>();
let timer = 0;
const publish = (u: UpdateT) => { shared = u; for (const f of subs) f(u); };
const load = () => void call<UpdateT>('GET', '/update').then((r) => { if (typeof r?.available === 'boolean') publish(r); }, () => {});

export function useUpdate(enabled: boolean): [UpdateT | null, (u: UpdateT) => void] {
  const [u, setU] = useState<UpdateT | null>(shared);
  useEffect(() => {
    if (!enabled) return;
    subs.add(setU);
    if (!timer) { load(); timer = window.setInterval(load, 30 * 60_000); }
    return () => { subs.delete(setU); if (!subs.size) { clearInterval(timer); timer = 0; } };
  }, [enabled]);
  return [u, publish];
}

/** Gibt es eine Version, die man installieren kann? Für die Punkte am Plush-Menü und an „Einstellungen“. */
export function useUpdateDot(s: State): boolean {
  const [u] = useUpdate(!!s.settings.selfhost && canAdmin(s));
  return !!u?.available;
}

/** Gemeinsamer Ablauf für Leiste und Einstellungen: Stand, Update anstoßen, während des Neustarts nachfragen. */
function useUpdateRunner(s: State) {
  const [u, setU] = useUpdate(!!s.settings.selfhost && canAdmin(s));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [checking, setChecking] = useState(false);
  const from = useRef('');
  // Während des Updates alle 2 s nachfragen. Ist der Server weg, startet er gerade neu; meldet er eine neue Version: neu laden.
  const running = busy || u?.run?.step === 'pull' || u?.run?.step === 'restart';
  useEffect(() => {
    if (!running) return;
    if (!from.current && u) from.current = u.current;
    const iv = setInterval(() => {
      void fetch('/api/update', { headers: authHeader() }).then((r) => r.json()).then((r: UpdateT) => {
        if (from.current && r.current && r.current !== from.current) location.reload();
        else { setU(r); if (r.run?.step === 'error') setBusy(false); }
      }, () => { /* startet gerade neu */ });
    }, 2000);
    return () => clearInterval(iv);
  }, [running, setU, u]);
  const go = () => {
    if (!u) return;
    from.current = u.current; setBusy(true); setErr('');
    call<UpdateT>('POST', '/update').then((r) => setU(r), (e: Error) => { setErr(e.message); setBusy(false); });
  };
  const check = () => { setChecking(true); call<UpdateT>('POST', '/update/check').then((r) => setU(r), () => {}).finally(() => setChecking(false)); };
  const failed = u?.run?.step === 'error' ? (u.run.failed === 'pull' ? t('Die neue Version ließ sich nicht laden.') : t('Der Neustart ließ sich nicht anstoßen.')) : '';
  const problem = failed || err ? `${failed || err}${u?.run?.error ? ` (${u.run.error.slice(0, 160)})` : ''}` : '';
  const step = u?.run?.step === 'restart' ? t('Plush startet neu … gleich geht es weiter.') : t('Neue Version wird geladen … das kann ein paar Minuten dauern.');
  return { u, setU, running, step, problem, go, check, checking };
}

function useCopy(): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  return [copied, () => { void navigator.clipboard?.writeText(CMD).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }); }];
}

/** Leiste „Neue Version verfügbar“ für Admins: Update per Klick, sonst Befehl zum Kopieren. Pro Version wegklickbar. */
export function UpdateBanner({ s }: { s: State }) {
  const { u, running, step, problem, go } = useUpdateRunner(s);
  const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) ?? '');
  const [copied, copy] = useCopy();
  if (u?.expired && u.latest && hidden !== u.latest && !running) return (
    <div className="upd-banner" role="status">
      <span className="upd-dot" />
      <span className="upd-text"><b>{t('Neue Plush-Version erschienen.')}</b> {t('Dein Update-Jahr ist am {date} abgelaufen, deine Version läuft unbefristet weiter. Für neue Versionen brauchst du einen neuen Schlüssel.', { date: u.updatesUntil ? date(u.updatesUntil) : '' })}</span>
      <a className="upd-btn upd-go" href={BUY_URL} target="_blank" rel="noopener">{t('Neuer Schlüssel')}</a>
      <button type="button" className="upd-x" onClick={() => { localStorage.setItem(KEY, u.latest!); setHidden(u.latest!); }} aria-label={t('Ausblenden')} title={t('Bis zur nächsten Version ausblenden')}><Icon n="x" size={14} /></button>
    </div>
  );
  if (!u?.available || !u.latest || (hidden === u.latest && !running)) return null;
  const close = () => { localStorage.setItem(KEY, u.latest!); setHidden(u.latest!); };
  if (running) return (
    <div className="upd-banner" role="status"><i className="spin upd-spin" /><span className="upd-text"><b>{t('Plush wird aktualisiert.')}</b> {step}</span></div>
  );
  return (
    <div className="upd-banner" role="status">
      <span className="upd-dot" />
      <span className="upd-text">
        <b>{t('Neue Plush-Version verfügbar.')}</b>{' '}
        {problem ? <span className="upd-err">{problem} {t('Alternativ auf dem Server:')}</span>
          : u.canRun ? (u.auto ? t('Kommt von selbst, sobald gerade kein Agent arbeitet. Oder jetzt, Plush startet dabei kurz neu.') : t('Aktualisieren dauert ein paar Minuten, Plush startet dabei kurz neu.')) : t('Auf dem Server ausführen:')}
      </span>
      {(!u.canRun || problem) && <><code>{CMD}</code><button type="button" className="upd-btn" onClick={copy}>{copied ? t('Kopiert') : t('Kopieren')}</button></>}
      {u.canRun && <button type="button" className="upd-btn upd-go" onClick={go}>{problem ? t('Nochmal versuchen') : t('Jetzt aktualisieren')}</button>}
      <button type="button" className="upd-x" onClick={close} aria-label={t('Ausblenden')} title={t('Bis zur nächsten Version ausblenden')}><Icon n="x" size={14} /></button>
    </div>
  );
}

const short = (v?: string) => (v ? v.slice(0, 7) : '–');
const dayOf = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '');

/** Karte „Updates“ in Einstellungen → Allgemein (Web, Mac- und iPhone-App teilen diese Seite). Nur selbst gehostet, nur Admins. */
export function UpdateCard({ s }: { s: State }) {
  const { u, setU, running, step, problem, go, check, checking } = useUpdateRunner(s);
  const [copied, copy] = useCopy();
  const [autoBusy, setAutoBusy] = useState(false);
  if (!u?.on) return null;
  const toggleAuto = () => { setAutoBusy(true); call<UpdateT>('POST', '/update/auto', { on: !u.auto }).then((r) => setU(r), () => {}).finally(() => setAutoBusy(false)); };
  const showCmd = !!u.available && (!u.canRun || !!problem) && !running;
  return (
    <section className="card upd-card">
      <h3>{t('Updates')}</h3>
      <div className="prow"><div className="prow-main static">
        <span className="grow">
          <b>{running ? t('Plush wird aktualisiert.') : u.available ? t('Neue Version verfügbar') : u.expired ? t('Neue Version erschienen') : t('Plush ist aktuell')}</b>
          <small>{running ? step
            : u.expired ? t('Dein Update-Jahr ist am {date} abgelaufen, deine Version läuft unbefristet weiter. Für neue Versionen brauchst du einen neuen Schlüssel.', { date: u.updatesUntil ? date(u.updatesUntil) : '' })
            : u.available ? t('Installiert: {cur} · Neu: {new}{date}', { cur: short(u.current), new: short(u.latest), date: u.latestAt ? ` (${dayOf(u.latestAt)})` : '' })
            : t('Version {cur}', { cur: short(u.current) })}</small>
        </span>
        {running ? <i className="spin" />
          : u.expired ? <a className="btn small" href={BUY_URL} target="_blank" rel="noopener">{t('Neuer Schlüssel')}</a>
          : u.available && u.canRun ? <button className="btn small" onClick={go}>{problem ? t('Nochmal versuchen') : t('Jetzt aktualisieren')}</button>
          : <button className="btn small ghost" onClick={check} disabled={checking}>{checking ? <i className="spin" /> : null}{t('Nach Updates suchen')}</button>}
      </div></div>
      {problem && <p className="upd-card-note err">{problem}</p>}
      {showCmd && (
        <div className="upd-card-cmd"><span>{t('Auf dem Server ausführen:')}</span><code>{CMD}</code><button className="btn small ghost" onClick={copy}>{copied ? t('Kopiert') : t('Kopieren')}</button></div>
      )}
      {u.canRun && !u.autoLocked && (
        <Toggle on={!!u.auto} title={t('Automatisch aktualisieren')} disabled={autoBusy} onClick={toggleAuto}
          sub={t('Neue Versionen kommen von selbst, sobald sie eine halbe Stunde alt sind und gerade kein Agent arbeitet. Plush startet dabei kurz neu, deine Daten bleiben erhalten.')} />
      )}
      {!running && !showCmd && <p className="upd-card-note">{u.canRun ? (u.auto && !u.autoLocked ? t('Plush sucht jede Stunde selbst nach Updates.') : t('Plush sucht jede Stunde selbst nach Updates. Beim Aktualisieren startet es kurz neu, deine Daten bleiben erhalten.')) : t('Plush sucht jede Stunde selbst nach Updates. Aktualisiert wird auf dem Server mit {cmd}.', { cmd: CMD })}</p>}
    </section>
  );
}

/** Anmeldung für die Nachfragen während des Neustarts (fetch statt call: Fehler sollen hier keine Hinweise auslösen). */
function authHeader(): Record<string, string> {
  try { const s = JSON.parse(localStorage.getItem('tw-auth-local') ?? 'null') as { access_token?: string } | null; return s?.access_token ? { authorization: `Bearer ${s.access_token}` } : {}; } catch { return {}; }
}

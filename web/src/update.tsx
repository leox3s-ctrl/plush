import { useEffect, useRef, useState } from 'react';
import { call, type State } from './api';
import { canAdmin } from './members';
import { Icon } from './ui';
import { t, locale } from './i18n';
import { Toggle } from './settings';

/** Self-hosted: state of the update check (server/update.ts). canRun: update by click is possible (installed via install.sh). */
export type UpdateT = {
  on: boolean; current: string; latest?: string; latestAt?: string; available: boolean; canRun?: boolean;
  run?: { step: 'pull' | 'restart' | 'error'; failed?: 'pull' | 'verify' | 'restart'; error?: string };
  /** auto: installs new versions by itself; autoLocked: turned off on the server (PLUSH_AUTO_UPDATE=0). */
  auto?: boolean; autoLocked?: boolean;
};
const CMD = 'sudo plush update';
const KEY = 'tw-update-dismissed';

/* One state for everyone: bar, card and the dots on the Plush menu and settings don't each ask on their own. */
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

/** Is there a version that can be installed? For the dots on the Plush menu and on „Einstellungen“. */
export function useUpdateDot(s: State): boolean {
  const [u] = useUpdate(!!s.settings.selfhost && canAdmin(s));
  return !!u?.available;
}

/** Shared flow for bar and settings: state, trigger the update, poll during the restart. */
function useUpdateRunner(s: State) {
  const [u, setU] = useUpdate(!!s.settings.selfhost && canAdmin(s));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [checking, setChecking] = useState(false);
  const from = useRef('');
  // During the update, poll every 2 s. If the server is gone, it is restarting; if it reports a new version: reload.
  const running = busy || u?.run?.step === 'pull' || u?.run?.step === 'restart';
  useEffect(() => {
    if (!running) return;
    if (!from.current && u) from.current = u.current;
    const iv = setInterval(() => {
      void fetch('/api/update', { headers: authHeader() }).then((r) => r.json()).then((r: UpdateT) => {
        if (from.current && r.current && r.current !== from.current) location.reload();
        else { setU(r); if (r.run?.step === 'error') setBusy(false); }
      }, () => { /* restarting right now */ });
    }, 2000);
    return () => clearInterval(iv);
  }, [running, setU, u]);
  const go = () => {
    if (!u) return;
    from.current = u.current; setBusy(true); setErr('');
    call<UpdateT>('POST', '/update').then((r) => setU(r), (e: Error) => { setErr(e.message); setBusy(false); });
  };
  const check = () => { setChecking(true); call<UpdateT>('POST', '/update/check').then((r) => setU(r), () => {}).finally(() => setChecking(false)); };
  const failed = u?.run?.step === 'error' ? (u.run.failed === 'pull' ? t('Die neue Version ließ sich nicht laden.') : u.run.failed === 'verify' ? t('Die neue Version ist nicht gültig signiert und wurde nicht installiert.') : t('Der Neustart ließ sich nicht anstoßen.')) : '';
  const problem = failed || err ? `${failed || err}${u?.run?.error ? ` (${u.run.error.slice(0, 160)})` : ''}` : '';
  const step = u?.run?.step === 'restart' ? t('Plush startet neu … gleich geht es weiter.') : t('Neue Version wird geladen … das kann ein paar Minuten dauern.');
  return { u, setU, running, step, problem, go, check, checking };
}

function useCopy(): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  return [copied, () => { void navigator.clipboard?.writeText(CMD).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }); }];
}

/** „Neue Version verfügbar“ bar for admins: update by click, otherwise a command to copy. Can be dismissed per version. */
export function UpdateBanner({ s }: { s: State }) {
  const { u, running, step, problem, go } = useUpdateRunner(s);
  const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) ?? '');
  const [copied, copy] = useCopy();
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

/** „Updates“ in the settings window. Self-hosted only, admins only; otherwise a single quiet line. */
export function UpdateCard({ s, page }: { s: State; page?: boolean }) {
  const { u, setU, running, step, problem, go, check, checking } = useUpdateRunner(s);
  const [copied, copy] = useCopy();
  const [autoBusy, setAutoBusy] = useState(false);
  if (!u?.on) return page ? <p className="mut">{t('Updates gibt es nur, wenn Plush auf deinem eigenen Server läuft.')}</p> : null;
  const toggleAuto = () => { setAutoBusy(true); call<UpdateT>('POST', '/update/auto', { on: !u.auto }).then((r) => setU(r), () => {}).finally(() => setAutoBusy(false)); };
  const showCmd = !!u.available && (!u.canRun || !!problem) && !running;
  return (
    <section className="card upd-card">
      {!page && <h3>{t('Updates')}</h3>}
      <div className="prow"><div className="prow-main static">
        <span className="grow">
          <b>{running ? t('Plush wird aktualisiert.') : u.available ? t('Neue Version verfügbar') : t('Plush ist aktuell')}</b>
          <small>{running ? step
            : u.available ? t('Installiert: {cur} · Neu: {new}{date}', { cur: short(u.current), new: short(u.latest), date: u.latestAt ? ` (${dayOf(u.latestAt)})` : '' })
            : t('Version {cur}', { cur: short(u.current) })}</small>
        </span>
        {running ? <i className="spin" />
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

/** Login for the polls during the restart (fetch instead of call: errors shouldn't trigger notices here). */
function authHeader(): Record<string, string> {
  try { const s = JSON.parse(localStorage.getItem('tw-auth-local') ?? 'null') as { access_token?: string } | null; return s?.access_token ? { authorization: `Bearer ${s.access_token}` } : {}; } catch { return {}; }
}

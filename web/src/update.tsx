import { useEffect, useState } from 'react';
import { call, type State } from './api';
import { canAdmin } from './members';
import { Icon } from './ui';
import { t } from './i18n';

/** Selbst gehostet: Stand der Update-Prüfung (server/update.ts). */
export type UpdateT = { on: boolean; current: string; latest?: string; latestAt?: string; available: boolean };
const CMD = 'sudo plush update';
const KEY = 'tw-update-dismissed';

export function useUpdate(enabled: boolean): UpdateT | null {
  const [u, setU] = useState<UpdateT | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let off = false;
    const load = () => void call<UpdateT>('GET', '/update').then((r) => { if (!off && typeof r?.available === 'boolean') setU(r); }, () => {});
    load();
    const iv = setInterval(load, 3 * 3600_000);
    return () => { off = true; clearInterval(iv); };
  }, [enabled]);
  return u;
}

/** Leiste „Neue Version verfügbar“ für Admins, pro Version wegklickbar. */
export function UpdateBanner({ s }: { s: State }) {
  const u = useUpdate(!!s.settings.selfhost && canAdmin(s));
  const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) ?? '');
  const [copied, setCopied] = useState(false);
  if (!u?.available || !u.latest || hidden === u.latest) return null;
  const copy = () => { void navigator.clipboard?.writeText(CMD).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }); };
  const close = () => { localStorage.setItem(KEY, u.latest!); setHidden(u.latest!); };
  return (
    <div className="upd-banner" role="status">
      <span className="upd-dot" />
      <span className="upd-text"><b>{t('Neue Plush-Version verfügbar.')}</b> {t('Auf dem Server ausführen:')}</span>
      <code>{CMD}</code>
      <button type="button" className="upd-btn" onClick={copy}>{copied ? t('Kopiert') : t('Kopieren')}</button>
      <button type="button" className="upd-x" onClick={close} aria-label={t('Ausblenden')} title={t('Bis zur nächsten Version ausblenden')}><Icon n="x" size={14} /></button>
    </div>
  );
}

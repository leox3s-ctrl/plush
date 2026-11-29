import { useEffect, useState } from 'react';
import { call, type LicenseT } from './api';
import { act } from './bus';
import { t, locale } from './i18n';

/** „10 €“ bzw. „€10“, Cent nur wenn nötig. */
export const priceText = (l: Pick<LicenseT, 'price'>) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: l.price % 1 ? 2 : 0 }).format(l.price);
export const day = (ts: number) => new Date(ts).toLocaleDateString(locale, { day: 'numeric', month: 'long' });
export const date = (ts: number) => new Date(ts).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Öffnet die Bezahlseite von Polar. Im Browser im selben Fenster; die Mac- und die iPhone-App öffnen fremde
 * Adressen von selbst im Browser und bleiben stehen, deshalb fragt die Sperrseite danach regelmäßig nach (useLicense).
 */
/** Kaufseite für selbst gehostete Server: Dort gibt es nach der Zahlung den Lizenzschlüssel. */
export const BUY_URL = 'https://useplush.com/license';

/** Lizenzschlüssel eintragen (selbst gehostet, nur Admins). */
export const sendLicenseKey = (key: string) => call<LicenseT>('POST', '/license/key', { key });

export async function buyLicense() {
  const r = await call<{ url: string | null }>('POST', '/license/checkout');
  if (r.url) location.href = r.url; else location.reload();
}

/** Stand der Lizenz vom Gateway. null: noch nicht geladen oder Server ohne Lizenzsystem. poll: alle 4 s neu, solange sichtbar. */
export function useLicense(poll = false): LicenseT | null {
  const [lic, setLic] = useState<LicenseT | null>(null);
  useEffect(() => {
    let off = false;
    const load = () => { if (!document.hidden) void call<LicenseT>('GET', '/license').then((l) => { if (!off && typeof l?.licensed === 'boolean') setLic(l); }, () => {}); };
    load();
    if (!poll) return () => { off = true; };
    const iv = setInterval(load, 4000);
    document.addEventListener('visibilitychange', load);
    return () => { off = true; clearInterval(iv); document.removeEventListener('visibilitychange', load); };
  }, [poll]);
  return lic;
}

/** Karte in Einstellungen → Allgemein. Das Haupt-Team und Server ohne Lizenzsystem sehen nichts. */
export function LicenseCard() {
  const lic = useLicense();
  const [busy, setBusy] = useState(false);
  if (!lic || !lic.on || lic.exempt) return null;
  if (lic.selfhost) return (
    <section className="card">
      <h3>{t('Lizenz')}</h3>
      <div className="prow"><div className="prow-main static">
        <span className="grow"><b>{t('Lizenz aktiv')}</b><small>{lic.email ? t('Lebenslang, gekauft mit {email}.', { email: lic.email }) : t('Lebenslang für diese Installation.')}</small></span><span className="pill">{t('Aktiv')}</span>
      </div></div>
      {lic.updatesUntil && <div className="prow"><div className="prow-main static">
        {lic.updatesUntil > Date.now()
          ? <span className="grow"><b>{t('Updates bis {date}', { date: date(lic.updatesUntil) })}</b><small>{t('Ein Jahr Updates ist im Kauf enthalten. Danach läuft deine Version unbefristet weiter.')}</small></span>
          : <><span className="grow"><b>{t('Update-Jahr abgelaufen am {date}', { date: date(lic.updatesUntil) })}</b><small>{t('Deine Version läuft unbefristet weiter. Für neue Versionen brauchst du einen neuen Schlüssel.')}</small></span><a className="btn small" href={BUY_URL} target="_blank" rel="noopener">{t('Neuer Schlüssel')}</a></>}
      </div></div>}
    </section>
  );
  const buy = () => { setBusy(true); void act(buyLicense()).finally(() => setBusy(false)); };
  return (
    <section className="card">
      <h3>{t('Lizenz')}</h3>
      <div className="prow"><div className="prow-main static">
        {lic.paid
          ? <><span className="grow"><b>{t('Lizenz aktiv')}</b><small>{t('Gekauft am {day}. Gilt dauerhaft für dieses Team.', { day: day(lic.paidAt ?? Date.now()) })}</small></span><span className="pill">{t('Aktiv')}</span></>
          : <><span className="grow"><b>{t('Noch keine Lizenz')}</b><small>{t('Einmalig {price}, kein Abo, gilt lebenslang.', { price: priceText(lic) })}</small></span><button className="btn small" disabled={busy} onClick={buy}>{t('Lizenz kaufen')}</button></>}
      </div></div>
    </section>
  );
}

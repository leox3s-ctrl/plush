/**
 * Settings → Connect phone: QR code with the server address and a one-time code (server/pair.ts).
 * The iPhone app scans it (or the camera app opens teamwerk://connect …), takes over the address
 * and signs in with the code. The code is valid for 5 minutes and only once; after that the page fetches a new one by itself.
 */
import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { call } from './api';
import { Icon } from './ui';
import { t, locale } from './i18n';
import './pair.css';

type Pair = { code: string; expiresAt: number; login: boolean };

/** QR code as an SVG path: one rectangle per dark module, plus a 4-module quiet zone. */
function QR({ text, size = 220 }: { text: string; size?: number }) {
  const { d, n } = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { d, n: n + 8 };
  }, [text]);
  return (
    <svg className="pair-qr" width={size} height={size} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label={t('QR-Code zum Verbinden des Handys')}>
      <rect width={n} height={n} fill="#fff" />
      <path d={d} fill="#0f0f10" />
    </svg>
  );
}

const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

type Device = { name: string; at: number };
/** Split text with <b> from the dictionary into JSX: word order differs per language. */
const rich = (s: string) => s.split(/(<b>.*?<\/b>)/).map((p, i) => { const m = p.match(/^<b>(.*)<\/b>$/); return m ? <b key={i}>{m[1]}</b> : p; });
const when = (ts: number) => { const d = new Date(ts), now = new Date(); const hm = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === now.toDateString() ? t('heute {time}', { time: hm }) : `${d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })}, ${hm}`; };

export function PairSection() {
  const [p, setP] = useState<Pair | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [devices, setDevices] = useState<Device[]>([]);
  /** Since when this code has been shown: if a device connects after that, the page shows the confirmation. */
  const [since, setSince] = useState(Date.now());
  const [done, setDone] = useState<Device | null>(null);
  const fetchCode = () => { setErr(null); setDone(null); setSince(Date.now()); call<Pair>('POST', '/pair').then(setP, (e) => setErr(e.message)); };
  // While the page is open, check every 2.5 seconds whether a phone has connected.
  useEffect(() => {
    let stop = false;
    const poll = () => call<{ devices: Device[] }>('GET', '/pairing').then((r) => { if (stop) return; setDevices(r.devices); const fresh = r.devices.find((d) => d.at >= since - 1000); if (fresh) setDone(fresh); }, () => {});
    poll();
    const t = setInterval(poll, 2500);
    return () => { stop = true; clearInterval(t); };
  }, [since]);
  useEffect(fetchCode, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  // Expired: quietly fetch a new one while the page is open.
  useEffect(() => { if (p && !done && now > p.expiresAt) fetchCode(); }, [p, now > (p?.expiresAt ?? Infinity)]);
  const left = p ? Math.max(0, Math.round((p.expiresAt - now) / 1000)) : 0;
  const link = p ? `teamwerk://connect?server=${encodeURIComponent(location.origin)}&code=${encodeURIComponent(p.code)}` : '';

  const list = devices.length > 0 && (
    <div className="pair-devs">
      <div className="pair-devs-h">{t('Verbundene Geräte')}</div>
      {devices.map((d) => <div key={d.name} className="pair-dev"><Icon n="phone" size={16} /><span className="grow">{d.name}</span><span className="mut small">{t('verbunden {when}', { when: when(d.at) })}</span></div>)}
    </div>
  );
  if (done) return (
    <div className="card pair">
      <div className="pair-ok">
        <span className="pair-ok-ic"><Icon n="check" size={26} /></span>
        <div><b>{t('Dein {device} ist verbunden.', { device: done.name })}</b><p className="mut">{p?.login ? t('Die App ist jetzt mit diesem Plush verbunden und angemeldet.') : t('Die App ist jetzt mit diesem Plush verbunden.')} {t('Mitteilungen und Dynamic Island kommen über die App.')}</p></div>
      </div>
      {list}
      <div className="pair-foot"><span className="grow" /><button className="g2-btn" onClick={fetchCode}><Icon n="plus" size={14} />{t('Weiteres Gerät verbinden')}</button></div>
    </div>
  );
  return (
    <div className="card pair">
      <div className="pair-row">
        <div className="pair-box">{p ? <QR text={link} /> : <div className="pair-ph">{err ? <Icon n="x" size={22} /> : <i className="g2-spin" />}</div>}</div>
        <ol className="pair-steps">
          <li>{rich(t('Plush-App auf dem iPhone öffnen und <b>QR-Code am PC scannen</b> tippen. Oder einfach die Kamera-App auf den Code halten.'))}</li>
          <li>{p?.login ? t('Die App übernimmt die Adresse und meldet dich mit deinem Konto an. Ein Passwort brauchst du nicht.') : t('Die App übernimmt die Adresse dieses Servers. Anmelden musst du dich danach auf dem Handy noch selbst.')}</li>
          <li>{t('Fertig. Mitteilungen und Dynamic Island kommen über die App.')}</li>
        </ol>
      </div>
      {err && <p className="pair-note bad">{err}</p>}
      {local && <p className="pair-note">{t('Dieser Server läuft unter {host}. Das Handy erreicht ihn so nicht: Öffne Plush am PC über die richtige Adresse (z. B. die deines Servers) und zeig den Code dort.', { host: location.host })}</p>}
      <div className="pair-foot">
        <span className="mut small">{p ? t('Gilt noch {time} Minuten, nur einmal. Zeig ihn niemandem, der nicht in dein Konto soll.', { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` }) : t('Code wird geholt …')}</span>
        <button className="g2-btn" onClick={fetchCode}><Icon n="refresh" size={14} />{t('Neuer Code')}</button>
      </div>
      {list}
    </div>
  );
}

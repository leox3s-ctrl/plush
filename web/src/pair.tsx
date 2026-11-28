/**
 * Einstellungen → Handy verbinden: QR-Code mit Server-Adresse und Einmal-Code (server/pair.ts).
 * Die iPhone-App scannt ihn (oder die Kamera-App öffnet teamwerk://connect …), übernimmt die Adresse
 * und meldet sich mit dem Code an. Der Code gilt 5 Minuten und nur einmal; danach holt die Seite von selbst einen neuen.
 */
import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { call } from './api';
import { Icon } from './ui';
import './pair.css';

type Pair = { code: string; expiresAt: number; login: boolean };

/** QR-Code als SVG-Pfad: ein Rechteck pro dunklem Modul, dazu 4 Module Ruhezone. */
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
    <svg className="pair-qr" width={size} height={size} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label="QR-Code zum Verbinden des Handys">
      <rect width={n} height={n} fill="#fff" />
      <path d={d} fill="#0f0f10" />
    </svg>
  );
}

const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

export function PairSection() {
  const [p, setP] = useState<Pair | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const fetchCode = () => { setErr(null); call<Pair>('POST', '/pair').then(setP, (e) => setErr(e.message)); };
  useEffect(fetchCode, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  // Abgelaufen: still einen neuen holen, solange die Seite offen ist.
  useEffect(() => { if (p && now > p.expiresAt) fetchCode(); }, [p, now > (p?.expiresAt ?? Infinity)]);
  const left = p ? Math.max(0, Math.round((p.expiresAt - now) / 1000)) : 0;
  const link = p ? `teamwerk://connect?server=${encodeURIComponent(location.origin)}&code=${encodeURIComponent(p.code)}` : '';

  return (
    <div className="card pair">
      <div className="pair-row">
        <div className="pair-box">{p ? <QR text={link} /> : <div className="pair-ph">{err ? <Icon n="x" size={22} /> : <i className="g2-spin" />}</div>}</div>
        <ol className="pair-steps">
          <li>Teamwerk-App auf dem iPhone öffnen und <b>QR-Code am PC scannen</b> tippen. Oder einfach die Kamera-App auf den Code halten.</li>
          <li>Die App übernimmt die Adresse {p?.login ? <>und meldet dich mit deinem Konto an. Ein Passwort brauchst du nicht.</> : <>dieses Servers. Anmelden musst du dich danach auf dem Handy noch selbst.</>}</li>
          <li>Fertig. Mitteilungen und Dynamic Island kommen über die App.</li>
        </ol>
      </div>
      {err && <p className="pair-note bad">{err}</p>}
      {local && <p className="pair-note">Dieser Server läuft unter {location.host}. Das Handy erreicht ihn so nicht: Öffne Teamwerk am PC über die richtige Adresse (z. B. die deines Servers) und zeig den Code dort.</p>}
      <div className="pair-foot">
        <span className="mut small">{p ? `Gilt noch ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} Minuten, nur einmal. Zeig ihn niemandem, der nicht in dein Konto soll.` : 'Code wird geholt …'}</span>
        <button className="g2-btn" onClick={fetchCode}><Icon n="refresh" size={14} />Neuer Code</button>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { t } from './i18n';

/* Selbst hosten auf useplush.com: Anleitung (/install) und „Mit deinem Plush verbinden“.
   Plush ist Open Source (AGPL-3.0) und läuft beim Nutzer (Docker-Image, web/public/install.sh); diese Seiten zeigen nur den Weg.
   /license gibt es seit der Umstellung auf Open Source nicht mehr (vercel.json leitet auf /install um). */

/** Öffentliches Repo (heißt noch teamwerk, sichtbar heißt die App Plush). */
export const REPO = 'https://github.com/leox3s-ctrl/teamwerk';

export const INSTALL_CMD = 'curl -fsSL https://useplush.com/install.sh | sudo bash';
export const INSTALL_CMD_MAC = 'curl -fsSL https://useplush.com/install.sh | bash';

/** Code zum Kopieren. */
export function Cmd({ children }: { children: string }) {
  const [ok, setOk] = useState(false);
  const copy = () => { void navigator.clipboard?.writeText(children).then(() => { setOk(true); setTimeout(() => setOk(false), 1600); }); };
  return (
    <div className="cmd">
      <code>{children}</code>
      <button type="button" onClick={copy} aria-label={t('Kopieren')}>{ok ? t('Kopiert') : t('Kopieren')}</button>
    </div>
  );
}

// ---------- Mit deinem Plush verbinden ----------

const RECENT = 'tw-servers';
const recent = (): string[] => { try { return (JSON.parse(localStorage.getItem(RECENT) || '[]') as string[]).slice(0, 5); } catch { return []; } };
/** „plush.firma.de“ → https://plush.firma.de; localhost ohne https. */
export function normalizeServer(raw: string): string | null {
  let s = raw.trim().replace(/\/+$/, '').replace(/\/app$/, '');
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(s) ? 'http://' : 'https://') + s;
  try { const u = new URL(s); return u.origin; } catch { return null; }
}

export function Connect({ close, brand }: { close: () => void; brand: ReactNode }) {
  const [addr, setAddr] = useState('');
  const [err, setErr] = useState('');
  const list = recent();
  const go = (raw: string) => {
    const o = normalizeServer(raw);
    if (!o) return setErr(t('Das sieht nicht nach einer Adresse aus, z. B. plush.firma.de.'));
    try { localStorage.setItem(RECENT, JSON.stringify([o, ...list.filter((x) => x !== o)].slice(0, 5))); } catch { /* privat-modus */ }
    location.assign(`${o}/app`);
  };
  const submit = (e: FormEvent) => { e.preventDefault(); go(addr); };
  return (
    <div className="auth" role="dialog" aria-modal="true" aria-labelledby="c-title">
      <button className="close" onClick={close} aria-label={t('Schließen')}>×</button>
      <div className="auth-brand">{brand}</div>
      <h3 id="c-title">{t('Mit deinem Plush verbinden')}</h3>
      <p className="sub">{t('Plush läuft auf deinem eigenen Server oder Mac. Gib die Adresse ein, die dir die Installation gezeigt hat.')}</p>
      <form onSubmit={submit} noValidate>
        {err && <p className="note err">{err}</p>}
        <div className="field"><label htmlFor="c-addr">{t('Adresse')}</label>
          <input id="c-addr" value={addr} onChange={(e) => { setAddr(e.target.value); setErr(''); }} placeholder="plush.firma.de" autoFocus autoCapitalize="off" autoCorrect="off" spellCheck={false} inputMode="url" />
        </div>
        <button className="btn relief block lg" disabled={!addr.trim()}>{t('Verbinden')}</button>
      </form>
      {list.length > 0 && <div className="recent"><p>{t('Zuletzt verbunden')}</p>{list.map((o) => <button key={o} type="button" onClick={() => go(o)}>{o.replace(/^https?:\/\//, '')}</button>)}</div>}
      <p className="alt">{t('Noch kein Plush?')} <a href="/install">{t('So installierst du es')}</a></p>
    </div>
  );
}

// ---------- Kleines Plüsch zum Hinstellen: Fell aus /fell, Augen als SVG, eine Pfote winkt ----------
// mood: idle (blinzelt) | happy (Augen als Bögen). wave: rechte Pfote winkt. Rein dekorativ.
export function Plushie({ color = 'amber', size = 40, wave = true, mood = 'idle', className = '' }: { color?: string; size?: number; wave?: boolean; mood?: 'idle' | 'happy'; className?: string }) {
  const fur = `/fell/${color}-fluffy.webp`;
  return (
    <span className={`plushie ${wave ? 'waving' : ''} ${className}`} data-mood={mood} aria-hidden="true"
      style={{ '--size': `${size}px`, '--fur': `url(${fur})` } as CSSProperties}>
      <span className="pl-body">
        <img src={fur} alt="" draggable={false} />
        <svg viewBox="0 0 40 40">
          <g className="pl-open"><ellipse cx="15.4" cy="21" rx="2.5" ry="3.6" /><ellipse cx="24.6" cy="21" rx="2.5" ry="3.6" /></g>
          <path className="pl-happy" d="M12.7 22 q2.7 -3.4 5.4 0 M21.9 22 q2.7 -3.4 5.4 0" />
          <g className="pl-cheeks"><ellipse cx="10.8" cy="26.4" rx="2.6" ry="1.6" /><ellipse cx="29.2" cy="26.4" rx="2.6" ry="1.6" /></g>
        </svg>
      </span>
      <span className="pl-paw pl-paw-l" />
      <span className="pl-paw pl-paw-r" />
    </span>
  );
}

// ---------- Konfetti (Hetzner-Server fertig): ein Canvas über der Seite, fällt einmal und räumt sich selbst weg ----------
const CONFETTI = ['#fc964c', '#f6d8e0', '#d6e7f7', '#d3efe2', '#f7e5c6', '#cfece8', '#e3efca', '#8a3d0c'];
export function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const c = ref.current;
    if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'calm') { setDone(true); return; }
    const ctx = c.getContext('2d')!;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const size = () => { c.width = innerWidth * dpr; c.height = innerHeight * dpr; };
    size(); addEventListener('resize', size);
    const W = () => innerWidth, H = () => innerHeight;
    // Zwei Schübe von links und rechts unten, einer von oben in der Mitte.
    const burst = (n: number, x: number, y: number, ang: number, spread: number, speed: number) => Array.from({ length: n }, () => {
      const a = ang + (Math.random() - 0.5) * spread, v = speed * (0.55 + Math.random() * 0.6);
      return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: 6 + Math.random() * 6, h: 4 + Math.random() * 8, r: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.3,
        c: CONFETTI[(Math.random() * CONFETTI.length) | 0], round: Math.random() < 0.25, t: 0 };
    });
    const parts = [...burst(70, 0, H() * 0.75, -Math.PI / 3.2, 0.9, 17), ...burst(70, W(), H() * 0.75, -Math.PI + Math.PI / 3.2, 0.9, 17), ...burst(60, W() / 2, -10, Math.PI / 2, 1.6, 6)];
    let raf = 0; const t0 = performance.now();
    const tick = (now: number) => {
      const age = now - t0;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W(), H());
      for (const p of parts) {
        p.vy += 0.32; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.scale(1, Math.cos(p.r * 1.7));
        ctx.globalAlpha = Math.max(0, Math.min(1, (4200 - age) / 900)); ctx.fillStyle = p.c;
        if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2.4, 0, 6.3); ctx.fill(); } else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (age < 4200) raf = requestAnimationFrame(tick); else setDone(true);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); };
  }, []);
  return done ? null : <canvas ref={ref} className="confetti" aria-hidden="true" />;
}

// /install steht in install-page.tsx.

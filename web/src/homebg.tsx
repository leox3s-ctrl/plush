import { useEffect, useRef } from 'react';
import { calm } from './bus';

/* Home page background: a dot grid in which every dot floats slightly.
   Coloured light (signal, violet, turquoise) drifts across it, and every 7 s a band of light sweeps through.
   A clearing stays free behind the header, and everything fades out towards the bottom. */

const GAP = 22;
const HERO_Y = 165;

type RGB = [number, number, number];
const parse = (c: string, ctx: CanvasRenderingContext2D): { rgb: RGB; a: number } => {
  ctx.fillStyle = '#000'; ctx.fillStyle = c.trim() || '#000';
  const v = String(ctx.fillStyle);
  if (v.startsWith('#')) return { rgb: [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16)], a: 1 };
  const m = v.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 1];
  return { rgb: [m[0], m[1], m[2]], a: m[3] ?? 1 };
};

export function HomeDots() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext('2d')!;
    let w = 0, h = 0, dpr = 1, raf = 0, last = 0, frame = 0;
    let base = { rgb: [60, 58, 55] as RGB, a: 1 }, signal: RGB = [255, 106, 61], signalHi: RGB = [255, 138, 98];
    const violet: RGB = [139, 123, 255], teal: RGB = [63, 193, 176];
    const readColors = () => {
      const cs = getComputedStyle(document.documentElement);
      base = parse(cs.getPropertyValue('--line2'), ctx);
      signal = parse(cs.getPropertyValue('--signal'), ctx).rgb;
      signalHi = parse(cs.getPropertyValue('--signal-hi'), ctx).rgb;
    };
    const size = () => {
      const r = cv.getBoundingClientRect();
      dpr = Math.min(2, devicePixelRatio || 1); w = r.width; h = r.height;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    };

    const draw = (t: number) => {
      if (frame++ % 90 === 0) readColors();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, w, h);

      const glows: { x: number; y: number; r: number; c: RGB; s: number }[] = [
        { x: w * 0.5 + w * 0.24 * Math.sin(t * 0.21), y: 40 + 90 * Math.sin(t * 0.17 + 1), r: 330, c: signal, s: 1 },
        { x: w * 0.22 + w * 0.26 * Math.sin(t * 0.15 + 2), y: 380 + 120 * Math.cos(t * 0.19), r: 290, c: violet, s: 0.95 },
        { x: w * 0.8 + w * 0.22 * Math.sin(t * 0.23 + 4), y: 260 + 130 * Math.sin(t * 0.13), r: 280, c: teal, s: 0.9 },
      ];

      /* soft colour haze under the dots */
      for (const g of glows) {
        const gr = ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, g.r * 1.3);
        gr.addColorStop(0, `rgba(${g.c[0]},${g.c[1]},${g.c[2]},0.11)`); gr.addColorStop(1, `rgba(${g.c[0]},${g.c[1]},${g.c[2]},0)`);
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
      }

      /* light band */
      const p = (t % 7) / 7;
      const sweepOn = p < 0.7;
      const sx = -300 + (w + 600) * (p / 0.7);
      const sAmp = sweepOn ? Math.min(1, p / 0.06, (0.7 - p) / 0.12) : 0;

      const [br, bg, bb] = base.rgb;
      for (let gy = 0, j = 0; gy * GAP < h + GAP; gy++) {
        for (let gx = 0; gx * GAP < w + GAP; gx++, j++) {
          const x0 = gx * GAP + 2, y0 = gy * GAP + 2;
          const ph = (j * 2654435761) % 6.283;
          /* the floating: a slow wave through the grid plus a jitter of its own for each dot */
          const x = x0 + 2.4 * Math.sin(t * 0.8 + gx * 0.35 + gy * 0.21) + 1.1 * Math.sin(t * 1.6 + ph);
          const y = y0 + 2.4 * Math.cos(t * 0.7 + gy * 0.33 - gx * 0.18) + 1.1 * Math.cos(t * 1.4 + ph * 1.7);

          let k = 0, cr = 0, cg = 0, cb = 0;
          for (const g of glows) {
            const dx = x - g.x, dy = y - g.y;
            const v = g.s * Math.exp(-(dx * dx + dy * dy) / (g.r * g.r * 0.45));
            if (v < 0.01) continue;
            k += v; cr += g.c[0] * v; cg += g.c[1] * v; cb += g.c[2] * v;
          }
          if (sAmp) {
            const v = 0.85 * sAmp * Math.exp(-(((x - (sx + (h - y) * 0.32)) / 110) ** 2));
            if (v > 0.01) { k += v; cr += signalHi[0] * v; cg += signalHi[1] * v; cb += signalHi[2] * v; }
          }
          let r = br, gg = bg, b = bb, a = base.a;
          if (k > 0) {
            const m = Math.min(1, k);
            r = br + (cr / k - br) * m; gg = bg + (cg / k - bg) * m; b = bb + (cb / k - bb) * m;
            a = a + (1 - a) * m * 0.95;
          }
          const rad = 1.35 + 0.75 * Math.min(1, k) + 0.25 * Math.sin(t * 1.2 + ph);
          ctx.fillStyle = `rgba(${r | 0},${gg | 0},${b | 0},${a})`;
          ctx.beginPath(); ctx.arc(x, y, rad, 0, 6.283); ctx.fill();
        }
      }

      /* fade out towards the bottom */
      ctx.globalCompositeOperation = 'destination-in';
      const fade = ctx.createLinearGradient(0, 0, 0, h);
      fade.addColorStop(0, '#000'); fade.addColorStop(0.25, '#000'); fade.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fade; ctx.fillRect(0, 0, w, h);

      /* clearing behind the header */
      ctx.globalCompositeOperation = 'destination-out';
      ctx.save(); ctx.translate(w / 2, HERO_Y); ctx.scale(560 / 200, 1);
      const hole = ctx.createRadialGradient(0, 0, 0, 0, 0, 200);
      hole.addColorStop(0, '#000'); hole.addColorStop(0.45, '#000'); hole.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = hole; ctx.fillRect(-200, -200, 400, 400);
      ctx.restore();
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 33) return; // ~30 fps is enough for gentle floating
      last = now; draw(now / 1000);
    };
    const start = () => { cancelAnimationFrame(raf); size(); readColors(); if (calm()) draw(0); else raf = requestAnimationFrame(loop); };
    const ro = new ResizeObserver(start); ro.observe(cv);
    const mo = new MutationObserver(start); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion', 'data-theme', 'class'] });
    start();
    return () => { cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); };
  }, []);
  return <canvas ref={ref} className="home-bg home-dots" aria-hidden="true" />;
}

import { calm } from './bus';

/**
 * Assembles an element out of flying pixels: draws a pixel version of it (background, icon dot, text),
 * scatters the pixels around `from` and lets them fly into place. The element itself fades in at the end.
 */
export function assemble(el: HTMLElement, from?: DOMRect) {
  if (calm()) return;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const P = 3; // pixel size in CSS px
  const SWEEP = 140, FLY = 220; // ms: left-to-right wave, then each pixel's flight (about 0.4 s in all)
  const cs = getComputedStyle(el);
  const root = getComputedStyle(document.documentElement);
  const tint = root.getPropertyValue('--fg').trim() || '#f2efea'; // at ~9 % this is the selected tab's background (--sel)
  const radius = parseFloat(cs.borderTopLeftRadius) || 8;

  // 1. Paint the element's text and icon flat, at 1 px = 1 CSS px.
  const w = Math.ceil(r.width), h = Math.ceil(r.height);
  const off = document.createElement('canvas');
  off.width = w; off.height = h;
  const g = off.getContext('2d', { willReadFrequently: true })!;
  for (const t of Array.from(el.querySelectorAll<HTMLElement>('b, small, svg'))) {
    const tr = t.getBoundingClientRect();
    if (!tr.width) continue;
    const ts = getComputedStyle(t);
    const x = tr.left - r.left, y = tr.top - r.top;
    g.fillStyle = ts.color;
    if (t.tagName.toLowerCase() === 'svg') { g.beginPath(); g.arc(x + tr.width / 2, y + tr.height / 2, Math.min(tr.width, tr.height) / 2.6, 0, Math.PI * 2); g.fill(); continue; }
    g.font = `${ts.fontWeight} ${ts.fontSize} ${ts.fontFamily}`;
    g.textBaseline = 'middle';
    g.fillText(t.textContent ?? '', x, y + tr.height / 2, tr.width);
  }

  // 2. Sample into pixels: text/icon cells keep their colour, the rest of the rounded tab becomes tinted background.
  const img = g.getImageData(0, 0, w, h).data;
  type Px = { tx: number; ty: number; dx: number; dy: number; c: string; bg: boolean; d: number };
  const px: Px[] = [];
  // Pixels come from the direction of `from` (the button), but only a short way: a quick, tidy sweep.
  let ux = 0, uy = -1;
  if (from) {
    const vx = from.left + from.width / 2 - (r.left + r.width / 2), vy = from.top + from.height / 2 - (r.top + r.height / 2);
    const len = Math.hypot(vx, vy) || 1; ux = vx / len; uy = vy / len;
  }
  const inside = (x: number, y: number) => {
    const cx = Math.min(Math.max(x, radius), w - radius), cy = Math.min(Math.max(y, radius), h - radius);
    return (x - cx) ** 2 + (y - cy) ** 2 <= radius * radius;
  };
  for (let y = 0; y < h; y += P) for (let x = 0; x < w; x += P) {
    const mx = Math.min(x + 1, w - 1), my = Math.min(y + 1, h - 1);
    if (!inside(mx, my)) continue;
    const i = (my * w + mx) * 4;
    const bg = img[i + 3] < 60;
    const dist = 14 + Math.random() * 18;
    px.push({
      tx: r.left + x, ty: r.top + y,
      dx: ux * dist + (Math.random() - 0.5) * 6, dy: uy * dist + (Math.random() - 0.5) * 6,
      c: bg ? tint : `rgb(${img[i]},${img[i + 1]},${img[i + 2]})`, bg,
      d: (x / w) * SWEEP + Math.random() * 50,
    });
  }

  // 3. Fly them in on a full-screen canvas above everything.
  const cv = document.createElement('canvas');
  const dpr = devicePixelRatio || 1;
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  Object.assign(cv.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: '9999' });
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d')!;
  ctx.scale(dpr, dpr);
  el.style.opacity = '0';
  const end = SWEEP + 50 + FLY;
  const ease = (k: number) => 1 - Math.pow(1 - k, 3);
  const t0 = performance.now();
  const frame = (now: number) => {
    const e = now - t0;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of px) {
      const k = Math.min(1, Math.max(0, (e - p.d) / FLY));
      if (k <= 0) continue;
      const q = ease(k);
      ctx.globalAlpha = p.bg ? 0.09 * q : q;
      ctx.fillStyle = p.c;
      ctx.fillRect(Math.round(p.tx + p.dx * (1 - q)), Math.round(p.ty + p.dy * (1 - q)), P, P);
    }
    if (e < end) return void requestAnimationFrame(frame);
    // Swap the pixel picture for the real element.
    el.style.transition = 'opacity 120ms ease-out';
    el.style.opacity = '';
    cv.style.transition = 'opacity 120ms ease-out';
    cv.style.opacity = '0';
    setTimeout(() => { cv.remove(); el.style.transition = ''; }, 140);
  };
  requestAnimationFrame(frame);
}

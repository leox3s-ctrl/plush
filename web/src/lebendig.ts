const calm = () => document.documentElement.dataset.motion === 'calm' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Gaze of the plush faces: all figures on the page look at the mouse or at where someone is typing.
 *  A single listener for the whole app; per frame, first read all positions, then write all gaze values,
 *  so the browser does not have to recalculate between reading and writing. After a short pause they look straight ahead again
 *  and go back to looking around on their own (CSS). */
const bots = new Set<HTMLElement>();
let target: { x: number; y: number } | null = null;
let frame = 0;
let rest = 0;
let wired = false;

const MAX_X = 2.8; // in units of the 40 viewBox
const MAX_Y = 2.1;

function paint() {
  frame = 0;
  const vh = innerHeight, vw = innerWidth;
  const out: [HTMLElement, number, number][] = [];
  for (const el of bots) {
    const r = el.getBoundingClientRect();
    if (!r.width || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
    if (!target) { out.push([el, 0, 0]); continue; }
    const dx = target.x - (r.left + r.width / 2), dy = target.y - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy) || 1;
    // Very close: barely move (otherwise the figure goes cross-eyed at a mouse on top of itself), full from three figure sizes away.
    const k = Math.min(1, d / (r.width * 3));
    out.push([el, (dx / d) * MAX_X * k, (dy / d) * MAX_Y * k]);
  }
  for (const [el, x, y] of out) {
    el.style.setProperty('--eye-x', x.toFixed(2));
    el.style.setProperty('--eye-y', y.toFixed(2));
  }
  document.documentElement.classList.toggle('tw-gaze', !!target);
}

const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };

function look(x: number, y: number) {
  if (calm()) return;
  target = { x, y };
  schedule();
  clearTimeout(rest);
  rest = window.setTimeout(() => { target = null; schedule(); }, 2600);
}

function wire() {
  if (wired || typeof window === 'undefined') return;
  wired = true;
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') look(e.clientX, e.clientY); }, { passive: true });
  // While typing, everyone looks at the input field, roughly where the text currently ends.
  addEventListener('input', (e) => {
    const t = e.target as HTMLElement | null;
    if (!t || !(t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement || t.isContentEditable)) return;
    const r = t.getBoundingClientRect();
    const len = (t as HTMLInputElement).value?.length ?? t.textContent?.length ?? 0;
    look(r.left + Math.min(r.width - 12, 16 + len * 7.5), r.top + Math.min(r.height / 2, 22));
  }, true);
  const away = () => { target = null; clearTimeout(rest); schedule(); };
  document.addEventListener('pointerleave', away);
  addEventListener('blur', away);
}

/** Ref callback for a figure: registers and unregisters it. */
export function gazeRef(el: HTMLElement | null, prev: { current: HTMLElement | null }) {
  if (prev.current && prev.current !== el) bots.delete(prev.current);
  prev.current = el;
  if (el) { wire(); bots.add(el); if (target) schedule(); }
}

/** Fixed rhythm per agent from its ID: delay and speed, so they don't all blink and breathe at the same time. */
export function tempo(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const a = (h & 0xffff) / 0xffff, b = (h >>> 16) / 0xffff;
  return { delay: -(a * 9).toFixed(2), speed: +(0.82 + b * 0.4).toFixed(3) };
}

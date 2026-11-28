const calm = () => document.documentElement.dataset.motion === 'calm' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Blick der Plüsch-Gesichter: Alle Figuren auf der Seite schauen zur Maus oder dahin, wo gerade getippt wird.
 *  Ein einziger Listener für die ganze App; pro Bild erst alle Positionen lesen, dann alle Blickwerte schreiben,
 *  damit der Browser nicht zwischen Lesen und Schreiben neu rechnen muss. Nach kurzer Ruhe schauen sie wieder geradeaus
 *  und gehen ihrem eigenen Umherschauen nach (CSS). */
const bots = new Set<HTMLElement>();
let target: { x: number; y: number } | null = null;
let frame = 0;
let rest = 0;
let wired = false;

const MAX_X = 2.8; // in Einheiten der 40er-viewBox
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
    // Ganz nah: kaum auslenken (sonst schielt die Figur auf die Maus auf sich selbst), ab drei Figurgrößen voll.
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
  // Beim Tippen schauen alle aufs Eingabefeld, ungefähr dorthin, wo der Text gerade endet.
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

/** Ref-Callback für eine Figur: meldet sie an und ab. */
export function gazeRef(el: HTMLElement | null, prev: { current: HTMLElement | null }) {
  if (prev.current && prev.current !== el) bots.delete(prev.current);
  prev.current = el;
  if (el) { wire(); bots.add(el); if (target) schedule(); }
}

/** Fester Takt pro Agent aus seiner ID: Verzögerung und Tempo, damit nicht alle gleichzeitig blinzeln und atmen. */
export function tempo(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const a = (h & 0xffff) / 0xffff, b = (h >>> 16) / 0xffff;
  return { delay: -(a * 9).toFixed(2), speed: +(0.82 + b * 0.4).toFixed(3) };
}

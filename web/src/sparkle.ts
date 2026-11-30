import './sparkle.css';

/* Sparkle when switching on: switches in the agent settings (.ap-sw) light up briefly in the agent's colour,
   a star flashes at the knob and small sparks fly out and burn out.
   Runs through the Web Animations API instead of classes: React resets className on the next render
   (e.g. when the server answers) and would cut a class animation off halfway.
   Only reacts to aria-checked off → on, so nothing sparkles when merely opening. Silent with „Bewegung: Ruhig“. */

const SEL = '.ap-sw';
const calm = () => document.documentElement.dataset.motion === 'calm' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const colorOf = (el: Element) => getComputedStyle(el).getPropertyValue('--c').trim() || '#f2f2f2';
const mix = (c: string, p: number) => `color-mix(in srgb, ${c} ${p}%, transparent)`;
/** Ease out softly: fast start, long gentle finish. */
const OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const SOFT = 'cubic-bezier(0.45, 0, 0.55, 1)';

function burst(btn: HTMLElement) {
  const sw = btn.querySelector<HTMLElement>('.switch') ?? btn;
  const c = colorOf(sw);
  const all: Animation[] = [];

  // Track: glow in the agent's colour that breathes outwards.
  all.push(sw.animate([
    { boxShadow: `0 0 0 0 ${mix(c, 0)}, 0 0 0 0 ${mix(c, 0)}` },
    { boxShadow: `0 0 0 2.5px ${mix(c, 50)}, 0 0 18px 2px ${mix(c, 45)}`, offset: 0.28 },
    { boxShadow: `0 0 0 7px ${mix(c, 0)}, 0 0 26px 6px ${mix(c, 0)}` },
  ], { duration: 1100, easing: SOFT, delay: 90 }));

  // The knob glides to the right in ~180 ms; star and sparks appear where it lands.
  const r = sw.getBoundingClientRect();
  const fx = document.createElement('span');
  fx.className = 'tw-burst';
  fx.setAttribute('aria-hidden', 'true');
  fx.style.left = `${r.right - r.height / 2}px`;
  fx.style.top = `${r.top + r.height / 2}px`;
  fx.style.setProperty('--bc', c);
  const ring = document.createElement('i'); ring.className = 'tw-ring';
  const glow = document.createElement('i'); glow.className = 'tw-glow';
  const star = document.createElement('i'); star.className = 'tw-star';
  fx.append(glow, ring, star);
  document.body.appendChild(fx);
  const opt = (duration: number, delay: number, easing = OUT): KeyframeAnimationOptions => ({ duration, delay, easing, fill: 'both' });

  all.push(glow.animate([{ opacity: 0, transform: 'scale(0.4)' }, { opacity: 0.9, transform: 'scale(1)', offset: 0.25 }, { opacity: 0, transform: 'scale(1.6)' }], opt(1000, 120, SOFT)));
  // Starts invisible: with fill 'both' a small ring would otherwise already sit at the knob before it starts.
  all.push(ring.animate([{ opacity: 0, transform: 'scale(0.25)' }, { opacity: 0.85, transform: 'scale(0.4)', offset: 0.1 }, { opacity: 0, transform: 'scale(1.15)' }], opt(900, 150)));
  all.push(star.animate([
    { opacity: 0, transform: 'scale(0) rotate(-40deg)' },
    { opacity: 1, transform: 'scale(1.1) rotate(0deg)', offset: 0.3 },
    { opacity: 0, transform: 'scale(0) rotate(30deg)' },
  ], opt(1050, 130, SOFT)));

  // Sparks: fly out, get smaller and burn out instead of simply vanishing.
  const n = 12;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i');
    s.className = 'tw-spark' + (i % 3 === 0 ? ' w' : '');
    const size = 4 + Math.random() * 4;
    s.style.width = s.style.height = `${size}px`;
    s.style.margin = `${-size / 2}px 0 0 ${-size / 2}px`;
    fx.appendChild(s);
    const a = (360 / n) * i + (Math.random() * 16 - 8);
    const d = 22 + Math.random() * 20;
    const spin = Math.random() > 0.5 ? 120 : -120;
    const delay = 140 + Math.random() * 80;
    const dur = 900 + Math.random() * 300;
    all.push(s.animate([
      { transform: `rotate(${a}deg) translateX(3px) scale(0.4) rotate(0deg)` },
      { transform: `rotate(${a}deg) translateX(${d * 0.7}px) scale(1) rotate(${spin / 2}deg)`, offset: 0.35 },
      { transform: `rotate(${a}deg) translateX(${d}px) scale(0) rotate(${spin}deg)` },
    ], opt(dur, delay)));
    all.push(s.animate([{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], opt(dur, delay, 'linear')));
  }

  let gone = false;
  const done = () => { if (!gone) { gone = true; fx.remove(); } };
  Promise.all(all.map((x) => x.finished)).then(done, done);
  setTimeout(done, 2000);
}

if (typeof MutationObserver !== 'undefined') {
  new MutationObserver((list) => {
    if (calm()) return;
    for (const m of list) {
      const el = m.target as HTMLElement;
      if (m.oldValue === 'false' && el.getAttribute('aria-checked') === 'true' && el.matches(SEL)) burst(el);
    }
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['aria-checked'], attributeOldValue: true });
}

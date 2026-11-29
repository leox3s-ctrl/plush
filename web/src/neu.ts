import '@fontsource-variable/geist';
import '@fontsource-variable/eb-garamond';
import './neu.css';

/* Neue Startseite: Plüsch-Agenten tauchen beim Hineinscrollen hinter ihrer Karte auf, folgen mit den Augen der Maus
   und freuen sich, wenn man über „Freigeben“ fährt. Bei reduzierter Bewegung bleibt alles still stehen. */

const still = matchMedia('(prefers-reduced-motion: reduce)');
const peeks = [...document.querySelectorAll<HTMLElement>('.peek')];
const stage = document.querySelector<HTMLElement>('.stage');

/* Auftauchen */
const show = (el: Element) => { el.classList.add('seen'); if (el.id === 'peek-hero') stage?.classList.add('seen'); };
if (still.matches || !('IntersectionObserver' in window)) peeks.forEach(show);
else {
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { show(e.target); io.unobserve(e.target); } }), { threshold: 0.15 });
  peeks.forEach((p) => io.observe(p));
}

/* Blick folgt der Maus: Vektor zur Figur (das Gesicht ist auch beim gedrehten Agenten waagrecht), auf 1,4 Einheiten begrenzt */
const MAX = 1.4;
let mx = 0, my = 0, queued = false;
const look = () => {
  queued = false;
  for (const p of peeks) {
    const r = p.getBoundingClientRect();
    let dx = mx - (r.left + r.width / 2), dy = my - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy) || 1, k = Math.min(1, len / 260) * MAX;
    const g = p.querySelector<SVGGElement>('.gaze');
    g?.style.setProperty('--ex', ((dx / len) * k).toFixed(2));
    g?.style.setProperty('--ey', ((dy / len) * k * 0.8).toFixed(2));
  }
};
if (!still.matches) {
  addEventListener('pointermove', (e) => { mx = e.clientX; my = e.clientY; if (!queued) { queued = true; requestAnimationFrame(look); } }, { passive: true });
}

/* Stimmung: über/auf „Freigeben“ freut sich die nächste Figur */
const peekFor = (el: Element) => (el.closest('.stage, .end-stage')?.querySelector<HTMLElement>('.peek') ?? null);
document.querySelectorAll<HTMLElement>('[data-mood="happy"]').forEach((b) => {
  const p = peekFor(b);
  if (!p) return;
  const on = () => p.classList.add('is-happy');
  const off = () => { if (!b.closest('.ask')?.classList.contains('approved')) p.classList.remove('is-happy'); };
  b.addEventListener('pointerenter', on); b.addEventListener('focus', on);
  b.addEventListener('pointerleave', off); b.addEventListener('blur', off);
});

/* Demo-Karte: Freigeben zeigt den Zustand, Ändern/Ablehnen setzen ihn zurück */
const ask = document.querySelector<HTMLElement>('.ask');
const state = document.getElementById('ask-state');
const hero = document.getElementById('peek-hero');
ask?.querySelectorAll<HTMLButtonElement>('.ask-foot button').forEach((b) => b.addEventListener('click', () => {
  const ok = b.id === 'ok-btn';
  ask.classList.toggle('approved', ok);
  hero?.classList.toggle('is-happy', ok);
  if (state) state.textContent = ok ? 'Freigegeben, steht im Protokoll' : '';
  if (ok && hero && !still.matches) { hero.classList.remove('hop'); void hero.offsetWidth; hero.classList.add('hop'); }
}));

/* Preise: monatlich / jährlich */
document.querySelectorAll<HTMLButtonElement>('.bill button').forEach((b) => b.addEventListener('click', () => {
  const y = b.dataset.bill === 'y';
  document.querySelectorAll('.bill button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  document.querySelectorAll<HTMLElement>('.amt b[data-m]').forEach((el) => { el.textContent = (y ? el.dataset.y : el.dataset.m) ?? ''; });
  document.querySelectorAll<HTMLElement>('.amt b[data-m] + span').forEach((el) => { el.textContent = y ? 'pro Monat, jährlich bezahlt' : 'pro Monat'; });
}));

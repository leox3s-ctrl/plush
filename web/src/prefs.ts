import { useEffect, useRef, useSyncExternalStore } from 'react';
import { openAsks, threadsOf, type State } from './api';
import { go } from './bus';
import { saveSynced, onSynced, flushSynced } from './sync';
import { lang, t, type Lang } from './i18n';

/** Personal preferences of this browser. Team-wide settings live on the server. */
export type Theme = 'system' | 'light' | 'dark';
export type TextSize = 's' | 'm' | 'l' | 'xl';
export type Prefs = {
  /** Sprache der Oberfläche. Fehlt = Browsersprache (web/src/i18n). */ lang?: Lang;
  theme: Theme; accent: string; density: 'cozy' | 'compact'; motion: 'auto' | 'calm'; /** Schriftgröße der Chat-Nachrichten. */ textSize: TextSize;
  name: string; /** Profilbild ohne Anmeldung (data:-URL); mit Anmeldung liegt es am Mitglied. */ avatar?: string; desktop: boolean; sound: boolean; confetti: boolean; sleepy: boolean; favicon: boolean;
};
export const ACCENTS: { id: string; label: string; hex: string }[] = [
  { id: 'ember', label: t('Glut'), hex: '#ff6a3d' }, { id: 'amber', label: t('Bernstein'), hex: '#f5b13d' }, { id: 'mint', label: t('Minze'), hex: '#3fcf95' },
  { id: 'sky', label: t('Himmel'), hex: '#4b9cf0' }, { id: 'violet', label: t('Violett'), hex: '#9277f7' }, { id: 'rose', label: t('Rose'), hex: '#f0628f' },
];
const DEF: Prefs = { theme: 'system', accent: 'ember', density: 'cozy', motion: 'auto', textSize: 'm', name: '', desktop: false, sound: false, confetti: true, sleepy: true, favicon: true };

let prefs: Prefs = (() => {
  try {
    const p = { ...DEF, ...JSON.parse(localStorage.getItem('tw-prefs') || '{}') };
    const t = localStorage.getItem('tw-theme');
    if (t === 'light' || t === 'dark') p.theme = t;
    const d = localStorage.getItem('tw-desktop');
    if (d !== null) p.desktop = d === '1';
    return p;
  } catch { return DEF; }
})();
const subs = new Set<() => void>();
export const getPrefs = () => prefs;
export const usePrefs = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => prefs);
export function setPrefs(patch: Partial<Prefs>) {
  prefs = { ...prefs, ...patch };
  // desktop hängt an der Mitteilungs-Erlaubnis dieses Geräts und bleibt lokal.
  const { desktop, ...shared } = prefs;
  saveSynced('tw-prefs', shared);
  try { localStorage.setItem('tw-desktop', desktop ? '1' : ''); } catch {}
  themeCache();
  apply();
  subs.forEach((f) => f());
}
/** tw-theme liest index.html vor dem ersten Rendern, damit nichts aufblitzt. */
const themeCache = () => { try { prefs.theme === 'system' ? localStorage.removeItem('tw-theme') : localStorage.setItem('tw-theme', prefs.theme); } catch {} };
const localDesktop = () => { try { const v = localStorage.getItem('tw-desktop'); return v === null ? null : v === '1'; } catch { return null; } };
onSynced('tw-prefs', (v) => {
  const p = v && typeof v === 'object' ? (v as Partial<Prefs>) : {};
  // Anderes Gerät hat die Sprache gewechselt: neu laden, die Texte stehen beim Laden fest.
  if (p.lang && p.lang !== lang) { location.reload(); return; }
  prefs = { ...DEF, ...p, desktop: localDesktop() ?? prefs.desktop };
  themeCache();
  apply();
  subs.forEach((f) => f());
});
/** Sprache wechseln: speichern (folgt auf alle Geräte) und neu laden. */
export function setLang(l: Lang) {
  if (l === lang) return;
  setPrefs({ lang: l });
  // Neu laden erst, wenn der Wert sicher beim Server ist, sonst holt die neue Seite den alten Stand.
  void flushSynced().finally(() => location.reload());
}
export const nextTheme = (t: Theme): Theme => (t === 'system' ? 'dark' : t === 'dark' ? 'light' : 'system');

const night = () => { const h = new Date().getHours(); return h >= 22 || h < 6; };
function apply() {
  const d = document.documentElement.dataset;
  const set = (k: string, v: string | false) => { if (v) d[k] = v; else delete d[k]; };
  set('theme', prefs.theme !== 'system' && prefs.theme);
  set('accent', prefs.accent !== 'ember' && prefs.accent);
  set('density', prefs.density === 'compact' && 'compact');
  set('motion', prefs.motion === 'calm' && 'calm');
  set('text', prefs.textSize !== 'm' && prefs.textSize);
  set('night', prefs.sleepy && night() && 'on');
}
apply();
setInterval(apply, 60000);

/* ---------------- sound ---------------- */
let ctx: AudioContext | null = null;
/** Two soft notes, like a small bell. */
export function chime() {
  try {
    ctx ??= new AudioContext();
    const t = ctx.currentTime;
    [[880, 0], [1318.5, 0.11]].forEach(([f, at]) => {
      const o = ctx!.createOscillator(), g = ctx!.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(0.13, t + at + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.7);
      o.connect(g).connect(ctx!.destination); o.start(t + at); o.stop(t + at + 0.75);
    });
  } catch {}
}

/* ---------------- confetti ---------------- */
export const calmNow = () => prefs.motion === 'calm' || matchMedia('(prefers-reduced-motion: reduce)').matches;
export function confetti(from?: HTMLElement | null) {
  if (calmNow()) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  const dpr = devicePixelRatio || 1;
  c.width = innerWidth * dpr; c.height = innerHeight * dpr;
  document.body.appendChild(c);
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  const r = from?.getBoundingClientRect();
  const x0 = r ? r.left + r.width / 2 : innerWidth / 2, y0 = r ? r.top + 20 : innerHeight / 3;
  const css = getComputedStyle(document.documentElement);
  const cols = ['--signal', '--ok', '--warn', '--fg'].map((v) => css.getPropertyValue(v).trim() || '#ff6a3d');
  const bits = Array.from({ length: 90 }, () => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, v = 5 + Math.random() * 7;
    return { x: x0, y: y0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: 4 + Math.random() * 5, h: 7 + Math.random() * 6, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: cols[(Math.random() * cols.length) | 0], hex: Math.random() < 0.35 };
  });
  const t0 = performance.now();
  const frame = (t: number) => {
    const k = (t - t0) / 1600;
    g.clearRect(0, 0, innerWidth, innerHeight);
    for (const b of bits) {
      b.vy += 0.22; b.vx *= 0.985; b.vy *= 0.985; b.x += b.vx; b.y += b.vy; b.rot += b.vr;
      g.save(); g.globalAlpha = Math.max(0, 1 - k * k); g.translate(b.x, b.y); g.rotate(b.rot); g.fillStyle = b.c;
      if (b.hex) { g.beginPath(); for (let i = 0; i < 6; i++) { const q = (i * Math.PI) / 3; g.lineTo(Math.cos(q) * b.w * 0.8, Math.sin(q) * b.w * 0.8); } g.fill(); }
      else g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h * Math.abs(Math.cos(b.rot * 1.7)));
      g.restore();
    }
    if (k < 1) requestAnimationFrame(frame); else c.remove();
  };
  requestAnimationFrame(frame);
}

/* ---------------- favicon with a count ---------------- */
const BASE_ICON = (document.querySelector('link[rel=icon]') as HTMLLinkElement | null)?.href ?? '';
let lastIcon = '';
function setFavicon(n: number) {
  const key = prefs.favicon ? String(n) : '0';
  if (key === lastIcon) return;
  lastIcon = key;
  const link = document.querySelector('link[rel=icon]') as HTMLLinkElement | null;
  if (!link) return;
  if (!prefs.favicon || !n) { link.href = BASE_ICON; return; }
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0, 64, 64);
    g.fillStyle = '#f5b13d'; g.beginPath(); g.arc(46, 18, 17, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1d1300'; g.font = '700 24px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(n > 9 ? '9+' : String(n), 46, 19.5);
    link.href = c.toDataURL('image/png');
  };
  img.src = BASE_ICON;
}

/* ---------------- alerts: desktop notification, sound, favicon ---------------- */
function desktop(title: string, body: string, to: string, tag: string) {
  if (!prefs.desktop || typeof Notification === 'undefined' || Notification.permission !== 'granted' || !document.hidden) return;
  try {
    const n = new Notification(title, { body, tag, icon: BASE_ICON });
    n.onclick = () => { focus(); go(to); n.close(); };
  } catch {}
}
export async function askDesktop(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

/** Watches the state and speaks up when something new needs you. */
export function useAlerts(s: State | null, count: number) {
  const known = useRef<{ ap: Set<string>; runs: Map<string, string> } | null>(null);
  const fav = usePrefs().favicon;
  useEffect(() => setFavicon(count), [count, fav]);
  useEffect(() => {
    if (!s) return;
    if (!known.current) { known.current = { ap: new Set(s.approvals.map((a) => a.id)), runs: new Map(s.runs.map((r) => [r.id, r.status])) }; return; }
    const k = known.current;
    const name = (id: string) => s.agents.find((a) => a.id === id)?.name ?? t('Ein Agent');
    let ring = false;
    for (const a of s.approvals) {
      if (k.ap.has(a.id)) continue;
      k.ap.add(a.id);
      if (a.status !== 'open') continue;
      ring = true;
      // Klick auf die Mitteilung öffnet die Anfrage im Postfach.
      const to = 'arbeit/postfach/' + a.id;
      desktop(a.kind === 'question' ? t('{name} hat eine Frage', { name: name(a.agentId) }) : t('{name} braucht dein Ja', { name: name(a.agentId) }), a.title, to, a.id);
    }
    for (const r of s.runs) {
      const before = k.runs.get(r.id);
      k.runs.set(r.id, r.status);
      if (!before || before === r.status || (before !== 'running' && before !== 'waiting')) continue;
      if (r.status === 'done') desktop(t('{name} ist fertig', { name: name(r.agentId) }), r.title, 'a/' + r.agentId, r.id);
      else if (r.status === 'error') desktop(t('{name}: Fehler', { name: name(r.agentId) }), r.error || r.title, 'runs/' + r.id, r.id);
    }
    if (ring && prefs.sound) chime();
  }, [s]);
}

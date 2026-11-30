/**
 * Neue Version auf dem Server → offene Fenster laden sie von selbst (Mac-App, iPhone-App, Browser-Tabs).
 *
 * Erkennung ohne Server-Endpunkt: app.html wird ohne Cache geholt und das Haupt-Skript verglichen
 * (/assets/main-<hash>.js). Ändert sich der Hash, gibt es einen neuen Build. Im Vite-Dev-Modus ist der Pfad
 * immer /src/main.tsx, dort passiert also nichts.
 *
 * Neu geladen wird nur, wenn es nicht stört: Fenster im Hintergrund oder ohne Fokus, oder 2 Minuten ohne Eingabe.
 * Steht in einem Textfeld noch etwas, wird gewartet.
 */
const CHECK_MS = 5 * 60_000;
const IDLE_MS = 2 * 60_000;

const entryOf = (html: string) => html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/)?.[1];
const current = () => document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src') ?? undefined;

let stale = false;
let lastInput = Date.now();

/** Ungesendeter Text irgendwo? Dann nicht neu laden. */
function busy() {
  for (const el of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input[type="text"], input:not([type]), [contenteditable="true"]')) {
    const v = 'value' in el ? el.value : (el as HTMLElement).textContent;
    if (v && v.trim() && (el === document.activeElement || el.tagName === 'TEXTAREA' || el.isContentEditable)) return true;
  }
  return false;
}

function maybeReload() {
  if (!stale || busy()) return;
  const away = document.visibilityState === 'hidden' || !document.hasFocus();
  if (away || Date.now() - lastInput > IDLE_MS) location.reload();
}

async function check() {
  if (stale) return maybeReload();
  const mine = current();
  if (!mine || mine.startsWith('/src/')) return;
  try {
    const r = await fetch('/app.html', { cache: 'no-store', credentials: 'same-origin' });
    if (!r.ok) return;
    const theirs = entryOf(await r.text());
    if (theirs && theirs !== mine) {
      stale = true;
      console.log('Neue Plush-Version auf dem Server, lade neu, sobald es nicht stört.');
      maybeReload();
    }
  } catch { /* Server kurz weg (z. B. Neustart beim Update): beim nächsten Mal */ }
}

export function startFreshCheck() {
  for (const ev of ['keydown', 'pointerdown', 'wheel', 'touchstart']) addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true, capture: true });
  // Zurück ins Fenster oder Fenster verlassen: guter Moment zum Prüfen bzw. Neuladen.
  document.addEventListener('visibilitychange', () => void check());
  addEventListener('focus', () => void check());
  addEventListener('blur', () => maybeReload());
  setTimeout(() => void check(), 30_000);
  setInterval(() => void check(), CHECK_MS);
  setInterval(maybeReload, 30_000);
}

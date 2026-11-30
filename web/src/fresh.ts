/**
 * New version on the server → open windows load it by themselves (Mac app, iPhone app, browser tabs).
 *
 * Detection without a server endpoint: app.html is fetched without cache and the main script is compared
 * (/assets/main-<hash>.js). If the hash changes, there is a new build. In Vite dev mode the path is
 * always /src/main.tsx, so nothing happens there.
 *
 * It only reloads when that doesn't get in the way: window in the background or without focus, or 2 minutes without input.
 * If a text field still has something in it, it waits.
 */
const CHECK_MS = 5 * 60_000;
const IDLE_MS = 2 * 60_000;

const entryOf = (html: string) => html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/)?.[1];
const current = () => document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src') ?? undefined;

let stale = false;
let lastInput = Date.now();

/** Unsent text anywhere? Then don't reload. */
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
  } catch { /* Server briefly gone (e.g. restart during an update): next time then */ }
}

export function startFreshCheck() {
  for (const ev of ['keydown', 'pointerdown', 'wheel', 'touchstart']) addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true, capture: true });
  // Back into the window or leaving it: a good moment to check or reload.
  document.addEventListener('visibilitychange', () => void check());
  addEventListener('focus', () => void check());
  addEventListener('blur', () => maybeReload());
  setTimeout(() => void check(), 30_000);
  setInterval(() => void check(), CHECK_MS);
  setInterval(maybeReload, 30_000);
}

import { authHeaders, tokenNow } from './auth';

/**
 * Personal settings per member: appearance, onboarding, read state. Stored on the server (db.personal)
 * so they follow you across browsers and the Mac app. localStorage stays the fast cache, so the
 * page looks right immediately on load and keeps working offline.
 * Keys are the existing localStorage names. Anything tied to the device (sidebar width,
 * activity time range, notification permission) deliberately stays local.
 */
export const SYNCED = ['tw-prefs', 'tw-onboarding-v2', 'tw-seen', 'tw-base-ok', 'tw-act-seen', 'tw-act-open'] as const;
export type SyncKey = (typeof SYNCED)[number];

/** Who the local values in this browser belong to. Missing for data from before the switch. */
const OWNER = 'tw-owner';
/** This page, so the echo of our own change doesn't undo anything. */
const ORIGIN = Math.random().toString(36).slice(2, 12);

const listeners = new Map<string, Set<(v: unknown) => void>>();
/** Called when the value comes from the server (login, another device). undefined means: back to default. */
export function onSynced(key: SyncKey, f: (v: unknown) => void) {
  let s = listeners.get(key);
  if (!s) listeners.set(key, (s = new Set()));
  s.add(f);
  return () => { s!.delete(f); };
}

export const readLocal = <T,>(key: string, d: T): T => { try { const v = localStorage.getItem(key); return v === null ? d : (JSON.parse(v) ?? d); } catch { return d; } };
const writeLocal = (key: string, v: unknown) => { try { v === undefined ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } };

let active = false;
let pending: Record<string, unknown> = {};
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush(keepalive = false) {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!active || !Object.keys(pending).length) return;
  const data = pending;
  pending = {};
  try {
    // When the page closes the request has to go out immediately: no await before fetch, token read synchronously.
    const t = keepalive ? tokenNow() : undefined;
    const auth = keepalive ? (t ? { authorization: `Bearer ${t}` } : {}) : await authHeaders();
    const r = await fetch('/api/me/personal', {
      method: 'PATCH', keepalive,
      headers: { 'content-type': 'application/json', ...auth },
      body: JSON.stringify({ data, origin: ORIGIN }),
    });
    // 401: the synchronously read token (keepalive) may be stale; then try again on the next save.
    if (!r.ok && (r.status >= 500 || r.status === 401)) pending = { ...data, ...pending };
  } catch {
    pending = { ...data, ...pending }; // offline: try again on the next save
  }
}
addEventListener('pagehide', () => { void flush(true); });
// On mobile (iOS/Safari) pagehide is not reliable; switching to the background is.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flush(true); });

/** Send whatever is still waiting right away (e.g. before a reload). */
export const flushSynced = () => flush();

/** Save locally and send to the server (batched). */
export function saveSynced(key: SyncKey, v: unknown) {
  writeLocal(key, v);
  pending[key] = v === undefined ? null : v;
  if (!active) return; // before the first load: hydrate decides what gets uploaded
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { void flush(); }, 700);
}

const fire = (key: string, v: unknown) => listeners.get(key)?.forEach((f) => { try { f(v); } catch { /* one subscriber must not hold up the others */ } });

/**
 * After loading /state: server values win. If the server has nothing yet, the local values get uploaded,
 * but only if they belong to you (or are from before the switch). Values of another person in this
 * browser are discarded.
 */
export function hydrate(meId: string, mine: Record<string, unknown> | undefined) {
  const server = mine ?? {};
  let owner: string | null = null;
  try { owner = localStorage.getItem(OWNER); } catch { /* */ }
  const ours = owner === null || owner === meId;
  const up: Record<string, unknown> = {};
  for (const key of SYNCED) {
    if (key in server) {
      if (active && key in pending) continue; // changed offline, not uploaded yet: local wins
      delete pending[key]; writeLocal(key, server[key]); fire(key, server[key]); continue;
    }
    const local = readLocal<unknown>(key, undefined);
    if (local === undefined) continue;
    if (ours) up[key] = local;
    else { delete pending[key]; writeLocal(key, undefined); fire(key, undefined); }
  }
  try { localStorage.setItem(OWNER, meId); } catch { /* */ }
  pending = { ...up, ...pending };
  active = true;
  void flush();
}

/** Live event 'mine' from the server (a change on another device or tab). */
export function applyRemote(ev: { data?: Record<string, unknown>; origin?: string }) {
  if (!ev.data || ev.origin === ORIGIN) return;
  for (const [key, v] of Object.entries(ev.data)) {
    if (!(SYNCED as readonly string[]).includes(key) || key in pending) continue;
    const val = v === null ? undefined : v;
    writeLocal(key, val);
    fire(key, val);
  }
}

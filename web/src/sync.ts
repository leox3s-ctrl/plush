import { authHeaders, tokenNow } from './auth';

/**
 * Persönliches pro Mitglied: Darstellung, Onboarding, Gelesen-Stand. Liegt auf dem Server (db.personal)
 * und folgt dir so über Browser und Mac-App. localStorage bleibt der schnelle Zwischenspeicher, damit die
 * Seite beim Laden sofort richtig aussieht und offline weiterläuft.
 * Schlüssel sind die bisherigen localStorage-Namen. Was am Gerät hängt (Breite der Seitenleiste,
 * Zeitraum der Aktivität, Mitteilungs-Erlaubnis), bleibt bewusst lokal.
 */
export const SYNCED = ['tw-prefs', 'tw-onboarding-v2', 'tw-seen', 'tw-base-ok', 'tw-act-seen', 'tw-act-open'] as const;
export type SyncKey = (typeof SYNCED)[number];

/** Wem die lokalen Werte in diesem Browser gehören. Fehlt bei Daten von vor der Umstellung. */
const OWNER = 'tw-owner';
/** Diese Seite, damit das Echo der eigenen Änderung nichts zurückdreht. */
const ORIGIN = Math.random().toString(36).slice(2, 12);

const listeners = new Map<string, Set<(v: unknown) => void>>();
/** Wird aufgerufen, wenn der Wert vom Server kommt (Anmeldung, anderes Gerät). undefined heißt: zurück auf Standard. */
export function onSynced(key: SyncKey, f: (v: unknown) => void) {
  let s = listeners.get(key);
  if (!s) listeners.set(key, (s = new Set()));
  s.add(f);
  return () => { s!.delete(f); };
}

export const readLocal = <T,>(key: string, d: T): T => { try { const v = localStorage.getItem(key); return v === null ? d : (JSON.parse(v) ?? d); } catch { return d; } };
const writeLocal = (key: string, v: unknown) => { try { v === undefined ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)); } catch { /* privat-modus */ } };

let active = false;
let pending: Record<string, unknown> = {};
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush(keepalive = false) {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!active || !Object.keys(pending).length) return;
  const data = pending;
  pending = {};
  try {
    // Beim Schließen der Seite muss der Request sofort raus: kein await vor fetch, Token synchron.
    const t = keepalive ? tokenNow() : undefined;
    const auth = keepalive ? (t ? { authorization: `Bearer ${t}` } : {}) : await authHeaders();
    const r = await fetch('/api/me/personal', {
      method: 'PATCH', keepalive,
      headers: { 'content-type': 'application/json', ...auth },
      body: JSON.stringify({ data, origin: ORIGIN }),
    });
    // 401: das synchron gelesene Token (keepalive) kann veraltet sein; dann beim nächsten Speichern noch einmal.
    if (!r.ok && (r.status >= 500 || r.status === 401)) pending = { ...data, ...pending };
  } catch {
    pending = { ...data, ...pending }; // offline: beim nächsten Speichern noch einmal
  }
}
addEventListener('pagehide', () => { void flush(true); });
// Mobil (iOS/Safari) kommt pagehide nicht zuverlässig; Wegwechseln in den Hintergrund schon.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flush(true); });

/** Sofort hochschicken, was noch wartet (z. B. vor einem Neuladen). */
export const flushSynced = () => flush();

/** Lokal speichern und (gebündelt) auf den Server schicken. */
export function saveSynced(key: SyncKey, v: unknown) {
  writeLocal(key, v);
  pending[key] = v === undefined ? null : v;
  if (!active) return; // vor dem ersten Laden: hydrate entscheidet, was hochgeht
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { void flush(); }, 700);
}

const fire = (key: string, v: unknown) => listeners.get(key)?.forEach((f) => { try { f(v); } catch { /* ein Abo darf die anderen nicht aufhalten */ } });

/**
 * Nach dem Laden von /state: Server-Werte gewinnen. Hat der Server noch nichts, gehen die lokalen Werte hoch,
 * aber nur, wenn sie zu dir gehören (oder von vor der Umstellung sind). Werte einer anderen Person in diesem
 * Browser werden verworfen.
 */
export function hydrate(meId: string, mine: Record<string, unknown> | undefined) {
  const server = mine ?? {};
  let owner: string | null = null;
  try { owner = localStorage.getItem(OWNER); } catch { /* */ }
  const ours = owner === null || owner === meId;
  const up: Record<string, unknown> = {};
  for (const key of SYNCED) {
    if (key in server) {
      if (active && key in pending) continue; // offline geändert, noch nicht hochgeschickt: lokal gewinnt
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

/** Live-Event 'mine' vom Server (Änderung auf einem anderen Gerät oder Tab). */
export function applyRemote(ev: { data?: Record<string, unknown>; origin?: string }) {
  if (!ev.data || ev.origin === ORIGIN) return;
  for (const [key, v] of Object.entries(ev.data)) {
    if (!(SYNCED as readonly string[]).includes(key) || key in pending) continue;
    const val = v === null ? undefined : v;
    writeLocal(key, val);
    fire(key, val);
  }
}

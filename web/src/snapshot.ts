/**
 * Last state of the app on the device (IndexedDB). On start Plush shows it right away instead of waiting
 * for /api/state; the fresh state from the server replaces it as soon as it arrives. Always tied to one login:
 * another login on the same device never sees the previous person's data.
 */
const DB = 'tw-cache';
const STORE = 'kv';
const KEY = 'state';
/** Bump this when the shape of State changes so that an old saved state would break the app. */
const VERSION = 1;
const MAX_AGE = 7 * 24 * 3600e3;

type Snap = { v: number; at: number; user: string; state: unknown };

let dbp: Promise<IDBDatabase> | null = null;
function open() {
  if (!dbp) {
    dbp = new Promise((ok, fail) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}

async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((ok, fail) => {
    const t = db.transaction(STORE, mode);
    const req = f(t.objectStore(STORE));
    t.oncomplete = () => ok(req ? req.result : undefined);
    t.onerror = () => fail(t.error);
    t.onabort = () => fail(t.error);
  });
}

/** Saved state for this login, otherwise null. If IndexedDB hangs (happens in WebViews), null after 400 ms. */
export async function readSnapshot(user: string): Promise<unknown | null> {
  try {
    const got = await Promise.race([
      tx<Snap>('readonly', (s) => s.get(KEY) as IDBRequest<Snap>),
      new Promise<undefined>((ok) => setTimeout(() => ok(undefined), 400)),
    ]);
    if (!got || got.v !== VERSION || got.user !== user || Date.now() - got.at > MAX_AGE) return null;
    return got.state;
  } catch { return null; }
}

export async function writeSnapshot(user: string, state: unknown) {
  try { await tx('readwrite', (s) => { s.put({ v: VERSION, at: Date.now(), user, state } satisfies Snap, KEY); }); } catch { /* full or private: then do without */ }
}

export async function clearSnapshot() {
  try { await tx('readwrite', (s) => { s.delete(KEY); }); } catch { /* */ }
}

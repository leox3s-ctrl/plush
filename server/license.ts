/**
 * Lizenz pro Team, gekauft über Polar (polar.sh, einmalige Zahlung). Polar ist Händler (Merchant of Record):
 * Umsatzsteuer und Rechnung laufen dort.
 *
 * Läuft nur im Gateway (server/gateway.ts): Dort liegt der Polar-Token des Betreibers, die Team-Prozesse
 * bekommen ihn nie zu sehen und können ihre Lizenz nicht selbst setzen. Der Stand steht in teams.json.
 *
 * - Ohne POLAR_ACCESS_TOKEN und POLAR_PRODUCT_ID ist das Lizenzsystem aus: alles läuft wie bisher.
 * - Den Betrag legt das Produkt bei Polar fest; TEAMWERK_LICENSE_PRICE_CENTS ist nur die Anzeige und sollte dazu passen.
 * - Das Haupt-Team (Betreiber und alle, die er einlädt) braucht keine Lizenz.
 * - Jedes weitere Team hat ab dem Anlegen eine Testzeit (TEAMWERK_LICENSE_TRIAL_DAYS, Standard 0: Lizenz gleich zu Beginn).
 *   Danach sperrt das Gateway das Team, bis jemand aus dem Team die Lizenz kauft.
 * - Kein Webhook nötig: Nach dem Kauf leitet Polar auf /api/license/done zurück, und solange ein Kauf offen ist,
 *   fragt das Gateway bei Polar nach (auch wenn jemand das Fenster vorher schließt).
 */
const KEY = process.env.POLAR_ACCESS_TOKEN?.trim() ?? '';
/** Produkt bei Polar (UUID), einmaliger Preis. */
const PRODUCT = process.env.POLAR_PRODUCT_ID?.trim() ?? '';
const num = (v: string | undefined, d: number) => { const n = Number(v); return v !== undefined && v.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : d; };
export const PRICE_CENTS = Math.round(num(process.env.TEAMWERK_LICENSE_PRICE_CENTS, 1000));
export const TRIAL_DAYS = num(process.env.TEAMWERK_LICENSE_TRIAL_DAYS, 0);
/** Zum Testen: https://sandbox-api.polar.sh/v1 statt der echten Polar-API. */
const API = process.env.POLAR_API_BASE?.trim().replace(/\/+$/, '') || 'https://api.polar.sh/v1';
export const licenseOn = !!KEY && !!PRODUCT;

export type License = { paidAt: number; session: string; email?: string; amount?: number };
export type Licensed = { createdAt: number; license?: License; pending?: string };
export type LicenseInfo = { on: boolean; exempt: boolean; licensed: boolean; paid: boolean; paidAt?: number; trialEnds?: number; price: number; currency: 'eur' };

const DAY = 86_400_000;
export const trialEnds = (t: Licensed, days = TRIAL_DAYS) => t.createdAt + days * DAY;
/** Darf das Team arbeiten? team = undefined ist das Haupt-Team. */
export const isLicensed = (t: Licensed | undefined, now = Date.now(), on = licenseOn, days = TRIAL_DAYS) => !on || !t || !!t.license || now < trialEnds(t, days);
export function infoOf(t: Licensed | undefined, now = Date.now(), on = licenseOn, days = TRIAL_DAYS): LicenseInfo {
  const base = { on, price: PRICE_CENTS / 100, currency: 'eur' as const };
  if (!on || !t) return { ...base, exempt: true, licensed: true, paid: false };
  if (t.license) return { ...base, exempt: false, licensed: true, paid: true, paidAt: t.license.paidAt };
  return { ...base, exempt: false, licensed: now < trialEnds(t, days), paid: false, trialEnds: trialEnds(t, days) };
}

// ---------- Polar ----------
type Checkout = { id: string; url?: string; status?: string; total_amount?: number; metadata?: Record<string, string>; customer_email?: string | null };
/** Fehlertext aus einer Polar-Antwort ({ detail: "…" } oder eine Liste von Feldfehlern). */
export const polarError = (j: any) => typeof j?.detail === 'string' ? j.detail : Array.isArray(j?.detail) ? j.detail.map((d: any) => d?.msg).filter(Boolean).join('; ') || 'Fehler' : j?.error ?? 'Fehler';
async function polar(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Checkout> {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${KEY}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Polar ${r.status}: ${polarError(j)}`);
  return j;
}

/** Kauf-Kennung von Polar: eine UUID. */
export const validSession = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/** Legt den Kauf bei Polar an und liefert die Adresse der Bezahlseite. */
export async function createCheckout(o: { team: string; email: string; origin: string }): Promise<{ id: string; url: string }> {
  const s = await polar('POST', '/checkouts/', {
    products: [PRODUCT],
    success_url: `${o.origin}/api/license/done?checkout_id={CHECKOUT_ID}`,
    customer_email: o.email,
    metadata: { team: o.team, product: 'plush-team' },
  });
  if (!s.url) throw new Error('Polar hat keine Bezahlseite geliefert.');
  return { id: s.id, url: s.url };
}

/** Fragt Polar nach einem Kauf. paid: bezahlt (mit Team aus den Metadaten), open: läuft noch, sonst abgelaufen. */
export async function checkSession(id: string): Promise<{ state: 'paid'; team: string; license: License } | { state: 'open' | 'expired' }> {
  const s = await polar('GET', `/checkouts/${encodeURIComponent(id)}`);
  const team = s.metadata?.team ?? '';
  // „confirmed“ heißt nur: auf Bezahlen geklickt. Bezahlt ist erst „succeeded“.
  if (s.status === 'succeeded' && team) return { state: 'paid', team, license: { paidAt: Date.now(), session: s.id, email: s.customer_email ?? undefined, amount: s.total_amount } };
  return { state: s.status === 'expired' || s.status === 'failed' ? 'expired' : 'open' };
}

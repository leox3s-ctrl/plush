/**
 * Lizenz pro Team, gekauft über Stripe Checkout (einmalige Zahlung).
 *
 * Läuft nur im Gateway (server/gateway.ts): Dort liegt der Stripe-Schlüssel des Betreibers, die Team-Prozesse
 * bekommen ihn nie zu sehen und können ihre Lizenz nicht selbst setzen. Der Stand steht in teams.json.
 *
 * - Ohne STRIPE_SECRET_KEY ist das Lizenzsystem aus: alles läuft wie bisher.
 * - Das Haupt-Team (Betreiber und alle, die er einlädt) braucht keine Lizenz.
 * - Jedes weitere Team hat ab dem Anlegen eine Testzeit (TEAMWERK_LICENSE_TRIAL_DAYS, Standard 0: Lizenz gleich zu Beginn).
 *   Danach sperrt das Gateway das Team, bis jemand aus dem Team die Lizenz kauft.
 * - Kein Webhook nötig: Nach dem Kauf leitet Stripe auf /api/license/done zurück, und solange ein Kauf offen ist,
 *   fragt das Gateway bei Stripe nach (auch wenn jemand das Fenster vorher schließt).
 */
const KEY = process.env.STRIPE_SECRET_KEY?.trim() ?? '';
/** Optional: fertiger Preis aus dem Stripe-Dashboard (price_…). Ohne ihn legt der Kauf den Preis selbst fest. */
const PRICE_ID = process.env.STRIPE_PRICE_ID?.trim() ?? '';
const num = (v: string | undefined, d: number) => { const n = Number(v); return v !== undefined && v.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : d; };
export const PRICE_CENTS = Math.round(num(process.env.TEAMWERK_LICENSE_PRICE_CENTS, 1000));
export const TRIAL_DAYS = num(process.env.TEAMWERK_LICENSE_TRIAL_DAYS, 0);
/** Nur für Tests: andere Adresse statt api.stripe.com. */
const API = process.env.STRIPE_API_BASE?.trim().replace(/\/+$/, '') || 'https://api.stripe.com/v1';
export const licenseOn = !!KEY;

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

// ---------- Stripe ----------
type Session = { id: string; url?: string; status?: string; payment_status?: string; amount_total?: number; metadata?: Record<string, string>; customer_details?: { email?: string } };
async function stripe(method: 'GET' | 'POST', path: string, form?: Record<string, string>): Promise<Session> {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${KEY}`, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Stripe ${r.status}: ${j?.error?.message ?? 'Fehler'}`);
  return j;
}

export const validSession = (id: string) => /^cs_[A-Za-z0-9_]{8,200}$/.test(id);

/** Legt den Kauf bei Stripe an und liefert die Adresse der Bezahlseite. */
export async function createCheckout(o: { team: string; email: string; origin: string; lang: 'de' | 'en'; name: string }): Promise<{ id: string; url: string }> {
  const item: Record<string, string> = PRICE_ID
    ? { 'line_items[0][price]': PRICE_ID }
    : { 'line_items[0][price_data][currency]': 'eur', 'line_items[0][price_data][unit_amount]': String(PRICE_CENTS), 'line_items[0][price_data][product_data][name]': o.name };
  const s = await stripe('POST', '/checkout/sessions', {
    mode: 'payment', 'line_items[0][quantity]': '1', ...item,
    success_url: `${o.origin}/api/license/done?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${o.origin}/app`,
    client_reference_id: o.team, 'metadata[team]': o.team, customer_email: o.email, locale: o.lang,
  });
  if (!s.url) throw new Error('Stripe hat keine Bezahlseite geliefert.');
  return { id: s.id, url: s.url };
}

/** Fragt Stripe nach einem Kauf. paid: bezahlt (mit Team aus den Metadaten), open: läuft noch, sonst abgelaufen. */
export async function checkSession(id: string): Promise<{ state: 'paid'; team: string; license: License } | { state: 'open' | 'expired' }> {
  const s = await stripe('GET', `/checkout/sessions/${encodeURIComponent(id)}`);
  const team = s.metadata?.team ?? '';
  if (s.payment_status === 'paid' && team) return { state: 'paid', team, license: { paidAt: Date.now(), session: s.id, email: s.customer_details?.email, amount: s.amount_total } };
  return { state: s.status === 'expired' ? 'expired' : 'open' };
}

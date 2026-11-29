/**
 * Lizenzverkauf auf useplush.com (Vercel-Funktionen): einmal 10 €, dafür ein Schlüssel für die eigene Installation.
 * Der Schlüssel ist PLUSH1.<daten>.<Ed25519-Signatur>; geprüft wird er offline in server/selfhost.ts.
 * POST /api/license {lang?}        → { url } der Stripe-Bezahlseite, danach /lizenz?session_id=…
 * GET  /api/license?session_id=cs_… → { state, key, email }, sobald Stripe den Kauf als bezahlt meldet.
 * Env bei Vercel: STRIPE_SECRET_KEY, PLUSH_LICENSE_PRIVATE_KEY (base64 PKCS8), optional STRIPE_PRICE_ID, PLUSH_LICENSE_PRICE_CENTS.
 * Es wird nichts gespeichert: Derselbe Kauf ergibt immer denselben Schlüssel (Ed25519 ist deterministisch).
 */
import { createPrivateKey, sign } from 'node:crypto';

const PRICE_CENTS = Math.round(Number(process.env.PLUSH_LICENSE_PRICE_CENTS ?? 1000)) || 1000;

async function stripe(method: 'GET' | 'POST', path: string, form?: Record<string, string>): Promise<any> {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new Error('Der Verkauf ist noch nicht eingerichtet.');
  const r = await fetch(`https://api.stripe.com/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Stripe ${r.status}: ${j?.error?.message ?? 'Fehler'}`);
  return j;
}

function licenseKey(id: string, email: string | undefined, created: number) {
  const raw = process.env.PLUSH_LICENSE_PRIVATE_KEY?.trim();
  if (!raw) throw new Error('Der Lizenzschlüssel kann gerade nicht ausgestellt werden.');
  const priv = createPrivateKey({ key: Buffer.from(raw, 'base64'), format: 'der', type: 'pkcs8' });
  const data = Buffer.from(JSON.stringify({ v: 1, id, email, iat: created })).toString('base64url');
  return `PLUSH1.${data}.${sign(null, Buffer.from(`PLUSH1.${data}`), priv).toString('base64url')}`;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function POST(req: Request) {
  const origin = new URL(req.url).origin;
  const b = (await req.json().catch(() => ({}))) as { lang?: string };
  const lang = b.lang === 'en' ? 'en' : 'de';
  const item: Record<string, string> = process.env.STRIPE_PRICE_ID
    ? { 'line_items[0][price]': process.env.STRIPE_PRICE_ID }
    : { 'line_items[0][price_data][currency]': 'eur', 'line_items[0][price_data][unit_amount]': String(PRICE_CENTS), 'line_items[0][price_data][product_data][name]': lang === 'en' ? 'Plush lifetime license' : 'Plush Lizenz (lebenslang)' };
  try {
    const s = await stripe('POST', '/checkout/sessions', {
      mode: 'payment', 'line_items[0][quantity]': '1', ...item, locale: lang,
      success_url: `${origin}/lizenz?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/#preise`,
      'metadata[product]': 'plush-selfhost',
    });
    return json({ url: s.url });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
}

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('session_id') ?? '';
  if (!/^cs_[A-Za-z0-9_]{8,200}$/.test(id)) return json({ error: 'Unbekannter Kauf.' }, 400);
  try {
    const s = await stripe('GET', `/checkout/sessions/${encodeURIComponent(id)}`);
    if (s.metadata?.product !== 'plush-selfhost') return json({ error: 'Unbekannter Kauf.' }, 404);
    if (s.payment_status !== 'paid') return json({ state: s.status === 'expired' ? 'expired' : 'open' });
    const email = s.customer_details?.email ?? undefined;
    return json({ state: 'paid', email, key: licenseKey(s.id, email, s.created) });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
}

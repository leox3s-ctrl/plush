/**
 * Lizenzverkauf auf useplush.com (Vercel-Funktionen): einmal 10 €, dafür ein Schlüssel für die eigene Installation.
 * Bezahlt wird über Polar (polar.sh). Polar ist Händler (Merchant of Record): Umsatzsteuer und Rechnung laufen dort.
 * Der Schlüssel ist PLUSH1.<daten>.<Ed25519-Signatur>; geprüft wird er offline in server/selfhost.ts.
 * POST /api/license {lang?}            → { url } der Polar-Bezahlseite, danach /license?checkout_id=…
 * GET  /api/license?checkout_id=<uuid> → { state, key, email }, sobald Polar den Kauf als bezahlt meldet.
 * Env bei Vercel: POLAR_ACCESS_TOKEN (Organization Access Token, checkouts:write), POLAR_PRODUCT_ID (Produkt mit 10 € einmalig),
 * PLUSH_LICENSE_PRIVATE_KEY (base64 PKCS8). Zum Testen optional POLAR_API_BASE=https://sandbox-api.polar.sh/v1.
 * Den Betrag legt das Produkt bei Polar fest.
 * Es wird nichts gespeichert: Derselbe Kauf ergibt immer denselben Schlüssel (Ed25519 ist deterministisch).
 */
import { createPrivateKey, sign } from 'node:crypto';

const API = process.env.POLAR_API_BASE?.trim().replace(/\/+$/, '') || 'https://api.polar.sh/v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function polar(method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> {
  const key = process.env.POLAR_ACCESS_TOKEN?.trim();
  if (!key) throw new Error('Der Verkauf ist noch nicht eingerichtet.');
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = typeof j?.detail === 'string' ? j.detail : Array.isArray(j?.detail) ? j.detail.map((d: any) => d?.msg).filter(Boolean).join('; ') : '';
    throw new Error(`Polar ${r.status}: ${msg || 'Fehler'}`);
  }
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
  const product = process.env.POLAR_PRODUCT_ID?.trim();
  try {
    if (!product) throw new Error('Der Verkauf ist noch nicht eingerichtet.');
    const s = await polar('POST', '/checkouts/', {
      products: [product],
      success_url: `${origin}/license?checkout_id={CHECKOUT_ID}`,
      metadata: { product: 'plush-selfhost' },
    });
    if (!s.url) throw new Error('Polar hat keine Bezahlseite geliefert.');
    return json({ url: s.url });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
}

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('checkout_id') ?? '';
  if (!UUID.test(id)) return json({ error: 'Unbekannter Kauf.' }, 400);
  try {
    const s = await polar('GET', `/checkouts/${encodeURIComponent(id)}`);
    if (s.metadata?.product !== 'plush-selfhost') return json({ error: 'Unbekannter Kauf.' }, 404);
    // „confirmed“ heißt nur: auf Bezahlen geklickt. Bezahlt ist erst „succeeded“.
    if (s.status !== 'succeeded') return json({ state: s.status === 'expired' || s.status === 'failed' ? 'expired' : 'open' });
    const email = s.customer_email ?? undefined;
    const created = Math.floor((Date.parse(s.created_at) || 0) / 1000);
    return json({ state: 'paid', email, key: licenseKey(s.id, email, created) });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
}

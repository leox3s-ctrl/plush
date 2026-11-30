/**
 * Report help requests from useplush.com ("Hilfe nötig?") by mail.
 * The form writes straight into Supabase (public.help_requests, publicly insert only). Every minute the gateway looks
 * with the service key for rows without notified_at, sends one mail each via Resend and sets notified_at.
 * Replies go straight to the person who asked, via Reply-To.
 * Env: HELP_NOTIFY_TO (recipient, otherwise off), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, AGENT_MAIL_DOMAIN.
 *
 * The form is public (anon key), so anyone can fill the table. The mails go through the same Resend key and domain as
 * the agents' mails: at most HELP_NOTIFY_HOURLY single mails per hour (default 10). Anything beyond that comes as one
 * summary mail per hour at most; whatever doesn't fit there is only logged. Fields are cut to sane lengths.
 */

const BASE = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const RESEND = process.env.RESEND_API_KEY?.trim();
const DOMAIN = process.env.AGENT_MAIL_DOMAIN?.trim();
const TO = process.env.HELP_NOTIFY_TO?.trim();
const EVERY = 60_000;
const HOURLY = (() => { const v = Number(process.env.HELP_NOTIFY_HOURLY ?? 10); return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 10; })();
const SUMMARY_MAX = 20;
const LIMITS = { name: 100, email: 200, topic: 40, message: 5000, lang: 10, page: 200 } as const;

type Req = { id: number; created_at: string; name: string | null; email: string; topic: string | null; message: string; lang: string | null; page: string | null };

const TOPICS: Record<string, string> = { frage: 'Frage zu Plush', einrichtung: 'Hilfe bei der Einrichtung', fehler: 'Etwas funktioniert nicht', sonstiges: 'Etwas anderes' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
const clip = (v: unknown, n: number) => { const s = typeof v === 'string' ? v : v == null ? '' : String(v); return s.length > n ? s.slice(0, n) + ' …' : s; };
const EMAIL = /^[^\s@<>,;"]{1,64}@[^\s@<>,;"]{1,190}\.[a-z]{2,}$/i;
/** Cuts every field of a row from the public form to a sane length. */
export function tidy(q: Req): Req {
  const opt = (v: string | null, n: number) => (v == null ? null : clip(v, n));
  return { ...q, name: opt(q.name, LIMITS.name), email: clip(oneLine(String(q.email ?? '')), LIMITS.email), topic: opt(q.topic, LIMITS.topic), message: clip(q.message, LIMITS.message), lang: opt(q.lang, LIMITS.lang), page: opt(q.page, LIMITS.page) };
}

async function supa(path: string, init: RequestInit = {}) {
  const r = await fetch(`${BASE}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: KEY!, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.status === 204 ? null : r.json();
}

export function mailFor(q0: Req) {
  const q = tidy(q0);
  const topic = TOPICS[q.topic ?? ''] ?? q.topic ?? 'Hilfe';
  const who = q.name ? `${oneLine(q.name)} <${oneLine(q.email)}>` : oneLine(q.email);
  const when = new Date(q.created_at).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });
  const meta = `${when} · ${q.lang ?? '?'} · ${q.page ?? '/'}`;
  return {
    subject: `Hilfe-Anfrage: ${topic} von ${q.name ? oneLine(q.name) : oneLine(q.email)}`.slice(0, 180),
    text: `${topic}\nVon: ${who}\n${meta}\n\n${q.message}\n\n— Antworte einfach auf diese Mail, sie geht direkt an ${oneLine(q.email)}.`,
    html: `<div style="font:15px/1.55 -apple-system,Segoe UI,sans-serif;color:#161616;max-width:560px">
<p style="margin:0 0 4px;font-size:13px;color:#8a3d0c;font-weight:600">${esc(topic)}</p>
<p style="margin:0 0 2px"><b>${esc(q.name ?? '')}</b> ${esc(q.email)}</p>
<p style="margin:0 0 16px;font-size:13px;color:#6b6863">${esc(meta)}</p>
<div style="white-space:pre-wrap;padding:14px 16px;border:1px solid #e8e6e2;border-radius:12px;background:#faf9f7">${esc(q.message)}</div>
<p style="margin:16px 0 0;font-size:13px;color:#6b6863">Antworte einfach auf diese Mail, sie geht direkt an ${esc(q.email)}.</p></div>`,
  };
}

/** Sends a mail via Resend. Returns false on a refusal for this mail (4xx except 429): it must not block the queue. Throws otherwise. */
async function send(body: Record<string, unknown>, idem: string): Promise<boolean> {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json', 'User-Agent': 'teamwerk', 'Idempotency-Key': idem },
    body: JSON.stringify({ from: `Plush Hilfe <hilfe@${DOMAIN}>`, to: [TO], ...body }),
    signal: AbortSignal.timeout(30_000),
  });
  if (r.ok) return true;
  const why = `Resend ${r.status}: ${(await r.text()).slice(0, 200)}`;
  if (r.status >= 400 && r.status < 500 && r.status !== 429) { console.warn(`Hilfe-Anfragen: ${why}`); return false; }
  throw new Error(why);
}
const markDone = (ids: number[]) => (ids.length ? supa(`help_requests?id=in.(${ids.join(',')})`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ notified_at: new Date().toISOString() }) }) : null);

const sent: number[] = [];
let lastSummary = 0;
/** May another single mail go out now? Counts the last hour. */
export function underLimit(now = Date.now(), list = sent, max = HOURLY): boolean {
  while (list.length && now - list[0] > 3600_000) list.shift();
  return list.length < max;
}

export function summaryFor(rows: Req[], extra: number) {
  const lines = rows.map((q) => `- #${q.id} · ${oneLine(q.name ?? '')} <${q.email}> · ${TOPICS[q.topic ?? ''] ?? q.topic ?? 'Hilfe'}\n  ${clip(oneLine(q.message), 300)}`);
  return {
    subject: `Hilfe-Anfragen: ${rows.length + extra} weitere in kurzer Zeit`,
    text: `Mehr als ${HOURLY} Hilfe-Anfragen in einer Stunde. Statt einzelner Mails hier eine Übersicht (alles steht in Supabase, Tabelle help_requests).\n\n${lines.join('\n\n')}${extra ? `\n\n… und ${extra} weitere.` : ''}`,
  };
}

async function tick() {
  const rows = ((await supa('help_requests?select=id,created_at,name,email,topic,message,lang,page&notified_at=is.null&order=id.asc&limit=50')) as Req[]).map(tidy);
  const over: Req[] = [];
  for (const q of rows) {
    if (!underLimit()) { over.push(q); continue; }
    const m = mailFor(q);
    sent.push(Date.now());
    await send({ ...(EMAIL.test(q.email) ? { reply_to: q.email } : {}), subject: m.subject, text: m.text, html: m.html }, `help-${q.id}`);
    await markDone([q.id]);
  }
  if (over.length) {
    // Flood: one summary per hour at most, the rest only in the log (and in Supabase).
    if (Date.now() - lastSummary > 3600_000) {
      lastSummary = Date.now();
      const shown = over.slice(0, SUMMARY_MAX);
      const m = summaryFor(shown, over.length - shown.length);
      await send({ subject: m.subject, text: m.text }, `help-sum-${over[0].id}`);
    } else console.warn(`Hilfe-Anfragen: ${over.length} ohne Mail (mehr als ${HOURLY} pro Stunde), siehe Supabase help_requests`);
    await markDone(over.map((q) => q.id));
  }
  return rows.length;
}

export function startHelpNotify(log: (...a: unknown[]) => void) {
  if (!TO || !BASE || !KEY || !RESEND || !DOMAIN) { log('Hilfe-Anfragen: keine Mail (HELP_NOTIFY_TO, Supabase- oder Resend-Werte fehlen).'); return; }
  let lastErr = '';
  const run = async () => {
    try { const n = await tick(); if (n) log(`Hilfe-Anfragen: ${n} gemeldet`); lastErr = ''; }
    catch (e) { const msg = (e as Error).message; if (msg !== lastErr) log(`Hilfe-Anfragen: ${msg}`); lastErr = msg; }
  };
  setTimeout(run, 5_000);
  setInterval(run, EVERY).unref();
  log(`Hilfe-Anfragen: Mail an ${TO.replace(/(.).*@/, '$1…@')} jede Minute`);
}

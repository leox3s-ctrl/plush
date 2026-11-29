/**
 * Hilfe-Anfragen von useplush.com („Hilfe nötig?“) per Mail melden.
 * Das Formular schreibt direkt in Supabase (public.help_requests, öffentlich nur Einfügen). Der Gateway schaut jede Minute
 * mit dem Service-Schlüssel nach Zeilen ohne notified_at, schickt je eine Mail über Resend und setzt notified_at.
 * Antworten gehen per Reply-To direkt an die Person, die gefragt hat.
 * Env: HELP_NOTIFY_TO (Empfänger, sonst aus), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, AGENT_MAIL_DOMAIN.
 */

const BASE = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const RESEND = process.env.RESEND_API_KEY?.trim();
const DOMAIN = process.env.AGENT_MAIL_DOMAIN?.trim();
const TO = process.env.HELP_NOTIFY_TO?.trim();
const EVERY = 60_000;

type Req = { id: number; created_at: string; name: string | null; email: string; topic: string | null; message: string; lang: string | null; page: string | null };

const TOPICS: Record<string, string> = { frage: 'Frage zu Plush', einrichtung: 'Hilfe bei der Einrichtung', lizenz: 'Lizenz und Bezahlung', fehler: 'Etwas funktioniert nicht', sonstiges: 'Etwas anderes' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

async function supa(path: string, init: RequestInit = {}) {
  const r = await fetch(`${BASE}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: KEY!, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.status === 204 ? null : r.json();
}

export function mailFor(q: Req) {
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

async function tick() {
  const rows = (await supa('help_requests?select=id,created_at,name,email,topic,message,lang,page&notified_at=is.null&order=id.asc&limit=20')) as Req[];
  for (const q of rows) {
    const m = mailFor(q);
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json', 'User-Agent': 'teamwerk', 'Idempotency-Key': `help-${q.id}` },
      body: JSON.stringify({ from: `Plush Hilfe <hilfe@${DOMAIN}>`, to: [TO], reply_to: q.email, subject: m.subject, text: m.text, html: m.html }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
    await supa(`help_requests?id=eq.${q.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ notified_at: new Date().toISOString() }) });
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

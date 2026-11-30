/**
 * Phone calls to your mobile via Twilio: an agent needs your yes, so your phone rings.
 *
 * Flow: Twilio calls your number and fetches the announcement from here (TwiML). Only after your PIN does Plush read
 * out the open approvals; you decide by key (1 yes, 2 no, 3 repeat, 0 later in the app).
 * Questions with suggested answers work too: 1 to 8 picks an answer, 9 skips.
 * Agents can also call you themselves (tool call_me in runtime.ts), for example when you told them to.
 *
 * When: settings.phone.mode — immediate, delay (after X minutes without a reaction) or agent (only when an
 * agent asks for it). Never during quiet hours, at most maxPerHour calls per hour, each approval at most once.
 * Anything that deletes or overwrites (effect destructive) can only be declined on the phone, as in Telegram and on the iPhone.
 *
 * Security: Twilio's callbacks are public (auth.ts PUBLIC) and are verified by their signature (required, see hookAllowed)
 * (X-Twilio-Signature, HMAC-SHA1 with the auth token). The call ID is random, valid for 15 minutes and carries the
 * team ID at the front (tenant.ts) so the gateway can route it. Auth token and PIN live in secrets.json.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { db, upsert, save, secrets, saveSecrets, quietNow, type Approval } from './store.ts';
import { scoped, TENANT } from './tenant.ts';
import { t, currentLang } from './i18n/index.ts';

export type PhoneMode = 'immediate' | 'delay' | 'agent';
export type PhoneSettings = { on: boolean; to: string; mode: PhoneMode; delayMin: number; maxPerHour: number; sid: string; from: string; base?: string };
export const PHONE_DEFAULT: PhoneSettings = { on: false, to: '', mode: 'delay', delayMin: 10, maxPerHour: 3, sid: '', from: '' };

const E164 = /^\+[1-9]\d{6,14}$/;
const TTL = 15 * 60_000;
/** Spoken after the agent's name. A function because the language is only known at call time. */
const kindText = (k: Approval['kind']) => ({ tool: t('möchte ein Werkzeug benutzen'), action: t('braucht dein Ja'), question: t('hat eine Frage'), hire: t('schlägt eine Einstellung vor') })[k];

export const phone = (): PhoneSettings => ({ ...PHONE_DEFAULT, ...db.settings.phone });
/** What is still missing for Plush to be able to call. Empty = ready. */
export function phoneMissing(p = phone()): string[] {
  const s = secrets();
  const miss: string[] = [];
  if (!p.sid) miss.push('Twilio Account SID');
  if (!s.twilioToken) miss.push('Twilio Auth Token');
  if (!E164.test(p.from)) miss.push(t('Twilio-Nummer'));
  if (!E164.test(p.to)) miss.push(t('deine Handynummer'));
  if (!s.phonePin) miss.push('PIN');
  if (!p.base) miss.push(t('Server-Adresse (einmal in den Verbindungen speichern)'));
  return miss;
}
const ready = () => phone().on && !phoneMissing().length;

/** For the UI: everything except token and PIN. */
export function phonePublic() {
  const s = secrets();
  return { ...phone(), hasToken: !!s.twilioToken, hasPin: !!s.phonePin, missing: phoneMissing() };
}

/** Save from the settings. base: address at which Twilio reaches this server (from the request). */
export function savePhone(b: Record<string, unknown>, base: string): string | null {
  const cur = phone();
  const next: PhoneSettings = { ...cur, base };
  if (b.on !== undefined) next.on = !!b.on;
  if (b.to !== undefined) { const v = String(b.to).replace(/[\s()/-]/g, '').replace(/^00/, '+').replace(/^0(?=[1-9])/, '+49'); if (v && !E164.test(v)) return t('Gib deine Handynummer mit Ländervorwahl an, z. B. +49 170 1234567.'); next.to = v; }
  if (b.from !== undefined) { const v = String(b.from).replace(/[\s()/-]/g, ''); if (v && !E164.test(v)) return t('Die Twilio-Nummer muss mit + und Ländervorwahl beginnen, z. B. +49 30 1234567.'); next.from = v; }
  if (b.sid !== undefined) { const v = String(b.sid).trim(); if (v && !/^AC[0-9a-f]{32}$/i.test(v)) return t('Die Account SID beginnt mit AC und hat 34 Zeichen. Du findest sie in der Twilio Console.'); next.sid = v; }
  if (b.mode !== undefined) { if (!['immediate', 'delay', 'agent'].includes(String(b.mode))) return t('Unbekannte Einstellung für „Wann“.'); next.mode = b.mode as PhoneMode; }
  if (b.delayMin !== undefined) next.delayMin = Math.min(240, Math.max(1, Math.round(Number(b.delayMin) || 10)));
  if (b.maxPerHour !== undefined) next.maxPerHour = Math.min(10, Math.max(1, Math.round(Number(b.maxPerHour) || 3)));
  const s = secrets();
  if (typeof b.token === 'string' && b.token.trim()) { if (!/^[0-9a-f]{32}$/i.test(b.token.trim())) return t('Der Auth Token hat 32 Zeichen (0–9, a–f). Du findest ihn in der Twilio Console unter der Account SID.'); s.twilioToken = b.token.trim(); }
  if (typeof b.pin === 'string' && b.pin.trim()) { if (!/^\d{4,8}$/.test(b.pin.trim())) return t('Der PIN hat 4 bis 8 Ziffern.'); s.phonePin = b.pin.trim(); }
  if (b.token !== undefined || b.pin !== undefined) saveSecrets(s);
  db.settings.phone = next;
  save();
  return null;
}

/* ---------------- Calls ---------------- */
type Call = { queue: string[]; message?: { agentId: string; text: string }; heard?: boolean; tries: number; authed: boolean; skip: Set<string>; current?: string; created: number; sid?: string };
const calls = new Map<string, Call>();
const placed: number[] = [];
const sweep = () => { const now = Date.now(); for (const [k, c] of calls) if (now - c.created > TTL) calls.delete(k); while (placed.length && now - placed[0] > 3600_000) placed.shift(); };

/** Starts a call. Error text or null. */
async function place(c: Omit<Call, 'tries' | 'authed' | 'skip' | 'created'>): Promise<string | null> {
  sweep();
  const p = phone();
  const miss = phoneMissing(p);
  if (miss.length) return t('Anrufe sind noch nicht eingerichtet. Es fehlt: {missing}.', { missing: miss.join(', ') });
  if (placed.length >= p.maxPerHour) return t('In der letzten Stunde gab es schon {n} Anrufe (Grenze {max}).', { n: placed.length, max: p.maxPerHour });
  const key = randomBytes(18).toString('base64url');
  calls.set(key, { ...c, tries: 0, authed: false, skip: new Set(), created: Date.now() });
  // Only To, From and Url: Twilio test accounts reject further fields (Method, Timeout). POST is the default anyway.
  const body = new URLSearchParams({ To: p.to, From: p.from, Url: hookUrl(key, 'start') });
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${p.sid}/Calls.json`, {
      method: 'POST',
      headers: { authorization: 'Basic ' + Buffer.from(`${p.sid}:${secrets().twilioToken}`).toString('base64'), 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!r.ok) {
      calls.delete(key);
      const j = (await r.json().catch(() => ({}))) as { message?: string; code?: number };
      console.warn(`[anruf] Twilio lehnt ab (${r.status}): ${j.message ?? ''}`);
      return r.status === 401 ? t('Twilio lehnt die Zugangsdaten ab. Prüf Account SID und Auth Token.') : t('Twilio hat den Anruf abgelehnt: {msg}', { msg: j.message ?? r.status });
    }
    placed.push(Date.now());
    const j = (await r.json().catch(() => ({}))) as { sid?: string };
    const call = calls.get(key);
    if (call && j.sid && !call.sid) call.sid = j.sid;
    return null;
  } catch (e) {
    calls.delete(key);
    return t('Twilio ist gerade nicht erreichbar: {msg}', { msg: (e as Error).message });
  }
}

const hookUrl = (key: string, step: string) => `${phone().base}/api/calls/${scoped(key)}/${step}`;

/** Test call from the settings (without the quiet-hours block, but with PIN). */
export const testCall = () => place({ queue: [], message: { agentId: '', text: t('Das ist ein Testanruf von Plush. Wenn du das hörst, funktioniert alles. Tschüss.') } });

/** Tool call_me: an agent calls you. The answer is the text for the agent. */
export async function agentCall(agentId: string, text: string): Promise<string> {
  const p = phone();
  if (!p.on) return 'Anrufe sind ausgeschaltet. Sag dem Menschen, dass er sie unter Einstellungen → Benachrichtigungen → Anrufe einschalten kann.';
  if (quietNow()) return 'Gerade ist Ruhezeit, deshalb rufe ich nicht an. Die Nachricht steht im Chat; versuch es nach der Ruhezeit noch einmal, falls es dann noch nötig ist.';
  const queue = db.approvals.filter((a) => a.status === 'open' && a.agentId === agentId).map((a) => a.id);
  const err = await place({ queue, message: { agentId, text: text.trim().slice(0, 700) } });
  if (err) return err;
  for (const id of queue) { const a = db.approvals.find((x) => x.id === id); if (a) { a.calledAt = Date.now(); upsert('approvals', a); } }
  return 'Der Anruf ist unterwegs. Der Mensch muss seinen PIN eingeben, bevor er deine Nachricht hört.';
}

/** Every 30 seconds: open approvals that should trigger a call, depending on the settings. */
async function tick() {
  const p = phone();
  if (!ready() || p.mode === 'agent' || quietNow()) return;
  sweep();
  if ([...calls.values()].some((c) => Date.now() - c.created < 3 * 60_000)) return; // a call is probably still running
  const wait = p.mode === 'immediate' ? 0 : p.delayMin * 60_000;
  const due = db.approvals.filter((a) => a.status === 'open' && !a.calledAt && Date.now() - a.ts >= wait).sort((a, b) => a.ts - b.ts);
  if (!due.length) return;
  // All open ones in one call, the due ones first.
  const rest = db.approvals.filter((a) => a.status === 'open' && !due.includes(a)).sort((a, b) => a.ts - b.ts);
  const queue = [...due, ...rest].map((a) => a.id);
  const err = await place({ queue });
  if (err) { console.warn('[anruf]', err); return; }
  for (const id of queue) { const a = db.approvals.find((x) => x.id === id); if (a) { a.calledAt = Date.now(); upsert('approvals', a); } }
}
setInterval(() => void tick().catch((e) => console.error('[anruf]', e)), 30_000).unref();

/* ---------------- Callbacks from Twilio (TwiML) ---------------- */
const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Voice matching the team's language (Twilio callbacks have no browser, currentLang() returns the team language). */
const say = (s: string) => (currentLang() === 'en'
  ? `<Say language="en-US" voice="Polly.Joanna-Neural">${x(s)}</Say>`
  : `<Say language="de-DE" voice="Polly.Vicki-Neural">${x(s)}</Say>`);
const twiml = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`;
const gather = (key: string, step: string, inner: string, o: { digits?: number; finish?: string; timeout?: number } = {}) =>
  `<Gather input="dtmf" action="${x(hookUrl(key, step))}" method="POST" timeout="${o.timeout ?? 8}"${o.digits ? ` numDigits="${o.digits}"` : ''}${o.finish ? ` finishOnKey="${o.finish}"` : ''}>${inner}</Gather>`;
const redirect = (key: string, step: string) => `<Redirect method="POST">${x(hookUrl(key, step))}</Redirect>`;
const bye = (s: string) => say(s) + '<Hangup/>';
const short = (v: string, n: number) => { const s = v.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + ' …' : s; };
const agentName = (id: string) => db.agents.find((a) => a.id === id)?.name ?? t('Ein Agent');

/** Checks X-Twilio-Signature: HMAC-SHA1 over the called address plus all POST fields (sorted, name+value). */
export function signatureOk(path: string, params: Record<string, string>, sig: string | undefined): boolean {
  const token = secrets().twilioToken;
  const base = phone().base;
  if (!token || !base || !sig) return false;
  const data = base + path + Object.keys(params).sort().map((k) => k + params[k]).join('');
  const want = createHmac('sha1', token).update(data, 'utf8').digest();
  const got = Buffer.from(sig, 'base64');
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * May this callback pass? Twilio signs every callback with the auth token (X-Twilio-Signature), and Plush always has
 * the token (phoneMissing), so the signature is required: a missing header is refused, because the call ID and the
 * Account SID alone can leak (logs, proxies).
 * Fallback only with TWILIO_ALLOW_UNSIGNED=1 (e.g. a proxy that changes the address, so the signature can't match):
 * then the random call ID from the address must be known (18 bytes, valid for 15 minutes), the Account SID must match
 * and the Call SID must belong to the call Plush started. After that the PIN still protects it.
 */
export function hookAllowed(rawKey: string, path: string, params: Record<string, string>, sig: string | undefined): boolean {
  if (sig) return signatureOk(path, params, sig);
  if (secrets().twilioToken && process.env.TWILIO_ALLOW_UNSIGNED !== '1') return false;
  const key = TENANT && rawKey.startsWith(TENANT + '.') ? rawKey.slice(TENANT.length + 1) : rawKey;
  const c = calls.get(key);
  if (!c || Date.now() - c.created > TTL) return false;
  if (!params.AccountSid || params.AccountSid !== phone().sid || !params.CallSid) return false;
  if (!c.sid) c.sid = params.CallSid;
  return c.sid === params.CallSid;
}

/** Answers a callback from Twilio. key: call ID (with team ID), step: start | pin | menu | decide. */
export async function callHook(rawKey: string, step: string, digits: string): Promise<string> {
  sweep();
  const key = TENANT && rawKey.startsWith(TENANT + '.') ? rawKey.slice(TENANT.length + 1) : rawKey;
  const c = calls.get(key);
  if (!c) return twiml(bye(t('Dieser Anruf ist abgelaufen. Tschüss.')));
  const pin = secrets().phonePin ?? '';

  if (step === 'start') {
    const what = c.message ? (c.message.agentId ? t('{name} möchte dir etwas sagen.', { name: agentName(c.message.agentId) }) : '') : c.queue.length === 1 ? t('Eine Sache wartet auf dich.') : t('{n} Sachen warten auf dich.', { n: c.queue.length });
    return twiml(gather(key, 'pin', say(t('Hallo, hier ist Plush. {what} Bitte gib deinen PIN ein und drücke danach die Raute.', { what })), { finish: '#', timeout: 12 }) + bye(t('Ich habe keinen PIN gehört. Tschüss.')));
  }
  if (step === 'pin') {
    const ok = digits.length === pin.length && timingSafeEqual(Buffer.from(digits.padEnd(pin.length)), Buffer.from(pin));
    if (!ok) {
      c.tries++;
      if (c.tries >= 3) { calls.delete(key); console.warn('[anruf] Dreimal falscher PIN, aufgelegt.'); return twiml(bye(t('Der PIN war dreimal falsch. Ich lege auf.'))); }
      return twiml(gather(key, 'pin', say(t('Das war nicht richtig. Bitte gib deinen PIN noch einmal ein, danach die Raute.')), { finish: '#', timeout: 12 }) + bye(t('Tschüss.')));
    }
    c.authed = true;
    return twiml(redirect(key, 'menu'));
  }
  if (!c.authed) return twiml(bye(t('Bitte zuerst den PIN eingeben. Tschüss.')));

  if (step === 'menu') {
    let intro = '';
    if (c.message && !c.heard) {
      c.heard = true;
      if (!c.queue.length) return twiml(say(c.message.text) + gather(key, 'again', say(t('Drücke 1, um die Nachricht noch einmal zu hören.')), { digits: 1, timeout: 5 }) + bye(t('Tschüss.')));
      intro = say(c.message.text) + say(t('Außerdem wartet etwas auf dich.'));
    }
    const ap = c.queue.map((id) => db.approvals.find((a) => a.id === id)).find((a) => a && a.status === 'open' && !c.skip.has(a.id));
    if (!ap) { calls.delete(key); return twiml(intro + bye(c.queue.length ? t('Das war alles. Tschüss.') : t('Tschüss.'))); }
    c.current = ap.id;
    const who = agentName(ap.agentId);
    const title = short(ap.title, 160);
    let text = `${who} ${kindText(ap.kind)}: ${title}${/[.!?…]$/.test(title) ? '' : '.'}`;
    if (ap.channel) text += ' ' + t('Über {channel}.', { channel: ap.channel });
    const body = ap.draft || ap.detail;
    if (body && ap.kind !== 'tool') text += ` ${short(body, ap.draft ? 420 : 260)}`;
    let keys: string;
    if (ap.kind === 'question') {
      const opts = (ap.options ?? []).slice(0, 8);
      if (!opts.length) { c.skip.add(ap.id); return twiml(intro + say(`${text} ${t('Diese Frage beantwortest du bitte in der App.')}`) + redirect(key, 'menu')); }
      keys = opts.map((o, i) => t('Drücke {n} für {option}.', { n: i + 1, option: short(o, 60) })).join(' ') + ' ' + t('Drücke 9 zum Überspringen, 0 für später in der App.');
    } else if (ap.effect === 'destructive') {
      keys = t('Weil dabei etwas gelöscht oder überschrieben wird, kannst du das nur in der App freigeben. Drücke 2 zum Ablehnen, 3 zum Wiederholen, 0 für später.');
    } else {
      keys = ap.kind === 'hire' ? t('Drücke 1 zum Einstellen, 2 zum Ablehnen, 3 zum Wiederholen, 0 für später in der App.')
        : ap.verb ? t('Drücke 1 für {verb}, 2 zum Ablehnen, 3 zum Wiederholen, 0 für später in der App.', { verb: ap.verb })
          : t('Drücke 1 zum Freigeben, 2 zum Ablehnen, 3 zum Wiederholen, 0 für später in der App.');
    }
    return twiml(intro + gather(key, 'decide', say(`${text} ${keys}`), { digits: 1, timeout: 10 }) + say(t('Ich habe nichts gehört.')) + redirect(key, 'menu'));
  }
  if (step === 'again') {
    if (digits === '1' && c.message) { c.heard = false; return twiml(redirect(key, 'menu')); }
    calls.delete(key);
    return twiml(bye(t('Tschüss.')));
  }
  if (step === 'decide') {
    const ap = db.approvals.find((a) => a.id === c.current);
    if (!ap || ap.status !== 'open') return twiml(say(t('Das wurde inzwischen schon entschieden.')) + redirect(key, 'menu'));
    const { decide } = await import('./runtime.ts');
    const by = 'Du (Telefon)'; // decidedBy stays German, the UI translates what is shown
    if (digits === '0') { c.skip.add(ap.id); return twiml(say(t('Okay, das bleibt im Postfach.')) + redirect(key, 'menu')); }
    if (digits === '3') return twiml(redirect(key, 'menu'));
    if (ap.kind === 'question') {
      const opts = (ap.options ?? []).slice(0, 8);
      const n = Number(digits);
      if (digits === '9') { decide(ap.id, 'deny', { by }); return twiml(say(t('Übersprungen.')) + redirect(key, 'menu')); }
      if (n >= 1 && n <= opts.length) { decide(ap.id, 'approve', { answer: opts[n - 1], by }); return twiml(say(t('Geantwortet: {answer}.', { answer: short(opts[n - 1], 60) })) + redirect(key, 'menu')); }
    } else {
      if (digits === '2') { decide(ap.id, 'deny', { by }); return twiml(say(t('Abgelehnt.')) + redirect(key, 'menu')); }
      if (digits === '1' && ap.effect !== 'destructive') { decide(ap.id, 'approve', { by }); return twiml(say(t('Freigegeben.')) + redirect(key, 'menu')); }
    }
    return twiml(say(t('Das habe ich nicht verstanden.')) + redirect(key, 'menu'));
  }
  return twiml(bye(t('Tschüss.')));
}

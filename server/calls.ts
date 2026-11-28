/**
 * Anrufe aufs Handy über Twilio: Ein Agent braucht dein Ja, also klingelt dein Telefon.
 *
 * Ablauf: Twilio ruft deine Nummer an und holt sich die Ansage hier (TwiML). Erst nach deinem PIN liest Teamwerk
 * die offenen Freigaben vor, du entscheidest per Taste (1 Ja, 2 Nein, 3 Wiederholen, 0 Später in der App).
 * Fragen mit Antwortvorschlägen gehen auch: 1 bis 8 wählt eine Antwort, 9 überspringt.
 * Agenten können dich außerdem selbst anrufen (Werkzeug call_me in runtime.ts), etwa wenn du es ihnen gesagt hast.
 *
 * Wann: settings.phone.mode — immediate (sofort), delay (nach X Minuten ohne Reaktion) oder agent (nur auf Zuruf
 * eines Agenten). Nie in den Ruhezeiten, höchstens maxPerHour Anrufe pro Stunde, jede Freigabe höchstens einmal.
 * Was löscht oder überschreibt (effect destructive), lässt sich am Telefon nur ablehnen, wie in Telegram und auf dem iPhone.
 *
 * Sicherheit: Die Rückrufe von Twilio sind öffentlich (auth.ts PUBLIC) und werden über die Signatur geprüft (Testkonten ohne Signatur: siehe hookAllowed)
 * (X-Twilio-Signature, HMAC-SHA1 mit dem Auth-Token). Die Anruf-Kennung ist zufällig, gilt 15 Minuten und trägt die
 * Team-Kennung vorn (tenant.ts), damit das Gateway sie zuordnet. Auth-Token und PIN liegen in secrets.json.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { db, upsert, save, secrets, saveSecrets, quietNow, type Approval } from './store.ts';
import { scoped, TENANT } from './tenant.ts';

export type PhoneMode = 'immediate' | 'delay' | 'agent';
export type PhoneSettings = { on: boolean; to: string; mode: PhoneMode; delayMin: number; maxPerHour: number; sid: string; from: string; base?: string };
export const PHONE_DEFAULT: PhoneSettings = { on: false, to: '', mode: 'delay', delayMin: 10, maxPerHour: 3, sid: '', from: '' };

const E164 = /^\+[1-9]\d{6,14}$/;
const TTL = 15 * 60_000;
const KIND: Record<Approval['kind'], string> = { tool: 'möchte ein Werkzeug benutzen', action: 'braucht dein Ja', question: 'hat eine Frage', hire: 'schlägt eine Einstellung vor' };

export const phone = (): PhoneSettings => ({ ...PHONE_DEFAULT, ...db.settings.phone });
/** Was noch fehlt, damit Teamwerk anrufen kann. Leer = bereit. */
export function phoneMissing(p = phone()): string[] {
  const s = secrets();
  const miss: string[] = [];
  if (!p.sid) miss.push('Twilio Account SID');
  if (!s.twilioToken) miss.push('Twilio Auth Token');
  if (!E164.test(p.from)) miss.push('Twilio-Nummer');
  if (!E164.test(p.to)) miss.push('deine Handynummer');
  if (!s.phonePin) miss.push('PIN');
  if (!p.base) miss.push('Server-Adresse (einmal in den Einstellungen speichern)');
  return miss;
}
const ready = () => phone().on && !phoneMissing().length;

/** Für die Oberfläche: alles außer Token und PIN. */
export function phonePublic() {
  const s = secrets();
  return { ...phone(), hasToken: !!s.twilioToken, hasPin: !!s.phonePin, missing: phoneMissing() };
}

/** Speichern aus den Einstellungen. base: Adresse, unter der Twilio diesen Server erreicht (aus der Anfrage). */
export function savePhone(b: Record<string, unknown>, base: string): string | null {
  const cur = phone();
  const next: PhoneSettings = { ...cur, base };
  if (b.on !== undefined) next.on = !!b.on;
  if (b.to !== undefined) { const t = String(b.to).replace(/[\s()/-]/g, '').replace(/^00/, '+').replace(/^0(?=[1-9])/, '+49'); if (t && !E164.test(t)) return 'Gib deine Handynummer mit Ländervorwahl an, z. B. +49 170 1234567.'; next.to = t; }
  if (b.from !== undefined) { const t = String(b.from).replace(/[\s()/-]/g, ''); if (t && !E164.test(t)) return 'Die Twilio-Nummer muss mit + und Ländervorwahl beginnen, z. B. +49 30 1234567.'; next.from = t; }
  if (b.sid !== undefined) { const t = String(b.sid).trim(); if (t && !/^AC[0-9a-f]{32}$/i.test(t)) return 'Die Account SID beginnt mit AC und hat 34 Zeichen. Du findest sie in der Twilio Console.'; next.sid = t; }
  if (b.mode !== undefined) { if (!['immediate', 'delay', 'agent'].includes(String(b.mode))) return 'Unbekannte Einstellung für „Wann“.'; next.mode = b.mode as PhoneMode; }
  if (b.delayMin !== undefined) next.delayMin = Math.min(240, Math.max(1, Math.round(Number(b.delayMin) || 10)));
  if (b.maxPerHour !== undefined) next.maxPerHour = Math.min(10, Math.max(1, Math.round(Number(b.maxPerHour) || 3)));
  const s = secrets();
  if (typeof b.token === 'string' && b.token.trim()) { if (!/^[0-9a-f]{32}$/i.test(b.token.trim())) return 'Der Auth Token hat 32 Zeichen (0–9, a–f). Du findest ihn in der Twilio Console unter der Account SID.'; s.twilioToken = b.token.trim(); }
  if (typeof b.pin === 'string' && b.pin.trim()) { if (!/^\d{4,8}$/.test(b.pin.trim())) return 'Der PIN hat 4 bis 8 Ziffern.'; s.phonePin = b.pin.trim(); }
  if (b.token !== undefined || b.pin !== undefined) saveSecrets(s);
  db.settings.phone = next;
  save();
  return null;
}

/* ---------------- Anrufe ---------------- */
type Call = { queue: string[]; message?: { agentId: string; text: string }; heard?: boolean; tries: number; authed: boolean; skip: Set<string>; current?: string; created: number; sid?: string };
const calls = new Map<string, Call>();
const placed: number[] = [];
const sweep = () => { const now = Date.now(); for (const [k, c] of calls) if (now - c.created > TTL) calls.delete(k); while (placed.length && now - placed[0] > 3600_000) placed.shift(); };

/** Startet einen Anruf. Fehlertext oder null. */
async function place(c: Omit<Call, 'tries' | 'authed' | 'skip' | 'created'>): Promise<string | null> {
  sweep();
  const p = phone();
  const miss = phoneMissing(p);
  if (miss.length) return `Anrufe sind noch nicht eingerichtet. Es fehlt: ${miss.join(', ')}.`;
  if (placed.length >= p.maxPerHour) return `In der letzten Stunde gab es schon ${placed.length} Anrufe (Grenze ${p.maxPerHour}).`;
  const key = randomBytes(18).toString('base64url');
  calls.set(key, { ...c, tries: 0, authed: false, skip: new Set(), created: Date.now() });
  // Nur To, From und Url: Twilio-Testkonten lehnen weitere Angaben (Method, Timeout) ab. POST ist ohnehin Standard.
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
      return r.status === 401 ? 'Twilio lehnt die Zugangsdaten ab. Prüf Account SID und Auth Token.' : `Twilio hat den Anruf abgelehnt: ${j.message ?? r.status}`;
    }
    placed.push(Date.now());
    const j = (await r.json().catch(() => ({}))) as { sid?: string };
    const call = calls.get(key);
    if (call && j.sid && !call.sid) call.sid = j.sid;
    return null;
  } catch (e) {
    calls.delete(key);
    return `Twilio ist gerade nicht erreichbar: ${(e as Error).message}`;
  }
}

const hookUrl = (key: string, step: string) => `${phone().base}/api/calls/${scoped(key)}/${step}`;

/** Testanruf aus den Einstellungen (ohne Ruhezeit-Sperre, aber mit PIN). */
export const testCall = () => place({ queue: [], message: { agentId: '', text: 'Das ist ein Testanruf von Teamwerk. Wenn du das hörst, funktioniert alles. Tschüss.' } });

/** Werkzeug call_me: ein Agent ruft dich an. Antwort ist der Text für den Agenten. */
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

/** Alle 30 Sekunden: offene Freigaben, für die je nach Einstellung angerufen werden soll. */
async function tick() {
  const p = phone();
  if (!ready() || p.mode === 'agent' || quietNow()) return;
  sweep();
  if ([...calls.values()].some((c) => Date.now() - c.created < 3 * 60_000)) return; // ein Anruf läuft wohl noch
  const wait = p.mode === 'immediate' ? 0 : p.delayMin * 60_000;
  const due = db.approvals.filter((a) => a.status === 'open' && !a.calledAt && Date.now() - a.ts >= wait).sort((a, b) => a.ts - b.ts);
  if (!due.length) return;
  // Alle offenen in einen Anruf, die fälligen zuerst.
  const rest = db.approvals.filter((a) => a.status === 'open' && !due.includes(a)).sort((a, b) => a.ts - b.ts);
  const queue = [...due, ...rest].map((a) => a.id);
  const err = await place({ queue });
  if (err) { console.warn('[anruf]', err); return; }
  for (const id of queue) { const a = db.approvals.find((x) => x.id === id); if (a) { a.calledAt = Date.now(); upsert('approvals', a); } }
}
setInterval(() => void tick().catch((e) => console.error('[anruf]', e)), 30_000).unref();

/* ---------------- Rückrufe von Twilio (TwiML) ---------------- */
const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const say = (t: string) => `<Say language="de-DE" voice="Polly.Vicki-Neural">${x(t)}</Say>`;
const twiml = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`;
const gather = (key: string, step: string, inner: string, o: { digits?: number; finish?: string; timeout?: number } = {}) =>
  `<Gather input="dtmf" action="${x(hookUrl(key, step))}" method="POST" timeout="${o.timeout ?? 8}"${o.digits ? ` numDigits="${o.digits}"` : ''}${o.finish ? ` finishOnKey="${o.finish}"` : ''}>${inner}</Gather>`;
const redirect = (key: string, step: string) => `<Redirect method="POST">${x(hookUrl(key, step))}</Redirect>`;
const bye = (t: string) => say(t) + '<Hangup/>';
const short = (t: string, n: number) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + ' …' : s; };
const agentName = (id: string) => db.agents.find((a) => a.id === id)?.name ?? 'Ein Agent';

/** Prüft X-Twilio-Signature: HMAC-SHA1 über die aufgerufene Adresse plus alle POST-Felder (sortiert, Name+Wert). */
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
 * Darf dieser Rückruf durch? Mit X-Twilio-Signature zählt nur die Signatur. Twilio-Testkonten schicken keine
 * Signatur mit; dann muss die zufällige Anruf-Kennung aus der Adresse bekannt sein (18 Byte, 15 Minuten gültig), die
 * Account SID passen und die Call SID zu dem Anruf gehören, den Teamwerk gestartet hat. Kam der Rückruf vor der
 * Antwort von Twilio an, merkt sich Teamwerk die erste Call SID. Danach schützt immer noch der PIN.
 */
export function hookAllowed(rawKey: string, path: string, params: Record<string, string>, sig: string | undefined): boolean {
  if (sig) return signatureOk(path, params, sig);
  const key = TENANT && rawKey.startsWith(TENANT + '.') ? rawKey.slice(TENANT.length + 1) : rawKey;
  const c = calls.get(key);
  if (!c || Date.now() - c.created > TTL) return false;
  if (!params.AccountSid || params.AccountSid !== phone().sid || !params.CallSid) return false;
  if (!c.sid) c.sid = params.CallSid;
  return c.sid === params.CallSid;
}

/** Antwortet auf einen Rückruf von Twilio. key: Anruf-Kennung (mit Team-Kennung), step: start | pin | menu | decide. */
export async function callHook(rawKey: string, step: string, digits: string): Promise<string> {
  sweep();
  const key = TENANT && rawKey.startsWith(TENANT + '.') ? rawKey.slice(TENANT.length + 1) : rawKey;
  const c = calls.get(key);
  if (!c) return twiml(bye('Dieser Anruf ist abgelaufen. Tschüss.'));
  const pin = secrets().phonePin ?? '';

  if (step === 'start') {
    const what = c.message ? (c.message.agentId ? `${agentName(c.message.agentId)} möchte dir etwas sagen.` : '') : c.queue.length === 1 ? 'Eine Sache wartet auf dich.' : `${c.queue.length} Sachen warten auf dich.`;
    return twiml(gather(key, 'pin', say(`Hallo, hier ist Teamwerk. ${what} Bitte gib deinen PIN ein und drücke danach die Raute.`), { finish: '#', timeout: 12 }) + bye('Ich habe keinen PIN gehört. Tschüss.'));
  }
  if (step === 'pin') {
    const ok = digits.length === pin.length && timingSafeEqual(Buffer.from(digits.padEnd(pin.length)), Buffer.from(pin));
    if (!ok) {
      c.tries++;
      if (c.tries >= 3) { calls.delete(key); console.warn('[anruf] Dreimal falscher PIN, aufgelegt.'); return twiml(bye('Der PIN war dreimal falsch. Ich lege auf.')); }
      return twiml(gather(key, 'pin', say('Das war nicht richtig. Bitte gib deinen PIN noch einmal ein, danach die Raute.'), { finish: '#', timeout: 12 }) + bye('Tschüss.'));
    }
    c.authed = true;
    return twiml(redirect(key, 'menu'));
  }
  if (!c.authed) return twiml(bye('Bitte zuerst den PIN eingeben. Tschüss.'));

  if (step === 'menu') {
    let intro = '';
    if (c.message && !c.heard) {
      c.heard = true;
      if (!c.queue.length) return twiml(say(c.message.text) + gather(key, 'again', say('Drücke 1, um die Nachricht noch einmal zu hören.'), { digits: 1, timeout: 5 }) + bye('Tschüss.'));
      intro = say(c.message.text) + say('Außerdem wartet etwas auf dich.');
    }
    const ap = c.queue.map((id) => db.approvals.find((a) => a.id === id)).find((a) => a && a.status === 'open' && !c.skip.has(a.id));
    if (!ap) { calls.delete(key); return twiml(intro + bye(c.queue.length ? 'Das war alles. Tschüss.' : 'Tschüss.')); }
    c.current = ap.id;
    const who = agentName(ap.agentId);
    const title = short(ap.title, 160);
    let text = `${who} ${KIND[ap.kind]}: ${title}${/[.!?…]$/.test(title) ? '' : '.'}`;
    if (ap.channel) text += ` Über ${ap.channel}.`;
    const body = ap.draft || ap.detail;
    if (body && ap.kind !== 'tool') text += ` ${short(body, ap.draft ? 420 : 260)}`;
    let keys: string;
    if (ap.kind === 'question') {
      const opts = (ap.options ?? []).slice(0, 8);
      if (!opts.length) { c.skip.add(ap.id); return twiml(intro + say(`${text} Diese Frage beantwortest du bitte in der App.`) + redirect(key, 'menu')); }
      keys = opts.map((o, i) => `Drücke ${i + 1} für ${short(o, 60)}.`).join(' ') + ' Drücke 9 zum Überspringen, 0 für später in der App.';
    } else if (ap.effect === 'destructive') {
      keys = 'Weil dabei etwas gelöscht oder überschrieben wird, kannst du das nur in der App freigeben. Drücke 2 zum Ablehnen, 3 zum Wiederholen, 0 für später.';
    } else {
      keys = `Drücke 1 für ${ap.kind === 'hire' ? 'Einstellen' : ap.verb || 'Freigeben'}, 2 zum Ablehnen, 3 zum Wiederholen, 0 für später in der App.`;
    }
    return twiml(intro + gather(key, 'decide', say(`${text} ${keys}`), { digits: 1, timeout: 10 }) + say('Ich habe nichts gehört.') + redirect(key, 'menu'));
  }
  if (step === 'again') {
    if (digits === '1' && c.message) { c.heard = false; return twiml(redirect(key, 'menu')); }
    calls.delete(key);
    return twiml(bye('Tschüss.'));
  }
  if (step === 'decide') {
    const ap = db.approvals.find((a) => a.id === c.current);
    if (!ap || ap.status !== 'open') return twiml(say('Das wurde inzwischen schon entschieden.') + redirect(key, 'menu'));
    const { decide } = await import('./runtime.ts');
    const by = 'Du (Telefon)';
    if (digits === '0') { c.skip.add(ap.id); return twiml(say('Okay, das bleibt im Postfach.') + redirect(key, 'menu')); }
    if (digits === '3') return twiml(redirect(key, 'menu'));
    if (ap.kind === 'question') {
      const opts = (ap.options ?? []).slice(0, 8);
      const n = Number(digits);
      if (digits === '9') { decide(ap.id, 'deny', { by }); return twiml(say('Übersprungen.') + redirect(key, 'menu')); }
      if (n >= 1 && n <= opts.length) { decide(ap.id, 'approve', { answer: opts[n - 1], by }); return twiml(say(`Geantwortet: ${short(opts[n - 1], 60)}.`) + redirect(key, 'menu')); }
    } else {
      if (digits === '2') { decide(ap.id, 'deny', { by }); return twiml(say('Abgelehnt.') + redirect(key, 'menu')); }
      if (digits === '1' && ap.effect !== 'destructive') { decide(ap.id, 'approve', { by }); return twiml(say('Freigegeben.') + redirect(key, 'menu')); }
    }
    return twiml(say('Das habe ich nicht verstanden.') + redirect(key, 'menu'));
  }
  return twiml(bye('Tschüss.'));
}

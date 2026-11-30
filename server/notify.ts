/**
 * Telegram notifications for approvals, with approve/deny buttons.
 * Outbound only: replies arrive by long polling (getUpdates), no webhook, no open port.
 * The same poller feeds the chat via Telegram (telegram.ts).
 */
import { db, save, upsert, log, secrets, quietNow, type Approval } from './store.ts';
import { decide } from './runtime.ts';
import { onTgMessage, onTgCallback, chatApproval, ensureCommands } from './telegram.ts';
import { t } from './i18n/index.ts';

type TgResponse = { ok: boolean; result?: any; error_code?: number; description?: string };
type Button = { text: string; data: string };

const TOKEN_RE = /^\d{5,}:[A-Za-z0-9_-]{20,}$/;
/** Looks like a bot token from @BotFather (checked before saving, so a typo shows up right away). */
export const tokenOk = (s: string) => TOKEN_RE.test(s);
export const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n).trimEnd() + ' …' : s);
const token = () => secrets().telegramToken?.trim() || '';
export const botToken = token;
/** userId: Telegram ID of the person who connected (from their private chat). Needed when approvals go to a group. */
type NotifyCfg = { telegram: boolean; chatId: string; userId?: string };
const config = (): NotifyCfg => db.settings.notify ?? { telegram: false, chatId: '' };
/** Private chats have a positive ID, which is the person's user ID too; groups are negative. */
const isPrivateId = (id: string) => /^\d+$/.test(id.trim());
/** Remember who connected while the chat is a private one, so a later switch to a group still knows the person. */
function rememberOwner() {
  const n = db.settings.notify as NotifyCfg | undefined;
  if (n && isPrivateId(n.chatId) && n.userId !== n.chatId.trim()) { n.userId = n.chatId.trim(); save(); }
}
/** Deleting or overwriting is approved only in Plush itself, never by a button (same as on the phone, calls.ts). */
const appOnly = (ap: Approval) => ap.effect === 'destructive';

export class TgError extends Error {
  constructor(public code: number, public description: string) { super(`Telegram ${code}: ${description}`); }
}

/** Locally (without NODE_ENV=production) Telegram stays off: a second server with the same bot token would snatch
 *  messages away from the live server (409) and send approvals to the phone twice. For testing: TEAMWERK_TELEGRAM=1. */
export const TELEGRAM_OFF = process.env.NODE_ENV !== 'production' && process.env.TEAMWERK_TELEGRAM !== '1';
const offMsg = () => t('Telegram ist auf diesem lokalen Plush aus, damit es dem Live-Server nicht in die Quere kommt. Zum Testen mit TEAMWERK_TELEGRAM=1 starten, am besten mit einem eigenen Test-Bot.');

/** body: JSON, or FormData for uploads (sendDocument). */
export async function tg(method: string, body: Record<string, unknown> | FormData, o: { token?: string; signal?: AbortSignal; timeoutMs?: number } = {}): Promise<any> {
  if (TELEGRAM_OFF) throw new TgError(503, 'local off');
  const tok = o.token ?? token();
  if (!TOKEN_RE.test(tok)) throw new TgError(401, 'invalid token format');
  const timeout = AbortSignal.timeout(o.timeoutMs ?? 15000);
  const form = body instanceof FormData;
  const res = await fetch(`https://api.telegram.org/bot${tok}/${method}`, {
    method: 'POST', ...(form ? {} : { headers: { 'content-type': 'application/json' } }), body: form ? body : JSON.stringify(body),
    signal: o.signal ? AbortSignal.any([o.signal, timeout]) : timeout,
  });
  let j: TgResponse;
  try { j = (await res.json()) as TgResponse; } catch { throw new TgError(res.status, 'invalid response'); }
  if (!j.ok) throw new TgError(j.error_code ?? res.status, j.description ?? '');
  return j.result;
}

/** Downloads a file the bot received (file_path from getFile). Stops at maxBytes. */
export async function tgDownload(filePath: string, maxBytes: number): Promise<Buffer> {
  if (TELEGRAM_OFF) throw new TgError(503, 'local off');
  const tok = token();
  if (!TOKEN_RE.test(tok) || !/^[\w./-]+$/.test(filePath) || filePath.includes('..')) throw new TgError(400, 'invalid file');
  const res = await fetch(`https://api.telegram.org/file/bot${tok}/${filePath}`, { signal: AbortSignal.timeout(120000) });
  if (!res.ok || !res.body) throw new TgError(res.status, 'download failed');
  const parts: Buffer[] = [];
  let n = 0;
  for await (const c of res.body as any as AsyncIterable<Uint8Array>) {
    n += c.length;
    if (n > maxBytes) throw new TgError(413, 'file too big');
    parts.push(Buffer.from(c));
  }
  return Buffer.concat(parts);
}

/** Message for the UI, in the person's language. */
export function explain(e: unknown): string {
  if (e instanceof TgError) {
    if (e.description === 'local off') return offMsg();
    const d = e.description.toLowerCase();
    if (e.code === 401 || e.code === 404) return t('Der Bot-Token stimmt nicht.');
    if (d.includes('chat not found') || d.includes("can't initiate") || d.includes('chat_id is empty')) return t('Chat nicht gefunden. Schreib deinem Bot zuerst eine Nachricht.');
    if (d.includes('blocked')) return t('Du hast den Bot in Telegram blockiert. Entsperr ihn und versuch es noch einmal.');
    if (e.code === 409) return t('Der Bot wird gerade anderweitig abgefragt (oder hat einen Webhook). Versuch es gleich noch einmal.');
    if (e.code === 429) return t('Telegram bremst gerade. Versuch es in einer Minute noch einmal.');
    return t('Telegram meldet einen Fehler: {msg}', { msg: cut(e.description, 120) });
  }
  return t('Telegram ist gerade nicht erreichbar.');
}

/** Sends a message to the configured chat. Returns the message id. Throws on failure. A flat list is one row, nested lists are rows. */
export async function sendTelegram(text: string, buttons?: Button[] | Button[][]): Promise<number> {
  const body: Record<string, unknown> = { chat_id: config().chatId, text, parse_mode: 'HTML', disable_web_page_preview: true };
  const rows = !buttons?.length ? [] : Array.isArray(buttons[0]) ? (buttons as Button[][]) : [buttons as Button[]];
  if (rows.length) body.reply_markup = { inline_keyboard: rows.map((r) => r.map((b) => ({ text: b.text, callback_data: b.data }))) };
  const m = await tg('sendMessage', body);
  return Number(m.message_id);
}

const enabled = () => !TELEGRAM_OFF && config().telegram && !!token() && !!config().chatId;

/** After the agent's name. A function: the language is only known at send time. */
const kindText = (k: Approval['kind']): string | undefined => ({
  action: t('braucht ein Ja'), question: t('hat eine Frage'), tool: t('möchte ein Werkzeug benutzen'), hire: t('schlägt eine Einstellung vor'),
} as Record<string, string>)[k];

function approvalText(ap: Approval): string {
  const agent = db.agents.find((a) => a.id === ap.agentId)?.name ?? t('Ein Agent');
  const draft = cut(String(ap.draft ?? '').trim(), 800);
  const detail = cut(String(ap.detail ?? '').trim(), draft ? 300 : 600);
  let out = `${esc(agent)} ${kindText(ap.kind) ?? t('braucht dich')}:\n<b>${esc(cut(ap.title, 300))}</b>`;
  if (ap.channel) out += `\n${t('Wohin:')} ${esc(ap.channel)}`;
  if (detail) out += ap.kind === 'tool' ? `\n\n<pre>${esc(detail)}</pre>` : `\n\n${esc(detail)}`;
  if (draft) out += `\n\n<blockquote>${esc(draft)}</blockquote>`;
  if (ap.kind === 'question') out += '\n\n' + (ap.options?.length ? t('Tipp auf eine Antwort oder antworte in Plush.') : t('Antworte in Plush.'));
  else if (appOnly(ap) && ap.status === 'open') out += '\n\n' + t('Weil dabei etwas gelöscht oder überschrieben wird, kannst du das nur in Plush freigeben. Hier kannst du es ablehnen.');
  return out;
}

function outcomeLine(ap: Approval): string {
  // 'Autopilot' and 'Du' are fixed identifiers, only the display is translated.
  const who = esc(ap.decidedBy === 'Autopilot' ? t('Prüfer') : !ap.decidedBy || ap.decidedBy === 'Du' ? t('Du') : ap.decidedBy);
  if (ap.status === 'approved') return `✓ ${t('Freigegeben ({who})', { who })}`;
  if (ap.status === 'denied') return ap.kind === 'question' ? `– ${t('Übersprungen ({who})', { who })}` : `✗ ${t('Abgelehnt ({who})', { who })}`;
  if (ap.status === 'answered') return `✓ ${t('Beantwortet ({who})', { who })}${ap.answer ? ': ' + esc(cut(ap.answer, 300)) : ''}`;
  if (ap.status === 'expired') return `– ${t('Nicht mehr offen')}`;
  return '';
}

/** Announces an open approval. Never throws. */
export async function notifyApproval(ap: Approval): Promise<void> {
  try {
    // A question from a Telegram chat is asked and answered in that chat.
    if (ap.status === 'open' && chatApproval(ap)) return;
    if (!enabled() || ap.status !== 'open' || ap.tgMessageId) return;
    rememberOwner();
    if (quietNow()) { if (!ap.tgHeld) { ap.tgHeld = true; upsert('approvals', ap); } return; }
    if (ap.tgHeld) { ap.tgHeld = false; upsert('approvals', ap); }
    const buttons: Button[] | Button[][] | undefined = ap.kind === 'question'
      ? ap.options?.length ? ap.options.slice(0, 4).map((o, i) => [{ text: cut(o, 60), data: `ap:${ap.id}:o${i}` }]) : undefined
      : [
        ...(appOnly(ap) ? [] : [{ text: ap.kind === 'hire' ? t('Einstellen') : ap.verb || t('Freigeben'), data: `ap:${ap.id}:approve` }]),
        { text: t('Ablehnen'), data: `ap:${ap.id}:deny` },
      ];
    ap.tgMessageId = await sendTelegram(approvalText(ap), buttons);
    upsert('approvals', ap);
    if (ap.status !== 'open') await notifyDecision(ap); // decided while the message was on its way
  } catch (e) {
    console.error('[telegram] Benachrichtigung fehlgeschlagen:', e instanceof Error ? e.message : e);
  }
}

/** After a decision (or expiry): rewrites the Telegram message with the outcome and removes the buttons. Never throws. */
export async function notifyDecision(ap: Approval): Promise<void> {
  try {
    if (!ap.tgMessageId || ap.status === 'open' || !token() || !config().chatId) return;
    await tg('editMessageText', { chat_id: config().chatId, message_id: ap.tgMessageId, text: `${approvalText(ap)}\n\n${outcomeLine(ap)}`, parse_mode: 'HTML', disable_web_page_preview: true });
  } catch (e) {
    if (e instanceof TgError && /not modified/i.test(e.description)) return;
    console.error('[telegram] Nachricht konnte nicht aktualisiert werden:', e instanceof Error ? e.message : e);
  }
}

export async function testTelegram(): Promise<{ ok: boolean; error?: string }> {
  if (TELEGRAM_OFF) return { ok: false, error: offMsg() };
  if (!token()) return { ok: false, error: t('Trag zuerst den Bot-Token ein.') };
  if (!config().chatId) return { ok: false, error: t('Trag zuerst die Chat-ID ein.') };
  try {
    await sendTelegram(t('Plush ist verbunden. Hier kommen ab jetzt Freigaben an.'));
    return { ok: true };
  } catch (e) { return { ok: false, error: explain(e) }; }
}

// ---- receiving: long polling ----

let lastPrivateChat: { chatId: string; name: string } | null = null;
let poll: { token: string; abort: AbortController } | null = null;
/** Since when Telegram reports that another program is polling the same bot (409). 0 = no conflict. */
let conflictSince = 0;
let onConflict: () => void = () => {};
export const telegramConflict = () => conflictSince;
export const onTelegramConflict = (f: () => void) => { onConflict = f; };
const setConflict = (on: boolean) => {
  if (on === !!conflictSince) return;
  conflictSince = on ? Date.now() : 0;
  if (on) console.error('[telegram] Ein anderes Programm fragt denselben Bot ab. Nachrichten gehen dann nur dort ein.');
  onConflict();
};
let offset = 0;
let lastToken = '';
/** A new bot starts with a fresh update offset and no remembered chat. */
function useToken(tok: string) {
  if (tok !== lastToken) { offset = 0; lastPrivateChat = null; lastToken = tok; }
}

function rememberChat(msg: any) {
  if (msg?.chat?.type !== 'private') return;
  lastPrivateChat = { chatId: String(msg.chat.id), name: String(msg.chat.first_name || msg.from?.first_name || msg.chat.username || '') };
}

async function answer(cqId: string, text: string) {
  try { await tg('answerCallbackQuery', { callback_query_id: cqId, text }); } catch {}
}

async function onCallback(cq: any) {
  rememberOwner();
  const cfg = config();
  const want = cfg.chatId.trim();
  const chat = cq.message?.chat;
  const from = String(cq.from?.id ?? '');
  const chatOk = !!want && chat && String(chat.id) === want;
  // In a private chat the sender is the chat. In a group only the person who connected may decide;
  // a group connected before Plush remembered that person: decide in Plush.
  const fromOk = chat?.type === 'private' ? from === want : !!cfg.userId && from === cfg.userId;
  if (!chatOk) {
    console.warn('[telegram] Button von fremdem Chat ignoriert:', chat?.id, cq.from?.id);
    return answer(cq.id, t('Nicht erlaubt.'));
  }
  if (!fromOk) {
    console.warn('[telegram] Button von fremder Person in der Gruppe ignoriert:', chat?.id, cq.from?.id);
    return answer(cq.id, cfg.userId ? t('Nicht erlaubt.') : t('In dieser Gruppe kann Plush nicht erkennen, wer tippt. Bitte in Plush freigeben.'));
  }
  const m = /^ap:([A-Za-z0-9_]+):(approve|deny|o[0-3])$/.exec(String(cq.data ?? ''));
  const ap = m ? db.approvals.find((x) => x.id === m[1]) : undefined;
  if (!m || !ap || ap.status !== 'open') return answer(cq.id, t('Nicht mehr offen'));
  if (ap.tgMessageId !== cq.message.message_id) return answer(cq.id, t('Nicht erlaubt.'));
  if (m[2][0] === 'o') {
    const opt = ap.kind === 'question' ? ap.options?.[Number(m[2].slice(1))] : undefined;
    if (!opt) return answer(cq.id, t('Antworte in Plush.'));
    const done = decide(ap.id, 'approve', { answer: opt });
    if (done) log('Telegram', t('Antwort per Telegram: {title} · {answer}', { title: ap.title, answer: opt }));
    return answer(cq.id, done ? t('Beantwortet') : t('Nicht mehr offen'));
  }
  if (ap.kind === 'question') return answer(cq.id, t('Antworte in Plush.'));
  if (m[2] === 'approve' && appOnly(ap)) return answer(cq.id, t('Das kannst du nur in Plush freigeben.'));
  const done = decide(ap.id, m[2] as 'approve' | 'deny');
  if (done) log('Telegram', m[2] === 'approve' ? t('Freigabe per Telegram: {title}', { title: ap.title }) : t('Ablehnung per Telegram: {title}', { title: ap.title }));
  return answer(cq.id, !done ? t('Nicht mehr offen') : m[2] === 'approve' ? t('Freigegeben') : t('Abgelehnt'));
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((r) => {
  const tm = setTimeout(r, ms);
  signal.addEventListener('abort', () => { clearTimeout(tm); r(); }, { once: true });
});

async function loop(tok: string, signal: AbortSignal) {
  let backoff = 0;
  while (!signal.aborted) {
    try {
      const updates: any[] = await tg('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] }, { token: tok, signal, timeoutMs: 35000 });
      backoff = 0;
      setConflict(false);
      for (const u of updates) {
        offset = Math.max(offset, Number(u.update_id) + 1);
        if (u.message) { rememberChat(u.message); await onTgMessage(u.message).catch((e) => console.error('[telegram] Chat-Fehler:', e)); }
        if (u.callback_query) await (async () => { if (!(await onTgCallback(u.callback_query))) await onCallback(u.callback_query); })().catch((e) => console.error('[telegram] Button-Fehler:', e));
      }
    } catch (e) {
      if (signal.aborted) break;
      if (e instanceof TgError && e.code === 409) setConflict(true);
      backoff = backoff ? Math.min(backoff * 2, 60000) : 5000;
      console.error(`[telegram] Abfrage fehlgeschlagen (${e instanceof Error ? e.message : e}), neuer Versuch in ${backoff / 1000}s`);
      await sleep(backoff, signal);
    }
  }
}

/** Starts, restarts or stops polling to match the current settings. Call after settings change and at startup. */
let offLogged = false;
export function syncTelegram() {
  if (TELEGRAM_OFF) {
    if (!offLogged && token()) { offLogged = true; console.log('[telegram] lokal aus (kein NODE_ENV=production), Bot wird nicht abgefragt'); }
    return;
  }
  const tok = config().telegram || db.settings.telegramChat?.on ? token() : '';
  if (poll && poll.token === tok) return;
  if (poll) { poll.abort.abort(); poll = null; }
  setConflict(false);
  if (!tok) return;
  useToken(tok);
  const abort = new AbortController();
  poll = { token: tok, abort };
  console.log('[telegram] Empfang gestartet');
  ensureCommands();
  void loop(tok, abort.signal);
}

/** Finds the chat id of the most recent private message to the bot. */
export async function findTelegramChat(): Promise<{ chatId: string; name: string } | { error: string }> {
  const tok = token();
  if (TELEGRAM_OFF) return { error: offMsg() };
  if (!tok) return { error: t('Trag zuerst den Bot-Token ein.') };
  useToken(tok);
  if (!poll || poll.token !== tok) {
    try {
      // Without offset nothing is confirmed, so the poller still gets every update later.
      const updates: any[] = await tg('getUpdates', { timeout: 0, allowed_updates: ['message', 'callback_query'] }, { token: tok });
      for (const u of updates) if (u.message) rememberChat(u.message);
    } catch (e) { return { error: explain(e) }; }
  }
  return lastPrivateChat ?? { error: t('Schreib deinem Bot in Telegram eine Nachricht und versuch es dann noch einmal.') };
}

/** After quiet hours: announce what was held back, oldest first. Checked every minute. */
async function flushHeld() {
  if (!enabled() || quietNow()) return;
  const held = db.approvals.filter((a) => a.tgHeld);
  for (const a of held) {
    if (a.status !== 'open') { a.tgHeld = false; upsert('approvals', a); continue; }
    await notifyApproval(a);
  }
}
setInterval(() => void flushHeld(), 60000);

/**
 * Widget data for a tool call, so the chat can show a mail, a search or a file as a small card
 * instead of a bare line. Built from the tool input, completed by the tool result.
 * Everything here is optional display data: old steps without a card still render as a line.
 */
import type { StepCard } from './store.ts';
import { t as tr } from './i18n/index.ts';

const cut = (s: unknown, n: number) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
/** First non-empty value; a list of addresses becomes "a, b". */
const str = (...v: unknown[]) => {
  for (const x of v) {
    if (typeof x === 'string' && x.trim()) return x;
    if (Array.isArray(x) && x.length) return x.map((y) => (typeof y === 'string' ? y : y?.email ?? y?.address ?? '')).filter(Boolean).join(', ');
  }
  return '';
};
const lines = (s: unknown) => (typeof s === 'string' && s ? s.split('\n').length : 0);
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** mcp__<key>__<tool> → tool name only. */
const toolOf = (name: string) => (name.startsWith('mcp__') ? name.slice(5).slice(name.slice(5).indexOf('__') + 2) : name);

/**
 * name is the full tool name, via the connector name (e.g. "Postfach", "LinkedIn") for the card header.
 * Returns undefined for calls that are fine as a plain line (reading, listing, status).
 */
export function stepCard(name: string, input: any, via?: string): StepCard | undefined {
  const n = name.replace(/^mcp__team__/, '');
  const t = toolOf(n);
  const i = input ?? {};
  try {
    if (n === 'WebSearch') return { kind: 'search', query: cut(i.query, 160) };
    if (n === 'WebFetch') return i.url ? { kind: 'web', url: String(i.url).slice(0, 500) } : undefined;
    if (n === 'Write') return { kind: 'file', path: String(i.file_path ?? ''), op: 'write', add: lines(i.content) };
    if (n === 'Edit') return { kind: 'file', path: String(i.file_path ?? ''), op: 'edit', add: lines(i.new_string), del: lines(i.old_string) };
    if (n === 'MultiEdit' && Array.isArray(i.edits)) return { kind: 'file', path: String(i.file_path ?? ''), op: 'edit', add: i.edits.reduce((s: number, e: any) => s + lines(e?.new_string), 0), del: i.edits.reduce((s: number, e: any) => s + lines(e?.old_string), 0) };
    if (n === 'send_telegram') return { kind: 'message', channel: 'Telegram', to: cut(i.to, 60) || undefined, preview: cut(i.text, 280), ...(i.delayMinutes ? { later: Number(i.delayMinutes) } : {}) };
    if (/^linkedin_(send_message)$/.test(t)) return { kind: 'message', channel: 'LinkedIn', to: i.profile ? cut(String(i.profile).replace(/^https?:\/\/(www\.)?linkedin\.com\/in\//, '').replace(/\/$/, ''), 60) : undefined, preview: cut(i.text, 280) };
    if (t === 'linkedin_invite') return { kind: 'message', channel: 'LinkedIn', op: 'Kontaktanfrage', to: cut(String(i.profile ?? '').replace(/^https?:\/\/(www\.)?linkedin\.com\/in\//, '').replace(/\/$/, ''), 60), preview: cut(i.note, 280) };
    if (t === 'linkedin_comment') return { kind: 'message', channel: 'LinkedIn', op: 'Kommentar', preview: cut(i.text, 280) };
    if (t === 'linkedin_publish_post' || t === 'linkedin_post') return { kind: 'message', channel: 'LinkedIn', op: 'Beitrag', preview: cut(i.text, 280) };
    if (t === 'whatsapp_send_text' || t === 'whatsapp_send_template') return { kind: 'message', channel: 'WhatsApp', to: cut(i.to, 40), preview: cut(i.text ?? (i.template ? tr('Vorlage „{name}“', { name: String(i.template) }) : ''), 280) };
    // E-Mail: the built-in mailbox (send, draft) and connectors like Gmail or Outlook (…SEND_EMAIL, …CREATE_EMAIL_DRAFT, reply…).
    const draft = /draft/i.test(t);
    const isMail = (t === 'send' || t === 'draft') && 'body' in i || /(e?mail|message|reply).*(send|draft)|(send|create|reply).*(e?mail|draft)/i.test(t) && !/list|get|search|fetch|read|delete/i.test(t);
    if (isMail && n.startsWith('mcp__')) {
      const to = str(i.to, i.to_email, i.recipient_email, i.recipient_emails, i.recipient, i.recipients, i.to_recipients, i.toRecipients, i.extra_recipients);
      const body = str(i.body, i.message_body, i.text, i.content, i.html_body);
      return { kind: 'mail', op: draft ? 'draft' : 'send', ...(via ? { via: cut(via, 40) } : {}), ...(to ? { to: cut(to, 160) } : {}), ...(i.subject ? { subject: cut(i.subject, 160) } : {}), ...(body ? { preview: cut(body.replace(/<[^>]+>/g, ' '), 280) } : {}), ...(i.reply_to_uid || i.thread_id ? { reply: true } : {}) };
    }
  } catch {}
  return undefined;
}

/** Text of a tool_result block (string or [{type:'text', text}]). */
function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((b: any) => (typeof b === 'string' ? b : b?.type === 'text' ? b.text ?? '' : '')).join('\n');
  return '';
}

const FAILED = /^(nicht freigegeben|der mensch hat das nicht freigegeben|fehler|ungültig|der text ist leer|mit telegram ist (noch )?niemand|der chat über telegram ist in teamwerk ausgeschaltet|nicht eindeutig|kein eindeutiges teammitglied|die aufgabe \(task\) ist leer|zu viele übergaben|keine berechtigung)/i;

/** Fills in what only the result knows: success, and the sources of a web search. */
export function finishCard(card: StepCard | undefined, content: unknown, isError: boolean): { card?: StepCard; ok: boolean } {
  const text = resultText(content);
  const ok = !isError && !FAILED.test(text.trim());
  if (!card) return { ok };
  if (card.kind === 'search' && ok) {
    const links: { title: string; url: string }[] = [];
    const m = text.match(/Links:\s*(\[[\s\S]*?\])\s*(?:\n|$)/);
    // Only http/https: the links land in href (javascript: would run under Plush's origin).
    if (m) { try { for (const l of JSON.parse(m[1])) if (typeof l?.url === 'string' && /^https?:\/\//i.test(l.url)) links.push({ title: cut(l.title || host(l.url), 120), url: String(l.url).slice(0, 500) }); } catch {} }
    if (!links.length) for (const u of new Set(text.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? [])) links.push({ title: host(u), url: u.slice(0, 500) });
    const seen = new Set<string>();
    const uniq = links.filter((l) => !seen.has(l.url) && seen.add(l.url)).slice(0, 8);
    return { ok, card: uniq.length ? { ...card, links: uniq } : card };
  }
  if (card.kind === 'web' && ok) {
    const title = text.match(/^#\s+(.+)$/m)?.[1] ?? text.match(/<title>([^<]+)<\/title>/i)?.[1];
    return { ok, card: title ? { ...card, title: cut(title, 120) } : card };
  }
  return { ok, card };
}

/** Redacts every string in a card (Tresor values must never land in stored steps). */
export function scrubCard<T>(card: T, f: (s: string) => string): T {
  const walk = (v: any): any => (typeof v === 'string' ? f(v) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v);
  return walk(card);
}

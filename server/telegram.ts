/**
 * Chat über Telegram: linked people write to the bot, an agent answers in the same chat.
 * Only private chats that were paired with a one-time code („/start CODE“) from Teamwerk may write; everyone else is turned away.
 * Shares the bot and the long polling with the approval notifications (notify.ts), so no webhook and no open port.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { db, save, emit, upsert, log, uid, mainThread, type Approval, type Agent, type Attachment, type Run, type Thread, type TgLink } from './store.ts';
import { tg, tgDownload, TgError, explain, esc, cut, botToken } from './notify.ts';
import { startRun, stopRun, decide, isBusy, workspaceOf } from './runtime.ts';
import { saveVoice, MAX_VOICE_MS } from './voice.ts';
import { t, locale, currentLang } from './i18n/index.ts';

const cfg = () => db.settings.telegramChat ?? { on: false, links: [] };
const linkOf = (chatId: string) => cfg().links.find((l) => l.chatId === chatId);
const pushSettings = () => { save(); emit({ type: 'settings', item: { telegramChat: db.settings.telegramChat } }); };

// ---- one-time links ----
const LINK_TTL = 30 * 60 * 1000;
const codes = new Map<string, number>(); // code → expiresAt
let bot: { token: string; username: string } | null = null;

async function botName(): Promise<string> {
  const tok = botToken();
  if (bot?.token === tok) return bot.username;
  const me = await tg('getMe', {});
  bot = { token: tok, username: String(me.username ?? '') };
  return bot.username;
}

/** Short, typeable one-time code (no 0/O/1/I). Pairing only via „/start CODE“ in the bot chat, no deep link. */
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(randomBytes(8), (b) => CODE_ABC[b % 32]).join('');

export async function createLink(): Promise<{ code: string; bot: string; expiresAt: number } | { error: string }> {
  if (!botToken()) return { error: t('Trag zuerst den Bot-Token ein.') };
  let name: string;
  try { name = await botName(); } catch (e) { return { error: explain(e) }; }
  const now = Date.now();
  for (const [c, exp] of codes) if (exp < now) codes.delete(c);
  let code = newCode();
  while (codes.has(code)) code = newCode();
  const expiresAt = now + LINK_TTL;
  codes.set(code, expiresAt);
  return { code, bot: name, expiresAt };
}

export function setLinkAgent(chatId: string, agentId: string): TgLink | string {
  const l = linkOf(chatId);
  if (!l) return t('Diese Verbindung gibt es nicht mehr.');
  const a = db.agents.find((x) => x.id === agentId);
  if (!a) return t('Diesen Agenten gibt es nicht.');
  if (l.agentId === a.id) return l; // schon so: keine zweite Nachricht in den Chat
  l.agentId = a.id;
  pushSettings();
  void say(chatId, t('Ab jetzt antwortet dir hier {name}.', { name: `<b>${esc(a.name)}</b>` }));
  return l;
}

export function unlink(chatId: string): boolean {
  const l = linkOf(chatId);
  if (!l) return false;
  db.settings.telegramChat.links = cfg().links.filter((x) => x !== l);
  pushSettings();
  stopTyping(chatId);
  log('Du', t('trennt die Telegram-Verbindung zu {name}', { name: l.name }));
  void say(chatId, t('Die Verbindung zu Teamwerk wurde getrennt. Nachrichten hier kommen nicht mehr an.'));
  return true;
}

const fallbackAgent = () => db.agents.find((a) => a.isChief) ?? db.agents[0];
const agentOf = (l: TgLink): Agent | undefined => db.agents.find((a) => a.id === l.agentId) ?? fallbackAgent();

/** When an agent is removed, its chats go to the Koordination, and the people there learn who answers now. */
export function forgetAgentInTelegram(agentId: string) {
  const next = db.agents.find((a) => a.isChief && a.id !== agentId) ?? db.agents.find((a) => a.id !== agentId);
  const hit = cfg().links.filter((l) => l.agentId === agentId);
  if (!hit.length) return;
  for (const l of hit) {
    l.agentId = next?.id ?? '';
    if (next && cfg().on) void say(l.chatId, t('Ab jetzt antwortet dir hier {name}.', { name: `<b>${esc(next.name)}</b>` }));
  }
  pushSettings();
}

// ---- sending ----

/** Markdown from the agents → the small HTML subset Telegram understands. */
function inline(line: string): string {
  return line.split(/`([^`\n]+)`/).map((part, i) => {
    if (i % 2) return `<code>${esc(part)}</code>`;
    return esc(part)
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, u) => `<a href="${u.replace(/"/g, '&quot;')}">${label}</a>`)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/__(.+?)__/g, '<b>$1</b>')
      .replace(/~~(.+?)~~/g, '<s>$1</s>')
      .replace(/(^|[\s(])\*([^*\s][^*\n]*?)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>');
  }).join('');
}
export function mdToTg(md: string): string {
  return md.split(/```[^\n]*\n?([\s\S]*?)```/g).map((part, i) => {
    if (i % 2) return `<pre>${esc(part.replace(/\n$/, ''))}</pre>`;
    return part.split('\n').map((line) => {
      const h = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
      if (h) return `<b>${inline(h[1])}</b>`;
      if (/^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/.test(line)) return '';
      const li = /^(\s*)[-*+]\s+(.*)$/.exec(line);
      if (li) return `${li[1]}• ${inline(li[2])}`;
      const q = /^\s*>\s?(.*)$/.exec(line);
      if (q) return `▎ <i>${inline(q[1])}</i>`;
      return inline(line);
    }).join('\n');
  }).join('').replace(/\n{3,}/g, '\n\n').trim();
}

/** Splits long Markdown at blank lines, so each part stays under Telegram's 4096 characters. */
function chunks(md: string, max = 3500): string[] {
  const out: string[] = [];
  let cur = '';
  for (const block of md.split(/\n{2,}/)) {
    let b = block;
    while (b.length > max) { if (cur) { out.push(cur); cur = ''; } out.push(b.slice(0, max)); b = b.slice(max); }
    if (cur && cur.length + b.length + 2 > max) { out.push(cur); cur = ''; }
    cur = cur ? `${cur}\n\n${b}` : b;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

type Keyboard = { replies?: string[]; inline?: { text: string; data: string }[][] };
function markup(k?: Keyboard) {
  if (k?.inline?.length) return { inline_keyboard: k.inline.map((r) => r.map((b) => ({ text: b.text, callback_data: b.data }))) };
  if (k?.replies?.length) return { keyboard: k.replies.map((r) => [{ text: r }]), one_time_keyboard: true, resize_keyboard: true };
  return { remove_keyboard: true };
}

/** Sends HTML to a chat. Never throws. Falls back to plain text if Telegram rejects the formatting. */
async function say(chatId: string, html: string, k?: Keyboard, plain?: string): Promise<boolean> {
  stopTyping(chatId);
  try {
    await tg('sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: markup(k) });
    return true;
  } catch (e) {
    if (e instanceof TgError && /parse entities|can't parse/i.test(e.description)) {
      try { await tg('sendMessage', { chat_id: chatId, text: cut(plain ?? html.replace(/<[^>]+>/g, ''), 4000), disable_web_page_preview: true, reply_markup: markup(k) }); return true; } catch {}
    }
    console.error('[telegram] Nachricht an Chat fehlgeschlagen:', e instanceof Error ? e.message : e);
    return false;
  }
}

/** Sends an agent's Markdown reply, in parts if needed. Answer options become reply buttons on the last part. */
async function sayMarkdown(chatId: string, md: string, head = '', replies?: string[]) {
  const parts = chunks(md.trim() || ' ');
  for (let i = 0; i < parts.length; i++) {
    const last = i === parts.length - 1;
    await say(chatId, (i === 0 ? head : '') + mdToTg(parts[i]), last ? { replies } : undefined, (i === 0 ? head.replace(/<[^>]+>/g, '') : '') + parts[i]);
  }
}

/** Puts an emoji reaction on a message instead of sending an extra "Okay". Never throws. */
async function react(chatId: string, messageId: number | undefined, emoji: string): Promise<boolean> {
  if (!messageId) return false;
  try {
    await tg('setMessageReaction', { chat_id: chatId, message_id: messageId, reaction: [{ type: 'emoji', emoji: emoji.replace(/\uFE0F/g, '') }] });
    return true;
  } catch (e) {
    console.error('[telegram] Reaktion fehlgeschlagen:', e instanceof Error ? e.message : e);
    return false;
  }
}

// ---- typing indicator while an agent works ----
const typing = new Map<string, { timer: NodeJS.Timeout; until: number }>();
function startTyping(chatId: string) {
  stopTyping(chatId);
  const ping = () => void tg('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
  ping();
  const until = Date.now() + 10 * 60 * 1000;
  const timer = setInterval(() => { if (Date.now() > until) stopTyping(chatId); else ping(); }, 4500);
  typing.set(chatId, { timer, until });
}
function stopTyping(chatId: string) {
  const ty = typing.get(chatId);
  if (ty) { clearInterval(ty.timer); typing.delete(chatId); }
}

// ---- files ----
const SEND_MAX = 50 * 1024 * 1024;   // Telegram: bots may send up to 50 MB
const RECEIVE_MAX = 20 * 1024 * 1024; // Telegram: bots may download up to 20 MB
const SEND_COUNT = 5;

/** A file the agent wrote, resolved strictly inside its workspace (symlinks resolved). */
function wsFile(agentId: string, rel: string): { abs: string; size: number } | null {
  try {
    const root = fs.realpathSync(workspaceOf(agentId));
    const abs = fs.realpathSync(path.resolve(root, rel));
    const r = path.relative(root, abs);
    if (!r || r.startsWith('..') || path.isAbsolute(r)) return null;
    const st = fs.statSync(abs);
    return st.isFile() ? { abs, size: st.size } : null;
  } catch { return null; }
}

/** Sends the files as documents. Returns the names that could not be sent. Never throws. */
async function sendFiles(chatId: string, agentId: string, files: { name: string; path: string }[]): Promise<string[]> {
  const left: string[] = [];
  for (const [i, f] of files.entries()) {
    const real = i < SEND_COUNT ? wsFile(agentId, f.path) : null;
    if (!real || real.size === 0 || real.size > SEND_MAX) { left.push(f.name); continue; }
    try {
      void tg('sendChatAction', { chat_id: chatId, action: 'upload_document' }).catch(() => {});
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('document', new Blob([fs.readFileSync(real.abs)]), f.name);
      await tg('sendDocument', form, { timeoutMs: 180000 });
    } catch (e) {
      console.error('[telegram] Datei konnte nicht gesendet werden:', f.name, e instanceof Error ? e.message : e);
      left.push(f.name);
    }
  }
  return left;
}

const safeName = (name: string) => {
  const base = name.split(/[\\/]/).pop()!.normalize('NFC').replace(/[^\p{L}\p{N} ._-]+/gu, '_').replace(/^[ ._]+|[ .]+$/g, '');
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 && base.length - dot <= 16 ? base.slice(dot) : '';
  return ((ext ? base.slice(0, dot) : base).slice(0, 120 - ext.length) || 'datei') + ext;
};

/** Writes into the agent's uploads folder without overwriting. Returns the workspace-relative path. */
function saveUpload(agentId: string, name: string, buf: Buffer): string {
  const dir = path.join(workspaceOf(agentId), 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  const n = safeName(name);
  const dot = n.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [n.slice(0, dot), n.slice(dot)] : [n, ''];
  for (let i = 0; i < 1000; i++) {
    const cand = i ? `${stem}-${i}${ext}` : n;
    try { fs.writeFileSync(path.join(dir, cand), buf, { flag: 'wx' }); return `uploads/${cand}`; }
    catch (e: any) { if (e?.code !== 'EEXIST') throw e; }
  }
  throw new Error(t('Zu viele Dateien mit diesem Namen.'));
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
/** What the message carries, if it is a file we accept. Voice messages are handled before (receiveVoice). */
function fileOf(msg: any): { id: string; name: string; size?: number } | { refuse: string } | null {
  if (msg.video_note) return { refuse: t('Videonachrichten kann ich nicht ansehen. Schick mir lieber eine Sprachnachricht, schreib mir oder schick eine Datei.') };
  if (msg.sticker) return { refuse: t('Sticker verstehe ich nicht. Schreib mir einfach.') };
  if (msg.document) return { id: msg.document.file_id, name: msg.document.file_name || `datei-${stamp()}`, size: msg.document.file_size };
  if (Array.isArray(msg.photo) && msg.photo.length) { const p = msg.photo[msg.photo.length - 1]; return { id: p.file_id, name: `foto-${stamp()}.jpg`, size: p.file_size }; }
  if (msg.audio) return { id: msg.audio.file_id, name: msg.audio.file_name || `audio-${stamp()}.mp3`, size: msg.audio.file_size };
  if (msg.video) return { id: msg.video.file_id, name: msg.video.file_name || `video-${stamp()}.mp4`, size: msg.video.file_size };
  return null;
}

/** Several photos sent at once arrive as separate messages with one media_group_id: collected into one order. */
const albums = new Map<string, { files: string[]; caption: string; msgId?: number; timer: NodeJS.Timeout }>();

// ---- conversations ----

/** The chat's current conversation with this agent; fresh = start a new one (/neu). */
function threadFor(l: TgLink, agent: Agent, fresh = false): Thread {
  const mine = db.threads.filter((t) => t.tgChat === l.chatId && t.agentId === agent.id).sort((a, b) => b.createdAt - a.createdAt);
  if (mine[0] && !fresh) return mine[0];
  mainThread(agent.id);
  const now = Date.now();
  const th: Thread = { id: uid('t_'), agentId: agent.id, title: `Telegram · ${l.name}`.slice(0, 80), tgChat: l.chatId, createdAt: now, updatedAt: now };
  upsert('threads', th);
  return th;
}

/** The Telegram chat a run belongs to: its own conversation, or that of the run that handed the work over. */
export function chatOfRun(runId?: string, depth = 0): string | undefined {
  const run = runId ? db.runs.find((r) => r.id === runId) : undefined;
  if (!run || depth > 8) return undefined;
  const t = db.threads.find((x) => x.id === run.threadId);
  if (t?.tgChat) return t.tgChat;
  return run.parentRunId ? chatOfRun(run.parentRunId, depth + 1) : undefined;
}

/** Befehle heißen je nach Team-Sprache anders (/neu oder /new); verstanden werden immer beide. */
const cmdNew = () => (currentLang() === 'en' ? 'new' : 'neu');
const cmdHelp = () => (currentLang() === 'en' ? 'help' : 'hilfe');
const HELP = (agent?: Agent) => `${t('Du schreibst mit {who} aus „{team}“. Schreib einfach los oder schick eine Sprachnachricht. Dateien und Fotos kannst du mitschicken.', { who: agent ? `<b>${esc(agent.name)}</b>` : t('deinem Team'), team: esc(db.settings.workspace) })}

/agent: ${t('mit einem anderen Agenten schreiben')}
/${cmdNew()}: ${t('neues Gespräch beginnen')}
/stop: ${t('laufende Arbeit anhalten')}
/${cmdHelp()}: ${t('diese Übersicht')}`;

const commands = () => [
  { command: 'agent', description: t('Mit einem anderen Agenten schreiben') },
  { command: cmdNew(), description: t('Neues Gespräch beginnen') },
  { command: 'stop', description: t('Laufende Arbeit anhalten') },
  { command: cmdHelp(), description: t('Was der Bot kann') },
];
let commandsFor = '';
/** Shows the command menu in Telegram. Once per bot token and language, best effort. */
export function ensureCommands() {
  const tok = botToken();
  const key = `${tok}|${currentLang()}`;
  if (!tok || commandsFor === key || !cfg().on) return;
  commandsFor = key;
  void tg('setMyCommands', { commands: commands(), scope: { type: 'all_private_chats' } }).catch(() => { commandsFor = ''; });
}

// ---- receiving ----
const turnedAway = new Set<string>();

async function pair(msg: any, code: string) {
  const chatId = String(msg.chat.id);
  const exp = codes.get(code);
  if (!exp || exp < Date.now()) {
    codes.delete(code);
    return say(chatId, t('Dieser Code ist abgelaufen, falsch oder wurde schon benutzt. Erzeug in Teamwerk unter „Verbindungen → Telegram“ mit „Person verbinden“ einen neuen.'));
  }
  codes.delete(code);
  const name = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').trim() || String(msg.from?.username ?? 'Telegram');
  const before = linkOf(chatId);
  const agent = (before && db.agents.find((a) => a.id === before.agentId)) || fallbackAgent();
  const l: TgLink = { chatId, name: name.slice(0, 60), ...(msg.from?.username ? { username: String(msg.from.username).slice(0, 40) } : {}), agentId: agent?.id ?? '', linkedAt: Date.now() };
  db.settings.telegramChat.links = [...cfg().links.filter((x) => x.chatId !== chatId), l];
  pushSettings();
  turnedAway.delete(chatId);
  log('Telegram', t('{name} ist per Telegram verbunden', { name: l.name }));
  ensureCommands();
  const off = cfg().on ? '' : '\n\n' + t('Der Chat über Telegram ist in Teamwerk gerade ausgeschaltet. Sobald er an ist, kannst du hier schreiben.');
  return say(chatId, `✓ ${t('Verbunden.')}\n\n${HELP(agent)}${off}`);
}

/** All open questions that agents in this chat (or agents they handed work to) are waiting on, oldest first. */
const openQuestions = (chatId: string) => db.approvals.filter((a) => a.kind === 'question' && a.status === 'open' && chatOfRun(a.runId) === chatId).sort((a, b) => a.ts - b.ts);

export async function onTgMessage(msg: any): Promise<void> {
  if (msg?.chat?.type !== 'private') return;
  const chatId = String(msg.chat.id);
  const text = String(msg.text ?? '').trim();
  const start = /^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{8,64}))?\s*$/.exec(text);
  if (start?.[1]) return void (await pair(msg, start[1].toUpperCase()));

  const l = linkOf(chatId);
  if (!l) {
    if (!cfg().on || turnedAway.has(chatId)) return;
    turnedAway.add(chatId);
    console.warn('[telegram] Nachricht von nicht verbundenem Chat ignoriert:', chatId);
    return void (await say(chatId, t('Dieser Bot gehört zu einem privaten Teamwerk. Um hier zu schreiben, schick „/start CODE“ mit dem Code aus Teamwerk (Verbindungen → Telegram → Person verbinden).')));
  }
  if (!cfg().on) return void (await say(chatId, t('Der Chat über Telegram ist in Teamwerk gerade ausgeschaltet.')));
  l.lastAt = Date.now(); save();
  const agent = agentOf(l);
  if (!agent) return void (await say(chatId, t('In diesem Team gibt es keinen Agenten.')));

  if (msg.voice) return void (await receiveVoice(msg, l, agent));
  const file = fileOf(msg);
  if (file && 'refuse' in file) return void (await say(chatId, file.refuse));
  if (file) return void (await receiveFile(msg, l, agent, file));
  if (!text) return void (await say(chatId, t('Diese Art Nachricht verstehe ich nicht. Schreib mir oder schick eine Datei.')));

  const cmd = /^\/([a-zA-Zäöü]+)(?:@\w+)?\b/.exec(text)?.[1]?.toLowerCase();
  if (cmd) {
    if (cmd === 'agent' || cmd === 'agenten') {
      const rows = db.agents.map((a) => [{ text: (a.id === agent.id ? '✓ ' : '') + a.name, data: `ag:${a.id}` }]);
      return void (await say(chatId, t('Mit wem möchtest du schreiben?'), { inline: rows }));
    }
    if (cmd === 'neu' || cmd === 'new') {
      threadFor(l, agent, true);
      return void (await say(chatId, t('Neues Gespräch mit {name}. Worum geht\'s?', { name: `<b>${esc(agent.name)}</b>` })));
    }
    if (cmd === 'stop') {
      const mine = db.runs.find((r) => r.agentId === agent.id && (r.status === 'running' || r.status === 'waiting') && chatOfRun(r.id) === chatId);
      if (!mine) return void (await say(chatId, t('{name} arbeitet gerade nicht an etwas aus diesem Chat.', { name: esc(agent.name) })));
      stopRun(agent.id);
      log(l.name, t('hält {name} per Telegram an', { name: agent.name }));
      return;
    }
    return void (await say(chatId, HELP(agent)));
  }

  await order(l, agent, cut(text, 8000), [], msg.message_id);
}

/** A text (and maybe files) from a linked chat: answers an open question, or becomes an order for the agent. */
async function order(l: TgLink, agent: Agent, body: string, files: string[] = [], msgId?: number, voice?: { path: string; ms: number }) {
  const chatId = l.chatId;
  const q = openQuestions(chatId)[0];
  const answer = files.length ? `${body}\n\n${t('Dateien in deinem Arbeitsordner: {files}', { files: files.join(', ') })}`.trim() : body;
  if (q && decide(q.id, 'approve', { answer, by: l.name })) {
    log('Telegram', t('{name} antwortet per Telegram: {title}', { name: l.name, title: q.title }));
    startTyping(chatId);
    return;
  }
  const thread = threadFor(l, agent);
  const busy = isBusy(agent.id);
  startRun(agent.id, body, { trigger: 'chat', by: `Telegram · ${l.name}`, threadId: thread.id, queue: true, files, tgMsg: msgId, voice });
  // Queued: a ✍ on the message instead of a "Notiert." message.
  if (busy && !(await react(chatId, msgId, '✍'))) await say(chatId, t('Notiert. {name} arbeitet gerade noch an etwas anderem und macht danach damit weiter.', { name: esc(agent.name) }));
  startTyping(chatId);
}

/** Downloads a file from the chat into the agent's uploads folder and hands it over with the caption. */
async function receiveFile(msg: any, l: TgLink, agent: Agent, f: { id: string; name: string; size?: number }) {
  const chatId = l.chatId;
  if (f.size && f.size > RECEIVE_MAX) return void (await say(chatId, t('„{name}“ ist größer als 20 MB. So große Dateien kann ein Telegram-Bot nicht laden. Leg sie in Teamwerk ab.', { name: esc(f.name) })));
  let rel: string;
  try {
    void tg('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
    const info = await tg('getFile', { file_id: f.id });
    if (info.file_size && info.file_size > RECEIVE_MAX) throw new TgError(413, 'file too big');
    rel = saveUpload(agent.id, f.name, await tgDownload(String(info.file_path ?? ''), RECEIVE_MAX));
  } catch (e) {
    console.error('[telegram] Datei konnte nicht geladen werden:', e instanceof Error ? e.message : e);
    const big = (e instanceof TgError && (e.code === 413 || /too big/i.test(e.description)));
    return void (await say(chatId, big ? t('„{name}“ ist größer als 20 MB. Leg sie in Teamwerk ab.', { name: esc(f.name) }) : t('„{name}“ konnte ich nicht laden. Versuch es noch einmal.', { name: esc(f.name) })));
  }
  log('Telegram', t('{name} schickt {agent} per Telegram: {file}', { name: l.name, agent: agent.name, file: rel }));
  const caption = cut(String(msg.caption ?? '').trim(), 4000);
  const group = msg.media_group_id ? String(msg.media_group_id) : '';
  if (!group) return void (await order(l, agent, caption || t('Schau dir die angehängte Datei an.'), [rel], msg.message_id));
  // Album: wait briefly for the other parts, then one order with all of them.
  const a = albums.get(group);
  if (a) { a.files.push(rel); if (caption && !a.caption) a.caption = caption; clearTimeout(a.timer); }
  const cur = a ?? { files: [rel], caption, msgId: msg.message_id, timer: undefined as any };
  cur.timer = setTimeout(() => { albums.delete(group); void order(l, agent, cur.caption || t('Schau dir die {n} angehängten Dateien an.', { n: cur.files.length }), cur.files.slice(0, 10), cur.msgId); }, 1500);
  albums.set(group, cur);
  startTyping(chatId);
}

/** Sprachnachricht aus dem Chat: laden, lokal verschriften (server/voice.ts), dann wie ein Text behandeln. */
async function receiveVoice(msg: any, l: TgLink, agent: Agent) {
  const chatId = l.chatId;
  const v = msg.voice;
  const sec = Number(v.duration) || 0;
  if (sec * 1000 > MAX_VOICE_MS) return void (await say(chatId, t('Sprachnachrichten bis {n} Minuten kann ich verschriften. Diese ist länger, teil sie bitte auf.', { n: MAX_VOICE_MS / 60000 })));
  if (v.file_size && v.file_size > RECEIVE_MAX) return void (await say(chatId, t('Diese Sprachnachricht ist zu groß.')));
  // Verschriften kann auf dem VPS einige Sekunden dauern; so lange zeigt der Chat „schreibt …“.
  startTyping(chatId);
  let buf: Buffer;
  try {
    const info = await tg('getFile', { file_id: v.file_id });
    buf = await tgDownload(String(info.file_path ?? ''), RECEIVE_MAX);
  } catch (e) {
    console.error('[telegram] Sprachnachricht konnte nicht geladen werden:', e instanceof Error ? e.message : e);
    stopTyping(chatId);
    return void (await say(chatId, t('Die Sprachnachricht konnte ich nicht laden. Versuch es noch einmal.')));
  }
  let got: { path?: string; text: string };
  try { got = await saveVoice(workspaceOf(agent.id), buf); }
  catch (e) { stopTyping(chatId); return void (await say(chatId, esc(e instanceof Error ? e.message : String(e)))); }
  log('Telegram', t('{name} schickt {agent} per Telegram eine Sprachnachricht', { name: l.name, agent: agent.name }));
  await order(l, agent, cut(got.text, 8000), [], msg.message_id, got.path ? { path: got.path, ms: Math.round(sec * 1000) } : undefined);
}

/** Inline buttons from the chat (agent choice). Returns false if the button isn't ours. */
export async function onTgCallback(cq: any): Promise<boolean> {
  const m = /^ag:([A-Za-z0-9_]+)$/.exec(String(cq?.data ?? ''));
  if (!m) return false;
  const chatId = String(cq.message?.chat?.id ?? '');
  const answer = (text: string) => tg('answerCallbackQuery', { callback_query_id: cq.id, text }).catch(() => {});
  if (cq.message?.chat?.type !== 'private' || String(cq.from?.id ?? '') !== chatId || !linkOf(chatId) || !cfg().on) { await answer(t('Nicht erlaubt.')); return true; }
  const r = setLinkAgent(chatId, m[1]);
  await answer(typeof r === 'string' ? r : t('Gewechselt'));
  return true;
}

// ---- agents write first (send_telegram) ----
const fmt = (ts: number) => new Date(ts).toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
/** Names of the people agents can write to; empty when the chat is off. */
export const telegramPeople = () => (cfg().on ? cfg().links.map((l) => l.name) : []);

/**
 * Tool behind send_telegram. Only linked people can be reached, nobody else.
 * to: a name; default is the person whose chat this work came from, or the only linked person.
 * Returns the text for the agent.
 */
export async function agentSend(agent: Agent, runId: string, a: { text: string; to?: string; delayMinutes?: number }): Promise<string> {
  if (!cfg().on) return 'Der Chat über Telegram ist in Teamwerk ausgeschaltet.';
  const links = cfg().links;
  const n = a.to?.trim().toLowerCase().replace(/^@/, '');
  let l: TgLink | undefined;
  if (n) l = links.find((x) => x.name.toLowerCase() === n || x.username?.toLowerCase() === n) ?? links.find((x) => x.name.toLowerCase().includes(n));
  else { const here = chatOfRun(runId); l = (here && linkOf(here)) || (links.length === 1 ? links[0] : undefined); }
  if (!l && n) return `Mit Telegram ist niemand namens „${a.to}“ verbunden. Erreichbar: ${links.map((x) => x.name).join(', ') || 'niemand'}.`;
  if (!l) return links.length ? `Nicht eindeutig, an wen. Verbunden sind: ${links.map((x) => x.name).join(', ')}. Gib den Namen in to an.` : 'Mit Telegram ist noch niemand verbunden.';
  const text = String(a.text ?? '').trim().slice(0, 8000);
  if (!text) return 'Der Text ist leer.';
  const delay = Math.max(0, Math.min(Number(a.delayMinutes) || 0, 7 * 24 * 60));
  if (delay >= 0.5) {
    const at = Date.now() + Math.round(delay * 60000);
    db.settings.telegramChat.scheduled.push({ id: uid('tm_'), chatId: l.chatId, agentId: agent.id, text, at });
    pushSettings();
    log(agent.name, t('plant eine Telegram-Nachricht an {name} für {when}', { name: l.name, when: fmt(at) }));
    return `Geplant: Die Nachricht geht ${fmt(at)} per Telegram an ${l.name}.`;
  }
  await sayMarkdown(l.chatId, text, `<b>${esc(agent.name)}</b>\n`);
  log(agent.name, t('schreibt per Telegram an {name}', { name: l.name }));
  return `Per Telegram an ${l.name} gesendet.`;
}

/** Sends planned messages that are due. Runs every 15 seconds. */
let flushing = false;
async function flushScheduled() {
  if (flushing) return;
  const tc = db.settings.telegramChat;
  const due = (tc?.scheduled ?? []).filter((m) => m.at <= Date.now());
  if (!due.length || !tc.on || !botToken()) return;
  flushing = true;
  try {
    for (const m of due) {
      tc.scheduled = tc.scheduled.filter((x) => x.id !== m.id);
      pushSettings();
      const l = linkOf(m.chatId);
      if (!l) continue; // unlinked meanwhile: dropped
      const name = db.agents.find((x) => x.id === m.agentId)?.name ?? t('Teamwerk');
      await sayMarkdown(l.chatId, m.text, `<b>${esc(name)}</b>\n`);
      log(name, t('Telegram-Nachricht an {name} gesendet (geplant)', { name: l.name }));
    }
  } finally { flushing = false; }
}
setInterval(() => void flushScheduled().catch((e) => console.error('[telegram] Geplante Nachricht fehlgeschlagen:', e)), 15000);

// ---- events from the runtime ----
const announced = new Set<string>();

/**
 * An agent working for a Telegram chat is waiting. Questions go to the chat and are answered there.
 * Returns true if the chat took care of it, so the approval notification can skip it.
 */
export function chatApproval(ap: Approval): boolean {
  const chatId = chatOfRun(ap.runId);
  if (!chatId || !cfg().on || !linkOf(chatId)) return false;
  const notify = db.settings.notify;
  const approvalsHere = notify?.telegram && notify.chatId === chatId;
  if (ap.kind !== 'question' && approvalsHere) { stopTyping(chatId); return false; } // the approval message with buttons comes anyway
  if (announced.has(ap.id)) return ap.kind === 'question';
  announced.add(ap.id);
  const agent = db.agents.find((a) => a.id === ap.agentId)?.name ?? t('Ein Agent');
  if (ap.kind === 'question') {
    const detail = String(ap.detail ?? '').trim();
    void say(chatId, `${t('{name} fragt:', { name: `<b>${esc(agent)}</b>` })} ${esc(cut(ap.title, 600))}${detail ? `\n\n<i>${esc(cut(detail, 600))}</i>` : ''}\n\n${t('Antworte einfach hier.')}`, { replies: ap.options?.slice(0, 4) });
    return true;
  }
  void say(chatId, `⏸ ${t('{name} wartet auf eine Freigabe:', { name: `<b>${esc(agent)}</b>` })} ${esc(cut(ap.title, 300))}\n\n${t('Entscheide in Teamwerk in der Inbox, dann geht es hier weiter.')}`);
  return false;
}

const REPLY = /\n?[ \t]*\[\[Antworten:\s*([^\]]+)\]\]\s*$/;

/** A run ended. If it belongs to a Telegram chat (directly or through hand-offs), the result goes there. Never throws. */
export async function chatRunEnded(e: { agent: Agent; run: Run; thread: Thread; text: string; reaction?: string; attachments: Attachment[]; error?: string; stopped: boolean }): Promise<void> {
  try {
    const chatId = e.thread.tgChat ?? chatOfRun(e.run.parentRunId);
    if (!chatId || !cfg().on) return;
    const l = linkOf(chatId);
    if (!l) return;
    const own = !!e.thread.tgChat;
    // The agent reacted instead of answering: the emoji goes onto the message, no extra "Okay".
    if (own && e.reaction && !(await react(chatId, e.run.tgMsg, e.reaction)) && !e.text.trim()) await say(chatId, e.reaction);
    // Hand-offs: only real results come back, not every intermediate step.
    if (!own && !e.text.trim()) return;
    const head = !own || e.agent.id !== l.agentId ? `<b>${esc(e.agent.name)}</b>\n` : '';
    const files = e.attachments.filter((a): a is Extract<Attachment, { kind: 'file' }> => a.kind === 'file');
    let md = e.text.trim();
    let replies: string[] | undefined;
    const m = REPLY.exec(md);
    if (m) { replies = m[1].split('|').map((x) => x.trim().slice(0, 40)).filter(Boolean).slice(0, 3); md = md.replace(REPLY, '').trim(); }
    if (md) await sayMarkdown(chatId, md, head, files.length ? undefined : replies);
    // Files the agent wrote follow as documents; what can't go (too big, too many) is named.
    if (files.length) {
      const left = await sendFiles(chatId, e.agent.id, files);
      if (left.length) await say(chatId, `📎 ${left.length < files.length ? t('Nicht per Telegram verschickt, liegt in Teamwerk') : t('In Teamwerk abgelegt')}: ${esc(left.slice(0, 8).join(', '))}${left.length > 8 ? ' …' : ''}`, { replies });
      else if (replies?.length) await say(chatId, t('Wie geht es weiter?'), { replies });
    }
    if (e.stopped) await say(chatId, t('Angehalten.'));
    else if (e.error && !e.text.trim()) await say(chatId, `⚠️ ${esc(e.error)}`);
    stopTyping(chatId);
  } catch (err) {
    console.error('[telegram] Antwort konnte nicht gesendet werden:', err instanceof Error ? err.message : err);
  }
}

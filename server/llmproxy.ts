/**
 * Übersetzer zwischen der Claude-Schnittstelle (/v1/messages, die Claude Code spricht) und den Schnittstellen anderer
 * Anbieter: OpenAI Chat Completions und OpenAI Responses. So laufen Modelle von OpenCode Zen, GPT oder
 * DeepSeek mit allen Werkzeugen der Agenten, ohne eine zweite Agenten-Maschine.
 *
 * Claude Code bekommt als ANTHROPIC_BASE_URL http://127.0.0.1:<port>/llm/<anbieter> und als Schlüssel LLM_TOKEN.
 * Der echte Schlüssel des Anbieters bleibt auf dem Server und geht erst hier mit.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Hono } from 'hono';
import { db, secrets, type Endpoint, type EndpointRoute } from './store.ts';

/** Schlüssel nur für diesen Prozess. Claude Code schickt ihn mit, das Gateway von außen kennt ihn nie. */
export const LLM_TOKEN = 'tw-local-' + randomBytes(24).toString('base64url');
const PORT = Number(process.env.PORT ?? 4321);
/** Ehrliche Kennung gegenüber den Anbietern. Ohne sie schickt Node „node“, das manche Anbieter (Cloudflare) abweisen. */
const UA = { 'User-Agent': 'Plush/0.1 (+https://useplush.com)' };
export const proxyBase = (epId: string) => `http://127.0.0.1:${PORT}/llm/${epId}`;

/** OpenCode: eine Adresse pro Schnittstelle. Welche ein Modell nutzt, steht in dessen Modell-Liste (opencodeModels). */
const OPENCODE = { chat: 'https://opencode.ai/inference/openai/v1', responses: 'https://opencode.ai/inference/openai/v1', messages: 'https://opencode.ai/inference/anthropic/v1' };

export function routeOf(ep: Endpoint, model: string): EndpointRoute {
  const r = ep.routes?.[model];
  if (r) return r;
  if (ep.api === 'opencode') return { api: 'chat', base: OPENCODE.chat };
  return { api: 'chat', base: ep.baseUrl };
}

/* ---------------- Modell-Listen ---------------- */
export type ModelInfo = { id: string; name?: string; route?: EndpointRoute };
/** Modelle eines OpenCode-Kontos: nur Text-Modelle mit Werkzeugen über eine Schnittstelle, die wir übersetzen können.
 * Ohne die kostenlosen: Die gibt OpenCode nur in seinem eigenen Programm frei, andere bekommen 400. */
export async function opencodeModels(): Promise<ModelInfo[]> {
  const r = await fetch('https://opencode.ai/zen/v1/models', { headers: UA, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`OpenCode antwortet mit ${r.status}.`);
  const data: any[] = (await r.json())?.data ?? [];
  const out: ModelInfo[] = [];
  for (const m of data) {
    if (m?.capabilities?.tools?.supported !== true || typeof m.id !== 'string') continue;
    const api = m.api ?? {};
    const pick = (['messages', 'chat-completions', 'responses'] as const).find((k) => k === m.recommended_api && api[k]?.base_url)
      ?? (['messages', 'chat-completions', 'responses'] as const).find((k) => api[k]?.base_url);
    if (!pick) continue;
    const free = m?.cost?.text?.input?.price === 0 && m?.cost?.text?.output?.price === 0;
    if (free) continue;
    out.push({ id: m.id, name: m.name, route: { api: pick === 'chat-completions' ? 'chat' : pick, base: String(api[pick].base_url).replace(/\/+$/, '') } });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
/** Modelle einer OpenAI-kompatiblen Schnittstelle (GET /models). */
export async function openaiModels(base: string, key?: string): Promise<ModelInfo[]> {
  const r = await fetch(`${base.replace(/\/+$/, '')}/models`, { headers: { ...UA, ...(key ? { Authorization: `Bearer ${key}` } : {}) }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'Der Schlüssel wird nicht angenommen.' : `Der Anbieter antwortet mit ${r.status}.`);
  const data: any[] = (await r.json())?.data ?? [];
  return data.filter((m) => typeof m?.id === 'string').map((m) => ({ id: m.id, name: m.name })).sort((a, b) => a.id.localeCompare(b.id));
}

/* ---------------- Claude → OpenAI ---------------- */
type Block = any;
const blocks = (c: unknown): Block[] => (typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []);
const systemText = (s: unknown) => blocks(s).filter((b) => b.type === 'text').map((b) => b.text).join('\n\n');
const imageUrl = (b: Block) => (b.source?.type === 'base64' ? `data:${b.source.media_type};base64,${b.source.data}` : b.source?.url ?? '');
const resultText = (c: unknown) => (typeof c === 'string' ? c : blocks(c).map((b) => (b.type === 'text' ? b.text : b.type === 'image' ? '[Bild]' : '')).join('\n'));
const fnTools = (tools: any[] = []) => tools.filter((t) => t && t.name && t.input_schema);

function toChat(body: any, model: string) {
  const msgs: any[] = [];
  const sys = systemText(body.system);
  if (sys) msgs.push({ role: 'system', content: sys });
  for (const m of body.messages ?? []) {
    const bs = blocks(m.content);
    if (m.role === 'assistant') {
      const text = bs.filter((b) => b.type === 'text').map((b) => b.text).join('');
      const reasoning = bs.filter((b) => b.type === 'thinking').map((b) => b.thinking).join('');
      const calls = bs.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
      const out: any = { role: 'assistant', content: text || (calls.length ? null : '') };
      if (calls.length) out.tool_calls = calls;
      // Denkende Modelle (DeepSeek & Co.) wollen ihre Überlegung zurück, sonst brechen Werkzeugketten ab.
      if (reasoning) out.reasoning_content = reasoning;
      msgs.push(out);
      continue;
    }
    // Ergebnisse von Werkzeugen sind bei OpenAI eigene Nachrichten direkt nach dem Aufruf.
    for (const b of bs) if (b.type === 'tool_result') msgs.push({ role: 'tool', tool_call_id: b.tool_use_id, content: (b.is_error ? 'Fehler: ' : '') + resultText(b.content) });
    const parts = bs.filter((b) => b.type === 'text' || b.type === 'image').map((b) => (b.type === 'text' ? { type: 'text', text: b.text } : { type: 'image_url', image_url: { url: imageUrl(b) } }));
    if (parts.length) msgs.push({ role: 'user', content: parts.every((p) => p.type === 'text') ? parts.map((p: any) => p.text).join('\n') : parts });
  }
  const out: any = { model, messages: msgs, stream: !!body.stream };
  if (body.stream) out.stream_options = { include_usage: true };
  if (body.max_tokens) out.max_tokens = body.max_tokens;
  if (typeof body.temperature === 'number') out.temperature = body.temperature;
  if (body.stop_sequences?.length) out.stop = body.stop_sequences;
  const tools = fnTools(body.tools);
  if (tools.length) {
    out.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description ?? '', parameters: t.input_schema } }));
    const tc = body.tool_choice;
    if (tc?.type === 'any') out.tool_choice = 'required';
    else if (tc?.type === 'tool') out.tool_choice = { type: 'function', function: { name: tc.name } };
    else if (tc?.type === 'none') out.tool_choice = 'none';
  }
  return out;
}

function toResponses(body: any, model: string) {
  const input: any[] = [];
  for (const m of body.messages ?? []) {
    const bs = blocks(m.content);
    if (m.role === 'assistant') {
      const text = bs.filter((b) => b.type === 'text').map((b) => b.text).join('');
      if (text) input.push({ role: 'assistant', content: [{ type: 'output_text', text }] });
      for (const b of bs) if (b.type === 'tool_use') input.push({ type: 'function_call', call_id: b.id, name: b.name, arguments: JSON.stringify(b.input ?? {}) });
      continue;
    }
    for (const b of bs) if (b.type === 'tool_result') input.push({ type: 'function_call_output', call_id: b.tool_use_id, output: (b.is_error ? 'Fehler: ' : '') + resultText(b.content) });
    const parts = bs.filter((b) => b.type === 'text' || b.type === 'image').map((b) => (b.type === 'text' ? { type: 'input_text', text: b.text } : { type: 'input_image', image_url: imageUrl(b) }));
    if (parts.length) input.push({ role: 'user', content: parts });
  }
  const out: any = { model, input, stream: !!body.stream, store: false };
  const sys = systemText(body.system);
  if (sys) out.instructions = sys;
  if (body.max_tokens) out.max_output_tokens = Math.max(body.max_tokens, 16);
  const tools = fnTools(body.tools);
  if (tools.length) {
    out.tools = tools.map((t) => ({ type: 'function', name: t.name, description: t.description ?? '', parameters: t.input_schema }));
    const tc = body.tool_choice;
    if (tc?.type === 'any') out.tool_choice = 'required';
    else if (tc?.type === 'tool') out.tool_choice = { type: 'function', name: tc.name };
    else if (tc?.type === 'none') out.tool_choice = 'none';
  }
  return out;
}

/* ---------------- OpenAI → Claude ---------------- */
const msgId = () => 'msg_' + randomBytes(12).toString('hex');
const parseArgs = (s: string) => { try { const v = JSON.parse(s || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const chatStop = (r?: string) => (r === 'tool_calls' || r === 'function_call' ? 'tool_use' : r === 'length' ? 'max_tokens' : 'end_turn');

function fromChat(j: any, model: string) {
  const m = j.choices?.[0]?.message ?? {};
  const content: any[] = [];
  const reasoning = m.reasoning_content ?? m.reasoning;
  if (typeof reasoning === 'string' && reasoning) content.push({ type: 'thinking', thinking: reasoning, signature: '' });
  if (m.content) content.push({ type: 'text', text: typeof m.content === 'string' ? m.content : resultText(m.content) });
  for (const c of m.tool_calls ?? []) content.push({ type: 'tool_use', id: c.id || 'toolu_' + randomBytes(8).toString('hex'), name: c.function?.name, input: parseArgs(c.function?.arguments) });
  const stop = content.some((b) => b.type === 'tool_use') ? 'tool_use' : chatStop(j.choices?.[0]?.finish_reason);
  return { id: msgId(), type: 'message', role: 'assistant', model, content, stop_reason: stop, stop_sequence: null,
    usage: { input_tokens: j.usage?.prompt_tokens ?? 0, output_tokens: j.usage?.completion_tokens ?? 0 } };
}

function fromResponses(j: any, model: string) {
  const content: any[] = [];
  for (const it of j.output ?? []) {
    if (it.type === 'message') for (const c of it.content ?? []) { if (c.type === 'output_text' && c.text) content.push({ type: 'text', text: c.text }); }
    if (it.type === 'function_call') content.push({ type: 'tool_use', id: it.call_id || it.id, name: it.name, input: parseArgs(it.arguments) });
  }
  const stop = content.some((b) => b.type === 'tool_use') ? 'tool_use' : j.incomplete_details?.reason === 'max_output_tokens' ? 'max_tokens' : 'end_turn';
  return { id: msgId(), type: 'message', role: 'assistant', model, content, stop_reason: stop, stop_sequence: null,
    usage: { input_tokens: j.usage?.input_tokens ?? 0, output_tokens: j.usage?.output_tokens ?? 0 } };
}

/** Baut den Claude-Ereignisstrom (message_start, content_block_* …) aus Bruchstücken. */
class ClaudeStream {
  private idx = -1; private open: 'text' | 'thinking' | 'tool' | null = null; private toolKey: string | null = null;
  started = false; sawTool = false; inTok = 0; outTok = 0;
  constructor(private send: (ev: string, data: any) => void, private model: string) {}
  start() { if (this.started) return; this.started = true; this.send('message_start', { type: 'message_start', message: { id: msgId(), type: 'message', role: 'assistant', model: this.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } }); }
  private close() { if (this.open) this.send('content_block_stop', { type: 'content_block_stop', index: this.idx }); this.open = null; this.toolKey = null; }
  private begin(kind: 'text' | 'thinking' | 'tool', block: any) { this.start(); this.close(); this.idx++; this.open = kind; this.send('content_block_start', { type: 'content_block_start', index: this.idx, content_block: block }); }
  text(t: string) { if (!t) return; if (this.open !== 'text') this.begin('text', { type: 'text', text: '' }); this.send('content_block_delta', { type: 'content_block_delta', index: this.idx, delta: { type: 'text_delta', text: t } }); }
  thinking(t: string) { if (!t) return; if (this.open !== 'thinking') this.begin('thinking', { type: 'thinking', thinking: '', signature: '' }); this.send('content_block_delta', { type: 'content_block_delta', index: this.idx, delta: { type: 'thinking_delta', thinking: t } }); }
  /** key: woran der Aufruf über mehrere Bruchstücke wiederzuerkennen ist (Index bei Chat, Ausgabe-Nummer bei Responses). */
  tool(key: string, id: string | undefined, name: string | undefined, args: string) {
    if (this.open !== 'tool' || this.toolKey !== key) { this.begin('tool', { type: 'tool_use', id: id || 'toolu_' + randomBytes(8).toString('hex'), name: name ?? '', input: {} }); this.toolKey = key; this.sawTool = true; }
    if (args) this.send('content_block_delta', { type: 'content_block_delta', index: this.idx, delta: { type: 'input_json_delta', partial_json: args } });
  }
  end(stop: string) {
    this.start(); this.close();
    this.send('message_delta', { type: 'message_delta', delta: { stop_reason: this.sawTool ? 'tool_use' : stop, stop_sequence: null }, usage: { input_tokens: this.inTok, output_tokens: this.outTok } });
    this.send('message_stop', { type: 'message_stop' });
  }
}

async function* sseData(body: ReadableStream<Uint8Array>) {
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of body as any) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
      if (line.startsWith('data:')) yield line.slice(5).trim();
    }
  }
}

/* ---------------- Fehler im Claude-Format ---------------- */
function claudeError(status: number, message: string) {
  const type = status === 401 || status === 403 ? 'authentication_error' : status === 402 ? 'billing_error' : status === 429 ? 'rate_limit_error'
    : status === 404 ? 'not_found_error' : status === 400 || status === 422 ? 'invalid_request_error' : status === 529 ? 'overloaded_error' : 'api_error';
  const code = type === 'authentication_error' ? 401 : type === 'billing_error' ? 402 : status >= 400 && status < 600 ? status : 500;
  return new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status: code, headers: { 'content-type': 'application/json' } });
}
async function upstreamMessage(r: Response, ep?: Endpoint, model?: string) {
  const t = await r.text().catch(() => '');
  console.error(`[llm] ${ep?.name ?? '?'} ${model ?? ''}: HTTP ${r.status} ${t.replace(/\s+/g, ' ').slice(0, 300)}`);
  // Cloudflare „error code: 1010“: der Anbieter lässt dieses Programm nicht zu. Nicht umgehen, klar sagen.
  // OpenCode: kostenlose Modelle nur in der OpenCode-App oder mit OpenCode Go. Wiederholen hilft nicht.
  if (/FreeUsageLimitError/.test(t)) return `${ep?.name ?? 'Der Anbieter'}: Die kostenlosen Modelle gibt es für andere Programme wie Plush nur mit OpenCode Go (opencode.ai/go). Nimm ein anderes Modell oder schließ Go ab. [no-retry]`;
  if (r.status === 403 && /error code: 1010/.test(t)) return `${ep?.name ?? 'Der Anbieter'} lässt Anfragen von Plush nicht zu (Cloudflare 1010). Das liegt beim Anbieter, nicht an deinem Schlüssel. [no-retry]`;
  try { const j = JSON.parse(t); return String(j?.error?.message ?? j?.message ?? j?.error ?? t).slice(0, 500); } catch { return t.slice(0, 500) || `HTTP ${r.status}`; }
}

/* ---------------- Ein Aufruf ---------------- */
async function handle(ep: Endpoint, body: any, incoming: Headers): Promise<Response> {
  const key = secrets().endpointKeys?.[ep.id]?.replace(/\s+/g, '') ?? '';
  const model = String(body?.model ?? ep.models[0] ?? '');
  const route = routeOf(ep, model);
  const base = route.base.replace(/\/+$/, '');
  const auth: Record<string, string> = key ? { Authorization: `Bearer ${key}` } : {};

  if (route.api === 'messages') {
    // Spricht schon Claude: unverändert weiter, nur mit dem echten Schlüssel.
    const r = await fetch(`${base}/messages`, { method: 'POST', body: JSON.stringify(body),
      headers: { ...UA, 'content-type': 'application/json', 'anthropic-version': incoming.get('anthropic-version') ?? '2023-06-01', ...(key ? { 'x-api-key': key } : {}), ...auth } });
    if (!r.ok) { const msg = await upstreamMessage(r, ep, model); return /\[no-retry\]$/.test(msg) ? claudeError(400, msg.replace(/ \[no-retry\]$/, '')) : claudeError(r.status, msg); }
    return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json' } });
  }

  const responses = route.api === 'responses';
  const req = responses ? toResponses(body, model) : toChat(body, model);
  const r = await fetch(`${base}/${responses ? 'responses' : 'chat/completions'}`, { method: 'POST', body: JSON.stringify(req), headers: { ...UA, 'content-type': 'application/json', ...auth } });
  if (!r.ok) {
    const msg = await upstreamMessage(r, ep, model);
    // Sperren des Anbieters (1010, Free-Limit) sind endgültig: als Fehler ohne Wiederholung melden.
    return /\[no-retry\]$/.test(msg) ? claudeError(400, msg.replace(/ \[no-retry\]$/, '')) : claudeError(r.status, msg);
  }
  if (!body.stream) {
    const j = await r.json();
    return Response.json(responses ? fromResponses(j, model) : fromChat(j, model));
  }
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctl) {
      const send = (ev: string, data: any) => ctl.enqueue(enc.encode(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`));
      const out = new ClaudeStream(send, model);
      out.start();
      let stop = 'end_turn';
      try {
        for await (const d of sseData(r.body!)) {
          if (!d || d === '[DONE]') continue;
          let j: any; try { j = JSON.parse(d); } catch { continue; }
          if (responses) {
            const t = j.type as string;
            if (t === 'response.output_text.delta') out.text(j.delta ?? '');
            else if (t === 'response.reasoning_summary_text.delta') out.thinking(j.delta ?? '');
            else if (t === 'response.output_item.added' && j.item?.type === 'function_call') out.tool(String(j.output_index), j.item.call_id || j.item.id, j.item.name, j.item.arguments ?? '');
            else if (t === 'response.function_call_arguments.delta') out.tool(String(j.output_index), undefined, undefined, j.delta ?? '');
            else if (t === 'response.completed' || t === 'response.incomplete') {
              out.inTok = j.response?.usage?.input_tokens ?? 0; out.outTok = j.response?.usage?.output_tokens ?? 0;
              if (j.response?.incomplete_details?.reason === 'max_output_tokens') stop = 'max_tokens';
            } else if (t === 'response.failed' || t === 'error') {
              send('error', { type: 'error', error: { type: 'api_error', message: String(j.response?.error?.message ?? j.error?.message ?? j.message ?? 'Fehler beim Anbieter') } });
              ctl.close(); return;
            }
            continue;
          }
          if (j.error) { send('error', { type: 'error', error: { type: 'api_error', message: String(j.error.message ?? j.error) } }); ctl.close(); return; }
          if (j.usage) { out.inTok = j.usage.prompt_tokens ?? out.inTok; out.outTok = j.usage.completion_tokens ?? out.outTok; }
          const ch = j.choices?.[0];
          if (!ch) continue;
          const dl = ch.delta ?? {};
          const reasoning = dl.reasoning_content ?? dl.reasoning;
          if (typeof reasoning === 'string') out.thinking(reasoning);
          if (typeof dl.content === 'string') out.text(dl.content);
          for (const tc of dl.tool_calls ?? []) out.tool(String(tc.index ?? 0), tc.id, tc.function?.name, tc.function?.arguments ?? '');
          if (ch.finish_reason) stop = chatStop(ch.finish_reason);
        }
        out.end(stop);
      } catch (e: any) {
        send('error', { type: 'error', error: { type: 'api_error', message: String(e?.message ?? e) } });
      }
      ctl.close();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
}

const tokenOk = (got: string | undefined) => {
  if (!got) return false;
  const a = Buffer.from(got), b = Buffer.from(LLM_TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Hängt /llm/<anbieter>/v1/messages ein. Nur mit LLM_TOKEN und nur von diesem Rechner. */
export function mountLlmProxy(app: Hono) {
  app.post('/llm/:ep/v1/messages/count_tokens', async (c) => {
    if (!tokenOk(c.req.header('x-api-key') ?? c.req.header('authorization')?.replace(/^Bearer\s+/i, ''))) return claudeError(401, 'Ungültiger Schlüssel.');
    const body = await c.req.json().catch(() => ({}));
    // Grobe Schätzung reicht: Claude Code nutzt sie nur, um den Verlauf rechtzeitig zusammenzufassen.
    return c.json({ input_tokens: Math.ceil(JSON.stringify(body).length / 4) });
  });
  app.post('/llm/:ep/v1/messages', async (c) => {
    const remote = (c.env as any)?.incoming?.socket?.remoteAddress as string | undefined;
    if (remote && !/^(127\.|::1$|::ffff:127\.)/.test(remote)) return claudeError(403, 'Nur von diesem Rechner.');
    if (c.req.header('x-forwarded-for')) return claudeError(403, 'Nur von diesem Rechner.');
    if (!tokenOk(c.req.header('x-api-key') ?? c.req.header('authorization')?.replace(/^Bearer\s+/i, ''))) return claudeError(401, 'Ungültiger Schlüssel.');
    const ep = (db.settings.endpoints ?? []).find((e) => e.id === c.req.param('ep'));
    if (!ep) return claudeError(404, 'Diesen Anbieter gibt es nicht mehr.');
    const body = await c.req.json().catch(() => null);
    if (!body) return claudeError(400, 'Die Anfrage war nicht lesbar.');
    try { return await handle(ep, body, c.req.raw.headers); }
    catch (e: any) { console.error(`[llm] ${ep.name}: ${String(e?.message ?? e)}`); return claudeError(502, `Der Anbieter ist nicht erreichbar: ${String(e?.message ?? e).slice(0, 200)}`); }
  });
}

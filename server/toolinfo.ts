/**
 * Readable names for connector tools (mcp__<key>__<tool>).
 * Titles and descriptions come from the server's tools/list, cached per connection. Without them a
 * name like list_available_accounts_or_orgs becomes "List available accounts or orgs".
 * What the server says about a tool is display text only, it never decides whether a call needs a yes.
 */
import type { Connector } from './store.ts';

export type ToolInfo = { title?: string; description?: string; readOnly?: boolean; destructive?: boolean };
type Cached = { at: number; tools: Map<string, ToolInfo> };

const TTL = 30 * 60_000;
const TIMEOUT = 4000;
const RETRY = 2 * 60_000;
const cache = new Map<string, Cached>();
const loading = new Map<string, Promise<Map<string, ToolInfo> | null>>();
const UA = { 'user-agent': 'Teamwerk' };
const clean = (s: unknown, n: number) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };

/** "list_available_accounts_or_orgs" / "listAccounts" → "List available accounts or orgs" */
export function humanize(tool: string): string {
  const w = tool.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' ').trim().toLowerCase();
  return w ? w[0].toUpperCase() + w.slice(1) : tool;
}

/** Answer of a streamable-HTTP MCP call: plain JSON or an SSE stream with the result in a data line. */
async function rpc(url: string, headers: Record<string, string>, body: object): Promise<{ json: any; session?: string }> {
  const r = await fetch(url, {
    method: 'POST', signal: AbortSignal.timeout(TIMEOUT),
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...UA, ...headers },
    body: JSON.stringify(body),
  });
  const session = r.headers.get('mcp-session-id') ?? undefined;
  if (!r.ok) { await r.body?.cancel().catch(() => {}); throw new Error(String(r.status)); }
  if (!('id' in body)) { await r.body?.cancel().catch(() => {}); return { json: null, session }; }
  const text = await r.text();
  if ((r.headers.get('content-type') ?? '').includes('text/event-stream')) {
    for (const line of text.split('\n')) if (line.startsWith('data:')) {
      try { const j = JSON.parse(line.slice(5)); if (j?.id === (body as any).id) return { json: j, session }; } catch {}
    }
    return { json: null, session };
  }
  return { json: JSON.parse(text), session };
}

async function load(con: Connector, headers: Record<string, string>): Promise<Map<string, ToolInfo> | null> {
  try {
    const init = await rpc(con.url, headers, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Teamwerk', version: '1' } } });
    const h = { ...headers, ...(init.session ? { 'mcp-session-id': init.session } : {}), 'mcp-protocol-version': String(init.json?.result?.protocolVersion ?? '2025-06-18') };
    await rpc(con.url, h, { jsonrpc: '2.0', method: 'notifications/initialized' }).catch(() => {});
    const tools = new Map<string, ToolInfo>();
    let cursor: string | undefined;
    for (let page = 0; page < 5; page++) {
      const { json } = await rpc(con.url, h, { jsonrpc: '2.0', id: 2 + page, method: 'tools/list', params: cursor ? { cursor } : {} });
      for (const t of json?.result?.tools ?? []) {
        if (!t?.name) continue;
        tools.set(String(t.name), {
          title: clean(t.annotations?.title || t.title, 80) || undefined,
          description: clean(t.description, 240) || undefined,
          readOnly: t.annotations?.readOnlyHint === true || undefined,
          destructive: t.annotations?.destructiveHint === true && t.annotations?.readOnlyHint !== true || undefined,
        });
      }
      cursor = json?.result?.nextCursor;
      if (!cursor) break;
    }
    if (init.session) void fetch(con.url, { method: 'DELETE', headers: { ...UA, ...h }, signal: AbortSignal.timeout(TIMEOUT) }).catch(() => {});
    return tools;
  } catch { return null; }
}

/** What the server says about one tool. undefined if the server doesn't answer in time; then the name is enough. */
export async function toolInfo(con: Connector, headers: Record<string, string> | null, tool: string): Promise<ToolInfo | undefined> {
  const hit = cache.get(con.id);
  if (hit && Date.now() - hit.at < TTL) return hit.tools.get(tool);
  if (!headers) return hit?.tools.get(tool);
  let job = loading.get(con.id);
  if (!job) { job = load(con, headers).finally(() => loading.delete(con.id)); loading.set(con.id, job); }
  const tools = await job;
  if (tools) cache.set(con.id, { at: Date.now(), tools });
  // A server that doesn't answer is left alone for a while, so not every approval waits for the timeout again.
  else cache.set(con.id, { at: Date.now() - TTL + RETRY, tools: hit?.tools ?? new Map() });
  return (tools ?? hit?.tools)?.get(tool);
}

/** Tool input as "key: value" lines instead of JSON. Empty input → empty string. */
export function readableInput(input: Record<string, unknown>): string {
  const lines: string[] = [];
  const val = (v: unknown): string => {
    if (v === null || v === undefined) return '–';
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object')) return v.join(', ');
    return JSON.stringify(v, null, 2);
  };
  for (const [k, v] of Object.entries(input ?? {})) {
    if (v === undefined || v === '' || (typeof v === 'object' && v !== null && !Object.keys(v).length)) continue;
    lines.push(`${humanize(k)}: ${val(v)}`);
  }
  return lines.join('\n').slice(0, 4000);
}

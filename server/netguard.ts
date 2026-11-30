/**
 * Guard against requests into the server's own network (SSRF): addresses that users enter (MCP connections,
 * IMAP/SMTP servers, LLM endpoints, OAuth metadata) must not reach localhost, the cloud metadata service,
 * other teams' processes or the private network of the VPS.
 *
 * The host is resolved via DNS (all addresses) and every address is checked, so tricks like
 * 127-0-0-1.sslip.io, [::ffff:127.0.0.1], 2130706433 or 0177.0.0.1 don't get through.
 *
 * Self-hosted (one instance per customer) private addresses stay allowed, because customers use local services
 * there (Ollama, their own mail server). Blocked when the server hosts several teams (TEAMWERK_TENANT set,
 * apiKeyOnly) or when TEAMWERK_BLOCK_PRIVATE=1. TEAMWERK_BLOCK_PRIVATE=0 switches it off explicitly.
 */
import dns from 'node:dns/promises';
import net from 'node:net';
import { apiKeyOnly } from './tenant.ts';
import { t } from './i18n/index.ts';

export const blockPrivate = (): boolean => {
  const v = process.env.TEAMWERK_BLOCK_PRIVATE?.trim();
  if (v === '1') return true;
  if (v === '0') return false;
  return apiKeyOnly;
};

const V4 = new net.BlockList();
for (const [a, p] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) V4.addSubnet(a, p, 'ipv4');
const V6 = new net.BlockList();
for (const [a, p] of [
  ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['100::', 64], ['2001:db8::', 32], ['2001::', 32],
] as const) V6.addSubnet(a, p, 'ipv6');

/** Expands an IPv6 address into 8 groups of 16 bits. */
function groups6(ip: string): number[] | null {
  let s = ip.toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  // Embedded IPv4 at the end (::ffff:1.2.3.4) → two hex groups.
  const m = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (m) {
    if (net.isIPv4(m[2]) === false) return null;
    const b = m[2].split('.').map(Number);
    s = `${m[1]}${((b[0] << 8) | b[1]).toString(16)}:${((b[2] << 8) | b[3]).toString(16)}`;
  }
  const [head, tail, extra] = s.split('::');
  if (extra !== undefined) return null;
  const h = head ? head.split(':') : [];
  const tl = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  const fill = tail !== undefined ? 8 - h.length - tl.length : 0;
  if (fill < 0) return null;
  const all = [...h, ...Array(fill).fill('0'), ...tl];
  if (all.length !== 8 || all.some((x) => !/^[0-9a-f]{1,4}$/.test(x))) return null;
  return all.map((x) => parseInt(x, 16));
}
const v4of = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/** Is this IP address private, loopback, link-local, CGNAT, ULA, multicast or otherwise not public? */
export function isPrivateIp(ip: string): boolean {
  const raw = ip.replace(/^\[|\]$/g, '');
  if (net.isIPv4(raw)) return V4.check(raw, 'ipv4');
  if (!net.isIPv6(raw.replace(/%.*$/, ''))) return true; // unknown format: better blocked
  const g = groups6(raw);
  if (!g) return true;
  // IPv4-mapped (::ffff:a.b.c.d), IPv4-compatible (::a.b.c.d), NAT64 (64:ff9b::a.b.c.d): check the IPv4 part.
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return g[5] === 0 && g[6] === 0 && g[7] <= 1 ? true : V4.check(v4of(g[6], g[7]), 'ipv4');
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return V4.check(v4of(g[6], g[7]), 'ipv4');
  // 6to4 (2002:aabb:ccdd::) carries an IPv4 address in groups 1 and 2.
  if (g[0] === 0x2002) return V4.check(v4of(g[1], g[2]), 'ipv4');
  return V6.check(g.map((x) => x.toString(16)).join(':'), 'ipv6');
}

const LOCAL_NAME = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.home\.arpa|metadata(\.google)?)$/i;
const blockedMsg = () => t('Adressen im eigenen Netz (localhost, 192.168 …) gehen auf diesem Server nicht.');

export type HostCheck = { ok: true; addresses: string[] } | { ok: false; error: string };

/**
 * Resolves a host name and checks every address. Without the block (self-hosted) only resolves nothing and says ok.
 * force: check even when private addresses are allowed (for callers that always want public addresses).
 */
export async function checkHost(host: string, o: { force?: boolean } = {}): Promise<HostCheck> {
  if (!blockPrivate() && !o.force) return { ok: true, addresses: [] };
  const h = host.trim().replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!h) return { ok: false, error: blockedMsg() };
  if (LOCAL_NAME.test(h)) return { ok: false, error: blockedMsg() };
  if (net.isIP(h)) return isPrivateIp(h) ? { ok: false, error: blockedMsg() } : { ok: true, addresses: [h] };
  let list: { address: string }[];
  try { list = await dns.lookup(h, { all: true, verbatim: true }); }
  catch { return { ok: false, error: t('Der Server „{host}“ wurde nicht gefunden.', { host: h.slice(0, 80) }) }; }
  if (!list.length || list.some((a) => isPrivateIp(a.address))) return { ok: false, error: blockedMsg() };
  return { ok: true, addresses: list.map((a) => a.address) };
}

/** Same as checkHost for a full URL (http/https only). null = ok, otherwise an error sentence. */
export async function checkUrl(raw: string, o: { force?: boolean } = {}): Promise<string | null> {
  let u: URL;
  try { u = new URL(raw); } catch { return t('Bitte gib die Adresse vollständig an, mit https:// am Anfang.'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return t('Bitte gib die Adresse vollständig an, mit https:// am Anfang.');
  if (u.username || u.password) return t('Benutzername und Passwort gehören nicht in die Adresse.');
  const r = await checkHost(u.hostname, o);
  return r.ok ? null : r.error;
}

/** Throws with a readable sentence if the URL points into the own network. */
export async function assertPublicUrl(raw: string): Promise<void> {
  const err = await checkUrl(raw);
  if (err) throw Object.assign(new Error(err), { readable: true });
}

/**
 * fetch with the check before every hop: redirects are followed by hand (at most 5), each target is checked again,
 * so a public address can't send the request on to 169.254.169.254.
 */
export async function guardedFetch(url: string, init: RequestInit = {}, hops = 5): Promise<Response> {
  let cur = url;
  let opts: RequestInit = { ...init };
  for (let i = 0; ; i++) {
    await assertPublicUrl(cur);
    const r = await fetch(cur, { ...opts, redirect: 'manual' });
    const loc = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    if (!loc) return r;
    await r.body?.cancel().catch(() => {});
    if (i >= hops) throw new Error(t('Zu viele Weiterleitungen.'));
    cur = new URL(loc, cur).toString();
    // 303 (and 301/302 after POST, as browsers do) continue as GET without a body.
    if (r.status === 303 || ((r.status === 301 || r.status === 302) && (opts.method ?? 'GET').toUpperCase() === 'POST')) {
      const { body: _b, ...rest } = opts;
      opts = { ...rest, method: 'GET' };
    }
  }
}

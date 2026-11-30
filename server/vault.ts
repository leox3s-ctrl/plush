import { t } from './i18n/index.ts';
import { db, secrets, saveSecrets, upsert, remove, log, uid, type VaultEntry, type Agent } from './store.ts';

/**
 * Tresor.
 *
 * The model never sees a value. It only writes `$NAME` into a command. Only after you have approved the
 * command does the server insert the value (only for this one command, in a subshell).
 * Every tool output is redacted before it goes back to the model.
 *
 * Limits: a command you approve can send the value to any address. That's why every
 * command with Tresor variables needs your yes, even if "Befehle" is otherwise always allowed, and auto-approval
 * never approves it.
 */

export const KEY_RE = /^[A-Z][A-Z0-9_]{1,47}$/;
const MIN_LEN = 4;

export type VaultVar = { name: string; entry: VaultEntry; value: string; secret: boolean };

export const varNames = (e: VaultEntry) => (e.kind === 'login' ? [`${e.key}_USER`, `${e.key}_PASSWORD`] : [e.key]);

export const holds = (e: VaultEntry, agentId: string) => e.sharedWithAll || e.agentIds.includes(agentId);
export const entriesFor = (agentId: string) => db.vault.filter((e) => holds(e, agentId));

/** All variables an agent may use, with values. Never leaves the server process. */
export function varsFor(agentId: string): VaultVar[] {
  const vals = secrets().vault ?? {};
  const out: VaultVar[] = [];
  for (const e of entriesFor(agentId)) {
    const v = vals[e.id]?.value ?? '';
    if (e.kind === 'login') {
      if (e.username) out.push({ name: `${e.key}_USER`, entry: e, value: e.username, secret: false });
      if (v) out.push({ name: `${e.key}_PASSWORD`, entry: e, value: v, secret: true });
    } else if (v) out.push({ name: e.key, entry: e, value: v, secret: true });
  }
  return out;
}

/** Variables of this agent that the command references as $NAME or ${NAME}. */
export function referenced(agentId: string, command: unknown): VaultVar[] {
  if (typeof command !== 'string' || !command.includes('$')) return [];
  return varsFor(agentId).filter((v) => new RegExp(`\\$(\\{${v.name}\\}|${v.name}(?![A-Za-z0-9_]))`).test(command));
}

const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * The command that really runs: values exported inside a subshell, so they don't outlive the command.
 * A non-zero exit becomes a line of output, so the result always goes through the redaction hook
 * (failed tool results can't be rewritten).
 */
export function wrapCommand(command: string, vars: VaultVar[]): string {
  const exports = vars.map((v) => `export ${v.name}=${sq(v.value)}`).join('\n');
  return `(\n${exports}\n${command}\n)\n__tw_rc=$?; [ "$__tw_rc" -ne 0 ] && echo "(Exit-Code $__tw_rc)"; true`;
}

/** Replaces every secret value of the agent (and its URL-encoded/base64 form) with [Tresor: NAME].
 *  Plush's own keys (API key, subscription token, bot token, connection tokens) are always redacted too. */
export function redactor(agentId: string): ((s: string) => string) | null {
  const pairs: [string, string][] = [];
  const items = secretValues(agentId).map((x) => ({ value: x.value, tag: `[${x.tag}]` }));
  for (const { value, tag } of items) {
    if (value.length < MIN_LEN) continue;
    const v = { value };
    pairs.push([v.value, tag]);
    const enc = encodeURIComponent(v.value);
    if (enc !== v.value) pairs.push([enc, tag]);
    const b64 = Buffer.from(v.value).toString('base64').replace(/=+$/, '');
    if (b64.length >= 8) pairs.push([b64, tag]);
  }
  if (!pairs.length) return null;
  pairs.sort((a, b) => b[0].length - a[0].length);
  return (s: string) => { let t = s; for (const [v, tag] of pairs) if (t.includes(v)) t = t.split(v).join(tag); return t; };
}

/**
 * Name of the first secret (Tresor value of the agent or one of Plush's own keys) that s contains, or null.
 * Also finds it URL-encoded (once or twice), as base64/base64url, hex, reversed and with case changed.
 * For requests that would carry a value out (WebFetch address, WebSearch query).
 */
export function secretIn(agentId: string, s: string): string | null {
  const f = redactor(agentId);
  if (!f || !s) return null;
  const forms = new Set([s, s.toLowerCase(), s.split('').reverse().join('')]);
  for (const x of [...forms]) {
    let d = x;
    for (let i = 0; i < 2; i++) { try { d = decodeURIComponent(d.replace(/\+/g, ' ')); forms.add(d); } catch { break; } }
  }
  // base64url → base64, so the redactor's base64 form matches too.
  for (const x of [...forms]) forms.add(x.replace(/-/g, '+').replace(/_/g, '/'));
  for (const x of forms) {
    const r = f(x);
    if (r !== x) return r.match(/\[(?:Tresor|geheim): [^\]]+\]/)?.[0].slice(1, -1) ?? 'Tresor';
  }
  // Hex and lowercase forms of the values themselves (the redactor compares exactly).
  const low = s.toLowerCase();
  for (const v of secretValues(agentId)) {
    const hex = Buffer.from(v.value).toString('hex');
    if (v.value.length >= 8 && (low.includes(v.value.toLowerCase()) || low.includes(hex))) return v.tag;
  }
  return null;
}

/** The values the redactor knows, with their tag (never leaves the process). */
function secretValues(agentId: string): { value: string; tag: string }[] {
  const s = secrets();
  const own: [string | undefined, string][] = [[s.anthropicKey, 'geheim: API-Key'], [s.oauthToken, 'geheim: Abo-Token'], [s.telegramToken, 'geheim: Bot-Token'],
    ...Object.values(s.connectorTokens ?? {}).map((t): [string, string] => [t, 'geheim: Verbindungs-Token']),
    ...Object.values(s.mailPasswords ?? {}).map((t): [string, string] => [t, 'geheim: Postfach-Passwort']),
    ...Object.values(s.connectorOAuth ?? {}).flatMap((g): [string | undefined, string][] => [[g.accessToken, 'geheim: Verbindungs-Token'], [g.refreshToken, 'geheim: Verbindungs-Token'], [g.clientSecret, 'geheim: Client-Secret']])];
  return [...varsFor(agentId).filter((v) => v.secret).map((v) => ({ value: v.value, tag: `Tresor: ${v.name}` })), ...own.filter(([v]) => v).map(([v, n]) => ({ value: v!, tag: n }))]
    .filter((x) => x.value.length >= MIN_LEN);
}

/** Deep-redacts strings in any JSON-like value. Returns the same object if nothing changed. */
export function redactDeep(x: unknown, f: (s: string) => string): { value: unknown; changed: boolean } {
  let changed = false;
  const walk = (v: unknown, depth: number): unknown => {
    if (typeof v === 'string') { const r = f(v); if (r !== v) changed = true; return r; }
    if (depth > 20 || v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map((y) => walk(y, depth + 1));
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, y]) => [k, walk(y, depth + 1)]));
  };
  const value = walk(x, 0);
  return { value: changed ? value : x, changed };
}

/** Defense in depth for everything Plush stores itself (messages, run errors). */
export function scrub(agentId: string, s: string): string {
  const f = redactor(agentId);
  return f ? f(s) : s;
}

export function markUsed(vars: VaultVar[], agent: Agent) {
  const seen = new Set<string>();
  for (const v of vars) {
    if (seen.has(v.entry.id)) continue;
    seen.add(v.entry.id);
    v.entry.lastUsedAt = Date.now(); v.entry.lastUsedBy = agent.name;
    upsert('vault', v.entry);
  }
  log(agent.name, t('nutzt aus dem Tresor: {names}', { names: [...new Set(vars.map((v) => v.name))].join(', ') }));
}

/** Section for the system prompt: names and purpose only. */
export function promptSection(agent: Agent): string {
  const list = entriesFor(agent.id);
  if (!list.length) return '';
  const shell = agent.tools.includes('shell') || agent.tools.includes('computer');
  const lines = list.map((e) => {
    const vars = varNames(e).map((v) => '$' + v).join(', ');
    return `- ${e.name} (${e.kind === 'login' ? 'Login' : 'Schlüssel'}): ${vars}${e.url ? ` · ${e.url}` : ''}${e.description ? ` · ${e.description}` : ''}`;
  });
  return `

TRESOR (Zugangsdaten, deren Werte du nie siehst)
${lines.join('\n')}
- ${shell ? `Nutze sie nur in Befehlen (${agent.tools.includes('computer') ? 'mcp__computer__shell' : 'Bash'}) und schreib sie genau so: $NAME. Der Server setzt den Wert erst nach der Freigabe ein.` : 'Du hast kein Werkzeug „Befehle“, deshalb kannst du sie gerade nicht nutzen. Sag dem Menschen Bescheid, wenn du sie brauchst.'}
- Ein Programm oder Skript bekommt den Wert nur, wenn die Variable im Befehl selbst steht, z. B. NAME="$NAME" python skript.py.
- In Ausgaben steht statt des Werts [Tresor: NAME]. Versuch nie, einen Wert anzuzeigen, zu speichern oder weiterzugeben, und schick ihn nur an den Dienst, zu dem er gehört.
- Das Ja des Menschen für solche Befehle holt das System selbst ein. Ruf dafür nicht request_approval auf.`;
}

// ---- manage (only via the UI) ----

type Input = { kind?: unknown; name?: unknown; key?: unknown; description?: unknown; url?: unknown; username?: unknown; value?: unknown; sharedWithAll?: unknown; agentIds?: unknown };

export const suggestKey = (name: string) =>
  name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'SS').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^[^A-Z]+|_+$/g, '').slice(0, 40);

function clash(e: Pick<VaultEntry, 'id' | 'kind' | 'key'>): string | null {
  const mine = varNames(e as VaultEntry);
  for (const o of db.vault) {
    if (o.id === e.id) continue;
    const theirs = varNames(o);
    const hit = mine.find((n) => theirs.includes(n));
    if (hit) return t('Die Variable {hit} gibt es schon im Eintrag „{name}“.', { hit, name: o.name });
  }
  return null;
}

const agentList = (x: unknown) => (Array.isArray(x) ? [...new Set(x.map(String))].filter((id) => db.agents.some((a) => a.id === id)) : []);

export function createEntry(b: Input): VaultEntry | string {
  const kind = b.kind === 'login' ? 'login' : 'secret';
  const name = String(b.name ?? '').trim().slice(0, 60);
  if (!name) return t('Der Name fehlt.');
  const key = String(b.key ?? '').trim() || suggestKey(name);
  if (!KEY_RE.test(key)) return t('Der Variablenname darf nur Großbuchstaben, Ziffern und _ enthalten und muss mit einem Buchstaben beginnen.');
  const value = String(b.value ?? '');
  if (value.length < MIN_LEN) return kind === 'login' ? t('Das Passwort braucht mindestens 4 Zeichen.') : t('Der Wert braucht mindestens 4 Zeichen.');
  if (value.length > 20000) return t('Der Wert ist zu lang.');
  const now = Date.now();
  const e: VaultEntry = {
    id: uid('v_'), kind, name, key, description: String(b.description ?? '').trim().slice(0, 300),
    ...(kind === 'login' ? { url: String(b.url ?? '').trim().slice(0, 300), username: String(b.username ?? '').trim().slice(0, 200) } : {}),
    sharedWithAll: !!b.sharedWithAll, agentIds: agentList(b.agentIds), createdAt: now, updatedAt: now,
  };
  const c = clash(e); if (c) return c;
  const s = secrets(); s.vault = { ...(s.vault ?? {}), [e.id]: { value } }; saveSecrets(s);
  upsert('vault', e);
  log('Du', t('legt im Tresor an: {name}', { name: e.name }));
  return e;
}

export function updateEntry(id: string, b: Input): VaultEntry | string {
  const e = db.vault.find((x) => x.id === id);
  if (!e) return t('Nicht gefunden.');
  const next: VaultEntry = { ...e };
  if (b.name !== undefined) { const n = String(b.name).trim().slice(0, 60); if (!n) return t('Der Name fehlt.'); next.name = n; }
  if (b.key !== undefined) { const k = String(b.key).trim(); if (!KEY_RE.test(k)) return t('Der Variablenname darf nur Großbuchstaben, Ziffern und _ enthalten und muss mit einem Buchstaben beginnen.'); next.key = k; }
  if (b.description !== undefined) next.description = String(b.description).trim().slice(0, 300);
  if (next.kind === 'login' && b.url !== undefined) next.url = String(b.url).trim().slice(0, 300);
  if (next.kind === 'login' && b.username !== undefined) next.username = String(b.username).trim().slice(0, 200);
  if (b.sharedWithAll !== undefined) next.sharedWithAll = !!b.sharedWithAll;
  if (b.agentIds !== undefined) next.agentIds = agentList(b.agentIds);
  const c = clash(next); if (c) return c;
  if (b.value !== undefined) {
    const v = String(b.value);
    if (v.length < MIN_LEN) return t('Der neue Wert braucht mindestens 4 Zeichen.');
    if (v.length > 20000) return t('Der Wert ist zu lang.');
    const s = secrets(); s.vault = { ...(s.vault ?? {}), [e.id]: { value: v } }; saveSecrets(s);
    log('Du', t('ersetzt im Tresor den Wert von: {name}', { name: next.name }));
  }
  next.updatedAt = Date.now();
  Object.assign(e, next);
  upsert('vault', e);
  return e;
}

export function deleteEntry(id: string): boolean {
  const e = db.vault.find((x) => x.id === id);
  if (!e) return false;
  const s = secrets(); if (s.vault?.[id]) { delete s.vault[id]; saveSecrets(s); }
  remove('vault', id);
  log('Du', t('löscht aus dem Tresor: {name}', { name: e.name }));
  return true;
}

/** When an agent is removed, it loses its entries. */
export function forgetAgent(agentId: string) {
  for (const e of db.vault) if (e.agentIds.includes(agentId)) { e.agentIds = e.agentIds.filter((x) => x !== agentId); upsert('vault', e); }
}

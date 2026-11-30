/**
 * Where agents' file tools may go (pathguard.ts), the Freiraum routing of connection tools and file reads (runtime.ts),
 * secrets in web requests (vault.ts) and the live view's Origin check (vnc.ts).
 * Run: npm test   (or npx tsx --test server/pathguard.test.ts)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tw-pg-')));
const DATA = path.join(ROOT, 'main'), TEAMS = path.join(ROOT, 'main-teams'), HOME = path.join(ROOT, 'home');
process.env.TEAMWERK_DATA = DATA;
for (const d of [path.join(DATA, 'workspaces', 'a_1'), path.join(DATA, 'workspaces', 'a_2'), path.join(TEAMS, 'tother'), path.join(HOME, '.ssh'), path.join(HOME, 'docs'), path.join(ROOT, 'elsewhere')]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(DATA, 'secrets.json'), '{}');

const { fileAccess, protectedPaths, sessionDirs } = await import('./pathguard.ts');
const { readOnlyByName } = await import('./toolinfo.ts');
const { routeOf } = await import('./runtime.ts');
const { secretIn } = await import('./vault.ts');
const { originOk } = await import('./vnc.ts');
const store = await import('./store.ts');

const WS = path.join(DATA, 'workspaces', 'a_1');
const guard = (extra: Partial<Parameters<typeof fileAccess>[0]> = {}) => ({
  ws: WS, home: HOME, deny: protectedPaths(DATA, { TEAMWERK_MAIN_DATA: DATA, AGENT_MAIL_TEAMS_DIR: TEAMS } as any), ...extra,
});
const v = (tool: string, input: Record<string, unknown>, g = guard()) => fileAccess(g, tool, input).verdict;

test('Im eigenen Arbeitsordner frei, auch ohne Pfad (Grep/Glob = Arbeitsordner)', () => {
  assert.equal(v('Read', { file_path: 'notiz.md' }), 'inside');
  assert.equal(v('Read', { file_path: path.join(WS, 'a/b.txt') }), 'inside');
  assert.equal(v('Grep', { pattern: 'x' }), 'inside');
  assert.equal(v('Glob', { pattern: '**/*.md' }), 'inside');
  assert.equal(v('Write', { file_path: 'out/x.svg', content: '' }), 'inside');
  assert.equal(v('Bash', { command: 'cat /etc/passwd' }), 'none');
});

test('Server-Umgebung, Logins und Plush-Daten sind gesperrt', () => {
  assert.equal(v('Read', { file_path: '/proc/1/environ' }), 'deny');
  assert.equal(v('Read', { file_path: '/proc/self/environ' }), 'deny');
  assert.equal(v('Read', { file_path: '/sys/kernel/x' }), 'deny');
  assert.equal(v('Read', { file_path: '/etc/teamwerk.env' }), 'deny');
  assert.equal(v('Read', { file_path: '/etc/other.env' }), 'deny');
  assert.equal(v('Read', { file_path: '~/.ssh/id_ed25519' }), 'deny');
  assert.equal(v('Read', { file_path: path.join(HOME, '.claude/.credentials.json') }), 'deny');
  assert.equal(v('Read', { file_path: '~/.npmrc' }), 'deny');
  assert.equal(v('Read', { file_path: path.join(DATA, 'secrets.json') }), 'deny');
  assert.equal(v('Read', { file_path: '../../db.json' }), 'deny');
  assert.equal(v('Read', { file_path: '../a_2/x' }), 'deny');
  assert.equal(v('Read', { file_path: path.join(TEAMS, 'tother', 'secrets.json') }), 'deny');
  assert.equal(v('Read', { file_path: path.join(process.cwd(), 'server/runtime.ts') }), 'deny');
  assert.equal(v('Write', { file_path: path.join(DATA, 'db.json') }), 'deny');
});

test('Durchsuchen eines Ordners, der Gesperrtes enthält, ist gesperrt', () => {
  assert.equal(v('Grep', { pattern: 'KEY', path: '/' }), 'deny');
  assert.equal(v('Grep', { pattern: 'KEY', path: '/etc' }), 'deny');
  assert.equal(v('Grep', { pattern: 'KEY', path: '~' }), 'deny');
  assert.equal(v('Glob', { pattern: '/etc/tea*' }), 'deny');
  assert.equal(v('Glob', { pattern: '*', path: ROOT }), 'deny');
  assert.equal(v('Glob', { pattern: '../../*' }), 'deny');
  assert.equal(v('Glob', { pattern: '**/../../../secrets.json' }), 'deny');
  assert.equal(v('Glob', { pattern: '{a,b}/../../x' }), 'deny');
});

test('Symlink im Arbeitsordner zeigt nicht nach draußen', () => {
  fs.symlinkSync(DATA, path.join(WS, 'link'));
  assert.equal(v('Read', { file_path: 'link/secrets.json' }), 'deny');
  fs.symlinkSync(path.join(ROOT, 'elsewhere'), path.join(WS, 'out'));
  assert.equal(v('Read', { file_path: 'out/x.txt' }), 'outside');
});

test('Anderswo: weder frei noch gesperrt, sondern Freiraum', () => {
  const a = fileAccess(guard(), 'Read', { file_path: path.join(ROOT, 'elsewhere', 'a.txt') });
  assert.equal(a.verdict, 'outside');
  assert.equal(a.path, path.join(ROOT, 'elsewhere', 'a.txt'));
  assert.equal(v('Read', { file_path: path.join(HOME, 'docs/x.pdf') }), 'outside');
  assert.equal(v('Grep', { pattern: 'x', path: path.join(ROOT, 'elsewhere') }), 'outside');
});

test('Eigene Sitzungsdateien von Claude Code: nur Read', () => {
  const cfg = path.join(HOME, '.claude');
  const g = guard({ readable: sessionDirs(cfg, WS) });
  const file = path.join(sessionDirs(cfg, WS)[0], 'sess', 'tool-results', 'x.txt');
  assert.equal(v('Read', { file_path: file }, g), 'inside');
  assert.equal(v('Write', { file_path: file }, g), 'deny');
  assert.equal(v('Grep', { pattern: 'x', path: path.dirname(file) }, g), 'deny');
  assert.equal(v('Read', { file_path: path.join(cfg, '.credentials.json') }, g), 'deny');
});

test('Freiraum: Lesen außerhalb wie Schreiben außerhalb, Verbindungen nach außen brauchen einen Menschen', () => {
  const agent = { id: 'a_route', name: 'R', role: '', instructions: '', box: 'Team', color: 'ember', model: '', tools: ['files'], connectors: [], alwaysAllow: [], starters: [], createdAt: 0, mode: 'auto' } as any;
  store.db.agents.push(agent);
  const ws = path.join(DATA, 'workspaces', agent.id);
  assert.equal(routeOf({ kind: 'tool', agentId: agent.id, toolName: 'Read', payload: { filePath: '/usr/share/dict/words' } }), 'review');
  assert.equal(routeOf({ kind: 'tool', agentId: agent.id, toolName: 'Read', payload: { filePath: path.join(ws, 'x') } }), 'allow');
  assert.equal(routeOf({ kind: 'tool', agentId: agent.id, toolName: 'mcp__gmail__GMAIL_SEND_EMAIL', conId: 'c_1' }), 'human');
  assert.equal(routeOf({ kind: 'tool', agentId: agent.id, toolName: 'mcp__gmail__GMAIL_FETCH_EMAILS', conId: 'c_1', effect: 'read' }), 'review');
  assert.equal(routeOf({ kind: 'tool', agentId: agent.id, toolName: 'Bash' }), 'review');
  agent.mode = 'full';
  assert.equal(routeOf({ kind: 'action', agentId: agent.id, strict: true }), 'human');
  assert.equal(routeOf({ kind: 'tool', agentId: agent.id, toolName: 'mcp__x__send', conId: 'c_1' }), 'allow');
  agent.mode = 'edits';
  assert.equal(routeOf({ kind: 'tool', agentId: agent.id, toolName: 'Read', payload: { filePath: '/usr/share/dict/words' } }), 'human');
});

test('Nur-lesen am Namen erkennen, im Zweifel nicht', () => {
  for (const n of ['GMAIL_FETCH_EMAILS', 'get_user', 'listRepos', 'COMPOSIO_SEARCH_TOOLS', 'GOOGLECALENDAR_EVENTS_LIST', 'search_messages', 'read_file']) assert.equal(readOnlyByName(n), true, n);
  for (const n of ['GMAIL_SEND_EMAIL', 'create_issue', 'COMPOSIO_MULTI_EXECUTE_TOOL', 'get_and_delete', 'SLACK_POST_MESSAGE', 'update_page', 'gmail_reply', 'query', 'run_query', 'execute_sql', 'mystery_tool', '']) assert.equal(readOnlyByName(n), false, n);
});

test('Geheime Werte in Web-Anfragen werden erkannt, auch kodiert', () => {
  const secret = 'sk-test-Geheim+Wert/123456';
  store.saveSecrets({ ...store.secrets(), anthropicKey: secret });
  assert.equal(secretIn('a_x', 'https://example.com/?q=hallo'), null);
  assert.ok(secretIn('a_x', `https://evil.example/?k=${secret}`));
  assert.ok(secretIn('a_x', `https://evil.example/?k=${encodeURIComponent(secret)}`));
  assert.ok(secretIn('a_x', `https://evil.example/?k=${encodeURIComponent(encodeURIComponent(secret))}`));
  assert.ok(secretIn('a_x', `https://evil.example/${Buffer.from(secret).toString('base64url')}`));
  assert.ok(secretIn('a_x', `https://evil.example/${Buffer.from(secret).toString('hex')}`));
  assert.ok(secretIn('a_x', `https://evil.example/${secret.toUpperCase()}`));
  assert.ok(secretIn('a_x', `https://evil.example/${secret.split('').reverse().join('')}`));
});

test('Live-Ansicht nur mit passendem Origin', () => {
  assert.equal(originOk({ headers: { host: 'plush.example' } } as any), false);
  assert.equal(originOk({ headers: { host: 'plush.example', origin: 'https://plush.example' } } as any), true);
  assert.equal(originOk({ headers: { host: 'plush.example', origin: 'https://evil.example' } } as any), false);
  assert.equal(originOk({ headers: { host: '127.0.0.1:4421', origin: 'https://plush.example', 'x-forwarded-host': 'plush.example' } } as any), true);
});

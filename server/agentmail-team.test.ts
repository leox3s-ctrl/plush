/**
 * Agenten-Mail in einem weiteren Team (TEAMWERK_TENANT) und die Verteilung im Gateway (server/mailroute.ts).
 * Ausführen: npm test   (bzw. npx tsx --test server/agentmail-team.test.ts)
 */
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-amt-'));
const MAIN = path.join(ROOT, 'main'), TEAMS = path.join(ROOT, 'teams'), ME = path.join(TEAMS, 'tabc123');
for (const d of [MAIN, ME, path.join(TEAMS, 'tother9')]) fs.mkdirSync(d, { recursive: true });
const writeDb = (dir: string, d: any) => fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify(d));
writeDb(MAIN, { settings: {}, agents: [{ name: 'Lisa', mailName: 'lisa' }, { name: 'Lead-Recherche', mailName: 'lead.recherche' }] });
writeDb(path.join(TEAMS, 'tother9'), { settings: { mailTeam: 'baeckerei-mayer' }, agents: [{ name: 'Lisa', mailName: 'lisa' }] });

Object.assign(process.env, {
  TEAMWERK_DATA: ME, TEAMWERK_TENANT: 'tabc123', TEAMWERK_MAIN_DATA: MAIN, AGENT_MAIL_TEAMS_DIR: TEAMS,
  RESEND_API_KEY: 're_test', AGENT_MAIL_DOMAIN: 'agents.example.de', RESEND_WEBHOOK_SECRET: 'whsec_dGVzdA==', AGENT_MAIL_DAILY: '2',
});
const realFetch = globalThis.fetch;
let posts = 0;
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = String(input);
  if (init.method === 'POST' && url.endsWith('/emails')) { posts++; return new Response('{"id":"out"}', { status: 200 }); }
  if (url.includes('/emails/receiving/')) return new Response(JSON.stringify({ from: 'max@kunde.de', to: ['x'], subject: 'Hallo', text: 'Hi', headers: {}, message_id: `<${url.split('/').pop()}@k>` }), { status: 200 });
  return new Response('{}', { status: 404 });
}) as typeof fetch;
after(() => { globalThis.fetch = realFetch; fs.rmSync(ROOT, { recursive: true, force: true }); });

const store = await import('./store.ts');
const am = await import('./agentmail.ts');
const { mailOwners, mailTargets } = await import('./mailroute.ts');
const { db } = store;

beforeEach(() => { delete db.settings.mailTeam; db.settings.workspace = 'Teamwerk'; for (const a of db.agents) delete a.mailName; });

test('Kürzel: erst mit Firmennamen, Umlaute umgeschrieben, nie doppelt mit anderen Teams', () => {
  assert.equal(am.agentMailSuffix(), '', 'ohne Firmennamen noch keine Adressen');
  db.settings.workspace = 'Bäckerei Mayer';
  assert.equal(am.teamSlug(), 'baeckerei-mayer-2', 'baeckerei-mayer hat schon ein anderes Team');
  assert.equal(am.agentMailSuffix(), '.baeckerei-mayer-2@agents.example.de');
  db.settings.workspace = 'Ganz Anders GmbH';
  assert.equal(am.teamSlug(), 'baeckerei-mayer-2', 'einmal vergeben, bleibt es');
});

test('Kürzel: nicht gleich dem Ende einer Adresse im Haupt-Team, ohne Namen aus der Kennung', () => {
  db.settings.workspace = 'Recherche';
  assert.equal(am.teamSlug(), 'recherche-2', 'lead.recherche@ gibt es im Haupt-Team');
  delete db.settings.mailTeam; db.settings.workspace = 'Mein Team';
  assert.equal(am.teamSlug(), '');
  assert.equal(am.teamSlug(true), 'team-c123');
});

test('Eingang: nur Adressen mit dem eigenen Kürzel wecken einen Agenten', async () => {
  db.settings.workspace = 'Schmidt & Söhne';
  am.ensureMailNames();
  const agent = db.agents[0];
  const mine = `${agent.mailName}.schmidt-soehne@agents.example.de`;
  assert.equal(am.addressOf(agent), mine);
  const evt = (id: string, to: string) => ({ type: 'email.received', data: { email_id: id, from: 'max@kunde.de', to: [to], attachments: [] } });
  assert.equal((await am.receive(evt('e1', `${agent.mailName}@agents.example.de`), () => ME)).length, 0, 'Adresse des Haupt-Teams');
  assert.equal((await am.receive(evt('e2', `${agent.mailName}.baeckerei-mayer@agents.example.de`), () => ME)).length, 0, 'Adresse eines anderen Teams');
  const w = await am.receive(evt('e3', mine), () => ME);
  assert.equal(w.length, 1);
  assert.match(w[0].prompt, new RegExp(mine.replace(/\./g, '\\.')));
});

test('Senden: Tageslimit pro Team', async () => {
  db.settings.workspace = 'Limit KG';
  const hooks = { threadId: 'x', resolve: () => null, approveSend: async () => ({ ok: true }) };
  const a = db.agents[0];
  const before = posts;
  const sentToday = am.mailsOf(a.id).filter((m) => m.dir === 'out').length;
  for (let i = sentToday; i < 2; i++) assert.equal(typeof await am.sendAgentMail(a, { an: 'x@y.de', betreff: 'Test', text: 'Hi' }, hooks), 'object');
  assert.match(String(await am.sendAgentMail(a, { an: 'x@y.de', betreff: 'Test', text: 'Hi' }, hooks)), /Mehr als 2 am Tag/);
  assert.equal(posts - before, 2 - sentToday);
});

test('Gateway: Mail geht an das Team, dem die Adresse gehört, sonst ans Haupt-Team', () => {
  writeDb(ME, { settings: { mailTeam: 'schmidt-soehne' }, agents: [{ mailName: 'lisa' }] });
  const owners = mailOwners([{ id: '', data: MAIN }, { id: 'tother9', data: path.join(TEAMS, 'tother9') }, { id: 'tabc123', data: ME }], 'agents.example.de');
  assert.equal(owners.get('lisa@agents.example.de'), '');
  assert.equal(owners.get('lisa.baeckerei-mayer@agents.example.de'), 'tother9');
  assert.equal(owners.get('lisa.schmidt-soehne@agents.example.de'), 'tabc123');
  const body = (to: string[], cc: string[] = []) => JSON.stringify({ type: 'email.received', data: { to, cc } });
  assert.deepEqual(mailTargets(body(['Lisa <lisa.schmidt-soehne@agents.example.de>']), owners), ['tabc123']);
  assert.deepEqual(mailTargets(body(['lisa@agents.example.de'], ['lisa.baeckerei-mayer@agents.example.de']), owners).sort(), ['', 'tother9']);
  assert.deepEqual(mailTargets(body(['wer@agents.example.de']), owners), ['']);
  assert.deepEqual(mailTargets('kein json', owners), ['']);
});

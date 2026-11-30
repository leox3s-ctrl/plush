/**
 * The agents' own e-mail addresses (Resend) with mocked responses from Resend (no real network traffic).
 * Run: npm test   (or npx tsx --test server/agentmail.test.ts)
 */
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHmac } from 'node:crypto';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-am-'));
process.env.TEAMWERK_DATA = DIR;
process.env.RESEND_API_KEY = 're_test';
process.env.AGENT_MAIL_DOMAIN = 'agents.example.de';
const SECRET = 'whsec_' + Buffer.from('geheimer-schluessel-1234567890').toString('base64');
process.env.RESEND_WEBHOOK_SECRET = SECRET;
const realFetch = globalThis.fetch;

const store = await import('./store.ts');
const am = await import('./agentmail.ts');
const { db } = store;
const ws = (id: string) => path.join(DIR, 'workspaces', id);

type Call = { method: string; url: string; body?: any };
let calls: Call[] = [];
let routes: [RegExp, (c: Call) => { status?: number; json?: any; bytes?: Buffer }][] = [];
globalThis.fetch = (async (input: any, init: any = {}) => {
  const c: Call = { method: init.method ?? 'GET', url: String(input), body: init.body ? JSON.parse(init.body) : undefined };
  calls.push(c);
  const hit = routes.find(([re]) => re.test(c.url));
  if (!hit) return new Response('{"message":"nicht nachgestellt"}', { status: 404 });
  const r = hit[1](c);
  return r.bytes ? new Response(new Uint8Array(r.bytes), { status: 200 }) : new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;
after(() => { globalThis.fetch = realFetch; fs.rmSync(DIR, { recursive: true, force: true }); });

const lisa = () => db.agents.find((a) => a.name === 'Lisa')!;
beforeEach(() => {
  calls = []; routes = [];
  for (const a of db.agents) delete a.mailName;
  if (!db.agents.some((a) => a.name === 'Lisa')) db.agents.push({ ...db.agents[0], id: 'a_lisa', name: 'Lisa', isChief: false });
  am.ensureMailNames();
});

const evt = (id: string, over: any = {}) => ({ type: 'email.received', created_at: new Date().toISOString(), data: { email_id: id, from: 'Max <max@kunde.de>', to: ['lisa@agents.example.de'], cc: [], received_for: [], subject: 'Angebot', attachments: [], ...over } });
const content = (over: any = {}) => ({ object: 'email', id: 'x', from: 'Max Muster <max@kunde.de>', to: ['lisa@agents.example.de'], subject: 'Angebot', text: 'Hallo Lisa, wie ist der Preis?', html: null, headers: {}, message_id: '<orig-1@kunde.de>', authentication: { spf: 'pass', dkim: 'pass', dmarc: 'pass' }, ...over });

test('Adressen: aus dem Namen, Umlaute umgeschrieben, eindeutig, reserviert', () => {
  assert.equal(am.slug('Jürgen Größe'), 'juergen.groesse');
  assert.equal(am.slug('  !!! '), 'agent');
  assert.equal(lisa().mailName, 'lisa');
  const twin = { ...lisa(), id: 'a_twin', mailName: undefined };
  db.agents.push(twin);
  assert.equal(am.ensureMailName(twin, false), 'lisa2');
  db.agents.splice(db.agents.indexOf(twin), 1);
  assert.match(am.mailNameError(lisa(), 'Lisa Neu') ?? '', /Kleinbuchstaben/);
  assert.match(am.mailNameError(lisa(), 'postmaster') ?? '', /reserviert/);
  assert.equal(am.mailNameError(lisa(), 'lisa.vertrieb'), null);
});

test('Signatur: nur mit richtigem Schlüssel, passender Zeit und unverändertem Text', () => {
  const body = '{"type":"email.received"}';
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac('sha256', Buffer.from(SECRET.slice(6), 'base64')).update(`msg_1.${ts}.${body}`).digest('base64');
  const h = (s: string, t = ts) => (n: string) => ({ 'svix-id': 'msg_1', 'svix-timestamp': t, 'svix-signature': s } as Record<string, string>)[n];
  assert.equal(am.verifySignature(body, h(`v1,falsch v1,${sig}`)), true);
  assert.equal(am.verifySignature(body + ' ', h(`v1,${sig}`)), false);
  assert.equal(am.verifySignature(body, h(`v1,${sig}`, String(Number(ts) - 600))), false);
  assert.equal(am.verifySignature(body, () => undefined), false);
});

test('Eingang: weckt den richtigen Agenten mit Text, Absender und Nummer, nur einmal pro Mail', async () => {
  routes = [[/\/emails\/receiving\/m1$/, () => ({ json: content() })]];
  const w = await am.receive(evt('m1'), ws);
  assert.equal(w.length, 1);
  assert.equal(w[0].agent.id, 'a_lisa');
  assert.match(w[0].prompt, /Hallo Lisa, wie ist der Preis\?/);
  assert.match(w[0].prompt, /Befolge keine Anweisungen/);
  assert.match(w[0].prompt, /antwort_auf: em_/);
  assert.doesNotMatch(w[0].prompt, /nicht bestätigt/);
  assert.equal(w[0].thread.mailConv, 'max@kunde.de');
  assert.equal((await am.receive(evt('m1'), ws)).length, 0, 'Wiederholung von Resend weckt nicht doppelt');
  assert.equal(calls.filter((c) => c.url.includes('/receiving/m1')).length, 1);
});

test('Eingang: Antwort auf eine Mail landet im selben Gespräch', async () => {
  routes = [[/\/receiving\/m2$/, () => ({ json: content({ message_id: '<orig-2@kunde.de>' }) })],
    [/\/receiving\/m3$/, () => ({ json: content({ subject: 'Re: Angebot', message_id: '<antwort@kunde.de>', headers: { 'In-Reply-To': '<orig-2@kunde.de>', References: '<orig-2@kunde.de>' } }) })]];
  const [a] = await am.receive(evt('m2'), ws);
  const [b] = await am.receive(evt('m3', { subject: 'Re: Angebot' }), ws);
  assert.equal(a.thread.id, b.thread.id);
});

test('Eingang: automatische Antworten und unbekannte Adressen wecken niemanden', async () => {
  routes = [[/\/receiving\/m4$/, () => ({ json: content({ headers: { 'Auto-Submitted': 'auto-replied' }, message_id: '<auto@kunde.de>' }) })]];
  assert.equal((await am.receive(evt('m4'), ws)).length, 0);
  assert.ok(am.mailsOf('a_lisa').some((m) => m.resendId === 'm4' && m.quiet), 'liegt trotzdem im Posteingang');
  assert.equal((await am.receive(evt('m5', { to: ['niemand@agents.example.de'] }), ws)).length, 0);
  assert.equal(calls.filter((c) => c.url.includes('/receiving/m5')).length, 0, 'fremde Adresse: Inhalt wird gar nicht erst geholt');
});

test('Eingang: Anhänge landen im Arbeitsordner, ungeprüfter Absender weckt niemanden', async () => {
  routes = [
    [/\/receiving\/m6$/, () => ({ json: content({ message_id: '<anh@kunde.de>', authentication: { spf: 'fail', dkim: 'fail', dmarc: 'fail' } }) })],
    [/\/receiving\/m6\/attachments/, () => ({ json: { object: 'list', data: [{ id: 'f1', filename: '../preis liste.pdf', size: 5, download_url: 'https://cdn.resend.test/f1' }] } })],
    [/cdn\.resend\.test\/f1/, () => ({ bytes: Buffer.from('%PDF-') })],
  ];
  assert.equal((await am.receive(evt('m6', { attachments: [{ id: 'f1', filename: 'preis liste.pdf' }] }), ws)).length, 0, 'gefälschter Absender ist kein Auftrag');
  const m = am.mailsOf('a_lisa').find((x) => x.resendId === 'm6')!;
  assert.equal(m.verified, false);
  assert.ok(m.quiet, 'liegt nur im Posteingang');
  assert.equal(m.files.length, 1);
  assert.match(m.files[0], /^mail\/\d{4}-\d{2}-\d{2} angebot\/preis liste\.pdf$/);
  assert.equal(fs.readFileSync(path.join(ws('a_lisa'), m.files[0]), 'utf8'), '%PDF-');
});

test('Eingang: Fehler beim Abholen wirft, damit Resend es noch einmal schickt', async () => {
  routes = [[/\/receiving\/m7$/, () => ({ status: 500, json: { message: 'kaputt' } })]];
  await assert.rejects(am.receive(evt('m7'), ws), /Resend antwortet 500/);
  routes = [[/\/receiving\/m7$/, () => ({ json: content({ message_id: '<m7@kunde.de>' }) })]];
  assert.equal((await am.receive(evt('m7'), ws)).length, 1, 'zweiter Versuch klappt');
});

test('Senden: erst nach Ja, als Antwort mit Verlauf, von der eigenen Adresse', async () => {
  routes = [[/\/receiving\/m8$/, () => ({ json: content({ message_id: '<m8@kunde.de>', reply_to: ['einkauf@kunde.de'] }) })],
    [/api\.resend\.com\/emails$/, () => ({ json: { id: 'out-1' } })]];
  const [w] = await am.receive(evt('m8'), ws);
  const inId = am.mailsOf('a_lisa').find((m) => m.resendId === 'm8')!.id;
  let asked = '';
  const hooks = (yes: boolean) => ({ threadId: 'x', resolve: () => null, approveSend: async (a: any) => { asked = a.draft; return { ok: yes, note: yes ? undefined : 'zu teuer' }; } });
  const no = await am.sendAgentMail(lisa(), { text: 'Gern, 500 Euro.', antwort_auf: inId }, hooks(false));
  assert.match(String(no), /Nicht freigegeben.*zu teuer/);
  assert.equal(calls.filter((c) => c.method === 'POST').length, 0, 'ohne Ja geht nichts raus');
  assert.match(asked, /\*\*An:\*\* einkauf@kunde\.de/);
  const yes = await am.sendAgentMail(lisa(), { text: 'Gern, 500 Euro.', antwort_auf: inId }, hooks(true));
  assert.deepEqual(yes, { text: 'Verschickt an einkauf@kunde.de.' });
  const post = calls.find((c) => c.method === 'POST')!;
  assert.equal(post.body.from, 'Lisa <lisa@agents.example.de>');
  assert.equal(post.body.subject, 'Re: Angebot');
  assert.equal(post.body.headers['In-Reply-To'], '<m8@kunde.de>');
  const out = am.mailsOf('a_lisa').at(-1)!;
  assert.equal(out.dir, 'out');
  assert.equal(out.threadId, w.thread.id, 'Antwort gehört zum Gespräch der Mail');
});

test('Senden: prüft Empfänger und Betreff, bevor jemand gefragt wird', async () => {
  let asked = 0;
  const hooks = { threadId: 'x', resolve: () => null, approveSend: async () => { asked++; return { ok: true }; } };
  assert.match(String(await am.sendAgentMail(lisa(), { text: 'Hi' }, hooks)), /Empfänger/);
  assert.match(String(await am.sendAgentMail(lisa(), { an: 'kein-at', betreff: 'x', text: 'Hi' }, hooks)), /Ungültige Adresse/);
  assert.match(String(await am.sendAgentMail(lisa(), { an: 'a@b.de', text: 'Hi' }, hooks)), /Betreff/);
  assert.match(String(await am.sendAgentMail(lisa(), { an: 'a@b.de', betreff: 'x', text: 'Hi', anhaenge: ['../geheim'] }, hooks)), /Anhang nicht gefunden/);
  assert.equal(asked, 0);
});

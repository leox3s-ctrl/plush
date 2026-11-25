/**
 * Anmeldung beim LinkedIn-Konto (E-Mail, Passwort, Code) mit nachgestellten Antworten von LinkedIn.
 * Ausführen: npm test
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, privateDecrypt, constants } from 'node:crypto';
import { startPasswordLogin, submitLoginCode, confirmAppLogin, challengeForm, LoginError } from './linkedin-login.ts';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PUB = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const SALT = Buffer.alloc(8); SALT.writeBigUInt64BE(1764000000000n);
const PASSWORD = 'Geheim-Passwort-123';

type Call = { method: string; url: string; headers: Record<string, string>; body: any };
let calls: Call[] = [];
type Reply = { status?: number; body?: string; headers?: Record<string, string>; cookies?: string[] };
let routes: [RegExp, Reply | ((c: Call) => Reply)][] = [];
const realFetch = globalThis.fetch;

before(() => {
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const c: Call = { method: init.method ?? 'GET', url: String(input), headers: init.headers ?? {}, body: init.body };
    calls.push(c);
    const hit = routes.find(([re]) => re.test(c.url));
    if (!hit) throw new Error('Unerwartete Anfrage: ' + c.url);
    const r = typeof hit[1] === 'function' ? hit[1](c) : hit[1];
    const h = new Headers(r.headers ?? {});
    for (const ck of r.cookies ?? []) h.append('set-cookie', ck);
    return new Response(r.body ?? '', { status: r.status ?? 200, headers: h });
  }) as any;
});
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => { calls = []; routes = []; });

const flight = (...rows: any[]) => JSON.stringify([rows.map((r, i) => `${i}:${JSON.stringify(r)}`).join('\n')]);
const action = { requestId: 'com.linkedin.sdui.requests.login.authenticate', requestedArguments: {
  payload: { authenticationType: 'AuthenticationType_PASSWORD', isLoginWithProfile: false,
    identifier: { key: 'k-id', namespace: 'MemoryNamespace' }, password: { key: 'k-pw', namespace: 'MemoryNamespace', isEncrypted: true },
    rememberMeOptInCheckboxState: { key: 'k-rm', namespace: 'MemoryNamespace' }, apfc: { key: 'k-apfc', namespace: 'MemoryNamespace' } },
  requestedStateKeys: [] } };
const loginHtml = `<html><body><script id="rehydrate-data">window.__como_rehydration__ = ${flight({ tree: [{ onClick: action }] }, { cfg: { rsaPublicKey: PUB, encryptionSalt: SALT.toString('base64'), tokenTtlMs: 60000 } })}</script></body></html>`;
const loginPage: Reply = { body: loginHtml, headers: { 'content-type': 'text/html', 'x-li-application-version': '0.2.1234', 'x-li-application-instance': 'inst', 'x-li-page-instance-tracking-id': 'dHJhY2s=' }, cookies: ['JSESSIONID="ajax:1111111111111111111"; Path=/', 'bcookie="v=2&x"; Path=/'] };
const goTo = (url: string) => `0:${JSON.stringify({ response: { completionAction: { actions: [{ $type: 'proto.sdui.actions.core.Navigate', value: { content: { url: { urlValue: { url } } } } }] } } })}\n`;
const emailForm = `<html><form id="email-pin-challenge" method="post" action="/checkpoint/challenge/verify">
  <input type="hidden" name="csrfToken" value="ajax:1111111111111111111"><input type="hidden" name="challengeId" value="AQH&amp;x">
  <input type="hidden" name="pageInstance" value="urn:li:page:x"><input name="pin" maxlength="6" autocomplete="one-time-code">
  <input type="checkbox" name="recognizedDevice" value="on" checked></form></html>`;
const feed: Reply = { body: '<html>Feed</html>', headers: { 'content-type': 'text/html' } };

test('Passwort → Code per E-Mail → angemeldet; das Passwort geht nur verschlüsselt raus', async () => {
  routes = [
    [/\/login$/, loginPage],
    [/server-request\?sduiid=com\.linkedin\.sdui\.requests\.login\.authenticate/, { body: goTo('/checkpoint/challenge/AgH123?ut=x') }],
    [/\/checkpoint\/challenge\/AgH123/, { body: emailForm, headers: { 'content-type': 'text/html' } }],
    [/\/checkpoint\/challenge\/verify$/, (c): Reply => String(c.body).includes('pin=123456')
      ? { status: 302, headers: { location: 'https://www.linkedin.com/feed/' }, cookies: ['li_at=AQEDAR-neu; Path=/; Secure', 'JSESSIONID="ajax:2222222222222222222"; Path=/'] }
      : { body: emailForm, headers: { 'content-type': 'text/html' } }],
    [/\/feed\/$/, feed],
  ];
  const s1 = await startPasswordLogin('c1', 'cornelia@example.com', PASSWORD);
  assert.deepEqual(s1, { done: false, need: 'code', via: 'email' });
  const post = calls.find((c) => c.method === 'POST')!;
  assert.ok(!String(post.body).includes(PASSWORD), 'Klartext-Passwort darf nicht rausgehen');
  assert.equal(post.headers['csrf-token'], 'ajax:1111111111111111111');
  assert.equal(post.headers['x-li-application-version'], '0.2.1234');
  const body = JSON.parse(post.body);
  const pw = body.states.find((x: any) => x.key === 'k-pw').value as string;
  const raw = Buffer.from(pw, 'base64url');
  assert.deepEqual([...raw.subarray(0, 2)], [1, 1]);
  const plain = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' }, raw.subarray(2));
  assert.equal(plain.subarray(8).toString(), PASSWORD);
  assert.ok(plain.readBigUInt64BE(0) >= 1764000000000n);
  assert.equal(body.states.find((x: any) => x.key === 'k-id').value, 'cornelia@example.com');

  await assert.rejects(submitLoginCode('c1', '999999'), /Code stimmt nicht/);
  await assert.rejects(submitLoginCode('c1', '12a'), /sechs Ziffern/);
  const s2 = await submitLoginCode('c1', '123 456');
  assert.deepEqual(s2, { done: true, liAt: 'AQEDAR-neu', jsession: 'ajax:2222222222222222222' });
  const verify = calls.filter((c) => c.url.endsWith('/checkpoint/challenge/verify')).pop()!;
  const form = new URLSearchParams(String(verify.body));
  assert.equal(form.get('challengeId'), 'AQH&x');
  assert.equal(form.get('recognizedDevice'), 'on');
  await assert.rejects(submitLoginCode('c1', '123456'), /zu lange gedauert/, 'nach dem Erfolg gibt es keinen Zwischenstand mehr');
});

test('Ohne Rückfrage angemeldet (LinkedIn leitet gleich auf den Feed)', async () => {
  routes = [[/\/login$/, loginPage], [/server-request/, { body: goTo('/feed/'), cookies: ['li_at=AQEDAR-direkt; Path=/'] }]];
  assert.deepEqual(await startPasswordLogin('c2', 'a@b.de', PASSWORD), { done: true, liAt: 'AQEDAR-direkt', jsession: 'ajax:1111111111111111111' });
});

test('Falsches Passwort', async () => {
  routes = [[/\/login$/, loginPage], [/server-request/, { body: `0:${JSON.stringify({ response: { errors: [{ code: 'BAD' }], completionAction: { actions: [] } } })}\n` }]];
  await assert.rejects(startPasswordLogin('c3', 'a@b.de', 'falsch'), /E-Mail oder Passwort stimmt nicht/);
});

test('Captcha statt Code-Formular: Abbruch mit Hinweis aufs Cookie, nichts wird gelöst', async () => {
  routes = [[/\/login$/, loginPage], [/server-request/, { body: goTo('/checkpoint/challenge/AgCaptcha') }], [/AgCaptcha/, { body: '<html><div id="captcha-internal">Sicherheitsprüfung</div></html>', headers: { 'content-type': 'text/html' } }]];
  await assert.rejects(startPasswordLogin('c4', 'a@b.de', PASSWORD), (e: any) => e instanceof LoginError && /Captcha/.test(e.message) && /Cookie/.test(e.message));
  assert.equal(calls.filter((c) => c.method === 'POST').length, 1, 'kein weiterer Versuch');
});

test('Bestätigung in der LinkedIn-App', async () => {
  const appForm = `<form id="in-app-challenge" method="post" action="/checkpoint/challenge/verifyV2"><input type="hidden" name="csrfToken" value="ajax:1"><input type="hidden" name="challengeId" value="CH1"><input type="hidden" name="userResponse" value=""></form>`;
  let state = 'SHOWN';
  routes = [
    [/\/login$/, loginPage], [/server-request/, { body: goTo('/checkpoint/challenge/AgApp') }],
    [/AgApp/, { body: appForm, headers: { 'content-type': 'text/html' } }],
    [/challengesV2\/poll\/CH1/, () => ({ body: JSON.stringify({ pollingResponseChallengeStateV2: state }) })],
    [/verifyV2$/, { status: 303, headers: { location: '/feed/' }, cookies: ['li_at=AQEDAR-app; Path=/'] }],
    [/\/feed\/$/, feed],
  ];
  assert.deepEqual(await startPasswordLogin('c5', 'a@b.de', PASSWORD), { done: false, need: 'app' });
  await assert.rejects(confirmAppLogin('c5'), /noch nicht angekommen/);
  state = 'SOLVED';
  assert.equal(((await confirmAppLogin('c5')) as any).liAt, 'AQEDAR-app');
});

test('Gesperrt oder zu viele Versuche', async () => {
  routes = [[/\/login$/, { status: 403 }]]; // 999 behandelt send() genauso; Response kennt den Code nicht
  await assert.rejects(startPasswordLogin('c6', 'a@b.de', PASSWORD), /nicht zu/);
  routes = [[/\/login$/, { status: 429 }]];
  await assert.rejects(startPasswordLogin('c6', 'a@b.de', PASSWORD), /zu viele Anmeldeversuche/);
});

test('Formular-Erkennung: SMS, Authenticator, Fremdes', () => {
  const sms = `<form id="two-step-challenge" method="post" action="/checkpoint/challenge/verify"><input type="hidden" name="csrfToken" value="a"><input type="hidden" name="challengeId" value="b"><input name="pin" id="input__phone_verification_pin" type="tel" maxlength="6"></form>`;
  assert.equal(challengeForm(sms)?.via, 'sms');
  assert.equal(challengeForm(sms + '<form id="two-step-challenge-recovery-code" action="/checkpoint/challenge/verifyCode"></form>')?.via, 'totp');
  assert.equal(challengeForm(sms.replace('/checkpoint/challenge/verify', 'https://evil.example/x')), null);
  assert.equal(challengeForm('<form id="other" method="post"></form>'), null);
});

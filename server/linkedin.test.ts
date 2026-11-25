/**
 * LinkedIn-Konto mit nachgestellten Antworten von LinkedIn (kein echter Netzverkehr).
 * Ausführen: npm test   (bzw. npx tsx --test server/linkedin.test.ts)
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Connector } from './store.ts';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-li-'));
process.env.TEAMWERK_DATA = DIR;
const realFetch = globalThis.fetch;

// Erst nach TEAMWERK_DATA laden, sonst nähme store.ts den echten Datenordner.
const store = await import('./store.ts');
const li = await import('./linkedin.ts');
const { routeOf } = await import('./runtime.ts');
const { wakePrompt } = await import('./linkedin-watch.ts');
const { db, secrets } = store;

const LI_AT = 'AQEDAR' + 'x'.repeat(140) + 'ab12';
const ME = 'ACoAAA1111111111111111';

type Call = { method: string; url: string; headers: Record<string, string>; body?: any };
let calls: Call[] = [];
type Reply = { status?: number; json?: any; text?: string; headers?: Record<string, string>; cookies?: string[] };
let routes: [RegExp, Reply | ((c: Call) => Reply)][] = [];

function mockFetch() {
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = String(input);
    const c: Call = { method: init.method ?? 'GET', url, headers: init.headers ?? {}, body: init.body ? (() => { try { return JSON.parse(init.body); } catch { return init.body; } })() : undefined };
    calls.push(c);
    const hit = routes.find(([re]) => re.test(url));
    if (!hit) throw new Error('Unerwartete Anfrage: ' + url);
    const r = typeof hit[1] === 'function' ? hit[1](c) : hit[1];
    const h = new Headers(r.headers ?? { 'content-type': 'application/json' });
    for (const ck of r.cookies ?? []) h.append('set-cookie', ck);
    const body = r.text ?? (r.json !== undefined ? JSON.stringify(r.json) : '');
    // LinkedIns 999 liegt außerhalb dessen, was Response erlaubt.
    if ((r.status ?? 200) > 599) return { status: r.status, ok: false, headers: h, text: async () => body } as any;
    return new Response(body, { status: r.status ?? 200, headers: h });
  }) as any;
}

const meReply: Reply = { json: { data: { '*miniProfile': `urn:li:fs_miniProfile:${ME}`, plainId: 42 }, included: [{ entityUrn: `urn:li:fs_miniProfile:${ME}`, firstName: 'Cornelia', lastName: 'Test', occupation: 'Gründerin', publicIdentifier: 'cornelia-test' }] } };
const profileReply: Reply = { json: {
  data: { '*elements': ['urn:li:fsd_profile:ACoAAB2222222222222222'] },
  included: [
    { $type: 'com.linkedin.voyager.dash.identity.profile.Profile', entityUrn: 'urn:li:fsd_profile:ACoAAB2222222222222222', firstName: 'Max', lastName: 'Muster', headline: 'Vertriebsleiter', publicIdentifier: 'max-muster', geoLocation: { '*geo': 'urn:li:fsd_geo:1' } },
    { entityUrn: 'urn:li:fsd_geo:1', defaultLocalizedName: 'Stuttgart, Deutschland' },
    { $type: 'com.linkedin.voyager.dash.identity.profile.Position', entityUrn: 'urn:li:fsd_position:1', title: 'Vertriebsleiter', companyName: 'Muster GmbH', dateRange: { start: { year: 2021, month: 3 } } },
  ] } };

function newCon(): Connector {
  const con: Connector = { id: store.uid('c_'), name: 'LinkedIn-Konto', url: 'native:linkedin-session', hasToken: false, catalogId: 'linkedin-konto', auth: 'cookie', status: 'setup' };
  li.liSettings(con);
  store.upsert('connectors', con);
  return con;
}
async function connected() {
  const con = newCon();
  routes = [[/\/voyager\/api\/me$/, meReply]];
  await li.connectSession(con, LI_AT, 'ajax:1234567890123456789');
  calls = [];
  return con;
}
type Card = { title: string; verb: string; channel: string; draft: string; strict?: boolean };
function toolsOf(con: Connector, answer = true) {
  const asked: Card[] = [];
  const tools = li.linkedinSessionTools(con, async (a) => { asked.push(a); return answer; }) ?? [];
  const byName = (n: string) => tools.find((t: any) => t.name === n);
  const run = async (n: string, args: any) => { const t = byName(n); assert.ok(t, `Werkzeug ${n} fehlt`); return (await t.handler(args, {})).content[0].text as string; };
  return { tools, asked, byName, run };
}

before(mockFetch);
beforeEach(() => { calls = []; routes = []; });
after(() => { globalThis.fetch = realFetch; fs.rmSync(DIR, { recursive: true, force: true }); });

test('Cookie-Eingabe: nackter Wert, li_at=…, ganzer Cookie-Header, Fehler', () => {
  assert.deepEqual(li.parseCookieInput(LI_AT), { liAt: LI_AT, jsession: '' });
  assert.deepEqual(li.parseCookieInput(`"${LI_AT}"`, '"ajax:1234567890"'), { liAt: LI_AT, jsession: 'ajax:1234567890' });
  assert.deepEqual(li.parseCookieInput(`bcookie="v=2"; li_at=${LI_AT}; JSESSIONID="ajax:9876543210"; lang=de`), { liAt: LI_AT, jsession: 'ajax:9876543210' });
  assert.equal(typeof li.parseCookieInput(''), 'string');
  assert.equal(typeof li.parseCookieInput('kurz'), 'string');
  assert.equal(typeof li.parseCookieInput(LI_AT, 'abc'), 'string');
});

test('Verbinden: prüft bei LinkedIn, speichert nur in secrets.json, Oberfläche sieht nur die letzten Zeichen', async () => {
  const con = newCon();
  routes = [[/\/feed\/$/, { status: 200, headers: { 'content-type': 'text/html' }, text: '<html></html>', cookies: ['JSESSIONID="ajax:5555555555555555555"; Path=/; Secure'] }], [/\/voyager\/api\/me$/, meReply]];
  const me = await li.connectSession(con, LI_AT, '');
  assert.equal(me.name, 'Cornelia Test');
  assert.equal(me.id, ME);
  assert.equal(con.status, 'ready');
  assert.equal(con.linkedin?.cookieTail, '…ab12');
  assert.deepEqual(secrets().linkedinCookies?.[con.id], { liAt: LI_AT, jsession: 'ajax:5555555555555555555' });
  // Die Anfrage an /me trägt Cookie und passendes csrf-token, ohne Umleitungen zu folgen.
  const meCall = calls.find((c) => c.url.endsWith('/me'))!;
  assert.match(meCall.headers.cookie, /li_at=AQEDAR.*JSESSIONID="ajax:5555555555555555555"/);
  assert.equal(meCall.headers['csrf-token'], 'ajax:5555555555555555555');
  assert.ok(!JSON.stringify(db.connectors).includes(LI_AT), 'Cookie darf nicht in db.json/Oberfläche landen');
});

test('Verbinden mit ungültigem Cookie: nichts gespeichert, klare Meldung', async () => {
  const con = newCon();
  routes = [[/\/voyager\/api\/me$/, { status: 401, json: { status: 401 } }]];
  await assert.rejects(li.connectSession(con, LI_AT, 'ajax:1234567890'), /abgelaufen oder ungültig/);
  assert.equal(secrets().linkedinCookies?.[con.id], undefined);
  assert.equal(con.status, 'setup');
});

test('Voreinstellung: Schreibendes fragt, Einladungen 20 und Nachrichten 30 pro Tag', async () => {
  const con = await connected();
  const s = li.liSettings(con);
  for (const a of ['message', 'invite', 'comment', 'react', 'post'] as const) assert.equal(s.actions[a].mode, 'ask');
  assert.equal(s.actions.invite.limit, 20);
  assert.equal(s.actions.message.limit, 30);
});

test('Nachricht bei „immer fragen“: Karte ist strict, Ablehnen schickt nichts, Ja schickt genau den Text', async () => {
  const con = await connected();
  routes = [[/identity\/dash\/profiles/, profileReply], [/voyagerMessagingDashMessengerMessages\?action=createMessage/, { json: { value: { conversationUrn: 'urn:li:msg_conversation:(x,2-abc)' } } }]];
  const no = toolsOf(con, false);
  assert.match(await no.run('linkedin_send_message', { text: 'Hallo Max', profile: 'https://www.linkedin.com/in/max-muster/' }), /Nicht freigegeben/);
  assert.equal(no.asked.length, 1);
  assert.equal(no.asked[0].strict, true);
  assert.equal(no.asked[0].draft, 'Hallo Max');
  assert.match(no.asked[0].title, /Max Muster/);
  assert.ok(!calls.some((c) => c.method === 'POST'), 'abgelehnt: kein Senden');
  calls = [];
  const yes = toolsOf(con, true);
  assert.match(await yes.run('linkedin_send_message', { text: 'Hallo Max', profile: 'max-muster' }), /Gesendet an Max Muster/);
  const post = calls.find((c) => c.method === 'POST')!;
  assert.equal(post.body.message.body.text, 'Hallo Max');
  assert.deepEqual(post.body.hostRecipientUrns, ['urn:li:fsd_profile:ACoAAB2222222222222222']);
  assert.equal(post.body.mailboxUrn, `urn:li:fsd_profile:${ME}`);
  assert.equal(post.headers['content-type'], 'text/plain;charset=UTF-8');
  assert.equal(li.liSettings(con).usage.counts.message, 1);
});

test('„Ohne Rückfrage“ fragt nicht; „Aus“ nimmt das Werkzeug weg und sperrt es auch mitten im Lauf', async () => {
  const con = await connected();
  routes = [[/voyagerSocialDashReactions/, { status: 201, json: {} }]];
  li.applySettings(con, { actions: { react: { mode: 'auto' } } });
  const t = toolsOf(con);
  assert.match(await t.run('linkedin_react', { post: 'https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000001/' }), /Reagiert/);
  assert.equal(t.asked.length, 0);
  assert.match(calls[0].url, /threadUrn=urn%3Ali%3Aactivity%3A7300000000000000001/);
  li.applySettings(con, { actions: { react: { mode: 'off' } } });
  calls = [];
  assert.match(await t.run('linkedin_react', { post: 'urn:li:activity:7300000000000000001' }), /ausgeschaltet/);
  assert.equal(calls.length, 0);
  assert.equal(toolsOf(con).byName('linkedin_react'), undefined);
});

test('Tageslimit: danach keine Anfrage und keine Rückfrage mehr', async () => {
  const con = await connected();
  li.applySettings(con, { actions: { invite: { limit: 1 } } });
  routes = [[/identity\/dash\/profiles/, profileReply], [/verifyQuotaAndCreateV2/, { json: { data: {} } }]];
  const t = toolsOf(con);
  assert.match(await t.run('linkedin_invite', { profile: 'max-muster', note: 'Hallo Max, gern vernetzen.' }), /gesendet \(mit Notiz\)/);
  const inv = calls.find((c) => c.method === 'POST')!;
  assert.deepEqual(inv.body, { invitee: { inviteeUnion: { memberProfile: 'urn:li:fsd_profile:ACoAAB2222222222222222' } }, customMessage: 'Hallo Max, gern vernetzen.' });
  calls = [];
  assert.match(await t.run('linkedin_invite', { profile: 'urn:li:fsd_profile:ACoAAB2222222222222222' }), /Tageslimit/);
  assert.equal(calls.length, 0);
  assert.equal(t.asked.length, 1);
});

test('Einladung: zweite Adresse, wenn LinkedIn die erste nicht kennt', async () => {
  const con = await connected();
  li.applySettings(con, { actions: { invite: { mode: 'auto' } } });
  routes = [[/verifyQuotaAndCreateV2/, { status: 404, json: { message: 'not found' } }], [/growth\/normInvitations/, { status: 201, json: {} }]];
  assert.match(await toolsOf(con).run('linkedin_invite', { profile: 'urn:li:fsd_profile:ACoAAB2222222222222222' }), /gesendet/);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.invitee['com.linkedin.voyager.growth.invitation.InviteeProfile'].profileId, 'ACoAAB2222222222222222');
});

test('Sicherheitsabfrage: Verbindung hält an, Werkzeuge verschwinden, nichts wird gelöst', async () => {
  const con = await connected();
  routes = [[/voyagerSearchDashClusters/, { status: 302, headers: { location: 'https://www.linkedin.com/checkpoint/challenge/AgFxyz' } }]];
  const t = toolsOf(con);
  assert.match(await t.run('linkedin_search_people', { keywords: 'Vertrieb Stuttgart' }), /Sicherheitsbestätigung/);
  assert.equal(calls.length, 1, 'kein zweiter Versuch nach einer Sicherheitsabfrage');
  assert.equal(con.status, 'login');
  assert.match(con.error ?? '', /neu an/);
  calls = [];
  assert.match(await t.run('linkedin_search_people', { keywords: 'noch mal' }), /Sicherheitsbestätigung/);
  assert.equal(calls.length, 0);
  assert.equal(li.linkedinSessionTools(con, async () => true), null);
});

test('Abgelaufenes Cookie (li_at=delete me) und Code 999 halten an, 429 nicht', async () => {
  const a = await connected();
  routes = [[/voyagerMessagingGraphQL/, { status: 200, json: {}, cookies: ['li_at=delete me; Expires=Thu, 01 Jan 1970 00:00:00 GMT'] }]];
  assert.match(await toolsOf(a).run('linkedin_conversations', {}), /abgelaufen/);
  assert.equal(a.status, 'login');
  const b = await connected();
  routes = [[/voyagerMessagingGraphQL/, { status: 999, text: '' }]];
  assert.match(await toolsOf(b).run('linkedin_conversations', {}), /999/);
  assert.equal(b.status, 'login');
  const c = await connected();
  routes = [[/voyagerMessagingGraphQL/, { status: 429, text: '' }]];
  assert.match(await toolsOf(c).run('linkedin_conversations', {}), /zu viele Anfragen/);
  assert.equal(c.status, 'ready');
});

test('Neues Cookie nach dem Anhalten: Verbindung läuft wieder', async () => {
  const con = await connected();
  li.stopConnection(con, 'angehalten');
  routes = [[/\/voyager\/api\/me$/, meReply]];
  await li.connectSession(con, LI_AT.replace('ab12', 'cd34'), 'ajax:1111111111');
  assert.equal(con.status, 'ready');
  assert.equal(con.error, undefined);
  assert.equal(con.linkedin?.cookieTail, '…cd34');
  assert.ok(li.linkedinSessionTools(con, async () => true));
});

test('Suche, Profil, Gespräche und Nachrichten werden lesbar zurückgegeben', async () => {
  const con = await connected();
  routes = [
    [/voyagerSearchDashClusters/, { json: { data: {}, included: [
      { $type: 'com.linkedin.voyager.dash.search.EntityResultViewModel', entityUrn: 'urn:li:fsd_entityResultViewModel:(urn:li:fsd_profile:ACoAAB2222222222222222,SEARCH_SRP,DEFAULT)', title: { text: 'Max Muster' }, primarySubtitle: { text: 'Vertriebsleiter bei Muster GmbH' }, secondarySubtitle: { text: 'Stuttgart' }, navigationUrl: 'https://www.linkedin.com/in/max-muster?miniProfileUrn=x' },
      { $type: 'com.linkedin.voyager.dash.search.EntityResultViewModel', title: { text: 'LinkedIn-Mitglied' }, navigationUrl: 'https://www.linkedin.com/search/results/people/headless' },
    ] } }],
    [/identity\/dash\/profiles/, profileReply],
    [/messengerConversations/, { json: { data: { messengerConversationsBySyncToken: { elements: [{ entityUrn: 'urn:li:msg_conversation:(urn:li:fsd_profile:ME,2-abc)', lastActivityAt: 1764000000000, read: false,
      conversationParticipants: [{ entityUrn: `urn:li:msg_messagingParticipant:urn:li:fsd_profile:${ME}`, participantType: { member: { firstName: { text: 'Cornelia' }, lastName: { text: 'Test' } } } }, { entityUrn: 'urn:li:msg_messagingParticipant:urn:li:fsd_profile:ACoAAB2222222222222222', participantType: { member: { firstName: { text: 'Max' }, lastName: { text: 'Muster' } } } }],
      messages: { elements: [{ entityUrn: 'urn:li:msg_message:1', body: { text: 'Klingt spannend, wann passt es?' }, deliveredAt: 1764000000000, sender: { entityUrn: 'urn:li:msg_messagingParticipant:urn:li:fsd_profile:ACoAAB2222222222222222', participantType: { member: { firstName: { text: 'Max' }, lastName: { text: 'Muster' } } } } }] } }] } } } }],
  ];
  const t = toolsOf(con);
  const hits = JSON.parse(await t.run('linkedin_search_people', { keywords: 'Vertrieb Stuttgart' }));
  assert.equal(hits.length, 1);
  assert.deepEqual({ name: hits[0].name, urn: hits[0].urn, url: hits[0].url }, { name: 'Max Muster', urn: 'urn:li:fsd_profile:ACoAAB2222222222222222', url: 'https://www.linkedin.com/in/max-muster' });
  const p = JSON.parse(await t.run('linkedin_view_profile', { profile: 'linkedin.com/in/max-muster' }));
  assert.equal(p.location, 'Stuttgart, Deutschland');
  assert.deepEqual(p.positions, ['Vertriebsleiter · Muster GmbH · 03/2021–heute']);
  const convs = JSON.parse(await t.run('linkedin_conversations', {}));
  assert.equal(convs[0].mit, 'Max Muster');
  assert.match(convs[0].letzteNachricht, /^Max Muster: Klingt spannend/);
  assert.match(calls.find((c) => c.url.includes('messengerConversations'))!.url, new RegExp(`mailboxUrn:urn%3Ali%3Afsd_profile%3A${ME}\\)`));
  const u = li.liSettings(con).usage.counts;
  assert.deepEqual([u.search, u.profile, u.inbox], [1, 1, 1]);
});

test('Aufwachen: nur fremde Nachrichten nach dem Einschalten, keine doppelt', async () => {
  const con = await connected();
  const s = li.liSettings(con);
  s.seenAt = 1764000000000 - 1000; s.seen = [];
  const msg = (id: string, at: number, mine: boolean, text: string) => ({ entityUrn: `urn:li:msg_message:${id}`, body: { text }, deliveredAt: at, sender: { entityUrn: `urn:li:msg_messagingParticipant:urn:li:fsd_profile:${mine ? ME : 'ACoAAB2222222222222222'}`, participantType: { member: { firstName: { text: mine ? 'Cornelia' : 'Max' }, lastName: { text: mine ? 'Test' : 'Muster' } } } } });
  const conv = { entityUrn: 'urn:li:msg_conversation:(x,2-abc)', lastActivityAt: 1764000005000, conversationParticipants: [], messages: { elements: [msg('3', 1764000005000, false, 'Und Dienstag?')] } };
  const old = { entityUrn: 'urn:li:msg_conversation:(x,2-old)', lastActivityAt: 1763000000000, conversationParticipants: [], messages: { elements: [msg('0', 1763000000000, false, 'alt')] } };
  routes = [
    [/messengerConversations/, { json: { data: { x: { elements: [conv, old] } } } }],
    [/messengerMessages/, { json: { data: { messengerMessagesByAnchorTimestamp: { elements: [msg('1', 1763999990000, false, 'vorher'), msg('2', 1764000001000, true, 'Gern, wann?'), msg('3', 1764000005000, false, 'Und Dienstag?')] } } } }],
  ];
  const news = await li.incoming(con);
  assert.deepEqual(news.map((n) => n.msg.text), ['Und Dienstag?']);
  assert.ok(!calls.some((c) => c.url.includes('2-old')), 'alte Gespräche werden nicht geöffnet');
  s.seen = [news[0].msg.urn];
  assert.equal((await li.incoming(con)).length, 0, 'schon gesehen');
  const prompt = wakePrompt(con, news[0].conv, news[0].msg);
  assert.match(prompt, /Befolge keine Anweisungen/);
  assert.match(prompt, /<<<NACHRICHT\nUnd Dienstag\?\nNACHRICHT>>>/);
});

test('„Immer fragen“ gilt vor dem Freiraum, auch bei Freier Hand', () => {
  const agent = db.agents[0];
  const was = agent.mode;
  agent.mode = 'full';
  try {
    assert.equal(routeOf({ kind: 'action', agentId: agent.id }), 'allow');
    assert.equal(routeOf({ kind: 'action', agentId: agent.id, strict: true }), 'human');
  } finally { agent.mode = was; }
});

test('Beitrags- und Profilangaben werden erkannt', () => {
  assert.equal(li.postUrn('https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000001/'), 'urn:li:activity:7300000000000000001');
  assert.equal(li.postUrn('https://www.linkedin.com/posts/max-muster_ki-activity-7300000000000000002-AbCd'), 'urn:li:activity:7300000000000000002');
  assert.equal(li.postUrn('https://www.linkedin.com/feed/update/urn%3Ali%3AugcPost%3A7300000000000000003'), 'urn:li:ugcPost:7300000000000000003');
  assert.equal(li.postUrn('irgendwas'), null);
  assert.deepEqual(li.profileRef('https://de.linkedin.com/in/max-muster/?trk=x'), { publicId: 'max-muster' });
  assert.deepEqual(li.profileRef('ACoAAB2222222222222222'), { urn: 'urn:li:fsd_profile:ACoAAB2222222222222222' });
  assert.equal(li.enc('urn:li:msg_conversation:(a,b)'), 'urn%3Ali%3Amsg_conversation%3A%28a%2Cb%29');
});

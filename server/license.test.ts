import test from 'node:test';
import assert from 'node:assert/strict';
import { isLicensed, infoOf, trialEnds, validSession, polarError } from './license.ts';

const DAY = 86_400_000;
const now = 1_800_000_000_000;

test('ohne Polar-Zugang ist alles frei', () => {
  assert.equal(isLicensed({ createdAt: now - 100 * DAY }, now, false, 7), true);
  assert.deepEqual(infoOf({ createdAt: now - 100 * DAY }, now, false, 7), { on: false, price: 10, currency: 'eur', exempt: true, licensed: true, paid: false });
});

test('Haupt-Team braucht keine Lizenz', () => {
  assert.equal(isLicensed(undefined, now, true, 7), true);
  assert.equal(infoOf(undefined, now, true, 7).exempt, true);
});

test('Testzeit läuft ab dem Anlegen, danach gesperrt', () => {
  const team = { createdAt: now - 6 * DAY };
  assert.equal(isLicensed(team, now, true, 7), true);
  assert.equal(infoOf(team, now, true, 7).trialEnds, trialEnds(team, 7));
  assert.equal(isLicensed({ createdAt: now - 7 * DAY }, now, true, 7), false);
  const info = infoOf({ createdAt: now - 8 * DAY }, now, true, 7);
  assert.equal(info.licensed, false); assert.equal(info.paid, false); assert.equal(info.exempt, false);
});

test('gekaufte Lizenz gilt auch nach der Testzeit', () => {
  const team = { createdAt: now - 400 * DAY, license: { paidAt: now - DAY, session: '6f1c2e9a-3b4d-4c5e-8f70-1a2b3c4d5e6f' } };
  assert.equal(isLicensed(team, now, true, 7), true);
  const info = infoOf(team, now, true, 7);
  assert.equal(info.paid, true); assert.equal(info.paidAt, now - DAY); assert.equal(info.trialEnds, undefined);
});

test('ohne Testzeit sofort gesperrt', () => {
  assert.equal(isLicensed({ createdAt: now }, now, true, 0), false);
});

test('Kauf-Kennung von Polar wird geprüft', () => {
  assert.equal(validSession('6f1c2e9a-3b4d-4c5e-8f70-1a2b3c4d5e6f'), true);
  assert.equal(validSession('6F1C2E9A-3B4D-4C5E-8F70-1A2B3C4D5E6F'), true);
  assert.equal(validSession('../v1/customers'), false);
  assert.equal(validSession('cs_test_a1B2c3D4e5'), false);
  assert.equal(validSession('6f1c2e9a-3b4d-4c5e-8f70-1a2b3c4d5e6f/../x'), false);
});

test('Fehlertext aus Polar-Antworten', () => {
  assert.equal(polarError({ detail: 'Not found' }), 'Not found');
  assert.equal(polarError({ detail: [{ msg: 'field required' }, { msg: 'bad id' }] }), 'field required; bad id');
  assert.equal(polarError({}), 'Fehler');
});

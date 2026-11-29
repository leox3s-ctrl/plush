import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TEAMWERK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'plush-selfhost-'));
const s = await import('./selfhost.ts');

test('Konten: anlegen, anmelden, Passwort ändern meldet alte Sitzungen ab', async () => {
  assert.equal(s.hasAccounts(), false);
  s.createAccount('Chefin@Firma.de', 'geheim-123');
  assert.equal(s.hasAccounts(), true);
  assert.throws(() => s.createAccount('chefin@firma.de', 'x'.repeat(8)));
  assert.equal(s.checkPassword('chefin@firma.de', 'geheim-123'), true);
  assert.equal(s.checkPassword('chefin@firma.de', 'falsch-123'), false);
  assert.equal(s.checkPassword('niemand@firma.de', 'geheim-123'), false);
  const old = await s.issueToken('chefin@firma.de');
  assert.equal(await s.verifyLocalToken(old.access_token), 'chefin@firma.de');
  assert.equal(await s.verifyLocalToken(old.access_token + 'x'), undefined);
  s.setPassword('chefin@firma.de', 'neu-geheim-456');
  assert.equal(await s.verifyLocalToken(old.access_token), undefined, 'alte Sitzung muss nach Passwortwechsel ungültig sein');
  const fresh = await s.issueToken('chefin@firma.de');
  assert.equal(await s.verifyLocalToken(fresh.access_token), 'chefin@firma.de');
  s.deleteAccount('chefin@firma.de');
  assert.equal(await s.verifyLocalToken(fresh.access_token), undefined);
});

test('Lizenzschlüssel: kaputte und fremde Schlüssel werden abgelehnt', () => {
  assert.equal(s.checkLicenseKey(''), undefined);
  assert.equal(s.checkLicenseKey('PLUSH1.abc.def'), undefined);
  const data = Buffer.from(JSON.stringify({ v: 1, id: 'x', iat: 1 })).toString('base64url');
  assert.equal(s.checkLicenseKey(`PLUSH1.${data}.${Buffer.alloc(64).toString('base64url')}`), undefined);
  assert.equal(s.setLicenseKey('PLUSH1.abc.def'), undefined);
});

test('Bremse: zehn Fehlversuche sperren', () => {
  const k = ['e:test@firma.de'];
  for (let i = 0; i < 9; i++) s.noteFail(k);
  assert.equal(s.tooMany(k), false);
  s.noteFail(k);
  assert.equal(s.tooMany(k), true);
});

test('Update-Jahr: Versionen bis ein Jahr nach dem Kauf sind gedeckt, spätere nicht', () => {
  const bought = Date.parse('2026-12-01T00:00:00Z');
  const info = { id: 'x', issuedAt: bought };
  assert.equal(s.updatesUntil(info), bought + 365 * 86400_000);
  assert.equal(s.covers(info, bought - 86400_000), true, 'ältere Version');
  assert.equal(s.covers(info, bought + 364 * 86400_000), true, 'innerhalb des Jahres');
  assert.equal(s.covers(info, bought + 366 * 86400_000), false, 'nach dem Jahr');
  assert.equal(s.covers(info, 0), true, 'ohne Erscheinungsdatum keine Grenze');
  assert.equal(s.covers({ id: 'x', issuedAt: 0 }, Date.now()), true, 'Schlüssel ohne Kaufdatum: keine Grenze');
});

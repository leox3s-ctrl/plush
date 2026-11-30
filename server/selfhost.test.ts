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

test('Bremse: zehn Fehlversuche pro (IP, Adresse) sperren, andere IP nicht', () => {
  const k = s.brakeKeys('1.2.3.4', 'test@firma.de');
  for (let i = 0; i < 9; i++) s.noteFail(k);
  assert.equal(s.tooMany(k), false);
  s.noteFail(k);
  assert.equal(s.tooMany(k), true);
  assert.equal(s.tooMany(s.brakeKeys('5.6.7.8', 'test@firma.de')), false, 'die echte Admin-Person von woanders bleibt drin');
});

test('Bremse: pro IP höchstens 50 Fehlversuche über alle Adressen', () => {
  for (let i = 0; i < 50; i++) s.noteFail(s.brakeKeys('9.9.9.9', `a${i}@firma.de`));
  assert.equal(s.tooMany(s.brakeKeys('9.9.9.9', 'neu@firma.de')), true);
});

test('Einrichtungs-Code: lesbar, Vergleich ohne Groß/Klein und Striche, nach Gebrauch weg', () => {
  const c = s.newSetupCode();
  assert.match(c, /^[A-HJKMNP-Z2-9]{4}(-[A-HJKMNP-Z2-9]{4}){5}$/);
  const code = s.setupCode();
  assert.equal(s.setupCode(), code, 'bleibt gleich');
  assert.ok(fs.existsSync(path.join(process.env.TEAMWERK_DATA!, 'setup-code')));
  assert.equal(s.checkSetupCode(code), true);
  assert.equal(s.checkSetupCode(code.toLowerCase().replace(/-/g, ' ')), true);
  assert.equal(s.checkSetupCode(code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A')), false);
  assert.equal(s.checkSetupCode(''), false);
  assert.equal(s.checkSetupCode(undefined), false);
  s.dropSetupCode();
  assert.equal(fs.existsSync(path.join(process.env.TEAMWERK_DATA!, 'setup-code')), false);
  assert.equal(s.checkSetupCode(code), false, 'neuer Code nach dem Löschen');
});

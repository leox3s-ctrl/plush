import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TEAMWERK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'plush-invite-'));
const { db, upsert, secrets } = await import('./store.ts');
const inv = await import('./invite.ts');

test('Einladungslink: Code findet die offene Einladung, nach Beitritt oder Entfernen nicht mehr', () => {
  const m = { id: 'm_lisa', email: 'lisa@firma.de', name: 'Lisa', role: 'member' as const, invitedAt: Date.now() };
  upsert('members', m);
  const code = inv.inviteCode(m);
  assert.equal(inv.inviteCode(m), code, 'derselbe Code bei jedem Aufruf');
  assert.ok(!JSON.stringify(db.members).includes(code), 'Token steht nicht in db.json');
  assert.ok(Object.values(secrets().invites ?? {}).includes(code));
  assert.equal(inv.memberForInvite(code)?.email, 'lisa@firma.de');
  assert.equal(inv.memberForInvite(code + 'x'), undefined);
  assert.equal(inv.memberForInvite('1'), undefined);
  assert.equal(inv.memberForInvite(''), undefined);

  db.members.find((x) => x.id === m.id)!.joinedAt = Date.now();
  assert.equal(inv.memberForInvite(code), undefined, 'angenommen');
  delete db.members.find((x) => x.id === m.id)!.joinedAt;
  inv.dropInvite(m.id);
  assert.equal(inv.memberForInvite(code), undefined, 'weggeworfen');
  assert.notEqual(inv.inviteCode(m), code, 'neuer Code nach dem Wegwerfen');
});

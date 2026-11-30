import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TEAMWERK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'plush-update-'));
const u = await import('./update.ts');

test('Update: gepinntes Image führt zurück auf den verfolgten Tag', () => {
  assert.equal(u.trackedTag('ghcr.io/useplush/plush:latest'), 'ghcr.io/useplush/plush:latest');
  assert.equal(u.trackedTag('ghcr.io/useplush/plush@sha256:' + 'a'.repeat(64)), 'ghcr.io/useplush/plush:latest');
  assert.equal(u.trackedTag('ghcr.io/useplush/plush:abc123'), 'ghcr.io/useplush/plush:abc123');
  assert.equal(u.trackedTag('registry.local:5000/x/plush'), 'registry.local:5000/x/plush:latest');
});

test('Update: Image-Referenz zerlegen', () => {
  assert.deepEqual(u.parseRef('ghcr.io/useplush/plush:latest'), { registry: 'ghcr.io', repo: 'useplush/plush', tag: 'latest' });
  assert.deepEqual(u.parseRef('ghcr.io/useplush/plush@sha256:' + 'b'.repeat(64)), { registry: 'ghcr.io', repo: 'useplush/plush', tag: 'latest' });
  assert.equal(u.parseRef('plush:latest'), undefined);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TEAMWERK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-ng-'));
process.env.TEAMWERK_BLOCK_PRIVATE = '1';
const ng = await import('./netguard.ts');
const { safeEndpoint } = await import('./oauth.ts');
const { allowedRedirect } = await import('./mcp.ts');

test('Private Adressen: IPv4, IPv6 und eingebettete IPv4 werden erkannt', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', 'fc00::abcd',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '64:ff9b::a9fe:a9fe', '2002:7f00:1::', '[::1]', '224.0.0.1'])
    assert.equal(ng.isPrivateIp(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8', '2a00:1450:4001:80b::200e'])
    assert.equal(ng.isPrivateIp(ip), false, ip);
});

test('Hosts: Namen und IP-Schreibweisen ins eigene Netz werden gesperrt', async () => {
  for (const h of ['localhost', 'foo.localhost', 'printer.local', 'metadata.google.internal', '127.0.0.1', '[::ffff:127.0.0.1]', '0x7f.0.0.1', '2130706433'])
    assert.equal((await ng.checkHost(h)).ok, false, h);
  assert.equal((await ng.checkHost('8.8.8.8')).ok, true);
  // URL normalizes decimal/octal IPv4 forms itself.
  assert.ok(await ng.checkUrl('http://2130706433/'));
  assert.ok(await ng.checkUrl('http://0177.0.0.1/'));
  assert.ok(await ng.checkUrl('http://[::ffff:127.0.0.1]:8080/'));
  assert.ok(await ng.checkUrl('ftp://example.com/'));
  assert.ok(await ng.checkUrl('https://user:pw@example.com/'));
});

test('OAuth-Metadaten: nur https-Endpunkte, kein javascript: oder data:', () => {
  assert.equal(safeEndpoint('https://auth.example.com/authorize'), 'https://auth.example.com/authorize');
  for (const v of ['javascript:alert(1)//', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'http://auth.example.com/authorize', 'http://localhost:3000/a', 'https://u:p@x.de/', 42, undefined])
    assert.equal(safeEndpoint(v), null, String(v));
});

test('MCP: Rückweg nur zu Claudes Callback oder localhost', () => {
  assert.equal(allowedRedirect('https://claude.ai/api/mcp/auth_callback'), true);
  assert.equal(allowedRedirect('https://claude.com/api/mcp/auth_callback'), true);
  assert.equal(allowedRedirect('http://localhost:33418/callback'), true);
  assert.equal(allowedRedirect('http://127.0.0.1:5000/cb'), true);
  for (const u of ['https://claude.ai/chat/abc', 'https://claude.ai/api/mcp/auth_callback?x=1', 'https://claude.ai/api/mcp/auth_callback#a', 'https://evil.claude.ai.example.com/api/mcp/auth_callback', 'http://claude.ai/api/mcp/auth_callback', 'javascript:alert(1)'])
    assert.equal(allowedRedirect(u), false, u);
});

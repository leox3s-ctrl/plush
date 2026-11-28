import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.COMPOSIO_API_KEY ||= 'test-key';
const { findService, offerConnection } = await import('./offer.ts');
const { db } = await import('./store.ts');

test('Dienste werden über Namen, IDs und andere Namen gefunden', () => {
  assert.equal(findService('Instagram')?.id, 'instagram');
  assert.equal(findService('insta')?.id, 'instagram');
  assert.equal(findService('HubSpot')?.id, 'hubspot');
  assert.equal(findService('Google Kalender')?.id, 'gcal');
  assert.equal(findService('Microsoft Teams')?.id, 'teams');
  assert.equal(findService('Notion')?.id, 'notion');
  assert.equal(findService('X'), undefined);
  assert.equal(findService('Twitter'), undefined);
  assert.equal(findService(''), undefined);
});

test('Karte je nach Stand der Verbindung', () => {
  const agent = { id: 'a_t', name: 'Test', connectors: [] as string[] } as any;
  const x = offerConnection(agent, 'X', 'um zu posten');
  assert.equal(x.card?.state, 'missing');
  assert.equal(x.card?.catalogId, undefined);
  assert.equal(x.card?.why, 'um zu posten');

  const fresh = offerConnection(agent, 'Notion');
  assert.equal(fresh.card?.state, 'new');
  assert.equal(fresh.card?.catalogId, 'notion');

  db.connectors.push({ id: 'c_t', name: 'Notion', url: '', hasToken: false, catalogId: 'notion', status: 'ready' } as any);
  try {
    assert.equal(offerConnection(agent, 'Notion').card?.state, 'grant');
    agent.connectors.push('c_t');
    const done = offerConnection(agent, 'Notion');
    assert.equal(done.card, undefined);
    assert.match(done.reply, /schon verbunden/);
  } finally { db.connectors.splice(db.connectors.findIndex((c) => c.id === 'c_t'), 1); }
});

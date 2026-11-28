import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendNote } from './store.ts';

test('Notiz ohne Überschrift: Leerzeile davor statt Textblock', () => {
  assert.equal(appendNote('Erster Absatz.', 'Neuer Satz.'), 'Erster Absatz.\n\nNeuer Satz.');
  assert.equal(appendNote('', 'Neuer Satz.'), 'Neuer Satz.');
});
test('Listenpunkt an Listenpunkt ohne Leerzeile', () => {
  assert.equal(appendNote('- a\n- b\n', '- c'), '- a\n- b\n- c');
});
test('Notiz landet unter ihrer Überschrift, vor der nächsten', () => {
  const body = '## Preise\n\n- 10 € im Monat\n\n## Rollen\n\n- Inhaber';
  assert.equal(appendNote(body, '- 5 Credits je Suche', 'preise'), '## Preise\n\n- 10 € im Monat\n- 5 Credits je Suche\n\n## Rollen\n\n- Inhaber');
});
test('Fehlende Überschrift entsteht am Ende', () => {
  assert.equal(appendNote('- Inhaber', '- 40 je Tag', 'Limits'), '- Inhaber\n\n## Limits\n\n- 40 je Tag');
});

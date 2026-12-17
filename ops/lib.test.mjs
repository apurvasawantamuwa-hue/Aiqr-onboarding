import test from 'node:test';
import assert from 'node:assert';
import { columnsFor, waitedLabel, sortCards, friendlyError, homeFor } from './lib.js';

test('columnsFor gives each role its own steps', () => {
  assert.deepStrictEqual(columnsFor('production'), ['lead', 'requirements']);
  assert.deepStrictEqual(columnsFor('deployment'), ['deployment']);
  assert.deepStrictEqual(columnsFor('dispatch'), ['print', 'dispatch']);
  assert.deepStrictEqual(columnsFor('admin'), ['lead', 'requirements', 'deployment', 'print', 'dispatch', 'live']);
  assert.deepStrictEqual(columnsFor('onboarding'), []);
});
test('waitedLabel', () => {
  assert.strictEqual(waitedLabel(0.75), '45 min');
  assert.strictEqual(waitedLabel(5), '5 h');
  assert.strictEqual(waitedLabel(51), '2 d 3 h');
});
test('sortCards puts overdue first, then oldest', () => {
  const cards = [
    { id: 'a', overdue: false, step_entered_at: '2026-12-01T00:00:00Z' },
    { id: 'b', overdue: true, step_entered_at: '2026-12-10T00:00:00Z' },
    { id: 'c', overdue: false, step_entered_at: '2026-11-01T00:00:00Z' },
  ];
  assert.deepStrictEqual(sortCards(cards).map((c) => c.id), ['b', 'c', 'a']);
});
test('friendlyError turns database errors into plain words', () => {
  const labels = { wa_proof: 'WhatsApp business proof (GST or registration)' };
  assert.strictEqual(friendlyError('missing: wa_proof,logo', labels), 'Still needed: WhatsApp business proof (GST or registration), Logo');
  assert.strictEqual(friendlyError('not your step'), 'This order is with another team now. Refresh the board.');
  assert.strictEqual(friendlyError('something odd'), 'something odd');
});
test('homeFor sends each role to its page', () => {
  assert.strictEqual(homeFor('production'), 'board.html');
  assert.strictEqual(homeFor('admin'), 'admin.html');
  assert.strictEqual(homeFor('onboarding'), 'insights.html');
  assert.strictEqual(homeFor(null), null);
});

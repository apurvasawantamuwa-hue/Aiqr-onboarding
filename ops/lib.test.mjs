import test from 'node:test';
import assert from 'node:assert';
import { columnsFor, waitedLabel, sortCards, friendlyError, homeFor, filterCards, orderTotal, deliveredText, dueLabel, WEBTARA_STEPS, WEBTARA_LABEL } from './lib.js';

test('columnsFor gives each role its own steps', () => {
  assert.deepStrictEqual(columnsFor('production'), ['lead', 'requirements', 'trial', 'trial_ended']);
  assert.deepStrictEqual(columnsFor('deployment'), ['deployment', 'trial']);
  assert.deepStrictEqual(columnsFor('deployment', 'mapping'), ['deployment', 'trial']);
  assert.deepStrictEqual(columnsFor('deployment', 'whatsapp'), ['requirements', 'deployment', 'print', 'dispatch']);
  assert.deepStrictEqual(columnsFor('deployment', 'meta'), ['requirements', 'deployment', 'print', 'dispatch']);
  assert.deepStrictEqual(columnsFor('deployment', 'support'), ['trial', 'trial_ended', 'print', 'dispatch']);
  assert.deepStrictEqual(columnsFor('dispatch'), ['trial', 'trial_ended', 'print', 'dispatch']);
  assert.deepStrictEqual(columnsFor('admin'), ['lead', 'requirements', 'deployment', 'trial', 'trial_ended', 'print', 'dispatch']);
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
  assert.strictEqual(friendlyError('trial production is off'), 'Free trials are switched off. Admin can switch them on in Settings.');
  assert.strictEqual(friendlyError('something odd'), 'something odd');
});
test('homeFor sends each role to its page', () => {
  assert.strictEqual(homeFor('production'), 'board.html');
  assert.strictEqual(homeFor('admin'), 'admin.html');
  assert.strictEqual(homeFor('onboarding'), 'insights.html');
  assert.strictEqual(homeFor(null), null);
  assert.strictEqual(homeFor('partner'), 'partner.html');
  assert.deepStrictEqual(columnsFor('partner'), []);
});
test('filterCards narrows the board by chip, package, team and search', () => {
  const cards = [
    { id: 'a', shop: 'Sai Jewellers', order_no: 'AQ-1', overdue: true, claimed_by: 'me', package: 'startup', is_trial: false, open_teams: ['whatsapp'] },
    { id: 'b', shop: 'Om Hardware', order_no: 'AQ-2', overdue: false, claimed_by: null, package: 'basic', is_trial: false, open_teams: [] },
    { id: 'c', shop: 'Mehta Mobile', order_no: 'AQ-3', overdue: false, claimed_by: 'x', package: 'basic', is_trial: true, open_teams: [] },
  ];
  const ids = (f) => filterCards(cards, { me: 'me', ...f }).map((c) => c.id);
  assert.deepStrictEqual(ids({}), ['a', 'b', 'c']);
  assert.deepStrictEqual(ids({ chip: 'mine' }), ['a']);
  assert.deepStrictEqual(ids({ chip: 'unclaimed' }), ['b']);
  assert.deepStrictEqual(ids({ chip: 'overdue' }), ['a']);
  assert.deepStrictEqual(ids({ pkg: 'basic' }), ['b']);
  assert.deepStrictEqual(ids({ pkg: 'trial' }), ['c']);
  assert.deepStrictEqual(ids({ team: 'whatsapp' }), ['a']);
  assert.deepStrictEqual(ids({ term: 'aq-2' }), ['b']);
  // Dispatch sees a trial only when its Rs 199 stand is waiting to ship
  assert.deepStrictEqual(ids({ standOnly: true }), ['a', 'b']);
  assert.deepStrictEqual(filterCards([{ ...cards[2], step: 'trial', stand_due: true }], { standOnly: true }).length, 1);
});

test('friendlyError explains partner price rules', () => {
  assert.match(friendlyError('price below fixed price: basic'), /Basic.*less than Amuwa/);
  assert.match(friendlyError('no fixed price yet: enterprise'), /Enterprise.*not on sale yet/);
  assert.match(friendlyError('price must be a whole number: startup'), /Startup.*whole rupees/);
  assert.match(friendlyError('price too high: basic'), /Basic.*at most/);
});

test('friendlyError explains partner payment errors', () => {
  assert.equal(friendlyError('partner price is 7000'), 'This is a partner order: the amount must be the partner\'s price, Rs 7,000.');
  assert.equal(friendlyError('partner does not sell this package'), 'This partner does not sell that package. Pick one on their price list.');
});

test('orderTotal adds the add-ons to the package price, WebTara free with Enterprise', () => {
  assert.equal(orderTotal('basic', ['webtara', 'crocodial']), 18000);
  assert.equal(orderTotal('enterprise', ['webtara', 'appointo']), 35000);
  assert.equal(orderTotal('startup', []), 10000);
  assert.equal(orderTotal('basic', [], { basic: 7000 }), 7000);
});

test('friendlyError explains add-on errors', () => {
  assert.match(friendlyError('webtara is included in enterprise'), /WebTara is already part of Enterprise/);
  assert.match(friendlyError('partner links sell packages only'), /Partners sell packages only/);
});

test('deliveredText says what was handed in', () => {
  assert.equal(deliveredText({ kind: 'link', value: 'https://s.in', done: true, done_at: '2026-12-20T10:00:00Z' }), 'https://s.in · 20 Dec');
  assert.equal(deliveredText({ kind: 'choice', value: 'rejected', note: 'GST name mismatch', done: false, done_at: '2026-12-20T10:00:00Z' }), 'Meta rejected: GST name mismatch · 20 Dec');
  assert.equal(deliveredText({ kind: 'choice', value: 'approved', note: 'Swarna Jewellers', done: true, done_at: '2026-12-20T10:00:00Z' }), 'Approved: Swarna Jewellers · 20 Dec');
  assert.equal(deliveredText({ kind: 'yes', value: null, done: true, done_at: null }), 'Done');
  assert.equal(deliveredText({ kind: 'text', value: null, done: false }), '');
});

test('dueLabel shows the due date only while the order is not ready', () => {
  assert.equal(dueLabel({ due_at: '2026-12-22T12:30:00Z', step: 'deployment' }), 'Due 22 Dec');
  assert.equal(dueLabel({ due_at: '2026-12-22T12:30:00Z', step: 'print' }), '');
  assert.equal(dueLabel({ due_at: null, step: 'lead' }), '');
});
test('the Overdue chip also shows late orders', () => {
  assert.equal(filterCards([{ late: true, overdue: false, shop: 'a' }, { late: false, overdue: false, shop: 'b' }], { chip: 'overdue' }).length, 1);
});
test('WebTara statuses run in order with plain labels, no CRM step', () => {
  assert.deepEqual(WEBTARA_STEPS, ['waiting_form', 'form_received', 'photos_received', 'ready_to_build', 'building', 'preview_ready', 'live']);
  assert.equal(WEBTARA_LABEL.ready_to_build, 'Ready to build');
  assert.equal(WEBTARA_STEPS.some((s) => s.includes('crm')), false);
});

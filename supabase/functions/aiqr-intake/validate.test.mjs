import test from 'node:test';
import assert from 'node:assert';
import { validateLead, validateEvent } from './validate.js';

const lead = { type: 'lead', shop: 'Swarna Jewellers', category: 'jewellery', lang: 'hi', walkIns: 10, choice: 'trial',
  city: 'Pune', phone: '+91 98765 43210', at: '2026-12-16T10:00:00Z', bill: 30000, saved: 936, multiple: 8.4, plan: 'startup', src: 'sales-1001' };

test('validateLead accepts the page lead and cleans the phone', () => {
  const r = validateLead(lead);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.lead.phone, '9876543210');
  assert.strictEqual(r.lead.source, 'sales:1001');
  assert.strictEqual(r.lead.plan, 'startup');
});
test('validateLead rejects bad phone and shop names', () => {
  assert.strictEqual(validateLead({ ...lead, phone: '12345' }).ok, false);
  assert.strictEqual(validateLead({ ...lead, shop: '' }).ok, false);
  assert.strictEqual(validateLead({ ...lead, shop: 'x'.repeat(40) }).ok, false);
});
test('sources are mapped or fall back to amuwa', () => {
  assert.strictEqual(validateLead({ ...lead, src: 'printshop-12' }).lead.source, 'printshop:12');
  assert.strictEqual(validateLead({ ...lead, src: 'partner-sanjli' }).lead.source, 'partner:sanjli');
  assert.strictEqual(validateLead({ ...lead, src: 'bogus!!' }).lead.source, 'amuwa');
  assert.strictEqual(validateLead({ ...lead, src: undefined }).lead.source, 'amuwa');
});
test('unknown choice and plan fall back safely', () => {
  const r = validateLead({ ...lead, choice: 'gold', plan: 'x' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(validateLead({ ...lead, plan: 'x' }).lead.plan, 'basic');
});
test('validateEvent', () => {
  assert.deepStrictEqual(validateEvent({ screen: 3, src: 'sales-1001' }), { ok: true, screen: 3, source: 'sales:1001' });
  assert.strictEqual(validateEvent({ screen: 12 }).ok, false);
  assert.strictEqual(validateEvent({ screen: '3' }).ok, false);
});

test('repeatAction: update a lead, note an order in progress, start fresh after cancel, close or no order', async () => {
  const { repeatAction } = await import('./validate.js');
  assert.strictEqual(repeatAction('lead'), 'update');
  assert.strictEqual(repeatAction('deployment'), 'note');
  assert.strictEqual(repeatAction('live'), 'note');
  assert.strictEqual(repeatAction('cancelled'), 'insert');
  assert.strictEqual(repeatAction('closed'), 'insert');
  assert.strictEqual(repeatAction(undefined), 'insert');
});

const setup = { name: 'Ramesh Soni', location: 'https://maps.app.goo.gl/abc123', address: '12 MG Road, Camp', pincode: '411001',
  instagram: 'https://instagram.com/swarna', website: 'swarna.in', whatsapp: '' };
test('Basic needs setup details and keeps them cleaned', () => {
  const r = validateLead({ ...lead, choice: 'basic', setup });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.lead.setup.pincode, '411001');
  assert.strictEqual(r.lead.setup.whatsapp, '9876543210'); // defaults to the phone already given
  assert.strictEqual(r.lead.setup.website, 'https://swarna.in');
  assert.strictEqual(validateLead({ ...lead, choice: 'basic' }).ok, false);
});
test('Basic setup rejects bad pincode, location and links', () => {
  assert.strictEqual(validateLead({ ...lead, choice: 'basic', setup: { ...setup, pincode: '41100' } }).ok, false);
  assert.strictEqual(validateLead({ ...lead, choice: 'basic', setup: { ...setup, location: '' } }).ok, false);
  assert.strictEqual(validateLead({ ...lead, choice: 'basic', setup: { ...setup, location: 'javascript:alert(1)' } }).ok, false);
  assert.strictEqual(validateLead({ ...lead, choice: 'basic', setup: { ...setup, instagram: 'not a link' } }).ok, false);
  assert.strictEqual(validateLead({ ...lead, choice: 'basic', setup: { ...setup, name: 'x' } }).ok, false);
  assert.strictEqual(validateLead({ ...lead, choice: 'basic', setup: { ...setup, address: 'short' } }).ok, false);
  assert.strictEqual(validateLead({ ...lead, choice: 'basic', setup: { ...setup, whatsapp: '123' } }).ok, false);
});
test('other plans ignore setup details', () => {
  const r = validateLead({ ...lead, choice: 'startup', setup });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.lead.setup, undefined);
});

test('trial setup is validated like basic', () => {
  const r = validateLead({ ...lead, choice: 'trial', setup });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.lead.setup.pincode, '411001');
  assert.strictEqual(r.lead.phone, '9876543210');
  const bad = validateLead({ ...lead, choice: 'trial', setup: { ...setup, pincode: '12' } });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.error, 'pincode must be 6 digits');
});

test('a trial without setup details is still taken, as a lead', () => {
  const r = validateLead({ ...lead, choice: 'trial' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.lead.setup, undefined);
});

test('add-ons: known ones kept once, unknown dropped, WebTara dropped for Enterprise', () => {
  const base = { shop: 'Gold', phone: '9876543210', choice: 'startup' };
  assert.deepEqual(validateLead({ ...base, addons: ['appointo', 'webtara', 'appointo', 'gold'] }).lead.addons, ['webtara', 'appointo']);
  assert.deepEqual(validateLead({ ...base, choice: 'enterprise', addons: ['webtara', 'crocodial'] }).lead.addons, ['crocodial']);
  assert.deepEqual(validateLead({ ...base, choice: 'trial', plan: 'enterprise', addons: ['webtara'] }).lead.addons, []);
  assert.deepEqual(validateLead(base).lead.addons, []);
  assert.deepEqual(validateLead({ ...base, addons: 'webtara' }).lead.addons, []);
});

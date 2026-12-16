const test = require('node:test');
const assert = require('node:assert');
const L = require('./logic.js');

test('formatRupees', () => {
  assert.strictEqual(L.formatRupees(2160000), '₹21.6 lakh');
  assert.strictEqual(L.formatRupees(72000), '₹72,000');
  assert.strictEqual(L.formatRupees(100000), '₹1.0 lakh');
});
test('cleanPhone accepts how people type numbers', () => {
  for (const raw of ['9876543210', '+91 98765 43210', '098765-43210', '919876543210', ' (98765) 43210 '])
    assert.strictEqual(L.cleanPhone(raw), '9876543210');
});
test('cleanPhone rejects bad numbers', () => {
  for (const raw of ['', '12345', '5876543210', '98765432101', 'abcdefghij'])
    assert.strictEqual(L.cleanPhone(raw), null);
});
test('cleanShopName', () => {
  assert.strictEqual(L.cleanShopName('  Shree   Jewellers '), 'Shree Jewellers');
  assert.strictEqual(L.cleanShopName('   '), null);
  assert.strictEqual(L.cleanShopName('x'.repeat(60)).length, 40);
});
test('makeCouponCode avoids confusing characters', () => {
  for (let i = 0; i < 200; i++) assert.match(L.makeCouponCode('AIQR'), /^AIQR-[2-9A-HJ-NP-Z]{5}$/);
});
test('fill and dayIndex', () => {
  assert.strictEqual(L.fill('Good morning, {shop}.', { shop: 'Shree' }), 'Good morning, Shree.');
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7].map(L.dayIndex), [0, 1, 1, 1, 1, 2, 3]);
});
test('buildLead keeps only lead fields', () => {
  const lead = L.buildLead({ shop: 'S', category: 'jewellery', lang: 'en', walkIns: 300, choice: 'trial', city: 'Pune', phone: '9876543210', scene: 7, junk: 1 });
  assert.deepStrictEqual(Object.keys(lead).sort(), ['at', 'category', 'choice', 'city', 'lang', 'phone', 'plan', 'shop', 'src', 'walkIns']);
});
test('erasedRatio measures how much of the gold layer is scratched off', () => {
  const px = (...alphas) => Uint8ClampedArray.from(alphas.flatMap((a) => [200, 160, 60, a]));
  assert.strictEqual(L.erasedRatio(px(0, 255, 0, 255), 1), 0.5);
  assert.strictEqual(L.erasedRatio(px(0, 0, 0, 0), 1), 1);
  assert.strictEqual(L.erasedRatio(px(255, 255), 1), 0);
  assert.strictEqual(L.erasedRatio(px(), 1), 0);
  assert.strictEqual(L.erasedRatio(px(0, 255, 255, 255, 0, 255, 255, 255), 4), 1);
});
test('pending leads survive a failed save', () => {
  const store = { data: {}, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = v; }, removeItem(k) { delete this.data[k]; } };
  L.queueLead(store, { phone: '9876543210' });
  L.queueLead(store, { phone: '9123456780' });
  assert.deepStrictEqual(L.takePending(store).map((l) => l.phone), ['9876543210', '9123456780']);
  assert.deepStrictEqual(L.takePending(store), []);
});
test('takePending ignores damaged storage', () => {
  const store = { getItem: () => '{not json', setItem() {}, removeItem() {} };
  assert.deepStrictEqual(L.takePending(store), []);
});
test('Hinglish copy covers every English key', () => {
  const { COPY } = require('./config.js');
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, p + k + '.') : [p + k]));
  assert.deepStrictEqual(keys(COPY.hi).sort(), keys(COPY.en).sort());
});
test('storage helpers never throw when storage is blocked', () => {
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.strictEqual(L.safeGet(blocked, 'k'), '');
  assert.doesNotThrow(() => L.safeSet(blocked, 'k', 'v'));
  const ok = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
  L.safeSet(ok, 'k', 'v');
  assert.strictEqual(L.safeGet(ok, 'k'), 'v');
  assert.strictEqual(L.safeGet(ok, 'none'), '');
});
test('roi default case matches the spec', () => {
  const r = L.roi(10, 30000);
  assert.deepStrictEqual([r.yearWalkIns, r.saved, r.returning, r.extraSales, r.extraProfit], [3120, 936, 28, 840000, 84000]);
  assert.strictEqual(r.plan, 'startup');
  assert.strictEqual(r.multiple, 8.4);
  assert.strictEqual(r.payback, 4);
});
test('roi for a tiny shop never shows a fake multiple', () => {
  const r = L.roi(2, 5000, { scanRate: 0.1, buyAgain: 0.01 });
  assert.strictEqual(r.returning, 0);
  assert.strictEqual(r.multiple, 0);
  assert.strictEqual(r.plan, 'basic');
});
test('roi for a big shop clears 5X', () => {
  assert.ok(L.roi(40, 60000).multiple >= 5);
});
test('readSource keeps only known source tags', () => {
  assert.strictEqual(L.readSource('?src=sales-1001'), 'sales-1001');
  assert.strictEqual(L.readSource('?industry=jewellery&src=printshop-12'), 'printshop-12');
  assert.strictEqual(L.readSource('?src=<script>'), 'amuwa');
  assert.strictEqual(L.readSource(''), 'amuwa');
});
test('buildLead carries the recommended plan and the source', () => {
  const lead = L.buildLead({ shop: 'S', category: 'jewellery', lang: 'en', walkIns: 10, choice: 'trial', city: 'Pune', phone: '9876543210', plan: 'startup', src: 'printshop-12' });
  assert.strictEqual(lead.plan, 'startup');
  assert.strictEqual(lead.src, 'printshop-12');
});

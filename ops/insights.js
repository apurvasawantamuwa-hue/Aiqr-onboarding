// Onboarding insights: read-only. Signups, trial requests, where visitors stop, sources and cities.
import { requireRole, client, el, signOut, toast, STEP_LABEL } from './lib.js';

const me = await requireRole(['onboarding', 'admin']);
const sb = await client();
const main = document.getElementById('main');
document.getElementById('who').textContent = me.name || me.email;
document.getElementById('out').onclick = signOut;

const [{ data: days, error: e1 }, { data: screens, error: e2 }, { data: signups, error: e3 }] = await Promise.all([
  sb.from('insights_signups').select('*').order('day', { ascending: false }),
  sb.from('insights_screens').select('*').order('screen'),
  sb.from('signups_view').select('order_no, shop, city, plan_choice, step, source, created_at').order('created_at', { ascending: false }).limit(500),
]);
if (e1 || e2 || e3) toast((e1 || e2 || e3).message, true);

const sum = (list, key) => list.reduce((n, d) => n + Number(d[key] || 0), 0);
const within = (n) => (days || []).filter((d) => new Date(d.day) >= new Date(Date.now() - n * 86400e3));
const today = (days || []).filter((d) => d.day === new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));

function bars(rows, labelKey, valueKey) {
  const max = Math.max(1, ...rows.map((r) => Number(r[valueKey])));
  return el('div', { className: 'bars' }, ...rows.map((r) => {
    const i = el('i'); i.style.width = (Number(r[valueKey]) / max) * 100 + '%';
    return el('div', { className: 'b' }, el('span', { textContent: r[labelKey] }), el('span', null, i), el('b', { textContent: r[valueKey] }));
  }));
}
function groupCount(list, key) {
  const m = new Map();
  for (const s of list) m.set(s[key] || '—', (m.get(s[key] || '—') || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ k, n }));
}
const month = within(30);
const screenRows = Array.from({ length: 11 }, (_, i) => ({ s: 'Screen ' + (i + 1), n: Number((screens || []).find((x) => x.screen === i + 1)?.visitors || 0) }));

main.replaceChildren(
  el('div', { className: 'stats' },
    ...[['Signups today', sum(today, 'signups')], ['Signups this week', sum(within(7), 'signups')], ['Signups this month', sum(month, 'signups')],
      ['Trial requests (30 days)', sum(month, 'trials')], ['Basic', sum(month, 'basic')], ['Startup', sum(month, 'startup')], ['Enterprise', sum(month, 'enterprise')]]
      .map(([t, n]) => el('div', { className: 'stat' }, el('b', { textContent: n }), t))),
  el('section', null, el('h2', { textContent: 'Where visitors stop (last 30 days)', style: 'font-size:16px;color:var(--gold-2)' }),
    el('p', { className: 'muted', textContent: 'How many visitors reached each screen of the onboarding page. A big drop between two screens shows where owners lose interest.' }),
    bars(screenRows, 's', 'n')),
  el('section', null, el('h2', { textContent: 'Signups by source', style: 'font-size:16px;color:var(--gold-2)' }), bars(groupCount(signups || [], 'source'), 'k', 'n')),
  el('section', null, el('h2', { textContent: 'Signups by city', style: 'font-size:16px;color:var(--gold-2)' }), bars(groupCount(signups || [], 'city').slice(0, 15), 'k', 'n')),
  el('section', null, el('h2', { textContent: 'Latest signups', style: 'font-size:16px;color:var(--gold-2)' }),
    el('div', { style: 'overflow-x:auto' }, el('table', null,
      el('thead', null, el('tr', null, ...['Order', 'Shop', 'City', 'Choice', 'Step', 'Source', 'Date'].map((h) => el('th', { textContent: h })))),
      el('tbody', null, ...(signups || []).slice(0, 100).map((s) => el('tr', null,
        ...[s.order_no, s.shop, s.city, s.plan_choice, STEP_LABEL[s.step] || s.step, s.source, new Date(s.created_at).toLocaleDateString('en-IN')].map((v) => el('td', { textContent: v })))))))));

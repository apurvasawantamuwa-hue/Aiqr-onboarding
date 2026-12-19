// Admin view: today, all orders (confirm, move, cancel, invoice), settings, users, partners.
import { requireRole, client, el, rpc, toast, waitedLabel, avatar, mountShell, setActive, STEP_LABEL, PACKAGE_LABEL, TEAM_LABEL, ROLE_LABEL, PRICE } from './lib.js';
import { openDetail } from './detail.js';
import { SUPABASE_URL } from './config.js';

const me = await requireRole(['admin']);
const sb = await client();
const view = document.getElementById('view');
mountShell(me, 'today');
const STEPS = ['lead', 'requirements', 'deployment', 'trial', 'trial_ended', 'print', 'dispatch', 'live', 'closed', 'cancelled'];
let refreshList = () => {}; // set by the Orders tab so admin actions refresh the list behind the drawer
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

const TABS = { today, orders, settings, users, partners };
const SUBS = { orders: 'Confirm, move, cancel and invoice', settings: 'Overdue limits, switches and requirements', users: 'Who can sign in, and their team', partners: 'Referral partners, print shops and sales links' };
let params = new URLSearchParams(); // e.g. #orders?step=deployment from a board's "Show all"
function show(hash) {
  let [name, query] = hash.split('?');
  params = new URLSearchParams(query || '');
  if (!TABS[name]) name = 'today';
  setActive(name);
  const h = new Date().getHours();
  document.getElementById('title').textContent = name === 'today' ? `Good ${h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'}, ${(me.name || '').split(' ')[0] || 'there'}` : name[0].toUpperCase() + name.slice(1);
  document.getElementById('sub').textContent = name === 'today' ? new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }) : SUBS[name];
  view.replaceChildren(el('p', { className: 'muted', textContent: 'Loading…' }));
  TABS[name]().catch((e) => toast(e.message, true));
}
window.addEventListener('hashchange', () => show(location.hash.slice(1)));

const SHORT = { lead: 'NEW', requirements: 'REQ', deployment: 'DEP', trial: 'TRL', trial_ended: 'END', print: 'PRT', dispatch: 'DSP', live: 'LIVE' };
const withStep = (node, step) => { node.dataset.step = step; return node; };

async function today() {
  const [{ data: all, error }, { data: cards }] = await Promise.all([
    sb.from('orders').select('id, order_no, shop, city, step, package, plan_choice, created_at'),
    sb.from('board_cards').select('*'),
  ]);
  if (error) throw new Error(error.message);
  const orders = all || [], active = cards || [];
  const since = new Date(); since.setHours(0, 0, 0, 0);
  const count = (s) => orders.filter((o) => o.step === s).length;
  const late = (s) => active.filter((c) => c.step === s && c.overdue).length;
  const leads = orders.filter((o) => o.step === 'lead').sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const newToday = orders.filter((o) => new Date(o.created_at) >= since).length;
  const tile = (step, label, n, note) => withStep(el('a', { className: 'tile', href: step === 'lead' || step === 'live' ? '#orders?step=' + step : 'board.html' },
    el('span', { textContent: label }), el('b', { textContent: n }), el('small', { textContent: note })), step);
  const lateNote = (s) => (late(s) ? late(s) + ' overdue' : 'On time');
  const overdue = active.filter((c) => c.overdue).sort((a, b) => b.waited_hours - a.waited_hours);
  const orow = (o, sub, mid, right) => withStep(el('button', { type: 'button', className: 'orow', onclick: () => orderPanel(o.id) },
    el('span', { className: 'ic', textContent: SHORT[o.step] || '' }), el('span', null, el('b', { textContent: o.shop }), el('small', { textContent: sub })), mid, right), o.step);

  view.replaceChildren(
    el('div', { className: 'tiles' },
      tile('lead', 'Leads to confirm', leads.length, newToday ? newToday + ' new today' : 'No new leads today'),
      ...['requirements', 'deployment'].map((s) => tile(s, STEP_LABEL[s], count(s), lateNote(s))),
      tile('trial', 'On trial', count('trial'), count('trial_ended') ? count('trial_ended') + ' ended, to call' : 'None ended'),
      ...['print', 'dispatch'].map((s) => tile(s, STEP_LABEL[s], count(s), lateNote(s))),
      tile('live', 'Live', count('live'), 'Stands on counters')),
    el('div', { className: 'grid2' },
      el('div', { style: 'display:grid;gap:18px' },
        el('div', { className: 'panel' }, el('h2', null, 'Needs attention', overdue.length ? el('span', { className: 'tag red', textContent: overdue.length + ' overdue' }) : null),
          overdue.length ? el('div', { className: 'rows' }, ...overdue.map((c) => orow(c, `${c.order_no} · ${STEP_LABEL[c.step]} · ${c.claimer_name || 'Unclaimed'}`,
            avatar(c.claimer_name), el('span', { className: 'wait', textContent: waitedLabel(Number(c.waited_hours)) }))))
            : el('div', { className: 'calm', textContent: 'Nothing overdue. Every order is on time.' })),
        el('div', { className: 'panel' }, el('h2', null, 'Leads to confirm', leads.length ? el('span', { className: 'tag', textContent: leads.length }) : null),
          leads.length ? el('div', { className: 'rows' }, ...leads.slice(0, 8).map((o) => orow(o, `${o.order_no}${o.city ? ' · ' + o.city : ''}`,
            el('span', { className: 'tag plain', textContent: PACKAGE_LABEL[o.package] || (o.plan_choice === 'trial' ? 'Free trial' : PACKAGE_LABEL[o.plan_choice]) || 'No package yet' }), el('span', { className: 'btn small', textContent: 'Open' }))))
            : el('p', { className: 'muted', style: 'margin:0', textContent: 'No leads waiting. Every signup lands here first for the Onboarding team to check and confirm.' }))),
      el('div', { style: 'display:grid;gap:18px' }, trend(orders), load(active))));
}

// New orders per day for the last 14 days, as an area chart. Bars start at a small height so empty days still show.
function trend(orders) {
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 13 + i); return d; });
  const per = days.map((d) => orders.filter((o) => { const c = new Date(o.created_at); return c >= d && c < new Date(d.getTime() + 864e5); }).length);
  const total = per.reduce((a, b) => a + b, 0), max = Math.max(1, ...per);
  const pts = per.map((n, i) => [i * (600 / 13), 150 - (n / max) * 130]);
  // smooth curve through the points (Catmull-Rom turned into cubic Bezier segments)
  const f = (n) => n.toFixed(1);
  const line = pts.reduce((d, p, i) => {
    if (!i) return `M${f(p[0])} ${f(p[1])}`;
    const p0 = pts[i - 2] || pts[i - 1], p1 = pts[i - 1], p3 = pts[i + 1] || p;
    return d + ` C${f(p1[0] + (p[0] - p0[0]) / 6)} ${f(p1[1] + (p[1] - p0[1]) / 6)} ${f(p[0] - (p3[0] - p1[0]) / 6)} ${f(p[1] - (p3[1] - p1[1]) / 6)} ${f(p[0])} ${f(p[1])}`;
  }, '');
  const box = el('div', { className: 'panel chart' }, el('h2', null, 'New orders, last 14 days'), el('div', { className: 'big', textContent: total + (total === 1 ? ' order' : ' orders') }));
  const g = el('div');
  g.innerHTML = `<svg viewBox="0 0 600 160" preserveAspectRatio="none" role="img" aria-label="${total} new orders in the last 14 days">
    <defs><linearGradient id="ar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6D4AE8" stop-opacity=".28"/><stop offset="1" stop-color="#6D4AE8" stop-opacity="0"/></linearGradient></defs>
    <path d="${line} L600 160 L0 160 Z" fill="url(#ar)"/><path d="${line}" fill="none" stroke="#6D4AE8" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
  box.append(g.firstElementChild, el('div', { className: 'axis' }, el('span', { textContent: days[0].toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) }), el('span', { textContent: 'Today' })));
  return box;
}

// Open work per team as a ring.
function load(active) {
  const teams = [['Onboarding', 'requirements', active.filter((c) => ['lead', 'trial_ended', 'requirements'].includes(c.step)).length],
    ['Deployment', 'deployment', active.filter((c) => c.step === 'deployment' || c.step === 'trial').length], ['Dispatch', 'dispatch', active.filter((c) => c.step === 'print' || c.step === 'dispatch').length]];
  const total = teams.reduce((a, t) => a + t[2], 0), C = 2 * Math.PI * 42;
  let off = 0;
  const arcs = teams.map(([, step, n]) => { const len = total ? (n / total) * C : 0; const s = `<circle cx="56" cy="56" r="42" fill="none" stroke="var(--c-${step})" stroke-width="14" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 56 56)"/>`; off += len; return s; }).join('');
  const ring = el('div');
  ring.innerHTML = `<svg viewBox="0 0 112 112" role="img" aria-label="${total} open orders across teams"><circle cx="56" cy="56" r="42" fill="none" stroke="#EEF0F6" stroke-width="14"/>${arcs}
    <text x="56" y="54" text-anchor="middle" font-size="24" font-weight="800" fill="#141826">${total}</text><text x="56" y="72" text-anchor="middle" font-size="11" fill="#5C6378">open</text></svg>`;
  return el('div', { className: 'panel' }, el('h2', null, 'Team load'),
    el('div', { className: 'ring' }, ring.firstElementChild, el('div', { className: 'legend' }, ...teams.map(([name, step, n]) => withStep(el('div', null, el('i'), name, el('b', { textContent: n })), step)))));
}

function table(head, rows, ids) {
  return el('div', { style: 'overflow-x:auto' }, el('table', null,
    el('thead', null, el('tr', null, ...head.map((h) => el('th', { textContent: h })))),
    el('tbody', null, ...rows.map((r, i) => {
      const tr = el('tr', null, ...r.map((v, j) => { const td = el('td', null, v); td.dataset.label = head[j]; return td; }));
      if (ids) { tr.style.cursor = 'pointer'; tr.tabIndex = 0; tr.onclick = () => orderPanel(ids[i]); tr.onkeydown = (e) => { if (e.key === 'Enter') orderPanel(ids[i]); }; }
      return tr;
    }))));
}

async function orders() {
  const f = { step: el('select', null, el('option', { value: '', textContent: 'All steps' }), ...STEPS.map((s) => el('option', { value: s, textContent: STEP_LABEL[s] || s }))),
    pkg: el('select', null, el('option', { value: '', textContent: 'All packages' }), ...Object.keys(PRICE).map((p) => el('option', { value: p, textContent: PACKAGE_LABEL[p] }))),
    q: el('input', { type: 'text', placeholder: 'Shop, phone or order no.' }) };
  Object.values(f).forEach((x) => x.setAttribute('aria-label', x.placeholder || 'Filter'));
  if (params.get('step')) f.step.value = params.get('step');
  const out = el('div');
  const PAGE = 50;
  let page = 0;
  const pager = el('div', { style: 'display:flex;gap:10px;align-items:center;justify-content:flex-end;margin-top:14px' });
  const run = async () => {
    let query = sb.from('admin_orders').select('id, order_no, shop, phone, city, plan_choice, package, step, source, created_at', { count: 'exact' })
      .order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
    if (f.step.value) query = query.eq('step', f.step.value);
    if (f.pkg.value) query = query.eq('package', f.pkg.value);
    const term = f.q.value.trim().replace(/[%,()]/g, '');
    if (term) query = query.or(`shop.ilike.%${term}%,phone.ilike.%${term}%,order_no.ilike.%${term}%`);
    const { data, error, count } = await query;
    if (error) return toast(error.message, true);
    const pages = Math.max(1, Math.ceil((count || 0) / PAGE));
    pager.replaceChildren(el('span', { className: 'muted', textContent: count ? `${page * PAGE + 1}–${page * PAGE + data.length} of ${count} orders` : 'No orders match' }),
      el('button', { type: 'button', className: 'btn small', textContent: 'Previous', disabled: page === 0, onclick: () => { page--; run(); } }),
      el('button', { type: 'button', className: 'btn small', textContent: 'Next', disabled: page >= pages - 1, onclick: () => { page++; run(); } }));
    out.replaceChildren(table(['Order', 'Shop', 'City', 'Choice', 'Step', 'Source', 'Signed up'],
      data.map((o) => [o.order_no, o.shop, o.city, o.plan_choice, withStep(el('span', { className: 'tag step', textContent: STEP_LABEL[o.step] || o.step }), o.step), o.source || '—', new Date(o.created_at).toLocaleDateString('en-IN')]), data.map((o) => o.id)));
  };
  refreshList = run;
  const first = () => { page = 0; run(); }; // a new filter starts again at page 1
  Object.values(f).forEach((x) => { x.onchange = first; });
  f.q.oninput = () => { clearTimeout(f.q.t); f.q.t = setTimeout(first, 300); };
  view.replaceChildren(el('div', { className: 'filters' }, f.step, f.pkg, f.q), out, pager);
  run();
}

async function orderPanel(id) {
  await openDetail(id, me, () => {});
  const drawer = document.querySelector('.drawer');
  const { data: o } = await sb.from('admin_orders').select('*').eq('id', id).single();
  const box = el('div', { style: 'display:grid;gap:10px' }, el('h3', { textContent: 'Admin actions' }));
  const to = el('select', null, ...STEPS.map((s) => el('option', { value: s, textContent: STEP_LABEL[s] || s, selected: s === o.step })));
  const note = el('input', { type: 'text', placeholder: 'Why (required)' });
  to.setAttribute('aria-label', 'Move to step'); note.setAttribute('aria-label', 'Reason');
  box.append(el('label', null, 'Move to step', to), note,
    el('button', { type: 'button', className: 'btn', textContent: 'Move', onclick: async () => {
      try { await rpc('admin_move', { p_order: id, p_to: to.value, p_note: note.value }); toast('Moved'); refreshList(); orderPanel(id); } catch (e) { toast(e.message, true); }
    } }),
    el('button', { type: 'button', className: 'btn', textContent: 'Quotation / invoice', onclick: () => invoice(o) }));
  drawer.insertBefore(box, drawer.children[1]);
}

async function invoice(o) {
  const { data: s } = await sb.from('settings').select('company').single();
  const c = s.company || {};
  const amount = o.payment_amount || PRICE[o.package] || PRICE[o.plan_choice] || 0;
  const w = window.open('', '_blank');
  if (!w) return toast('Allow pop-ups to open the invoice.', true);
  const d = w.document;
  d.title = (o.payment_status === 'paid' ? 'Invoice ' : 'Quotation ') + o.order_no;
  const st = d.createElement('style');
  st.textContent = 'body{font:14px system-ui;margin:32px;color:#111}h1{font-size:20px}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border:1px solid #ccc;padding:8px;text-align:left}.warn{background:#fff3cd;padding:8px}';
  d.head.append(st);
  const add = (tag, text, cls) => { const e = d.createElement(tag); e.textContent = text; if (cls) e.className = cls; d.body.append(e); return e; };
  if (!c.name) add('p', 'Company details missing — fill them in Admin > Settings.', 'warn');
  add('h1', (o.payment_status === 'paid' ? 'Invoice ' : 'Quotation ') + (c.invoice_prefix || '') + o.order_no);
  add('p', [c.name, c.address, c.gst ? 'GST: ' + c.gst : ''].filter(Boolean).join(' · '));
  add('p', `To: ${o.shop}${o.owner_name ? ', ' + o.owner_name : ''} · ${o.city} · Date: ${new Date().toLocaleDateString('en-IN')}`);
  const t = d.createElement('table');
  const rows = [['Item', 'Amount'], [`AIQR ${PACKAGE_LABEL[o.package] || o.plan_choice} — 1 year`, inr(amount)]];
  if (c.gst) rows.push(['GST 18% (included)', inr(Math.round(amount - amount / 1.18))]);
  rows.push(['Total', inr(amount)]);
  rows.forEach((r, i) => { const tr = d.createElement('tr'); r.forEach((v) => { const td = d.createElement(i ? 'td' : 'th'); td.textContent = v; tr.append(td); }); t.append(tr); });
  d.body.append(t);
  if (o.payment_ref) add('p', 'Payment reference: ' + o.payment_ref);
  w.print();
}

async function settings() {
  const { data: s, error } = await sb.from('settings').select('*').single();
  if (error) throw new Error(error.message);
  const field = (label, value, type = 'text') => { const i = el('input', { type, value: value ?? '' }); return [i, el('label', null, label, i)]; };
  const [trial, trialL] = [el('input', { type: 'checkbox', checked: s.trial_production }), null];
  const company = ['name', 'address', 'gst', 'invoice_prefix'].map((k) => [k, ...field({ name: 'Company name', address: 'Address', gst: 'GST number (blank if none)', invoice_prefix: 'Invoice prefix' }[k], s.company[k])]);
  const limits = Object.keys(s.limits_hours).map((k) => [k, ...field(`Time limit for ${STEP_LABEL[k] || k} (hours)`, s.limits_hours[k], 'number')]);
  const pct = Object.keys(s.commission_pct).map((k) => [k, ...field(`Commission % for ${k}`, s.commission_pct[k], 'number')]);
  const sw = Object.keys(s.switches).map((k) => [k, el('input', { type: 'checkbox', checked: s.switches[k] })]);
  const fixed = ['basic', 'startup', 'enterprise'].map((k) => [k, ...field(`Amuwa's price to partners for ${k[0].toUpperCase() + k.slice(1)} (Rs, blank = not on sale)`, (s.partner_fixed_price || {})[k], 'number')]);
  const save = async () => {
    const bad = fixed.find(([, i]) => i.value !== '' && !(Number.isInteger(Number(i.value)) && Number(i.value) > 0));
    if (bad) return toast('Partner prices must be whole rupees above 0.', true);
    const pick = (list, num) => Object.fromEntries(list.map(([k, i]) => [k, num ? Number(i.value) : i.value.trim()]));
    const { error: e } = await sb.from('settings').update({
      trial_production: trial.checked, company: pick(company), limits_hours: pick(limits, true), commission_pct: pick(pct, true),
      switches: Object.fromEntries(sw.map(([k, i]) => [k, i.checked])),
      partner_fixed_price: Object.fromEntries(fixed.filter(([, i]) => i.value !== '').map(([k, i]) => [k, Number(i.value)])),
    }).eq('id', 1);
    e ? toast(e.message, true) : toast('Settings saved');
  };
  view.replaceChildren(el('div', { className: 'narrow', style: 'margin:0;max-width:640px' },
    el('label', { className: 'check' }, trial, 'Free trials on: the Onboarding team can confirm trial signups (Basic features, no stand until they pay). Off: trial signups wait as leads.'),
    el('h3', { textContent: 'Company (for invoices)' }), ...company.map((c) => c[2]),
    el('h3', { textContent: 'Time limits' }), ...limits.map((c) => c[2]),
    el('h3', { textContent: 'Commission (print shops and sales people)' }), ...pct.map((c) => c[2]),
    el('h3', { textContent: 'Partner sites: Amuwa\'s fixed price' }), el('p', { className: 'muted', textContent: 'Partners sell at their own price; the rest above this price is their cut. A partner site stays off until at least one price is set.' }), ...fixed.map((c) => c[2]),
    el('h3', { textContent: 'Automation switches' }), ...sw.map(([k, i]) => el('label', { className: 'check' }, i, k.replace('_', ' '))),
    el('button', { type: 'button', className: 'btn primary', textContent: 'Save settings', onclick: save })));
  void trialL;
}

async function users() {
  const { data } = await sb.from('staff').select('user_id, name, role, team, active').order('role');
  const email = el('input', { type: 'email', placeholder: 'Email' });
  const name = el('input', { type: 'text', placeholder: 'Name' });
  const role = el('select', null, ...['production', 'deployment', 'dispatch', 'onboarding', 'admin'].map((r) => el('option', { value: r, textContent: ROLE_LABEL[r] })));
  [email, name, role].forEach((x) => x.setAttribute('aria-label', x.placeholder || 'Role'));
  const invite = async () => {
    const { data: { session } } = await sb.auth.getSession();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/aiqr-admin-users`, { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.access_token },
      body: JSON.stringify({ email: email.value.trim(), name: name.value.trim(), role: role.value }) });
    const r = await res.json();
    r.ok ? (toast('Invited — they get an email to set a password'), users()) : toast(r.error, true);
  };
  const rows = (data || []).map((u) => {
    if (u.role === 'partner') { // a partner login is made from Partners and keeps its role; only active can change here
      const act = el('input', { type: 'checkbox', checked: u.active });
      act.onchange = () => sb.from('staff').update({ active: act.checked }).eq('user_id', u.user_id).then(({ error }) => error ? toast(error.message, true) : toast('Saved'));
      return [u.name, ROLE_LABEL.partner, '—', el('label', { className: 'check' }, act, 'active')];
    }
    const sel = el('select', null, ...['production', 'deployment', 'dispatch', 'onboarding', 'admin'].map((r) => el('option', { value: r, textContent: ROLE_LABEL[r], selected: r === u.role })));
    const act = el('input', { type: 'checkbox', checked: u.active });
    // team only matters in Deployment: Mapping (default), Meta verification, WhatsApp, Website or Customer support
    const team = el('select', { disabled: u.role !== 'deployment' }, el('option', { value: '', textContent: '—' }),
      ...Object.entries(TEAM_LABEL).map(([k, t]) => el('option', { value: k, textContent: t, selected: k === u.team })));
    const upd = () => sb.from('staff').update({ role: sel.value, team: sel.value === 'deployment' ? team.value || 'mapping' : null, active: act.checked }).eq('user_id', u.user_id)
      .then(({ error }) => error ? toast(error.message, true) : (toast('Saved'), users()));
    sel.onchange = upd; act.onchange = upd; team.onchange = upd;
    sel.setAttribute('aria-label', 'Role for ' + u.name); team.setAttribute('aria-label', 'Team for ' + u.name);
    return [u.name, sel, team, el('label', { className: 'check' }, act, 'active')];
  });
  view.replaceChildren(el('div', { className: 'filters' }, email, name, role, el('button', { type: 'button', className: 'btn primary', textContent: 'Invite', onclick: invite })),
    table(['Name', 'Role', 'Team', 'Status'], rows));
}

async function partners() {
  const { data } = await sb.from('partners').select('*').order('kind');
  const kind = el('select', null, ...['partner', 'printshop', 'sales'].map((k) => el('option', { value: k, textContent: k })));
  const code = el('input', { type: 'text', placeholder: 'Code (sanjli, 12, 1001)' });
  const name = el('input', { type: 'text', placeholder: 'Name' });
  const pct = el('input', { type: 'number', placeholder: 'Commission % (print shop, sales)', min: 0, max: 100 });
  [kind, code, name, pct].forEach((x) => x.setAttribute('aria-label', x.placeholder || 'Kind'));
  const add = async () => {
    const { error } = await sb.from('partners').insert({ kind: kind.value, code: code.value.trim().toLowerCase(), name: name.value.trim(), commission_pct: Number(pct.value) || 0 });
    error ? toast(error.message, true) : (toast('Added'), partners());
  };
  const base = 'https://apurvasawantamuwa-hue.github.io/Aiqr-onboarding/';
  const linkFor = (p) => p.kind === 'partner' ? `${base}?p=${p.code}` : `${base}?src=${p.kind}-${p.code}`;
  const save = (p, patch) => sb.from('partners').update(patch).eq('id', p.id).then(({ error }) => error ? toast(error.message, true) : toast('Saved'));
  const invite = async (p, email) => {
    const { data: { session } } = await sb.auth.getSession();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/aiqr-admin-users`, { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.access_token },
      body: JSON.stringify({ email: email.trim(), name: p.contact_name || p.name, role: 'partner', partner_id: p.id }) });
    const r = await res.json();
    r.ok ? toast('Invited — they get an email to set a password') : toast(r.error, true);
  };
  const rows = (data || []).map((p) => {
    const copy = el('button', { type: 'button', className: 'btn small', textContent: 'Copy link', onclick: () => navigator.clipboard.writeText(linkFor(p)).then(() => toast('Copied')) });
    if (p.kind !== 'partner') return [p.kind, p.code, p.name, String(p.commission_pct) + '%', '—', copy];
    // partner site: bank account (gateway linked account) status decides whether the site can go live
    const status = el('select', { ariaLabel: 'Bank account status for ' + p.name },
      ...[['pending', 'Bank not verified'], ['active', 'Bank verified'], ['suspended', 'Suspended']].map(([v, t]) => el('option', { value: v, textContent: t, selected: v === p.account_status })));
    status.onchange = () => save(p, { account_status: status.value });
    const acct = el('input', { type: 'text', value: p.gateway_account_id || '', placeholder: 'Gateway account id', ariaLabel: 'Gateway account id for ' + p.name });
    acct.onchange = () => save(p, { gateway_account_id: acct.value.trim() || null });
    const email = el('input', { type: 'email', placeholder: 'Login email', ariaLabel: 'Login email for ' + p.name });
    const inv = el('button', { type: 'button', className: 'btn small', textContent: 'Invite login', onclick: () => email.value.trim() ? invite(p, email.value) : toast('Enter their email first', true) });
    return [p.kind, p.code, p.brand_name || p.name, el('div', null, status, acct), el('div', null, email, inv), copy];
  });
  view.replaceChildren(el('div', { className: 'filters' }, kind, code, name, pct, el('button', { type: 'button', className: 'btn primary', textContent: 'Add', onclick: add })),
    table(['Kind', 'Code', 'Name', 'Bank / commission', 'Partner login', 'Their link'], rows));
}

show(location.hash.slice(1) || 'today');

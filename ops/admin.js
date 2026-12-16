// Admin view: today, all orders (confirm, move, cancel, invoice), settings, users, partners.
import { requireRole, client, el, rpc, toast, signOut, waitedLabel, STEP_LABEL, PACKAGE_LABEL } from './lib.js';
import { openDetail } from './detail.js';
import { SUPABASE_URL } from './config.js';

const me = await requireRole(['admin']);
const sb = await client();
const view = document.getElementById('view');
document.getElementById('who').textContent = me.name || me.email;
document.getElementById('out').onclick = signOut;
const STEPS = ['lead', 'requirements', 'deployment', 'print', 'dispatch', 'live', 'closed', 'cancelled'];
const PRICE = { basic: 5000, startup: 10000, enterprise: 25000 };
let refreshList = () => {}; // set by the Orders tab so admin actions refresh the list behind the drawer
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

const TABS = { today, orders, settings, users, partners };
const tabs = document.getElementById('tabs');
function show(name) {
  tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === name)));
  view.replaceChildren(el('p', { className: 'muted', textContent: 'Loading…' }));
  TABS[name]().catch((e) => toast(e.message, true));
}
tabs.append(...Object.keys(TABS).map((t) => el('button', { type: 'button', className: 'btn small', textContent: t[0].toUpperCase() + t.slice(1), onclick: () => show(t) })));
tabs.querySelectorAll('button').forEach((b) => { b.dataset.t = b.textContent.toLowerCase(); });

async function today() {
  const [{ data: all }, { data: cards }] = await Promise.all([
    sb.from('orders').select('step, package, created_at'),
    sb.from('board_cards').select('*').eq('overdue', true),
  ]);
  const count = (f) => (all || []).filter(f).length;
  const since = new Date(); since.setHours(0, 0, 0, 0);
  view.replaceChildren(
    el('div', { className: 'stats' },
      ...[['New leads today', count((o) => new Date(o.created_at) >= since)], ['Waiting to confirm', count((o) => o.step === 'lead')],
        ...['requirements', 'deployment', 'print', 'dispatch', 'live'].map((s) => [STEP_LABEL[s], count((o) => o.step === s)])]
        .map(([t, n]) => el('div', { className: 'stat' }, el('b', { textContent: n }), t))),
    el('h2', { textContent: 'Overdue', style: 'color:var(--gold-2);font-size:17px' }),
    (cards || []).length ? table(['Order', 'Shop', 'Step', 'Claimed by', 'Waiting'], cards.map((c) =>
      [c.order_no, c.shop, STEP_LABEL[c.step], c.claimer_name || '—', waitedLabel(Number(c.waited_hours))]), cards.map((c) => c.id))
      : el('p', { className: 'muted', textContent: 'Nothing overdue.' }));
}

function table(head, rows, ids) {
  return el('div', { style: 'overflow-x:auto' }, el('table', null,
    el('thead', null, el('tr', null, ...head.map((h) => el('th', { textContent: h })))),
    el('tbody', null, ...rows.map((r, i) => {
      const tr = el('tr', null, ...r.map((v) => el('td', null, v)));
      if (ids) { tr.style.cursor = 'pointer'; tr.tabIndex = 0; tr.onclick = () => orderPanel(ids[i]); tr.onkeydown = (e) => { if (e.key === 'Enter') orderPanel(ids[i]); }; }
      return tr;
    }))));
}

async function orders() {
  const f = { step: el('select', null, el('option', { value: '', textContent: 'All steps' }), ...STEPS.map((s) => el('option', { value: s, textContent: STEP_LABEL[s] || s }))),
    pkg: el('select', null, el('option', { value: '', textContent: 'All packages' }), ...Object.keys(PRICE).map((p) => el('option', { value: p, textContent: PACKAGE_LABEL[p] }))),
    q: el('input', { type: 'text', placeholder: 'Shop, phone or order no.' }) };
  Object.values(f).forEach((x) => x.setAttribute('aria-label', x.placeholder || 'Filter'));
  const out = el('div');
  const run = async () => {
    let query = sb.from('admin_orders').select('id, order_no, shop, phone, city, plan_choice, package, step, source, created_at').order('created_at', { ascending: false }).limit(300);
    if (f.step.value) query = query.eq('step', f.step.value);
    if (f.pkg.value) query = query.eq('package', f.pkg.value);
    const term = f.q.value.trim().replace(/[%,()]/g, '');
    if (term) query = query.or(`shop.ilike.%${term}%,phone.ilike.%${term}%,order_no.ilike.%${term}%`);
    const { data, error } = await query;
    if (error) return toast(error.message, true);
    out.replaceChildren(table(['Order', 'Shop', 'City', 'Choice', 'Step', 'Source', 'Signed up'],
      data.map((o) => [o.order_no, o.shop, o.city, o.plan_choice, STEP_LABEL[o.step] || o.step, o.source, new Date(o.created_at).toLocaleDateString('en-IN')]), data.map((o) => o.id)));
  };
  refreshList = run;
  Object.values(f).forEach((x) => { x.onchange = run; });
  f.q.oninput = () => { clearTimeout(f.q.t); f.q.t = setTimeout(run, 300); };
  view.replaceChildren(el('div', { className: 'filters' }, f.step, f.pkg, f.q), out);
  run();
}

async function orderPanel(id) {
  await openDetail(id, me, () => {});
  const drawer = document.querySelector('.drawer');
  const { data: o } = await sb.from('admin_orders').select('*').eq('id', id).single();
  const box = el('div', { style: 'display:grid;gap:10px' }, el('h3', { textContent: 'Admin actions' }));
  if (o.step === 'lead') {
    const amt = el('input', { type: 'number', min: 0, value: PRICE[o.plan_choice] || '', placeholder: 'Amount paid (0 for trial)' });
    const ref = el('input', { type: 'text', placeholder: 'UPI or bank reference' });
    const trial = el('input', { type: 'checkbox', checked: o.plan_choice === 'trial' });
    amt.setAttribute('aria-label', 'Amount paid'); ref.setAttribute('aria-label', 'Payment reference');
    box.append(amt, ref, el('label', { className: 'check' }, trial, 'Confirm as a free trial'),
      el('button', { type: 'button', className: 'btn primary', textContent: 'Confirm order', onclick: async () => {
        try { const step = await rpc('confirm_order', { p_order: id, p_amount: Number(amt.value) || 0, p_ref: ref.value, p_trial: trial.checked }); toast('Confirmed — now in ' + (STEP_LABEL[step] || step)); refreshList(); orderPanel(id); }
        catch (e) { toast(e.message, true); }
      } }));
  }
  const to = el('select', null, ...STEPS.map((s) => el('option', { value: s, textContent: STEP_LABEL[s] || s, selected: s === o.step })));
  const note = el('input', { type: 'text', placeholder: 'Why (required)' });
  to.setAttribute('aria-label', 'Move to step'); note.setAttribute('aria-label', 'Reason');
  box.append(el('label', null, 'Move to step', to), note,
    el('button', { type: 'button', className: 'btn', textContent: 'Move', onclick: async () => {
      try { await rpc('admin_move', { p_order: id, p_to: to.value, p_note: note.value }); toast('Moved'); refreshList(); orderPanel(id); } catch (e) { toast(e.message, true); }
    } }),
    el('button', { type: 'button', className: 'btn', textContent: 'Quotation / invoice', onclick: () => invoice(o) }));
  if (o.setup_token) {
    const link = new URL('setup.html?t=' + o.setup_token, location.href).href;
    box.append(el('div', null, 'Owner setup link: ', el('button', { type: 'button', className: 'btn small', textContent: 'Copy', onclick: () => navigator.clipboard.writeText(link).then(() => toast('Copied')) })));
  }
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
  const save = async () => {
    const pick = (list, num) => Object.fromEntries(list.map(([k, i]) => [k, num ? Number(i.value) : i.value.trim()]));
    const { error: e } = await sb.from('settings').update({
      trial_production: trial.checked, company: pick(company), limits_hours: pick(limits, true), commission_pct: pick(pct, true),
      switches: Object.fromEntries(sw.map(([k, i]) => [k, i.checked])),
    }).eq('id', 1);
    e ? toast(e.message, true) : toast('Settings saved');
  };
  view.replaceChildren(el('div', { className: 'narrow', style: 'margin:0;max-width:640px' },
    el('label', { className: 'check' }, trial, 'Start production for free-trial owners (before payment)'),
    el('h3', { textContent: 'Company (for invoices)' }), ...company.map((c) => c[2]),
    el('h3', { textContent: 'Time limits' }), ...limits.map((c) => c[2]),
    el('h3', { textContent: 'Commission' }), ...pct.map((c) => c[2]),
    el('h3', { textContent: 'Automation switches' }), ...sw.map(([k, i]) => el('label', { className: 'check' }, i, k.replace('_', ' '))),
    el('button', { type: 'button', className: 'btn primary', textContent: 'Save settings', onclick: save })));
  void trialL;
}

async function users() {
  const { data } = await sb.from('staff').select('user_id, name, role, active').order('role');
  const email = el('input', { type: 'email', placeholder: 'Email' });
  const name = el('input', { type: 'text', placeholder: 'Name' });
  const role = el('select', null, ...['production', 'deployment', 'dispatch', 'onboarding', 'admin'].map((r) => el('option', { value: r, textContent: r })));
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
    const sel = el('select', null, ...['production', 'deployment', 'dispatch', 'onboarding', 'admin'].map((r) => el('option', { value: r, textContent: r, selected: r === u.role })));
    const act = el('input', { type: 'checkbox', checked: u.active });
    const upd = () => sb.from('staff').update({ role: sel.value, active: act.checked }).eq('user_id', u.user_id).then(({ error }) => error ? toast(error.message, true) : toast('Saved'));
    sel.onchange = upd; act.onchange = upd;
    sel.setAttribute('aria-label', 'Role for ' + u.name);
    return [u.name, sel, el('label', { className: 'check' }, act, 'active')];
  });
  view.replaceChildren(el('div', { className: 'filters' }, email, name, role, el('button', { type: 'button', className: 'btn primary', textContent: 'Invite', onclick: invite })),
    table(['Name', 'Role', 'Status'], rows));
}

async function partners() {
  const { data } = await sb.from('partners').select('*').order('kind');
  const kind = el('select', null, ...['partner', 'printshop', 'sales'].map((k) => el('option', { value: k, textContent: k })));
  const code = el('input', { type: 'text', placeholder: 'Code (sanjli, 12, 1001)' });
  const name = el('input', { type: 'text', placeholder: 'Name' });
  const pct = el('input', { type: 'number', placeholder: 'Commission %', min: 0, max: 100 });
  [kind, code, name, pct].forEach((x) => x.setAttribute('aria-label', x.placeholder || 'Kind'));
  const add = async () => {
    const { error } = await sb.from('partners').insert({ kind: kind.value, code: code.value.trim().toLowerCase(), name: name.value.trim(), commission_pct: Number(pct.value) || 0 });
    error ? toast(error.message, true) : (toast('Added'), partners());
  };
  const linkFor = (p) => `https://apurvasawantamuwa-hue.github.io/Aiqr-onboarding/?src=${p.kind}-${p.code}`;
  view.replaceChildren(el('div', { className: 'filters' }, kind, code, name, pct, el('button', { type: 'button', className: 'btn primary', textContent: 'Add', onclick: add })),
    table(['Kind', 'Code', 'Name', 'Commission %', 'Their link'], (data || []).map((p) => [p.kind, p.code, p.name, String(p.commission_pct),
      el('button', { type: 'button', className: 'btn small', textContent: 'Copy link', onclick: () => navigator.clipboard.writeText(linkFor(p)).then(() => toast('Copied')) })])));
}

show('today');

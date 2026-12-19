// The order panel used by the team boards and the admin view.
import { client, el, rpc, toast, fileUrl, uploadFile, requirementLabels, labelFor, columnsFor, isSpecialist, PACKAGE_LABEL, STEP_LABEL, TEAM_LABEL, PRICE, ADDON_LABEL, WEBTARA_STEPS, WEBTARA_LABEL, orderTotal, deliveredText } from './lib.js';

const SETUP_KEYS = ['name', 'business_name', 'email', 'whatsapp', 'location', 'logo', 'instagram', 'facebook', 'google_reviews', 'youtube', 'website', 'other_links', 'social_links', 'catalogue', 'menu', 'banner', 'delivery_address', 'pincode'];
const FILE_KEYS = ['logo', 'catalogue', 'menu', 'banner'];
const REQUIRED = ['name', 'business_name', 'location', 'logo', 'delivery_address', 'pincode']; // the step gate in 0002_rules.sql
let drawer;

export function closeDetail() { if (drawer) { drawer.remove(); drawer = null; } }

async function linkTo(path, text) {
  const a = el('a', { textContent: text, href: '#', target: '_blank', rel: 'noopener' });
  a.onclick = async (e) => { e.preventDefault(); const u = await fileUrl(path); if (u) window.open(u, '_blank', 'noopener'); };
  return a;
}
const copyBtn = (text) => el('button', { type: 'button', className: 'btn small', textContent: 'Copy', onclick: () => navigator.clipboard.writeText(text).then(() => toast('Copied')) });

export async function openDetail(id, me, onChange) {
  closeDetail();
  const sb = await client();
  const [{ data: o }, { data: setup }, { data: files }, { data: hist }] = await Promise.all([
    // phone and payment are not readable by teams; phone comes from order_phone() below
    sb.from('orders').select('id, order_no, shop, owner_name, city, lang, plan_choice, package, is_trial, step, source, claimed_by, step_entered_at, payment_status, live_at, courier, tracking_no, store_link, trial_ends_at, stand_paid_at, stand_shipped_at, roi, addons, webtara_status, webtara_preview, webtara_panel').eq('id', id).maybeSingle(),
    sb.from('order_setup').select('data').eq('order_id', id).maybeSingle(),
    sb.from('order_files').select('kind, path, at').eq('order_id', id).order('at'),
    sb.from('order_history').select('from_step, to_step, note, at').eq('order_id', id).order('at'),
  ]);
  if (!o) { toast('This order is with another team now. Refresh the board.', true); onChange && onChange(); return; }
  const data = (setup && setup.data) || {};
  const labels = await requirementLabels();
  const partner = o.source && o.source.startsWith('partner:') ? await rpc('order_partner', { p_order: id }) : null;
  const refresh = () => { onChange && onChange(); openDetail(id, me, onChange); };
  const act = async (fn, okText) => { try { await fn(); if (okText) toast(okText); refresh(); } catch (e) { toast(e.message, true); } };

  drawer = el('aside', { className: 'drawer', role: 'dialog', ariaLabel: 'Order ' + o.order_no });
  const head = el('div', { style: 'display:flex;justify-content:space-between;gap:8px;align-items:start' },
    el('div', null, el('h2', { textContent: o.shop }),
      el('div', { className: 'muted', textContent: `${o.order_no} · ${o.is_trial ? 'Free trial' : PACKAGE_LABEL[o.package] || o.plan_choice}${(o.addons || []).map((a) => ' + ' + ADDON_LABEL[a]).join('')} · ${STEP_LABEL[o.step] || o.step}` })),
    el('button', { type: 'button', className: 'btn small', textContent: 'Close', onclick: closeDetail }));
  drawer.append(head);
  if (partner) drawer.append(el('p', { className: 'tag amber', style: 'white-space:normal', textContent: `Sold by partner ${partner.name}. The customer pays the partner's price, not ours.` }));
  if (me.viewingAs) drawer.append(el('p', { className: 'tag amber', style: 'white-space:normal', textContent: 'Showing what this team sees. Anything you do here is saved under your admin login.' }));
  if (!o.claimed_by && me.role !== 'admin') drawer.append(el('button', { type: 'button', className: 'btn', textContent: 'Claim this order', onclick: () => act(() => rpc('claim_order', { p_order: id }), 'Claimed') }));

  // owner details: the website asks only for basics, so the team fills the rest here (on a call with the owner)
  const canAct = columnsFor(me.role, me.team).includes(o.step);
  const editable = canAct && !isSpecialist(me.team) && ['requirements', 'deployment'].includes(o.step);
  const saveSetup = (k, v) => act(async () => {
    const { error } = await sb.from('order_setup').update({ data: { ...data, [k]: v } }).eq('order_id', id);
    if (error) throw new Error(error.message);
  }, labelFor(k) + ' saved');
  const kv = el('dl', { className: 'kv' });
  for (const k of SETUP_KEYS) {
    const v = data[k];
    if (editable && k === 'social_links' && !v) continue; // old field: kept only where it already has data
    if (editable) {
      let input;
      if (FILE_KEYS.includes(k)) {
        input = el('input', { type: 'file', accept: 'image/*,.pdf' });
        input.onchange = () => input.files[0] && act(async () => {
          const path = await uploadFile(id, k, input.files[0]);
          const { error } = await sb.from('order_setup').update({ data: { ...data, [k]: path } }).eq('order_id', id);
          if (error) throw new Error(error.message);
        }, labelFor(k) + ' uploaded');
      } else {
        input = el('input', { type: 'text', value: v || '', maxLength: 2000 });
        input.onchange = () => saveSetup(k, input.value.trim());
      }
      input.setAttribute('aria-label', labelFor(k));
      kv.append(el('dt', { textContent: labelFor(k) + (REQUIRED.includes(k) ? '' : ' (optional)') }),
        el('dd', null, input, FILE_KEYS.includes(k) && v ? await linkTo(v, 'Open current') : null));
      continue;
    }
    if (!v) continue;
    kv.append(el('dt', { textContent: labelFor(k) }), el('dd', null, FILE_KEYS.includes(k) ? await linkTo(v, 'Open file') : v,
      (k === 'delivery_address' || k === 'pincode') && o.step === 'dispatch' ? copyBtn(v) : null));
  }
  if (canAct) o.phone = await rpc('order_phone', { p_order: id });
  if (o.phone) kv.append(el('dt', { textContent: 'Phone' }), el('dd', null, o.phone, copyBtn(o.phone)));
  drawer.append(el('h3', { textContent: 'Owner details' }), kv.children.length ? kv : el('p', { className: 'muted', textContent: 'Not filled in yet. The Onboarding team adds these on a call with the owner.' }));

  // GST and documents: the database shows them only to the Onboarding team, Meta and admin
  if (['production', 'admin'].includes(me.role) || me.team === 'meta') {
    const { data: priv } = await sb.from('order_private').select('gstin, gst_name, document').eq('order_id', id).maybeSingle();
    const p = priv || {};
    const canEdit = ['production', 'admin'].includes(me.role);
    const savePriv = (row, msg) => act(async () => {
      const { error } = await sb.from('order_private').upsert({ order_id: id, ...p, ...row });
      if (error) throw new Error(error.message);
    }, msg);
    const gk = el('dl', { className: 'kv' });
    for (const [k, label] of [['gstin', 'GST number'], ['gst_name', 'Name on GST']]) {
      if (canEdit) {
        const input = el('input', { type: 'text', value: p[k] || '', maxLength: 200 });
        input.setAttribute('aria-label', label);
        input.onchange = () => savePriv({ [k]: input.value }, label + ' saved');
        gk.append(el('dt', { textContent: label + ' (optional)' }), el('dd', null, input));
      } else if (p[k]) gk.append(el('dt', { textContent: label }), el('dd', { textContent: p[k] }));
    }
    if (canEdit) {
      const doc = el('input', { type: 'file', accept: 'image/*,.pdf' });
      doc.setAttribute('aria-label', 'GST certificate or document');
      doc.onchange = () => doc.files[0] && act(async () => {
        const path = await uploadFile(id, 'document', doc.files[0]);
        const { error } = await sb.from('order_private').upsert({ order_id: id, ...p, document: path });
        if (error) throw new Error(error.message);
      }, 'Document uploaded');
      gk.append(el('dt', { textContent: 'GST certificate or document (optional)' }), el('dd', null, doc, p.document ? await linkTo(p.document, 'Open current') : null));
    } else if (p.document) gk.append(el('dt', { textContent: 'GST certificate or document' }), el('dd', null, await linkTo(p.document, 'Open file')));
    drawer.append(el('h3', { textContent: 'GST and documents' }), gk.children.length ? gk : el('p', { className: 'muted', textContent: 'Not added yet.' }));
  }

  // WebTara: AIQR hands the customer over and shows progress; WebTara builds the site
  if (o.webtara_status) {
    const web = me.role === 'admin' || me.team === 'website';
    const onboard = ['production', 'admin'].includes(me.role);
    const live = ((await rpc('order_deliverables', { p_order: id })) || []).find((d) => d.key === 'site_live');
    const brochure = (files || []).filter((f) => f.kind === 'brochure').pop();
    const wk = el('dl', { className: 'kv' });
    const row = (label, node) => wk.append(el('dt', { textContent: label }), el('dd', null, node));
    if (web) {
      const sel = el('select', null, ...WEBTARA_STEPS.map((s) => el('option', { value: s, textContent: WEBTARA_LABEL[s], selected: s === o.webtara_status })));
      sel.setAttribute('aria-label', 'WebTara status');
      sel.onchange = () => act(() => rpc('webtara_update', { p_order: id, p_status: sel.value }), 'WebTara status saved');
      row('Status', sel);
      for (const [k, label] of [['webtara_preview', 'Preview link'], ['webtara_panel', 'Owner panel link']]) {
        const input = el('input', { type: 'url', value: o[k] || '', placeholder: 'https://' });
        input.setAttribute('aria-label', label);
        input.onchange = () => act(() => rpc('webtara_update', { p_order: id, [k === 'webtara_preview' ? 'p_preview' : 'p_panel']: input.value }), label + ' saved');
        row(label, input);
      }
    } else {
      row('Status', document.createTextNode(WEBTARA_LABEL[o.webtara_status]));
      for (const [k, label] of [['webtara_preview', 'Preview link'], ['webtara_panel', 'Owner panel link']]) {
        if (o[k]) row(label, el('a', { href: o[k], target: '_blank', rel: 'noopener', textContent: o[k] }));
      }
    }
    if (live && live.value) row('Live website', el('a', { href: live.value, target: '_blank', rel: 'noopener', textContent: live.value }));
    if (web) {
      const pdf = el('input', { type: 'file', accept: '.pdf' });
      pdf.setAttribute('aria-label', 'Brochure PDF');
      pdf.onchange = () => pdf.files[0] && act(() => uploadFile(id, 'brochure', pdf.files[0]), 'Brochure uploaded');
      row('Brochure PDF', el('div', null, pdf, brochure ? await linkTo(brochure.path, 'Open current') : null));
    } else if (brochure) row('Brochure PDF', await linkTo(brochure.path, 'Open file'));
    row('Payment', document.createTextNode('Paid with the AIQR order'));
    const btns = el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
      onboard || me.team === 'website' ? el('button', { type: 'button', className: 'btn small', textContent: 'Send to WebTara',
        onclick: () => act(() => rpc('webtara_handover', { p_order: id }), "Sent to WebTara's queue") }) : null,
      onboard && ['waiting_form', 'form_received', 'photos_received'].includes(o.webtara_status) ? el('button', { type: 'button', className: 'btn small primary', textContent: 'Start building',
        onclick: () => act(() => rpc('webtara_start', { p_order: id }), 'Start building sent to WebTara') }) : null);
    drawer.append(el('h3', { textContent: 'WebTara website' }), wk, btns);
  }

  const panel = isSpecialist(me.team) ? tasksOnlyPanel
    : { lead: leadPanel, requirements: requirementsPanel, deployment: deploymentPanel, trial: trialPanel, trial_ended: trialEndedPanel, print: printPanel, dispatch: dispatchPanel }[o.step];
  if (panel && canAct) {
    drawer.append(...await panel({ o, id, sb, labels, files: files || [], act, me, partner }));
  }

  drawer.append(el('h3', { textContent: 'Files' }), files && files.length
    ? el('div', { style: 'display:grid;gap:4px' }, ...await Promise.all(files.map(async (f) => el('div', null, labelFor(f.kind) + ': ', await linkTo(f.path, 'open')))))
    : el('p', { className: 'muted', textContent: 'No files yet.' }));
  drawer.append(el('h3', { textContent: 'History' }), el('ul', { className: 'hist' }, ...(hist || []).map((h) =>
    el('li', { textContent: `${new Date(h.at).toLocaleString('en-IN')} · ${h.from_step || ''} → ${h.to_step}${h.note ? ' · ' + h.note : ''}` }))));
  document.body.append(drawer);
}

// Every signup: the Onboarding team confirms payment (or the free trial) here.
// Ticks for the add-ons; a partner order has none (partners sell packages only).
function addonPicker(o, pkg, partner, onchange) {
  if (partner) return { box: null, value: () => [] };
  const boxes = Object.keys(ADDON_LABEL).map((a) => {
    const b = el('input', { type: 'checkbox', checked: (o.addons || []).includes(a) });
    b.onchange = onchange; b.dataset.addon = a; return b;
  });
  const sync = () => boxes.forEach((b) => { if (b.dataset.addon === 'webtara') { b.disabled = pkg.value === 'enterprise'; if (b.disabled) b.checked = false; } });
  sync();
  return {
    box: el('div', { style: 'display:flex;gap:14px;flex-wrap:wrap' }, ...boxes.map((b) => el('label', { className: 'check' }, b, ADDON_LABEL[b.dataset.addon]))),
    value: () => boxes.filter((b) => b.checked).map((b) => b.dataset.addon),
    sync,
  };
}

function packagePicker(prices, partner, chosen) {
  const pkg = el('select', null, ...Object.keys(prices).map((p) => el('option', { value: p, textContent: partner ? `${p[0].toUpperCase() + p.slice(1)} · Rs ${prices[p].toLocaleString('en-IN')}` : PACKAGE_LABEL[p] })));
  if (prices[chosen]) pkg.value = chosen;
  pkg.setAttribute('aria-label', 'Package');
  return pkg;
}

async function leadPanel({ o, id, act, partner }) {
  const prices = partner ? partner.prices : PRICE;
  const chosen = o.plan_choice === 'trial' ? (o.roi && o.roi.plan) || 'basic' : o.plan_choice;
  const pkg = packagePicker(prices, partner, chosen);
  const amt = el('input', { type: 'number', min: 0, placeholder: 'Amount paid (0 for trial)' });
  const ref = el('input', { type: 'text', placeholder: 'UPI or bank reference' });
  const trial = el('input', { type: 'checkbox', checked: o.plan_choice === 'trial' });
  const note = el('small', { className: 'muted' });
  const update = () => {
    adds.sync && adds.sync();
    amt.value = trial.checked ? 0 : orderTotal(pkg.value, adds.value(), prices);
    note.textContent = trial.checked ? 'The 15-day trial is AIQR with Basic features. The package and add-ons start after payment.' : '';
  };
  const adds = addonPicker(o, pkg, partner, update);
  pkg.onchange = update; trial.onchange = update; update();
  amt.setAttribute('aria-label', 'Amount paid'); ref.setAttribute('aria-label', 'Payment reference');
  return [el('h3', { textContent: 'Confirm the order' }),
    el('p', { className: 'muted', style: 'margin:0', textContent: `Chose ${o.plan_choice === 'trial' ? 'the free trial' : PACKAGE_LABEL[o.plan_choice] || o.plan_choice}${partner ? ` (sold by ${partner.name}, at the partner's price)` : ''}. Pick what was agreed on the call, then confirm.` }),
    el('div', { style: 'display:grid;gap:10px' }, pkg, adds.box, el('label', { className: 'check' }, trial, 'Confirm as a free trial'), note, amt, ref,
      el('button', { type: 'button', className: 'btn primary', textContent: 'Confirm order', onclick: () => act(async () => {
        const step = await rpc('confirm_order', { p_order: id, p_amount: Number(amt.value) || 0, p_ref: ref.value, p_trial: trial.checked, p_package: pkg.value, p_addons: adds.value() });
        toast('Confirmed — now in ' + (STEP_LABEL[step] || step));
      }) })), ...(o.plan_choice === 'trial' ? standBlock({ o, id, act }) : [])];
}

async function requirementsPanel({ o, id, sb, labels, act }) {
  const [{ data: defs }, { data: items }] = await Promise.all([
    sb.from('requirement_defs').select('key, label, required, sort').in('package', [o.package, ...(o.addons || [])]).order('sort'),
    sb.from('requirement_items').select('key, value, status, note').eq('order_id', id),
  ]);
  const byKey = Object.fromEntries((items || []).map((i) => [i.key, i]));
  const save = (key, patch) => sb.from('requirement_items').upsert({ order_id: id, key, ...byKey[key], ...patch }).then(({ error }) => { if (error) throw new Error(error.message); });
  const seen = new Set(); // Enterprise and an add-on can share a requirement
  const list = (defs || []).filter((d) => !seen.has(d.key) && seen.add(d.key)).map((d) => {
    const it = byKey[d.key] || { value: '', status: 'pending', note: '' };
    const value = el('textarea', { value: it.value, placeholder: 'What the owner gave', rows: 2 });
    value.setAttribute('aria-label', d.label);
    value.onchange = () => save(d.key, { value: value.value, status: it.status }).then(() => { byKey[d.key] = { ...it, value: value.value }; }).catch((e) => toast(e.message, true));
    const seg = el('div', { className: 'seg' }, ...[['done', 'Done'], ['skipped', 'Skipped by owner'], ['pending', 'Pending']].map(([s, t]) =>
      el('button', { type: 'button', textContent: t, ariaPressed: String(it.status === s), onclick: () => {
        let note = it.note;
        if (s === 'skipped') { note = prompt('Why did the owner skip this?') || ''; if (note.trim().length < 3) return toast('Add a short note for the skip.', true); }
        act(() => save(d.key, { value: value.value, status: s, note }));
      } })));
    return el('div', { className: 'item' + (it.status !== 'pending' ? ' done' : '') },
      el('div', { className: 'head' }, el('span', { textContent: d.label }), el('span', { className: 'tag' + (d.required ? '' : ' green'), textContent: d.required ? 'Required' : 'Optional' })),
      value, seg, it.note ? el('small', { className: 'muted', textContent: 'Note: ' + it.note }) : null);
  });
  return [el('h3', { textContent: 'Requirements checklist' }), ...list,
    el('button', { type: 'button', className: 'btn primary', textContent: 'Send to deployment', onclick: () => act(() => rpc('advance_order', { p_order: id }), 'Sent to deployment') })];
}

// Task checklist grouped by team (Mapping, WhatsApp, Website). Each person ticks only their own team's tasks; admin ticks any.
async function taskList({ o, id, sb, act, me }, onlyTeam) {
  const [rows, given] = await Promise.all([rpc('order_tasks', { p_order: id }), rpc('order_deliverables', { p_order: id })]);
  const byKey = Object.fromEntries(given.map((g) => [g.key, g]));
  const tasks = rows.filter((t) => !onlyTeam || t.team === onlyTeam).map((t) => ({ ...t, kind: 'yes', hint: '', ...byKey[t.key], done: t.done }));
  const mine = (t) => me.role === 'admin' || (me.role === 'deployment' && t.team === (me.team || 'mapping') && (t.team !== 'mapping' || o.step === 'deployment'));
  const save = (row, msg) => act(() => sb.from('deploy_checks').upsert({ order_id: id, ...row }).then(({ error }) => { if (error) throw new Error(error.message); }), msg);
  const form = (t) => {
    const input = { link: () => el('input', { type: 'url', placeholder: t.hint || 'https://…' }), number: () => el('input', { type: 'tel', inputMode: 'numeric', placeholder: t.hint }),
      text: () => el('textarea', { rows: 2, placeholder: t.hint }), date: () => el('input', { type: 'date' }) }[t.kind];
    const box = input ? input() : null;
    if (box) box.setAttribute('aria-label', t.hint || t.label);
    const pick = t.kind === 'choice' ? el('select', null, el('option', { value: 'approved', textContent: 'Approved' }), el('option', { value: 'rejected', textContent: 'Rejected' })) : null;
    const note = t.kind === 'choice' ? el('textarea', { rows: 2, placeholder: t.hint }) : null;
    if (pick) pick.setAttribute('aria-label', 'Meta result');
    if (note) note.setAttribute('aria-label', t.hint);
    const send = el('button', { type: 'button', className: 'btn', textContent: t.kind === 'yes' ? 'Mark done' : 'Hand in' });
    send.onclick = () => save({ key: t.key, done: true, value: pick ? pick.value : box ? box.value : null, note: note ? note.value : '' }, 'Handed in');
    return [box, pick, note, send].filter(Boolean);
  };
  const teams = [...new Set(tasks.map((t) => t.team))];
  return teams.flatMap((team) => [el('h3', { textContent: TEAM_LABEL[team] + ' tasks' }), ...tasks.filter((t) => t.team === team).map((t) => {
    const said = deliveredText(t);
    const parts = [el('strong', { textContent: (t.done ? '✓ ' : '') + t.label })];
    if (said) parts.push(el('span', { className: 'muted', textContent: said }));
    if (mine(t) && t.done) parts.push(el('button', { type: 'button', className: 'btn', textContent: 'Take back', onclick: () => save({ key: t.key, done: false, value: t.value, note: t.note || '' }, 'Taken back') }));
    if (mine(t) && !t.done) parts.push(...form(t));
    return el('div', { className: 'task' }, ...parts);
  })]);
}

async function tasksOnlyPanel(ctx) {
  return [el('p', { className: 'muted', style: 'margin:0', textContent: 'Hand in each task as you finish it. The stand can go Live only when every task is done.' }), ...await taskList(ctx, ctx.me.team)];
}

async function deploymentPanel(ctx) {
  const { o, id, files, act } = ctx;
  const boxes = await taskList(ctx);
  const qr = el('input', { type: 'file', accept: '.png,.pdf' });
  qr.onchange = () => qr.files[0] && act(() => uploadFile(id, 'qr', qr.files[0]), 'QR file uploaded');
  const hasQr = files.some((f) => f.kind === 'qr');
  return [...boxes,
    el('label', null, hasQr ? 'QR file (uploaded — upload again to replace)' : 'QR file (PNG or PDF)', qr),
    el('button', { type: 'button', className: 'btn primary', textContent: 'Send to print', onclick: () => act(() => rpc('advance_order', { p_order: id }), 'Sent to the print queue') })];
}

async function printPanel({ o, id, files, act }) {
  const photo = el('input', { type: 'file', accept: '.png,.jpg,.jpeg,.webp' });
  photo.onchange = () => photo.files[0] && act(() => uploadFile(id, 'stand_photo', photo.files[0]), 'Stand photo uploaded');
  const qr = files.filter((f) => f.kind === 'qr').pop();
  return [el('h3', { textContent: 'Print the AIQR and put it on the stand' }),
    el('p', { style: 'font-size:22px;font-weight:800;margin:0;color:var(--gold-2)', textContent: o.shop }),
    qr ? el('div', null, 'QR file: ', await linkTo(qr.path, 'download')) : el('p', { className: 'err', textContent: 'No QR file yet. Ask deployment.' }),
    el('label', null, 'Photo of the finished stand', photo),
    el('button', { type: 'button', className: 'btn primary', textContent: 'Send to dispatch', onclick: () => act(() => rpc('advance_order', { p_order: id }), 'Sent to dispatch') })];
}

// Free trial: Deployment ends it at 100 customers (the 15-day end is automatic); the Onboarding team records payment or closes it.
function trialDecision({ o, id, act, partner }) {
  // a partner order can only move to packages that partner sells, at its price
  const prices = partner ? partner.prices : PRICE;
  const pkg = packagePicker(prices, partner, (o.roi && o.roi.plan) || 'basic');
  const amt = el('input', { type: 'number', min: 1, placeholder: 'Amount paid' });
  const ref = el('input', { type: 'text', placeholder: 'UPI or bank reference' });
  const update = () => { adds.sync && adds.sync(); amt.value = orderTotal(pkg.value, adds.value(), prices); };
  const adds = addonPicker(o, pkg, partner, update);
  pkg.onchange = update; update();
  [[amt, 'Amount paid'], [ref, 'Payment reference']].forEach(([x, l]) => x.setAttribute('aria-label', l));
  return [el('h3', { textContent: 'Owner paid?' }),
    el('div', { style: 'display:grid;gap:10px' }, pkg, adds.box, amt, ref,
      el('button', { type: 'button', className: 'btn primary', textContent: 'Record payment', onclick: () => act(async () => {
        const step = await rpc('record_trial_payment', { p_order: id, p_package: pkg.value, p_amount: Number(amt.value) || 0, p_ref: ref.value, p_addons: adds.value() });
        toast('Paid — now in ' + (STEP_LABEL[step] || step));
      }) }),
      el('button', { type: 'button', className: 'btn', textContent: 'Did not pay — close the trial', onclick: () => {
        if (confirm(`Close ${o.shop}'s trial as not paid? Their AIQR is switched off.`)) act(() => rpc('close_trial_unpaid', { p_order: id }), 'Trial closed');
      } }))];
}

async function trialPanel(ctx) {
  const { o, id, act, me } = ctx;
  if (me.role === 'dispatch') return standShipPanel(ctx);
  const out = [el('h3', { textContent: 'On trial' }),
    el('p', { className: 'muted', style: 'margin:0', textContent: o.trial_ends_at ? 'Trial ends on ' + new Date(o.trial_ends_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' }) + ', or at 100 customers.' : 'Basic features only, no stand.' })];
  if (me.role === 'deployment' || me.role === 'admin') out.push(el('button', { type: 'button', className: 'btn', textContent: '100 customers reached — end trial', onclick: () => act(() => rpc('end_trial', { p_order: id }), 'Trial ended — the Onboarding team will call the owner') }));
  if (me.role === 'production' || me.role === 'admin') out.push(...standBlock(ctx), ...trialDecision(ctx));
  return out;
}

async function trialEndedPanel(ctx) {
  if (ctx.me.role === 'dispatch') return standShipPanel(ctx);
  return [...standBlock(ctx), el('p', { className: 'muted', style: 'margin:0', textContent: 'The trial is over. Call the owner, then record the payment or close it.' }), ...trialDecision(ctx)];
}

// Optional Rs 199 stand for a trial owner: the Onboarding team records the payment, Dispatch ships it during the trial.
function standBlock({ o, id, act }) {
  if (o.stand_shipped_at) return [el('p', { className: 'tag green', style: 'white-space:normal', textContent: 'Rs 199 stand shipped' + (o.tracking_no ? ' · ' + (o.courier || '') + ' ' + o.tracking_no : '') })];
  if (o.stand_paid_at) return [el('p', { className: 'tag amber', style: 'white-space:normal', textContent: 'Rs 199 stand bought · Dispatch will stick the AIQR print on it and ship it once the trial starts' })];
  const ref = el('input', { type: 'text', placeholder: 'UPI or bank reference for Rs 199' });
  ref.setAttribute('aria-label', 'Stand payment reference');
  return [el('h3', { textContent: 'Stand (optional, Rs 199)' }), ref,
    el('button', { type: 'button', className: 'btn', textContent: 'Owner paid Rs 199 for the stand', onclick: () => act(() => rpc('record_trial_stand', { p_order: id, p_ref: ref.value }), 'Stand recorded — Dispatch will ship it') })];
}

async function standShipPanel({ o, id, files, act }) {
  const photo = el('input', { type: 'file', accept: '.png,.jpg,.jpeg,.webp' });
  photo.onchange = () => photo.files[0] && act(() => uploadFile(id, 'stand_photo', photo.files[0]), 'Stand photo uploaded');
  const courier = el('input', { type: 'text', value: o.courier || '', placeholder: 'Courier name' });
  const track = el('input', { type: 'text', value: o.tracking_no || '', placeholder: 'Tracking number' });
  courier.setAttribute('aria-label', 'Courier'); track.setAttribute('aria-label', 'Tracking number');
  const qr = files.filter((f) => f.kind === 'qr').pop();
  return [el('h3', { textContent: 'Trial stand: AIQR print on the stand, then ship' }),
    el('p', { className: 'muted', style: 'margin:0', textContent: 'The owner paid Rs 199 for the stand during the free trial. Print their AIQR, stick it on the stand and ship it; the order stays On trial. If they pay later, nothing is printed again.' }),
    el('p', { style: 'font-size:22px;font-weight:800;margin:0;color:var(--gold-2)', textContent: o.shop }),
    qr ? el('div', null, 'QR file: ', await linkTo(qr.path, 'download')) : el('p', { className: 'err', textContent: 'No QR file yet. Ask deployment.' }),
    el('label', null, 'Photo of the stand with the AIQR print on it', photo), courier, track,
    el('button', { type: 'button', className: 'btn primary', textContent: 'Stand shipped', onclick: () => act(() => rpc('set_dispatch', { p_order: id, p_courier: courier.value, p_tracking: track.value }), 'Shipped — the owner gets the tracking number') })];
}

async function dispatchPanel({ o, id, act }) {
  const courier = el('input', { type: 'text', value: o.courier || '', placeholder: 'Courier name' });
  const track = el('input', { type: 'text', value: o.tracking_no || '', placeholder: 'Tracking number' });
  courier.setAttribute('aria-label', 'Courier'); track.setAttribute('aria-label', 'Tracking number');
  // the stand can't go Live while WhatsApp or Website work is open, so say who it is waiting on
  const open = (await rpc('order_tasks', { p_order: id })).filter((t) => !t.done && t.team !== 'mapping');
  const teams = [...new Set(open.map((t) => TEAM_LABEL[t.team]))];
  return [el('h3', { textContent: 'Ship it' }), courier, track,
    ...(teams.length ? [el('p', { className: 'tag amber', style: 'white-space:normal', textContent: `Waiting on ${teams.join(' and ')}: ${open.map((t) => t.label).join(', ')}. Mark delivered works once they finish.` })] : []),
    el('button', { type: 'button', className: 'btn', textContent: 'Save courier and tracking', onclick: () => act(() => rpc('set_dispatch', { p_order: id, p_courier: courier.value, p_tracking: track.value }), 'Saved — the owner gets the tracking number') }),
    el('button', { type: 'button', className: 'btn primary', textContent: 'Mark delivered', onclick: () => act(() => rpc('advance_order', { p_order: id }), 'Delivered') })];
}

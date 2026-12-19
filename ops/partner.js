// Partner page: their link, their site (brand, logo, prices, free trial) and their sales. Reads only the partner's own data.
import { requireRole, client, el, toast, mountShell, STEP_LABEL, friendlyError } from './lib.js';
import { SUPABASE_URL } from './config.js';

const me = await requireRole(['partner']);
const sb = await client();
const main = document.getElementById('main');
mountShell(me, 'partners');

const PKGS = ['basic', 'startup', 'enterprise'];
const NAME = { basic: 'Basic', startup: 'Startup', enterprise: 'Enterprise' };
const HEAD = ['Order', 'Shop', 'Package', 'Step', 'Date', 'Payment', 'Your cut'];
const rs = (n) => 'Rs ' + Number(n).toLocaleString('en-IN');
const logoUrl = (path) => `${SUPABASE_URL}/storage/v1/object/public/aiqr-partner-logos/${path}`;

async function render() {
  const [{ data: p, error: e1 }, { data: fixed, error: e2 }, { data: sales, error: e3 }] = await Promise.all([
    sb.from('partners').select('*').single(), sb.rpc('partner_fixed_prices'), sb.rpc('partner_sales')]);
  if (e1 || e2 || e3) { main.replaceChildren(el('p', { className: 'muted', textContent: 'Could not load your page. Refresh to try again.' })); return toast((e1 || e2 || e3).message, true); }
  const { data: pub } = await sb.rpc('public_partner', { p_code: p.code });
  const fx = fixed || {};
  const link = 'https://apurvasawantamuwa-hue.github.io/Aiqr-onboarding/?p=' + p.code;
  const why = !p.active ? 'Switched off by Amuwa. Call Amuwa to switch it back on.'
    : p.account_status !== 'active' ? 'Your bank account is not verified yet.'
    : !Object.keys(fx).length ? 'Amuwa has not set its prices yet.'
    : 'Set your price for at least one package below.';
  const live = !!pub?.live;

  // Your link
  const linkBlock = el('section', { className: 'panel' }, el('h2', { textContent: 'Your link' }),
    el('p', null, el('b', { textContent: live ? 'Live: customers can sign up.' : 'Not live yet. ' }), live ? '' : why),
    el('div', { className: 'filters' }, el('input', { type: 'text', value: link, readOnly: true, ariaLabel: 'Your link', style: 'flex:1;min-width:0' }),
      el('button', { type: 'button', className: 'btn small', textContent: 'Copy link', onclick: () => navigator.clipboard.writeText(link).then(() => toast('Copied')) })));

  // Your site
  const brand = el('input', { type: 'text', value: p.brand_name || '', maxLength: 60, placeholder: p.name });
  const logo = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
  const preview = p.logo_path ? el('img', { src: logoUrl(p.logo_path), alt: 'Your logo', style: 'max-height:64px;max-width:200px' }) : null;
  const trial = el('input', { type: 'checkbox', checked: p.trial_enabled });
  const priceRows = PKGS.map((k) => {
    const onSale = fx[k] != null;
    const input = el('input', { type: 'number', min: fx[k] || 0, step: 1, value: p.prices?.[k] ?? '', disabled: !onSale, ariaLabel: `Your price for ${NAME[k]}` });
    const note = el('small', { className: 'muted' });
    const upd = () => {
      if (!onSale) return (note.textContent = 'Not on sale yet: Amuwa has not set its price.');
      const v = Number(input.value);
      note.textContent = `Amuwa's price ${rs(fx[k])}` + (input.value === '' ? ' · leave blank to not sell it'
        : v < fx[k] ? ' · your price must be at least this' : ` · your cut ${rs(v - fx[k])}`);
    };
    input.oninput = upd; upd();
    return { k, input, row: el('label', null, `${NAME[k]} price (Rs)`, input, note) };
  });
  const save = async (btn) => {
    btn.disabled = true;
    try {
      let path = null;
      const file = logo.files[0];
      if (file) {
        if (file.size > 2 * 1024 * 1024) return toast('Logo must be under 2 MB.', true);
        path = `${p.id}/logo-${Date.now()}.${({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' })[file.type] || 'png'}`;
        const { error } = await sb.storage.from('aiqr-partner-logos').upload(path, file, { contentType: file.type });
        if (error) return toast(error.message, true);
      }
      // a package Amuwa took off sale is dropped, so the partner can still save the rest
      const prices = Object.fromEntries(priceRows.filter((r) => !r.input.disabled && r.input.value !== '').map((r) => [r.k, Number(r.input.value)]));
      const { error } = await sb.rpc('save_partner_settings', { p_partner: p.id, p_brand: brand.value, p_prices: prices, p_trial: trial.checked, p_logo: path });
      if (error) return toast(friendlyError(error.message), true);
      toast('Saved');
      render();
    } finally { btn.disabled = false; }
  };
  const siteBlock = el('section', { className: 'panel' }, el('h2', { textContent: 'Your site' }),
    el('p', { className: 'muted', textContent: 'Customers see your brand name, logo and prices on your link. Amuwa keeps its price; the rest is your cut.' }),
    el('label', null, 'Brand name', brand), el('label', null, 'Logo (PNG, JPG or WebP, under 2 MB)', preview, logo),
    ...priceRows.map((r) => r.row),
    el('label', { className: 'check' }, trial, 'Offer the 15-day free trial on my link'),
    el('div', null, el('button', { type: 'button', className: 'btn primary', textContent: 'Save', onclick: (e) => save(e.currentTarget) })));

  // Your sales
  const list = sales || [];
  const earned = list.filter((s) => s.paid && s.expected_cut != null).reduce((n, s) => n + s.expected_cut, 0);
  const salesBlock = el('section', { className: 'panel' }, el('h2', { textContent: 'Your sales' }),
    el('div', { className: 'stats' }, ...[['Signups', list.length], ['Paid', list.filter((s) => s.paid).length], ['Your cut on paid orders', rs(earned)]]
      .map(([t, n]) => el('div', { className: 'stat' }, el('b', { textContent: n }), t))),
    list.length ? el('div', { style: 'overflow-x:auto' }, el('table', null,
      el('thead', null, el('tr', null, ...HEAD.map((h) => el('th', { textContent: h })))),
      el('tbody', null, ...list.map((s) => el('tr', null,
        ...[s.order_no, s.shop, NAME[s.package] || 'Free trial', STEP_LABEL[s.step] || s.step, new Date(s.created_at).toLocaleDateString('en-IN'),
          s.paid ? 'Paid' : 'Waiting for payment', s.expected_cut != null ? rs(s.expected_cut) : '—']
          .map((v, j) => { const td = el('td', { textContent: v }); td.dataset.label = HEAD[j]; return td; }))))))
      : el('p', { className: 'muted', textContent: 'No signups from your link yet.' }));

  main.replaceChildren(linkBlock, siteBlock, salesBlock);
}
render();

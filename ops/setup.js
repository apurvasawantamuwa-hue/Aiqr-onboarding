// Owner setup link: fill and upload details for one order, by the token in the address.
import { client, el } from './lib.js';
import { SUPABASE_URL } from './config.js';

const page = document.getElementById('page');
const token = new URLSearchParams(location.search).get('t') || '';

function expired() {
  page.replaceChildren(page.firstElementChild, el('h1', { textContent: 'This link has expired' }),
    el('p', { className: 'muted', textContent: 'Your AIQR may already be live. Message Amuwa on WhatsApp if you need to change anything.' }));
}

async function load() {
  const sb = await client();
  const { data, error } = await sb.rpc('get_setup', { p_token: token });
  if (error || !data) return expired();
  render(data);
}

function render(d) {
  const required = d.fields.filter((f) => f.required);
  const bar = el('i');
  const progress = el('p', { className: 'muted', style: 'margin:0' });
  const paint = (missing) => {
    const done = required.length - missing.length;
    progress.textContent = `${done} of ${required.length} required details done` + (missing.length ? '' : ' — thank you, our team will take it from here.');
    bar.style.width = (done / required.length) * 100 + '%';
    for (const f of d.fields) {
      const box = page.querySelector(`[data-k="${f.key}"]`);
      if (box) box.classList.toggle('ok', f.required ? !missing.includes(f.key) : !!box.dataset.has);
    }
  };
  const boxes = d.fields.map((f) => {
    const saved = el('span', { className: 'saved' });
    const box = el('div', { className: 'f' });
    box.dataset.k = f.key;
    if (f.value) box.dataset.has = '1';
    const lab = el('div', { className: 'lab' }, el('span', { textContent: f.label }), el('small', { textContent: f.required ? 'Required' : 'Optional' }));
    let input;
    if (f.is_file) {
      input = el('input', { type: 'file', accept: '.png,.jpg,.jpeg,.webp,.pdf' });
      input.setAttribute('aria-label', f.label);
      if (f.value) saved.textContent = 'Uploaded ✓';
      input.onchange = () => upload(f.key, input.files[0], saved, box, paint);
    } else {
      const long = f.key === 'delivery_address' || f.key === 'social_links';
      input = el(long ? 'textarea' : 'input', { value: f.value, maxLength: 2000 });
      if (!long) input.type = f.key === 'pincode' ? 'text' : 'text';
      if (f.key === 'pincode') { input.inputMode = 'numeric'; input.maxLength = 6; }
      input.setAttribute('aria-label', f.label);
      input.onchange = async () => {
        saved.textContent = 'Saving…';
        const { data: missing, error } = await (await client()).rpc('save_setup', { p_token: token, p_key: f.key, p_value: input.value });
        if (error) { saved.textContent = error.message.includes('expired') ? 'This link has expired.' : 'Could not save. Try again.'; return; }
        box.dataset.has = input.value.trim() ? '1' : '';
        saved.textContent = 'Saved ✓';
        paint(missing);
      };
    }
    box.append(lab, input, saved);
    return box;
  });
  page.replaceChildren(page.firstElementChild,
    el('h1', { textContent: `Set up AIQR for ${d.shop}` }),
    el('p', { className: 'muted', style: 'margin:0', textContent: `Order ${d.order_no}. Each detail saves as soon as you leave the box.` }),
    el('div', { className: 'bar' }, bar), progress, ...boxes);
  paint(d.missing);
}

async function upload(kind, file, saved, box, paint) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) { saved.textContent = 'File is over 10 MB.'; return; }
  saved.textContent = 'Uploading…';
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/aiqr-setup-upload`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, kind, filename: file.name, size: file.size }) });
    const r = await res.json();
    if (!r.ok) throw new Error(r.error);
    const put = await fetch(r.uploadUrl, { method: 'PUT', headers: { 'content-type': r.contentType }, body: file });
    if (!put.ok) throw new Error('Upload failed. Try again.');
    box.dataset.has = '1';
    saved.textContent = 'Uploaded ✓';
    const { data } = await (await client()).rpc('get_setup', { p_token: token });
    if (data) paint(data.missing);
  } catch (e) { saved.textContent = e.message === 'link expired' ? 'This link has expired.' : e.message; }
}

load().catch(expired);

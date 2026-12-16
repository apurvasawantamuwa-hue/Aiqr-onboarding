// Shared code for the AIQR operations pages. Pure helpers first (tested in Node), Supabase helpers after.
export const STEP_LABEL = { requirements: 'Requirements', deployment: 'Deployment', print: 'Print queue', dispatch: 'Dispatch', live: 'Live' };
export const PACKAGE_LABEL = { basic: 'Basic ₹5,000', startup: 'Startup ₹10,000', enterprise: 'Enterprise ₹25,000' };
const FIXED_LABELS = {
  name: 'Owner name', business_name: 'Business name', location: 'Location', logo: 'Logo', delivery_address: 'Delivery address',
  pincode: 'Pincode', qr: 'QR file', stand_photo: 'Stand photo', tracking_no: 'Courier and tracking number',
  store_created: 'Store page created', content_added: 'Logo, links and catalogue added', rewards_set: 'Rewards set',
  requirements_applied: 'Production requirements applied', qr_tested: 'QR test scan done',
};

export function columnsFor(role) {
  return ({ production: ['requirements', 'print'], deployment: ['deployment'], dispatch: ['dispatch'],
    admin: ['requirements', 'deployment', 'print', 'dispatch', 'live'] })[role] || [];
}

export function homeFor(role) {
  return ({ production: 'board.html', deployment: 'board.html', dispatch: 'board.html', admin: 'admin.html', onboarding: 'insights.html' })[role] || null;
}

export function waitedLabel(hours) {
  const mins = Math.round(hours * 60);
  if (mins < 60) return mins + ' min';
  const h = Math.floor(mins / 60);
  if (h < 24) return h + ' h';
  return Math.floor(h / 24) + ' d ' + (h % 24) + ' h';
}

export function sortCards(cards) {
  return cards.slice().sort((a, b) => (b.overdue - a.overdue) || (new Date(a.step_entered_at) - new Date(b.step_entered_at)));
}

export function labelFor(key, labels = {}) { return labels[key] || FIXED_LABELS[key] || key; }

export function friendlyError(message, labels = {}) {
  const m = String(message || '');
  if (m.includes('missing:')) {
    const keys = m.slice(m.indexOf('missing:') + 8).trim().split(',').filter(Boolean);
    return 'Still needed: ' + keys.map((k) => labelFor(k.trim(), labels)).join(', ');
  }
  if (m.includes('not your step')) return 'This order is with another team now. Refresh the board.';
  return m;
}

// ---------- Supabase (browser only) ----------
let _client;
export async function client() {
  if (_client) return _client;
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = await import('./config.js');
  _client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { db: { schema: 'aiqr' } });
  return _client;
}
export async function signIn(email, password) {
  const { error } = await (await client()).auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
}
export async function signOut() { await (await client()).auth.signOut(); location.href = 'index.html'; }
export async function myStaff() {
  const sb = await client();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data } = await sb.from('staff').select('name, role, active').eq('user_id', user.id).maybeSingle();
  return data && data.active ? { ...data, id: user.id, email: user.email } : { id: user.id, email: user.email, role: null };
}
// Every ops page except sign-in: send people without the right role back to sign-in.
export async function requireRole(roles) {
  const me = await myStaff();
  if (!me || !me.role || !roles.includes(me.role)) { location.href = 'index.html'; throw new Error('redirect'); }
  return me;
}
let _labels;
export async function requirementLabels() {
  if (_labels) return _labels;
  const { data } = await (await client()).from('requirement_defs').select('key, label');
  _labels = Object.fromEntries((data || []).map((d) => [d.key, d.label]));
  return _labels;
}
export async function rpc(name, args) {
  const { data, error } = await (await client()).rpc(name, args);
  if (error) throw new Error(friendlyError(error.message, await requirementLabels()));
  return data;
}
export async function fetchCards() {
  const { data, error } = await (await client()).from('board_cards').select('*');
  if (error) throw new Error(error.message);
  return sortCards(data || []);
}
export async function fileUrl(path) {
  const { data } = await (await client()).storage.from('aiqr-order-files').createSignedUrl(path, 600);
  return data && data.signedUrl;
}
export async function uploadFile(orderId, kind, file) {
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase();
  const path = `${orderId}/${kind}-${Date.now()}.${ext}`;
  const sb = await client();
  const { error } = await sb.storage.from('aiqr-order-files').upload(path, file, { contentType: file.type });
  if (error) throw new Error(error.message);
  const { error: e2 } = await sb.from('order_files').insert({ order_id: orderId, kind, path, uploaded_by: (await myStaff()).name });
  if (e2) throw new Error(e2.message);
  return path;
}

// small DOM helper used by every page; text goes in with textContent only
export function el(tag, props, ...kids) {
  const e = Object.assign(document.createElement(tag), props || {});
  e.append(...kids.filter((k) => k != null && k !== false));
  return e;
}
export function toast(text, bad) {
  const t = el('div', { className: 'toast' + (bad ? ' bad' : ''), textContent: text, role: 'status' });
  document.body.append(t);
  setTimeout(() => t.remove(), 4000);
}

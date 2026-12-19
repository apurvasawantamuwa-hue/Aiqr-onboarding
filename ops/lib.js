// Shared code for the AIQR operations pages. Pure helpers first (tested in Node), Supabase helpers after.
export const PRICE = { basic: 5000, startup: 10000, enterprise: 25000 };
export const STEP_LABEL = { lead: 'New lead', requirements: 'Requirements', deployment: 'Deployment', trial: 'On trial', trial_ended: 'Trial ended', print: 'Print queue', dispatch: 'Dispatch', live: 'Live', closed: 'Closed', cancelled: 'Cancelled' };
export const PACKAGE_LABEL = { basic: 'Basic ₹5,000', startup: 'Startup ₹10,000', enterprise: 'Enterprise ₹25,000' };
export const ADDON_PRICE = { webtara: 10000, appointo: 10000, crocodial: 3000 };
export const ADDON_LABEL = { webtara: 'WebTara', appointo: 'Appointo', crocodial: 'CrocoDial' };
export const WEBTARA_STEPS = ['waiting_form', 'form_received', 'photos_received', 'ready_to_build', 'building', 'preview_ready', 'live'];
export const WEBTARA_LABEL = { waiting_form: 'Waiting for form', form_received: 'Form received', photos_received: 'Photos received',
  ready_to_build: 'Ready to build', building: 'Building', preview_ready: 'Preview ready', live: 'Live' };
// Yearly price of a package plus its add-ons; WebTara is part of Enterprise.
export const orderTotal = (pkg, addons = [], prices = PRICE) =>
  (prices[pkg] || 0) + addons.reduce((sum, a) => sum + (a === 'webtara' && pkg === 'enterprise' ? 0 : ADDON_PRICE[a] || 0), 0);
const FIXED_LABELS = {
  name: 'Owner name', business_name: 'Business name', location: 'Location (Google Maps link)', logo: 'Logo', delivery_address: 'Delivery address',
  social_links: 'Social media links', youtube: 'YouTube link', google_reviews: 'Google Business Profile or review link',
  email: 'Email', whatsapp: 'WhatsApp number', instagram: 'Instagram link', facebook: 'Facebook link', other_links: 'Other links', website: 'Website',
  catalogue: 'Catalogue', menu: 'Menu card', banner: 'Banner image',
  pincode: 'Pincode', qr: 'QR file', stand_photo: 'Stand photo', tracking_no: 'Courier and tracking number',
  store_created: 'Store page created', content_added: 'Logo, links and catalogue added', rewards_set: 'Rewards set',
  requirements_applied: 'Production requirements applied', qr_tested: 'QR test scan done',
};

// What a team handed in for a task, for the order screen ('' when nothing yet).
export function deliveredText({ kind, value, note, done, done_at }) {
  const what = kind === 'choice' && value ? (value === 'approved' ? 'Approved: ' : 'Meta rejected: ') + (note || '')
    : value || (done ? 'Done' : '');
  if (!what) return '';
  return done_at ? what + ' · ' + new Date(done_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : what;
}
export const isSpecialist = (team) => !!team && team !== 'mapping';
export function columnsFor(role, team) {
  // Every signup starts with the Onboarding team (role 'production'), which also decides ended trials; Dispatch prints, including Rs 199 trial stands.
  // Other Deployment teams follow their orders until their tasks are done; Customer support starts once the AIQR is set up.
  if (role === 'deployment' && team === 'support') return ['trial', 'trial_ended', 'print', 'dispatch'];
  if (role === 'deployment' && isSpecialist(team)) return ['requirements', 'deployment', 'print', 'dispatch'];
  return ({ production: ['lead', 'requirements', 'trial', 'trial_ended'], deployment: ['deployment', 'trial'], dispatch: ['trial', 'trial_ended', 'print', 'dispatch'],
    admin: ['lead', 'requirements', 'deployment', 'trial', 'trial_ended', 'print', 'dispatch'] })[role] || [];
}
export const TEAM_LABEL = { mapping: 'Mapping', meta: 'Meta verification', whatsapp: 'WhatsApp', website: 'Website', support: 'Customer support' };
export const ROLE_LABEL = { production: 'Onboarding team', deployment: 'Deployment', dispatch: 'Dispatch', onboarding: 'Insights', admin: 'Admin', partner: 'Partner' };

export function homeFor(role) {
  return ({ production: 'board.html', deployment: 'board.html', dispatch: 'board.html', admin: 'admin.html', onboarding: 'insights.html', partner: 'partner.html' })[role] || null;
}

export function waitedLabel(hours) {
  const mins = Math.round(hours * 60);
  if (mins < 60) return mins + ' min';
  const h = Math.floor(mins / 60);
  if (h < 24) return h + ' h';
  return Math.floor(h / 24) + ' d ' + (h % 24) + ' h';
}

const READY_STEPS = ['trial', 'trial_ended', 'print', 'dispatch', 'live', 'closed', 'cancelled'];
// "Due 22 Dec" while the order is not ready yet (Indian dates).
export function dueLabel({ due_at, step }) {
  if (!due_at || READY_STEPS.includes(step)) return '';
  return 'Due ' + new Date(due_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
}

export function sortCards(cards) {
  return cards.slice().sort((a, b) => (!!(b.overdue || b.late) - !!(a.overdue || a.late)) || (new Date(a.step_entered_at) - new Date(b.step_entered_at)));
}

// Board filters. chip: all | mine | unclaimed | overdue; pkg: a package or 'trial'; team: a specialist team.
export function filterCards(cards, { term = '', chip = 'all', pkg = '', team = null, me = null, standOnly = false } = {}) {
  const t = term.trim().toLowerCase();
  return cards.filter((c) => (!t || c.shop.toLowerCase().includes(t) || c.order_no.toLowerCase().includes(t))
    && (chip !== 'mine' || c.claimed_by === me) && (chip !== 'unclaimed' || !c.claimed_by) && (chip !== 'overdue' || c.overdue || c.late)
    && (!pkg || (pkg === 'trial' ? c.is_trial : !c.is_trial && c.package === pkg))
    && (!team || (c.open_teams || []).includes(team)) && (!standOnly || !c.is_trial || c.stand_due));
}

export function labelFor(key, labels = {}) { return labels[key] || FIXED_LABELS[key] || key; }

export function friendlyError(message, labels = {}) {
  const m = String(message || '');
  if (m.includes('missing:')) {
    const keys = m.slice(m.indexOf('missing:') + 8).trim().split(',').filter(Boolean);
    return 'Still needed: ' + keys.map((k) => labelFor(k.trim(), labels)).join(', ');
  }
  const price = m.match(/(price below fixed price|no fixed price yet|price must be a whole number|price too high): (\w+)/);
  if (price) {
    const pkg = price[2][0].toUpperCase() + price[2].slice(1); // not PACKAGE_LABEL: that shows our own price
    return ({ 'price below fixed price': pkg + ' price is less than Amuwa\'s price for it.', 'no fixed price yet': pkg + ' is not on sale yet: Amuwa has not set its price.',
      'price must be a whole number': pkg + ' price must be in whole rupees.', 'price too high': pkg + ' price can be at most Rs 10,00,000.' })[price[1]];
  }
  const pp = m.match(/partner price is (\d+)/);
  if (pp) return `This is a partner order: the amount must be the partner's price, Rs ${Number(pp[1]).toLocaleString('en-IN')}.`;
  if (m.includes('partner does not sell this package')) return 'This partner does not sell that package. Pick one on their price list.';
  if (m.includes('webtara is included in enterprise')) return 'WebTara is already part of Enterprise. Untick it.';
  if (m.includes('partner links sell packages only')) return 'Partners sell packages only. Add-ons are sold by Amuwa directly.';
  if (m.includes('trial production is off')) return 'Free trials are switched off. Admin can switch them on in Settings.';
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
  const { data } = await sb.from('staff').select('name, role, team, active').eq('user_id', user.id).maybeSingle();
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
  const sb = await client();
  const [{ data }, { data: tasks }] = await Promise.all([sb.from('requirement_defs').select('key, label'), sb.from('deploy_defs').select('key, label')]);
  _labels = Object.fromEntries([...(tasks || []), ...(data || [])].map((d) => [d.key, d.label]));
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
export function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
}
const AVATAR_TINTS = ['#DB2777', '#2563EB', '#7C3AED', '#059669', '#EA580C', '#0891B2'];
export function avatar(name, cls = '') {
  if (!name) return el('span', { className: 'avatar none ' + cls, textContent: '?', title: 'Unclaimed' });
  const tint = AVATAR_TINTS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATAR_TINTS.length];
  const a = el('span', { className: 'avatar ' + cls, textContent: initials(name), title: name });
  a.style.background = tint;
  return a;
}

// Left rail shared by every staff page. Icons are fixed SVG strings (no user text goes into innerHTML).
const ICON = {
  today: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  orders: '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r="1.2"/><circle cx="4" cy="12" r="1.2"/><circle cx="4" cy="18" r="1.2"/>',
  boards: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="10" rx="1.5"/><rect x="17" y="4" width="4" height="13" rx="1.5"/>',
  insights: '<path d="M4 20V11M10 20V5M16 20v-6M21 20H3"/>',
  settings: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2A6 6 0 0 1 21.5 20"/>',
  partners: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
  out: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11"/>',
};
const RAIL = {
  admin: [['today', 'Today', 'admin.html#today'], ['orders', 'Orders', 'admin.html#orders'], ['boards', 'Boards', 'board.html'], ['insights', 'Insights', 'insights.html'],
    null, ['settings', 'Settings', 'admin.html#settings'], ['users', 'Users', 'admin.html#users'], ['partners', 'Partners', 'admin.html#partners']],
  production: [['boards', 'Board', 'board.html']], deployment: [['boards', 'Board', 'board.html']], dispatch: [['boards', 'Board', 'board.html']],
  onboarding: [['insights', 'Insights', 'insights.html']],
  partner: [['partners', 'My page', 'partner.html']],
};
const svg = (key) => { const s = el('span'); s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[key]}</svg>`; return s.firstChild; };
function navLink([k, text, href]) {
  const a = el('a', { className: 'nav', href }, svg(k), el('span', { textContent: text }));
  a.dataset.k = k;
  return a;
}
export function setActive(key) {
  document.querySelectorAll('.rail .nav').forEach((a) => (a.dataset.k === key ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
}
export function mountShell(me, active) {
  const rail = document.getElementById('rail');
  const nav = el('nav', { ariaLabel: 'Main' }, ...(RAIL[me.role] || []).map((it) => it
    ? navLink(it)
    : el('div', { className: 'sep' })));
  rail.replaceChildren(
    el('a', { className: 'mark', href: homeFor(me.role) || 'index.html', title: 'Amuwa Corporation' }, el('img', { src: '../assets/amuwa-mark.png', alt: 'Amuwa' })),
    nav,
    el('button', { type: 'button', className: 'nav me', title: 'Sign out', onclick: signOut, style: 'border:0;background:none;cursor:pointer' }, svg('out'), el('span', { textContent: 'Sign out' })));
  setActive(active);
  const who = document.getElementById('who');
  if (who) {
    // tap the profile corner for Sign out: the rail's Sign out button is hidden on phones
    const menu = el('div', { className: 'who-menu', hidden: true }, el('small', { textContent: me.email || '' }),
      el('button', { type: 'button', className: 'btn small', textContent: 'Sign out', onclick: signOut }));
    const btn = el('button', { type: 'button', className: 'who-btn', ariaLabel: 'Account menu', ariaExpanded: 'false',
      onclick: (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.ariaExpanded = String(!menu.hidden); } },
      el('span', { textContent: me.name || me.email }), avatar(me.name || me.email));
    document.addEventListener('click', (e) => { if (!who.contains(e.target)) { menu.hidden = true; btn.ariaExpanded = 'false'; } });
    who.replaceChildren(btn, menu);
  }
}
export function toast(text, bad) {
  const t = el('div', { className: 'toast' + (bad ? ' bad' : ''), textContent: text, role: 'status' });
  document.body.append(t);
  setTimeout(() => t.remove(), 4000);
}

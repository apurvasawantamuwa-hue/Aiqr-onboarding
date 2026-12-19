// Team board: production, deployment or dispatch, from the signed-in user's role.
import { requireRole, fetchCards, columnsFor, filterCards, isSpecialist, waitedLabel, client, el, toast, avatar, mountShell, STEP_LABEL, PACKAGE_LABEL, TEAM_LABEL, ADDON_LABEL, dueLabel, WEBTARA_LABEL } from './lib.js';
import { openDetail } from './detail.js';

const me = await requireRole(['production', 'deployment', 'dispatch', 'admin']);
const board = document.getElementById('board');
const q = document.getElementById('q');
mountShell(me, 'boards');
const TITLE = { production: 'Onboarding', deployment: 'Deployment', dispatch: 'Dispatch', admin: 'All boards' };
// Admin can look at the board as any team sees it (handy to walk through the flow); the database still shows admin everything.
let view = { role: me.role, team: me.team };
function setTitle() {
  document.getElementById('title').textContent = view.team === 'support' ? TEAM_LABEL.support : view.role === 'deployment' && view.team ? 'Deployment: ' + TEAM_LABEL[view.team] : TITLE[view.role];
  if (view.role === 'admin') document.getElementById('sub').textContent = 'Every team\'s queue, overdue first';
  else if (me.role === 'admin') document.getElementById('sub').textContent = 'What this team sees';
}
if (me.role === 'admin') {
  const VIEWS = [['admin', '', 'All boards'], ['production', '', 'Onboarding'], ['deployment', 'mapping', 'Deployment: Mapping'], ['deployment', 'meta', 'Deployment: Meta verification'],
    ['deployment', 'whatsapp', 'Deployment: WhatsApp'], ['deployment', 'website', 'Deployment: Website'], ['deployment', 'support', 'Customer support'], ['dispatch', '', 'Dispatch']];
  const pick = el('select', { ariaLabel: 'View the board as', style: 'width:auto;flex:none' }, ...VIEWS.map(([r, t, label], i) => el('option', { value: i, textContent: 'View as: ' + label })));
  pick.onchange = () => { const [r, t] = VIEWS[pick.value]; view = { role: r, team: t || null }; setTitle(); paint(); };
  q.before(pick);
}
setTitle();

let cards = [];
// Filters above the board, so a busy team works from Overdue or Mine instead of scrolling hundreds of cards.
const CAP = 20; // cards per column before "Show all"
const opened = new Set(); // columns expanded in place
let chip = 'all';
const chips = el('div', { className: 'seg', role: 'group', ariaLabel: 'Show' }, ...[['all', 'All'], ['overdue', 'Overdue'], ['mine', 'Mine'], ['unclaimed', 'Unclaimed']].map(([k, t]) =>
  el('button', { type: 'button', textContent: t, ariaPressed: String(k === chip), onclick: (e) => {
    chip = k; chips.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.target))); paint();
  } })));
const pkg = el('select', { ariaLabel: 'Package', style: 'width:auto' }, el('option', { value: '', textContent: 'All packages' }),
  ...Object.keys(PACKAGE_LABEL).map((p) => el('option', { value: p, textContent: PACKAGE_LABEL[p] })), el('option', { value: 'trial', textContent: 'Free trial' }));
pkg.onchange = paint;
const flow = el('ol', { className: 'flow', ariaLabel: 'Order journey' });
board.before(flow, el('div', { style: 'display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:14px' }, chips, pkg));
// The whole journey on every board, this team's steps lit, so anyone can see where their work sits.
const JOURNEY = ['lead', 'requirements', 'deployment', 'trial', 'trial_ended', 'print', 'dispatch', 'live'];
function paintFlow() {
  const mine = columnsFor(view.role, view.team);
  flow.replaceChildren(...JOURNEY.map((s) => {
    const n = cards.filter((c) => c.step === s).length;
    const li = el('li', { className: mine.includes(s) ? 'on' : '', onclick: () => board.querySelector(`.col[data-step="${s}"]`)?.scrollIntoView({ behavior: 'smooth' }) },
      el('span', { textContent: STEP_LABEL[s] }),
      me.role === 'admin' || mine.includes(s) ? el('b', { textContent: n }) : null);
    li.dataset.step = s;
    return li;
  }));
}

function paint() {
  const term = q.value.trim();
  const shown = filterCards(cards, { term, chip, pkg: pkg.value, team: isSpecialist(view.team) ? view.team : null, me: me.id, standOnly: view.role === 'dispatch' });
  const filtered = term || chip !== 'all' || pkg.value;
  paintFlow();
  board.replaceChildren(...columnsFor(view.role, view.team).map((step) => {
    const list = shown.filter((c) => c.step === step);
    const cut = opened.has(step) ? list : list.slice(0, CAP);
    const more = list.length - cut.length;
    // admin goes to the Orders table for a long list; teams open the column in place
    const moreLink = more > 0 && (me.role === 'admin'
      ? el('a', { className: 'btn small', href: 'admin.html#orders?step=' + step, textContent: `Show all ${list.length}` })
      : el('button', { type: 'button', className: 'btn small', textContent: `Show all ${list.length}`, onclick: () => { opened.add(step); paint(); } }));
    const col = el('section', { className: 'col', ariaLabel: STEP_LABEL[step] },
      el('h2', null, el('span', { textContent: STEP_LABEL[step] }), el('span', { className: 'count', textContent: list.length })),
      ...(list.length ? cut.map(card) : [el('p', { className: 'empty', textContent: filtered ? 'No match here.' : 'Nothing waiting. All clear.' })]), moreLink);
    col.dataset.step = step;
    return col;
  }));
}
function card(c) {
  return el('button', { type: 'button', className: 'card' + (c.overdue || c.late ? ' overdue' : ''), onclick: () => openDetail(c.id, viewer(), load) },
    el('div', { className: 'row1' }, el('span', { className: 'shop', textContent: c.shop }), el('span', { className: 'no', textContent: c.order_no })),
    el('div', { className: 'row2' },
      el('span', { className: 'tag plain', textContent: c.is_trial ? 'Free trial' : PACKAGE_LABEL[c.package || c.plan_choice] || 'Free trial' }),
      c.partner_name ? el('span', { className: 'tag amber', textContent: 'Partner: ' + c.partner_name }) : null,
      ...(c.addons || []).map((a) => el('span', { className: 'tag plain', textContent: '+ ' + ADDON_LABEL[a] })),
      c.is_trial ? el('span', { className: 'tag green', textContent: c.step === 'trial' && c.trial_ends_at ? daysLeft(c.trial_ends_at) : 'Trial' }) : null,
      ...(c.open_teams || []).filter((t) => t !== 'mapping').map((t) => el('span', { className: 'tag plain', textContent: TEAM_LABEL[t] + ' tasks' })),
      c.stand_due ? el('span', { className: 'tag amber', textContent: 'Trial stand to ship' }) : null,
      c.overdue ? el('span', { className: 'tag red', textContent: 'Overdue' }) : null,
      c.late ? el('span', { className: 'tag red', textContent: 'Late' }) : null,
      c.webtara_status && c.webtara_status !== 'live' ? el('span', { className: 'tag plain', textContent: 'WebTara: ' + WEBTARA_LABEL[c.webtara_status] }) : null,
      dueLabel(c) ? el('span', { className: 'muted', textContent: dueLabel(c) }) : null,
      c.step === 'lead' ? el('span', { className: 'tag amber', textContent: c.plan_choice === 'trial' ? 'Trial to confirm' : 'Payment to confirm' })
        : c.missing_count ? el('span', { className: 'tag amber', textContent: c.missing_count + ' to do' }) : el('span', { className: 'tag green', textContent: 'Ready' }),
      c.city ? el('span', { textContent: c.city }) : null),
    el('div', { className: 'foot' }, avatar(c.claimer_name), el('span', { textContent: c.claimer_name || 'Unclaimed' }),
      el('span', { className: 'wait', textContent: waitedLabel(Number(c.waited_hours)) })));
}
// Admin viewing as a team gets that team's order panel; actions still save under the admin login.
const viewer = () => (me.role === 'admin' && view.role !== 'admin' ? { ...me, role: view.role, team: view.team, viewingAs: true } : me);
function daysLeft(end) {
  const d = Math.ceil((new Date(end) - Date.now()) / 864e5);
  return d > 0 ? `Trial · ${d} day${d === 1 ? '' : 's'} left` : 'Trial · ends today';
}
async function load() {
  try { cards = await fetchCards(); paint(); } catch (e) { toast(e.message, true); }
}
q.oninput = paint;
(await client()).channel('orders').on('postgres_changes', { event: '*', schema: 'aiqr', table: 'orders' }, load).subscribe();
setInterval(load, 60000); // waiting times and red borders refresh even when nothing moves
load();

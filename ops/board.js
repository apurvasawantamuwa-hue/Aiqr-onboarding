// Team board: production, deployment or dispatch, from the signed-in user's role.
import { requireRole, fetchCards, columnsFor, waitedLabel, signOut, client, el, toast, STEP_LABEL, PACKAGE_LABEL } from './lib.js';
import { openDetail } from './detail.js';

const me = await requireRole(['production', 'deployment', 'dispatch', 'admin']);
const board = document.getElementById('board');
const q = document.getElementById('q');
document.getElementById('title').textContent = { production: 'Production', deployment: 'Deployment', dispatch: 'Dispatch', admin: 'All boards' }[me.role];
document.getElementById('who').textContent = me.name || me.email;
document.getElementById('out').onclick = signOut;

let cards = [];
function paint() {
  const term = q.value.trim().toLowerCase();
  const shown = cards.filter((c) => !term || c.shop.toLowerCase().includes(term) || c.order_no.toLowerCase().includes(term));
  board.replaceChildren(...columnsFor(me.role).map((step) => {
    const list = shown.filter((c) => c.step === step);
    return el('section', { className: 'col', ariaLabel: STEP_LABEL[step] },
      el('h2', null, el('span', { textContent: STEP_LABEL[step] }), el('span', { className: 'muted', textContent: list.length })),
      ...(list.length ? list.map(card) : [el('p', { className: 'muted', textContent: 'Nothing waiting.' })]));
  }));
}
function card(c) {
  return el('button', { type: 'button', className: 'card' + (c.overdue ? ' overdue' : ''), onclick: () => openDetail(c.id, me, load) },
    el('div', { className: 'row1' }, el('span', { textContent: c.shop }), el('span', { className: 'muted', textContent: c.order_no })),
    el('div', { className: 'row2' },
      el('span', { className: 'tag', textContent: PACKAGE_LABEL[c.package] || '' }),
      c.is_trial ? el('span', { className: 'tag green', textContent: 'Trial' }) : null,
      c.city ? el('span', { textContent: c.city }) : null,
      el('span', { className: c.overdue ? 'tag red' : '', textContent: 'waiting ' + waitedLabel(Number(c.waited_hours)) }),
      c.missing_count ? el('span', { textContent: c.missing_count + ' to do' }) : el('span', { className: 'tag green', textContent: 'ready' }),
      el('span', { textContent: c.claimer_name ? '👤 ' + c.claimer_name : 'unclaimed' })));
}
async function load() {
  try { cards = await fetchCards(); paint(); } catch (e) { toast(e.message, true); }
}
q.oninput = paint;
(await client()).channel('orders').on('postgres_changes', { event: '*', schema: 'aiqr', table: 'orders' }, load).subscribe();
setInterval(load, 60000); // waiting times and red borders refresh even when nothing moves
load();

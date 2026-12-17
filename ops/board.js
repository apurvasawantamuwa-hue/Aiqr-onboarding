// Team board: production, deployment or dispatch, from the signed-in user's role.
import { requireRole, fetchCards, columnsFor, waitedLabel, client, el, toast, avatar, mountShell, STEP_LABEL, PACKAGE_LABEL } from './lib.js';
import { openDetail } from './detail.js';

const me = await requireRole(['production', 'deployment', 'dispatch', 'admin']);
const board = document.getElementById('board');
const q = document.getElementById('q');
mountShell(me, 'boards');
document.getElementById('title').textContent = { production: 'Production', deployment: 'Deployment', dispatch: 'Dispatch', admin: 'All boards' }[me.role];
if (me.role === 'admin') document.getElementById('sub').textContent = 'Every team\'s queue, overdue first';

let cards = [];
function paint() {
  const term = q.value.trim().toLowerCase();
  const shown = cards.filter((c) => !term || c.shop.toLowerCase().includes(term) || c.order_no.toLowerCase().includes(term));
  board.replaceChildren(...columnsFor(me.role).map((step) => {
    const list = shown.filter((c) => c.step === step);
    const col = el('section', { className: 'col', ariaLabel: STEP_LABEL[step] },
      el('h2', null, el('span', { textContent: STEP_LABEL[step] }), el('span', { className: 'count', textContent: list.length })),
      ...(list.length ? list.map(card) : [el('p', { className: 'empty', textContent: term ? 'No match here.' : 'Nothing waiting. All clear.' })]));
    col.dataset.step = step;
    return col;
  }));
}
function card(c) {
  return el('button', { type: 'button', className: 'card' + (c.overdue ? ' overdue' : ''), onclick: () => openDetail(c.id, me, load) },
    el('div', { className: 'row1' }, el('span', { className: 'shop', textContent: c.shop }), el('span', { className: 'no', textContent: c.order_no })),
    el('div', { className: 'row2' },
      el('span', { className: 'tag plain', textContent: PACKAGE_LABEL[c.package || c.plan_choice] || 'Free trial' }),
      c.is_trial ? el('span', { className: 'tag green', textContent: 'Trial' }) : null,
      c.overdue ? el('span', { className: 'tag red', textContent: 'Overdue' }) : null,
      c.step === 'lead' ? el('span', { className: 'tag amber', textContent: c.plan_choice === 'trial' ? 'Trial to confirm' : 'Payment to confirm' })
        : c.missing_count ? el('span', { className: 'tag amber', textContent: c.missing_count + ' to do' }) : el('span', { className: 'tag green', textContent: 'Ready' }),
      c.city ? el('span', { textContent: c.city }) : null),
    el('div', { className: 'foot' }, avatar(c.claimer_name), el('span', { textContent: c.claimer_name || 'Unclaimed' }),
      el('span', { className: 'wait', textContent: waitedLabel(Number(c.waited_hours)) })));
}
async function load() {
  try { cards = await fetchCards(); paint(); } catch (e) { toast(e.message, true); }
}
q.oninput = paint;
(await client()).channel('orders').on('postgres_changes', { event: '*', schema: 'aiqr', table: 'orders' }, load).subscribe();
setInterval(load, 60000); // waiting times and red borders refresh even when nothing moves
load();

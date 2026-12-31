/* Admin view: orders list with search and status/payment filters. */
import * as c from '../core.js';
const { esc, attr, money, formatDateTime, debounce } = c;

export async function renderOrders() {
  const rid = c.nextRenderId();
  c.setTitle('Orders', 'Orders, payments, fulfilment and returns');
  c.setActiveNav('orders');
  c.loadingView('Loading orders…');
  let orders;
  try { orders = await c.admin().listOrders(); } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, renderOrders); return; }
  if (!c.isCurrent(rid)) return;
  const list = Array.isArray(orders) ? orders : [];
  const filter = { q: '', status: '', pay: '' };

  const html = c.sectionHead('Orders', 'Every order placed on the storefront with its real payment state. Open an order to confirm, pack, ship, cancel, approve manual refunds and add notes.') +
    c.mockNotice() +
    '<div class="adm-card">' +
      '<div class="adm-toolbar">' +
        '<label class="sr-only" for="ordSearch">Search orders</label><input class="adm-input" id="ordSearch" type="search" placeholder="Search order no., name, email or phone…">' +
        '<label class="sr-only" for="ordStatus">Status</label><select class="adm-select" id="ordStatus"><option value="">All statuses</option>' + c.ORDER_STATUSES.map((s) => '<option value="' + attr(s) + '">' + esc(c.statusLabel(s)) + '</option>').join('') + '</select>' +
        '<label class="sr-only" for="ordPay">Payment</label><select class="adm-select" id="ordPay"><option value="">All payments</option>' + c.PAYMENT_STATUSES.map((s) => '<option value="' + attr(s) + '">' + esc(c.PAYMENT_METHOD_LABEL[s] || s) + '</option>').join('') + '</select>' +
        '<span class="adm-toolbar__spacer"></span><span class="adm-small adm-muted" id="ordCount" role="status"></span>' +
      '</div>' +
      '<div id="ordTable"></div>' +
    '</div>';
  const v = c.setView(html);
  const host = v.querySelector('#ordTable');
  const countEl = v.querySelector('#ordCount');

  function filtered() {
    const q = filter.q.trim().toLowerCase();
    return list.filter((o) => {
      if (filter.status && o.status !== filter.status) return false;
      if (filter.pay && o.payment_status !== filter.pay) return false;
      if (q) {
        const hay = [o.order_number, o.full_name, o.email, o.phone, o.shipping_address && o.shipping_address.city, o.shipping_address && o.shipping_address.pincode].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function paint() {
    const rows = filtered();
    countEl.textContent = rows.length + ' of ' + list.length + ' order' + (list.length === 1 ? '' : 's');
    if (!list.length) {
      host.innerHTML = c.emptyBlock('No orders yet', 'Orders placed on the storefront appear here in real time. Nothing is simulated in this dashboard.');
      return;
    }
    if (!rows.length) { host.innerHTML = c.emptyBlock('No matching orders', 'Try a different search term or clear the filters.'); return; }
    host.innerHTML = '<div class="adm-table-wrap" style="border:0"><table class="adm-table"><thead><tr>' +
      '<th scope="col">Order</th><th scope="col">Placed</th><th scope="col">Customer</th><th scope="col" class="num">Items</th><th scope="col" class="num">Total</th><th scope="col">Status</th><th scope="col">Payment</th><th scope="col" class="actions"><span class="sr-only">Open</span></th>' +
      '</tr></thead><tbody>' + rows.map((o) => {
        const items = Array.isArray(o.order_items) ? o.order_items : [];
        const units = items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
        return '<tr class="is-clickable" data-href="#/orders/' + attr(o.id) + '">' +
          '<td><a class="adm-link" href="#/orders/' + attr(o.id) + '">' + esc(o.order_number || 'Order') + '</a></td>' +
          '<td style="white-space:nowrap">' + esc(formatDateTime(o.created_at)) + '</td>' +
          '<td><strong>' + esc(o.full_name || '—') + '</strong><span class="sub">' + esc(o.email || '') + (o.phone ? ' · ' + esc(o.phone) : '') + '</span></td>' +
          '<td class="num">' + units + '<span class="sub">' + items.length + ' line' + (items.length === 1 ? '' : 's') + '</span></td>' +
          '<td class="num"><strong>' + money(o.total_paise || 0) + '</strong>' + (['refunded', 'partially_refunded'].includes(o.payment_status) && o.refund_amount_paise ? '<span class="sub">Refunded ' + money(o.refund_amount_paise) + '</span>' : '') + '</td>' +
          '<td>' + c.orderBadge(o.status) + '</td>' +
          '<td>' + c.payBadge(o.payment_status) + '</td>' +
          '<td class="actions"><a class="adm-btn adm-btn--sm" href="#/orders/' + attr(o.id) + '">OPEN</a></td>' +
        '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  host.addEventListener('click', (e) => {
    if (e.target.closest('a, button')) return;
    const tr = e.target.closest('tr[data-href]');
    if (tr) location.hash = tr.getAttribute('data-href');
  });
  v.querySelector('#ordSearch').addEventListener('input', debounce((e) => { filter.q = e.target.value; paint(); }, 180));
  v.querySelector('#ordStatus').addEventListener('change', (e) => { filter.status = e.target.value; paint(); });
  v.querySelector('#ordPay').addEventListener('change', (e) => { filter.pay = e.target.value; paint(); });
  paint();
}

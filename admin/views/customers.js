/* Admin view: customers — registered profiles, genuine order counts and spend. */
import * as c from '../core.js';
const { esc, attr, money, formatDate, formatDateTime, debounce } = c;

export async function renderCustomers() {
  const rid = c.nextRenderId();
  c.setTitle('Customers', 'Registered accounts and their real order history');
  c.setActiveNav('customers');
  c.loadingView('Loading customers…');
  let customers;
  try { customers = await c.admin().listCustomers(''); } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, renderCustomers); return; }
  if (!c.isCurrent(rid)) return;
  let rows = Array.isArray(customers) ? customers : [];
  let seq = 0;

  const html = c.sectionHead('Customers', 'People who created an account. Guest orders are visible under Orders but are not listed here because they have no account. Only genuine paid, non-cancelled orders count towards total spent.') +
    c.mockNotice() +
    '<div class="adm-kpis" id="custStats"></div>' +
    '<div class="adm-card">' +
      '<div class="adm-toolbar"><label class="sr-only" for="custSearch">Search customers</label><input class="adm-input" id="custSearch" type="search" placeholder="Search name, email or phone…"><span class="adm-toolbar__spacer"></span><span class="adm-small adm-muted" id="custCount" role="status"></span></div>' +
      '<div id="custTable"></div>' +
    '</div>';
  const v = c.setView(html);
  const host = v.querySelector('#custTable');
  const countEl = v.querySelector('#custCount');
  const statsEl = v.querySelector('#custStats');

  function paintStats() {
    const total = rows.length;
    const withOrders = rows.filter((x) => Number(x.order_count) > 0).length;
    const spent = rows.reduce((s, x) => s + (Number(x.total_spent_paise) || 0), 0);
    statsEl.innerHTML =
      '<div class="adm-kpi adm-kpi--accent"><div class="adm-kpi__label">Registered customers</div><strong>' + total + '</strong><small>Accounts shown</small></div>' +
      '<div class="adm-kpi"><div class="adm-kpi__label">Customers who ordered</div><strong>' + withOrders + '</strong><small>At least one order placed</small></div>' +
      '<div class="adm-kpi"><div class="adm-kpi__label">Total spent (paid)</div><strong>' + esc(money(spent)) + '</strong><small>Verified paid, non-cancelled orders</small></div>';
  }

  function paint() {
    paintStats();
    countEl.textContent = rows.length + ' customer' + (rows.length === 1 ? '' : 's');
    if (!rows.length) {
      host.innerHTML = c.emptyBlock('No customers found', 'Registered accounts appear here after customers create an account on the storefront. Guest checkout orders do not create accounts.', '<a class="adm-btn" href="#/orders">VIEW ALL ORDERS</a>');
      return;
    }
    host.innerHTML = '<div class="adm-table-wrap" style="border:0"><table class="adm-table"><thead><tr>' +
      '<th scope="col">Customer</th><th scope="col">Phone</th><th scope="col">Joined</th><th scope="col" class="num">Orders</th><th scope="col" class="num">Total spent</th><th scope="col">Last order</th><th scope="col" class="actions">Actions</th>' +
      '</tr></thead><tbody>' + rows.map((cu) => '<tr data-uid="' + attr(cu.user_id) + '">' +
        '<td><strong>' + esc(cu.full_name || 'Unnamed customer') + '</strong><span class="sub">' + esc(cu.email || '—') + '</span></td>' +
        '<td>' + (cu.phone ? '+91 ' + esc(cu.phone) : '<span class="adm-muted">Not added</span>') + '</td>' +
        '<td style="white-space:nowrap">' + esc(formatDate(cu.created_at)) + '</td>' +
        '<td class="num">' + (Number(cu.order_count) || 0) + '</td>' +
        '<td class="num"><strong>' + esc(money(cu.total_spent_paise || 0)) + '</strong></td>' +
        '<td style="white-space:nowrap">' + (cu.last_order_at ? esc(formatDate(cu.last_order_at)) : '<span class="adm-muted">—</span>') + '</td>' +
        '<td class="actions"><button type="button" class="adm-btn adm-btn--sm" data-orders>ORDER HISTORY</button></td>' +
      '</tr>').join('') + '</tbody></table></div>';
  }

  async function showHistory(cu, btn) {
    c.setBusy(btn, true, '…');
    let orders;
    try { orders = await c.admin().listOrders(); } catch (err) { c.setBusy(btn, false); c.toastErr(err); return; }
    c.setBusy(btn, false);
    const email = String(cu.email || '').toLowerCase();
    const mine = (Array.isArray(orders) ? orders : []).filter((o) => (cu.user_id && o.user_id === cu.user_id) || (email && String(o.email || '').toLowerCase() === email))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const paid = mine.filter((o) => ['paid', 'partially_refunded'].includes(o.payment_status) && !['cancelled', 'returned', 'refunded'].includes(o.status));
    const content = '<dl class="adm-kv" style="margin-bottom:12px">' +
      '<div><dt>Customer</dt><dd><strong>' + esc(cu.full_name || 'Unnamed customer') + '</strong> · ' + esc(cu.email || '—') + (cu.phone ? ' · +91 ' + esc(cu.phone) : '') + '</dd></div>' +
      '<div><dt>Joined</dt><dd>' + esc(formatDateTime(cu.created_at)) + '</dd></div>' +
      '<div><dt>Orders placed</dt><dd>' + mine.length + ' order' + (mine.length === 1 ? '' : 's') + ' · ' + paid.length + ' paid &amp; active</dd></div>' +
      '<div><dt>Lifetime spend</dt><dd><strong>' + esc(money(cu.total_spent_paise || 0)) + '</strong> <span class="adm-muted">(net of processed refunds)</span></dd></div>' +
      '</dl>' +
      (mine.length
        ? '<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th scope="col">Order</th><th scope="col">Placed</th><th scope="col" class="num">Total</th><th scope="col">Status</th><th scope="col">Payment</th><th scope="col" class="actions"><span class="sr-only">Open</span></th></tr></thead><tbody>' +
          mine.map((o) => '<tr><td><strong>' + esc(o.order_number || 'Order') + '</strong></td><td>' + esc(formatDate(o.created_at)) + '</td><td class="num">' + esc(money(o.total_paise || 0)) + '</td><td>' + c.orderBadge(o.status) + '</td><td>' + c.payBadge(o.payment_status) + '</td><td class="actions"><a class="adm-btn adm-btn--xs" href="#/orders/' + attr(o.id) + '">OPEN</a></td></tr>').join('') +
          '</tbody></table></div>'
        : '<p class="adm-small adm-muted" style="margin:0">This customer has not placed any orders with this account yet.</p>') +
      '<div class="adm-modal__foot"><button type="button" class="adm-btn" data-modal-dismiss>CLOSE</button></div>';
    c.openModal({
      title: 'Order history', wide: true, content,
      onReady(body, close) { body.addEventListener('click', (e) => { if (e.target.closest('[data-modal-dismiss]')) close(); }); }
    });
  }

  host.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-orders]');
    if (!btn) return;
    const tr = btn.closest('tr[data-uid]');
    const cu = tr && rows.find((x) => x.user_id === tr.getAttribute('data-uid'));
    if (cu) showHistory(cu, btn);
  });

  const search = debounce(async (term) => {
    const mySeq = ++seq;
    try {
      const res = await c.admin().listCustomers(term);
      if (mySeq !== seq || !c.isCurrent(rid)) return;
      rows = Array.isArray(res) ? res : [];
      paint();
    } catch (err) {
      if (mySeq === seq && c.isCurrent(rid)) c.toast(c.errMsg(err), { error: true });
    }
  }, 220);
  v.querySelector('#custSearch').addEventListener('input', (e) => { search(e.target.value.trim()); });
  paint();
}

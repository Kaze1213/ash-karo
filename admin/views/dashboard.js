/* Admin views: overview dashboard, reports and activity log. */
import * as c from '../core.js';
const { esc, attr, money, rupees, formatDate, formatDateTime, toast } = c;

function kpi(label, value, note, tone) {
  return '<div class="adm-kpi' + (tone ? ' adm-kpi--' + tone : '') + '"><div class="adm-kpi__label">' + esc(label) + '</div><strong>' + esc(value) + '</strong>' + (note ? '<small>' + esc(note) + '</small>' : '') + '</div>';
}

function stockAlertList(list, kind) {
  const rows = Array.isArray(list) ? list : [];
  if (!rows.length) return '';
  return '<ul style="display:flex;flex-direction:column;gap:0;margin:0 0 10px;padding:0">' + rows.map((v) => {
    const meta = [v.size, v.color].filter(Boolean).join(' / ');
    return '<li style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding:7px 0;border-bottom:1px solid #f0efec;font-size:12px">' +
      '<span><strong style="font-weight:700">' + esc(v.product_name || 'Product') + '</strong>' +
      '<span class="adm-muted">' + (meta ? ' · ' + esc(meta) : '') + (v.sku ? ' · <code>' + esc(v.sku) + '</code>' : '') + '</span></span>' +
      c.badge((Number(v.stock) || 0) + ' left', kind) + '</li>';
  }).join('') + '</ul>';
}

function activityListHtml(list, limit) {
  const rows = (Array.isArray(list) ? list : []).slice(0, limit || 50);
  if (!rows.length) return '<p class="adm-small adm-muted" style="margin:0">No admin activity recorded yet. Product, order, stock, coupon and settings changes are logged here.</p>';
  return '<ul class="adm-activity-list">' + rows.map((a) => {
    const who = a.admin_name || (a.admin_id ? String(a.admin_id).slice(0, 8) + '…' : 'Admin');
    const detail = a.details && typeof a.details === 'object' && Object.keys(a.details).length ? ' ' + JSON.stringify(a.details) : '';
    return '<li><span><strong>' + esc(a.action || 'action') + '</strong>' +
      (a.entity_type ? ' <code>' + esc(a.entity_type) + (a.entity_id ? ':' + esc(String(a.entity_id).slice(0, 12)) : '') + '</code>' : '') +
      '<span class="adm-muted"> · ' + esc(who) + '</span>' +
      (detail ? '<span class="adm-muted adm-small"> ' + esc(c.textPreview(detail, 120)) + '</span>' : '') + '</span>' +
      '<time datetime="' + attr(a.created_at || '') + '">' + esc(formatDateTime(a.created_at)) + '</time></li>';
  }).join('') + '</ul>';
}

/* --------------------------------- overview -------------------------------- */
export async function renderOverview() {
  const rid = c.nextRenderId();
  c.setTitle('Overview', 'Store performance from real orders, stock and customers');
  c.setActiveNav('overview');
  c.loadingView('Loading overview…');
  let s;
  try { s = await c.admin().stats(); } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, renderOverview); return; }
  if (!c.isCurrent(rid)) return;
  if (!s || s.ok === false) { c.showLoadError(new Error((s && s.error) || 'Could not load dashboard statistics.'), renderOverview); return; }

  let latePaymentReviews = [];
  let latePaymentReviewError = null;
  try {
    latePaymentReviews = await c.admin().listLatePaymentReviews();
  } catch (err) {
    latePaymentReviewError = c.errMsg(err);
  }
  if (!c.isCurrent(rid)) return;
  c.state.stats = s;
  c.applyStatsNav(s);

  const sc = s.status_counts || {};
  const threshold = Number(s.low_stock_threshold != null ? s.low_stock_threshold : 3);
  const kpis = [
    kpi('Revenue (paid)', money(s.revenue_paid_paise || 0), (Number(s.paid_orders) || 0) + ' paid order' + (Number(s.paid_orders) === 1 ? '' : 's') + ' · net of confirmed refunds; cancelled & returned excluded', 'accent'),
    kpi('Average order value', money(s.aov_paise || 0), 'Across paid orders', ''),
    kpi('Refunds recorded', money(s.refunds_paise || 0), 'Confirmed refunds, including partial refunds', ''),
    kpi('Orders', String(s.orders_total || 0), (Number(sc.pending) || 0) + ' awaiting payment', ''),
    kpi('Published products', String(s.products_published || 0), (Number(s.products_draft) || 0) + ' drafts · ' + (Number(s.products_archived) || 0) + ' archived', ''),
    kpi('Low stock', String(s.low_stock_count || 0), 'At or below ' + threshold + ' units', Number(s.low_stock_count) > 0 ? 'warn' : 'ok'),
    kpi('Out of stock', String(s.out_of_stock_count || 0), 'Published variants at 0 units', Number(s.out_of_stock_count) > 0 ? 'danger' : 'ok'),
    kpi('Customers', String(s.customers_total || 0), 'Registered accounts', '')
  ].join('');

  const paymentReviewRows = Array.isArray(latePaymentReviews) ? latePaymentReviews : [];
  const paymentReviewHtml = latePaymentReviewError
    ? c.notice('warn', '<strong>Late-payment review queue unavailable.</strong> Apply the manual refund reconciliation migration before using late-payment decisions.')
    : paymentReviewRows.length
      ? '<section class="adm-card" style="margin:16px 0;border-color:var(--adm-warning,#c18a2b)"><div class="adm-card__head"><div><h2>Late payments requiring your decision</h2><p>Captured after the stock reservation expired. No automatic refund was initiated.</p></div>' + c.badge(String(paymentReviewRows.length) + ' pending', 'warn') + '</div>' +
        '<div class="adm-table-wrap" style="border:0"><table class="adm-table"><thead><tr><th scope="col">Order</th><th scope="col">Captured</th><th scope="col">Payment ID</th><th scope="col">Detected</th><th scope="col" class="actions">Action</th></tr></thead><tbody>' +
        paymentReviewRows.map((r) => '<tr><td><strong>' + esc(r.orders && r.orders.order_number || r.order_number || String(r.order_id || '').slice(0, 8)) + '</strong></td><td class="num">' + money(r.amount_paise || 0) + '</td><td><code>' + esc(r.provider_payment_id || '—') + '</code></td><td>' + esc(formatDateTime(r.created_at)) + '</td><td class="actions"><a class="adm-btn adm-btn--sm adm-btn--primary" href="#/orders/' + attr(r.order_id) + '">REVIEW</a></td></tr>').join('') +
        '</tbody></table></div></section>'
      : '';
  const recent = Array.isArray(s.recent_orders) ? s.recent_orders : [];
  const recentHtml = recent.length
    ? '<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th scope="col">Order</th><th scope="col">Placed</th><th scope="col">Customer</th><th scope="col" class="num">Total</th><th scope="col">Status</th><th scope="col">Payment</th></tr></thead><tbody>' +
      recent.map((o) => '<tr class="is-clickable" data-href="#/orders/' + attr(o.id) + '">' +
        '<td><a class="adm-link" href="#/orders/' + attr(o.id) + '">' + esc(o.order_number || 'Order') + '</a></td>' +
        '<td>' + esc(formatDateTime(o.created_at)) + '</td>' +
        '<td><strong>' + esc(o.full_name || '—') + '</strong><span class="sub">' + esc(o.email || '') + '</span></td>' +
        '<td class="num"><strong>' + money(o.total_paise || 0) + '</strong></td>' +
        '<td>' + c.orderBadge(o.status) + '</td><td>' + c.payBadge(o.payment_status) + '</td></tr>').join('') +
      '</tbody></table></div>' + c.statusCountsRow(sc)
    : c.emptyBlock('No orders yet', 'Orders placed on the storefront will appear here with their real status and payment state.', '<a class="adm-btn adm-btn--sm" href="#/products/new">ADD A PRODUCT</a>');

  const low = Array.isArray(s.low_stock) ? s.low_stock : [];
  const out = Array.isArray(s.out_of_stock) ? s.out_of_stock : [];
  const alertsHtml = (low.length || out.length)
    ? (out.length ? '<h3 class="adm-subhead">Out of stock</h3>' + stockAlertList(out, 'out') : '') +
      (low.length ? '<h3 class="adm-subhead">Low stock (≤ ' + esc(threshold) + ')</h3>' + stockAlertList(low, 'low') : '') +
      '<p class="adm-small adm-muted" style="margin:0"><a class="adm-link" href="#/inventory">Open inventory</a> to adjust stock and review movement history.</p>'
    : '<p class="adm-small adm-muted" style="margin:0">' + (Number(s.products_published) > 0 ? 'No low-stock or out-of-stock variants right now.' : 'Stock alerts appear here once products are published. Low-stock threshold: ' + esc(threshold) + ' units.') + '</p>';

  const best = (Array.isArray(s.best_sellers) ? s.best_sellers : []).map((b) => ({ label: b.product_name, value: Number(b.units) || 0, display: (Number(b.units) || 0) + ' sold', sub: money(b.revenue_paise || 0) }));
  const bestHtml = best.length ? c.hBars(best) : '<p class="adm-small adm-muted" style="margin:0">No paid orders yet — best sellers are ranked from verified paid orders only.</p>';

  const html = c.sectionHead('Overview', 'Live store performance from real orders, inventory and customers. No placeholder metrics.', '<a class="adm-btn" href="#/reports">OPEN REPORTS</a><a class="adm-btn adm-btn--primary" href="#/products/new">ADD PRODUCT</a>') +
    c.mockNotice() +
    '<div class="adm-kpis">' + kpis + '</div>' +
    paymentReviewHtml +
    '<div class="adm-grid-2">' +
      '<div class="adm-card"><div class="adm-card__head"><div><h2>Paid revenue — last 30 days</h2><p>Net verified revenue per order date, after confirmed refunds. Cancelled and returned orders are excluded.</p></div><a class="adm-btn adm-btn--sm" href="#/reports">DETAILED REPORT</a></div>' +
        c.barChart(s.sales_series, { valueKey: 'revenue_paise', labelKey: 'day', emptyTitle: 'No paid revenue in the last 30 days', emptyText: 'Verified online payments will be charted here.' }) +
      '</div>' +
      '<div class="adm-card"><div class="adm-card__head"><div><h2>Stock alerts</h2><p>Published variants at or below ' + esc(threshold) + ' units.</p></div><a class="adm-btn adm-btn--sm" href="#/inventory">INVENTORY</a></div>' + alertsHtml + '</div>' +
    '</div>' +
    '<div class="adm-card" style="margin-top:16px"><div class="adm-card__head"><div><h2>Recent orders</h2><p>The latest orders placed on the storefront.</p></div><a class="adm-btn adm-btn--sm" href="#/orders">ALL ORDERS</a></div>' + recentHtml + '</div>' +
    '<div class="adm-two-col" style="margin-top:16px">' +
      '<div class="adm-card"><div class="adm-card__head"><div><h2>Best sellers</h2><p>Ranked by units in paid orders (all time).</p></div></div>' + bestHtml + '</div>' +
      '<div class="adm-card"><div class="adm-card__head"><div><h2>Recent admin activity</h2><p>The latest recorded changes.</p></div><a class="adm-btn adm-btn--sm" href="#/activity">FULL LOG</a></div>' + activityListHtml(s.activity, 8) + '</div>' +
    '</div>';

  const v = c.setView(html);
  c.wireRowLinks(v);
}

/* --------------------------------- reports --------------------------------- */
export async function renderReports() {
  const rid = c.nextRenderId();
  c.setTitle('Reports', 'Sales, revenue, orders and inventory from recorded data');
  c.setActiveNav('reports');
  c.loadingView('Loading reports…');

  const defaults = { from: c.daysAgoStr(29), to: c.todayStr(), granularity: 'day' };
  let last = null;
  let busy = false;

  const html = c.sectionHead('Reports', 'Every figure is computed from recorded orders, refunds and stock. Export any period as CSV.') +
    c.mockNotice() +
    '<form class="adm-card" id="reportForm" novalidate>' +
      '<div class="adm-inline-fields" style="align-items:end">' +
        '<div class="adm-field"><label for="rptFrom">From</label><input class="adm-input" id="rptFrom" name="from" type="date" value="' + attr(defaults.from) + '" max="' + attr(defaults.to) + '"></div>' +
        '<div class="adm-field"><label for="rptTo">To</label><input class="adm-input" id="rptTo" name="to" type="date" value="' + attr(defaults.to) + '"></div>' +
        '<div class="adm-field"><label for="rptGran">Group by</label><select class="adm-select" id="rptGran" name="granularity"><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select></div>' +
        '<div class="adm-field" style="justify-content:flex-end"><button class="adm-btn adm-btn--primary" type="submit">RUN REPORT</button></div>' +
        '<div class="adm-field" style="justify-content:flex-end"><button class="adm-btn" type="button" id="rptExportSales" disabled>EXPORT SALES CSV</button></div>' +
        '<div class="adm-field" style="justify-content:flex-end"><button class="adm-btn" type="button" id="rptExportBest" disabled>EXPORT BEST SELLERS CSV</button></div>' +
      '</div>' +
      '<p class="adm-field__error" data-err="range" hidden></p>' +
    '</form>' +
    '<div id="reportOut" style="margin-top:16px" aria-live="polite">' + c.loadingBlockInline('Running report…') + '</div>';
  const v = c.setView(html);
  const form = v.querySelector('#reportForm');
  const out = v.querySelector('#reportOut');
  const btnSales = v.querySelector('#rptExportSales');
  const btnBest = v.querySelector('#rptExportBest');
  const submitBtn = form.querySelector('button[type="submit"]');

  function reportHtml(from, to, gran, data) {
    const rows = Array.isArray(data.rows) ? data.rows : [];
    const totals = data.totals || {};
    const paidOrders = Number(totals.paid_orders) || 0;
    const revenue = Number(totals.revenue_paise) || 0;
    const aov = paidOrders > 0 ? Math.round(revenue / paidOrders) : 0;
    const kpis = [
      kpi('Revenue (paid)', money(revenue), 'Cancelled & refunded excluded', 'accent'),
      kpi('Paid orders', String(paidOrders), 'Verified payments', ''),
      kpi('Average order value', money(aov), 'Revenue ÷ paid orders', ''),
      kpi('Orders placed', String(Number(totals.orders) || 0), 'All statuses in period', ''),
      kpi('Refunds recorded', money(Number(totals.refunds_paise) || 0), 'Refunded in period', '')
    ].join('');
    const tableHtml = rows.length
      ? '<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th scope="col">Period</th><th scope="col" class="num">Orders</th><th scope="col" class="num">Paid orders</th><th scope="col" class="num">Revenue (paid)</th></tr></thead><tbody>' +
        rows.map((r) => '<tr><td><strong>' + esc(c.shortDate(r.bucket)) + '</strong><span class="sub">' + esc(r.bucket) + '</span></td>' +
          '<td class="num">' + (Number(r.orders) || 0) + '</td><td class="num">' + (Number(r.paid_orders) || 0) + '</td><td class="num"><strong>' + money(r.revenue_paise || 0) + '</strong></td></tr>').join('') +
        '</tbody></table></div>'
      : c.emptyBlock('No orders in this period', 'No orders were recorded between ' + esc(formatDate(from + 'T00:00:00')) + ' and ' + esc(formatDate(to + 'T00:00:00')) + '. Try a wider date range.');
    const best = Array.isArray(data.best_sellers) ? data.best_sellers : [];
    const bestHtml = best.length
      ? '<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th scope="col">Product</th><th scope="col" class="num">Units</th><th scope="col" class="num">Revenue</th></tr></thead><tbody>' +
        best.map((b) => '<tr><td>' + esc(b.product_name || 'Product') + '</td><td class="num">' + (Number(b.units) || 0) + '</td><td class="num">' + money(b.revenue_paise || 0) + '</td></tr>').join('') + '</tbody></table></div>'
      : '<p class="adm-small adm-muted" style="margin:0">No paid items in this period.</p>';
    const inv = data.inventory || {};
    const invHtml = '<dl class="adm-kv"><div><dt>Units on hand</dt><dd>' + (Number(inv.total_units) || 0) + ' across active variants</dd></div>' +
      '<div><dt>Retail value</dt><dd>' + money(inv.retail_value_paise || 0) + ' <span class="adm-muted">(stock × selling price)</span></dd></div>' +
      '<div><dt>Low / out</dt><dd>' + (Number(inv.low_stock_count) || 0) + ' variants at or below threshold</dd></div></dl>' +
      '<p class="adm-small adm-muted" style="margin-top:10px">Inventory figures are a live snapshot, not limited to the report period. <a class="adm-link" href="#/inventory">Open inventory</a>.</p>';
    return '<div class="adm-kpis">' + kpis + '</div>' +
      '<div class="adm-card"><div class="adm-card__head"><div><h2>Paid revenue by ' + esc(gran) + '</h2><p>' + esc(from) + ' → ' + esc(to) + ' · verified paid orders only</p></div></div>' +
        c.barChart(rows, { valueKey: 'revenue_paise', labelKey: 'bucket', emptyTitle: 'No paid revenue in this period', emptyText: 'Paid orders in the selected range will be charted here.' }) + '</div>' +
      '<div class="adm-card"><div class="adm-card__head"><div><h2>Sales table</h2><p>Orders placed and paid revenue for each ' + esc(gran) + ' bucket.</p></div></div>' + tableHtml + '</div>' +
      '<div class="adm-two-col" style="margin-top:16px">' +
        '<div class="adm-card"><div class="adm-card__head"><div><h2>Best sellers in period</h2><p>Ranked by units in paid orders.</p></div></div>' + bestHtml + '</div>' +
        '<div class="adm-card"><div class="adm-card__head"><div><h2>Inventory snapshot</h2><p>Current stock across active variants.</p></div></div>' + invHtml + '</div>' +
      '</div>';
  }

  async function run() {
    if (busy) return;
    const from = form.elements.from.value;
    const to = form.elements.to.value;
    const gran = form.elements.granularity.value;
    c.markError(form, 'range', '');
    if (!from || !to) { c.markError(form, 'range', 'Choose both a start and an end date.'); return; }
    if (from > to) { c.markError(form, 'range', 'The start date must be on or before the end date.'); return; }
    busy = true; c.setBusy(submitBtn, true, 'RUNNING…');
    out.innerHTML = c.loadingBlockInline('Running report…');
    try {
      const data = await c.admin().report(from, to, gran);
      if (!c.isCurrent(rid)) return;
      if (!data || data.ok === false) throw new Error((data && data.error) || 'Could not build the report.');
      last = { from, to, granularity: gran, data };
      out.innerHTML = reportHtml(from, to, gran, data);
      btnSales.disabled = false; btnBest.disabled = false;
      form.elements.from.max = to;
    } catch (err) {
      if (c.isCurrent(rid)) {
        out.innerHTML = '<div class="adm-error" role="alert"><strong>Could not run the report.</strong><p>' + esc(c.errMsg(err)) + '</p></div>';
        c.toastErr(err);
      }
    } finally {
      busy = false; c.setBusy(submitBtn, false);
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  form.elements.from.addEventListener('change', () => { form.elements.to.min = form.elements.from.value; });
  btnSales.addEventListener('click', () => {
    if (!last) return;
    const rows = [['Bucket', 'Orders', 'Paid orders', 'Revenue (INR)']];
    (last.data.rows || []).forEach((r) => rows.push([r.bucket, Number(r.orders) || 0, Number(r.paid_orders) || 0, rupees(r.revenue_paise || 0)]));
    rows.push(['TOTAL', Number((last.data.totals || {}).orders) || 0, Number((last.data.totals || {}).paid_orders) || 0, rupees((last.data.totals || {}).revenue_paise || 0)]);
    c.downloadCsv('ash-sales-' + last.from + '_to_' + last.to + '-' + last.granularity + '.csv', rows);
    toast('Sales CSV exported.');
  });
  btnBest.addEventListener('click', () => {
    if (!last) return;
    const rows = [['Product', 'Units sold', 'Revenue (INR)']];
    (last.data.best_sellers || []).forEach((b) => rows.push([b.product_name || '', Number(b.units) || 0, rupees(b.revenue_paise || 0)]));
    c.downloadCsv('ash-best-sellers-' + last.from + '_to_' + last.to + '.csv', rows);
    toast('Best sellers CSV exported.');
  });

  await run();
}

/* -------------------------------- activity --------------------------------- */
export async function renderActivity() {
  const rid = c.nextRenderId();
  c.setTitle('Activity log', 'Recorded admin actions');
  c.setActiveNav('activity');
  c.loadingView('Loading activity log…');
  let rows;
  try { rows = await c.admin().listActivity(); } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, renderActivity); return; }
  if (!c.isCurrent(rid)) return;
  const list = Array.isArray(rows) ? rows : [];
  const html = c.sectionHead('Activity log', 'The latest 150 recorded admin and system actions. Entries are written by the server and cannot be edited here.') +
    c.mockNotice() +
    '<div class="adm-card">' +
      '<div class="adm-toolbar"><label class="sr-only" for="activityFilter">Filter activity</label><input class="adm-input" id="activityFilter" type="search" placeholder="Filter by action, entity or admin…"><span class="adm-toolbar__spacer"></span><span class="adm-small adm-muted" id="activityCount"></span></div>' +
      '<div id="activityTable"></div>' +
    '</div>';
  const v = c.setView(html);
  const tableHost = v.querySelector('#activityTable');
  const countEl = v.querySelector('#activityCount');
  const filterEl = v.querySelector('#activityFilter');

  function paint() {
    const q = filterEl.value.trim().toLowerCase();
    const filtered = !q ? list : list.filter((a) => JSON.stringify(a).toLowerCase().includes(q));
    countEl.textContent = filtered.length + ' of ' + list.length + ' entries';
    if (!list.length) { tableHost.innerHTML = c.emptyBlock('No activity yet', 'Admin actions such as product edits, order status changes, stock adjustments and settings updates will be listed here.'); return; }
    if (!filtered.length) { tableHost.innerHTML = c.emptyBlock('No matching entries', 'Try a different search term.'); return; }
    tableHost.innerHTML = '<div class="adm-table-wrap" style="border:0"><table class="adm-table"><thead><tr><th scope="col">When</th><th scope="col">Action</th><th scope="col">Entity</th><th scope="col">Admin</th><th scope="col">Details</th></tr></thead><tbody>' +
      filtered.map((a) => {
        const who = a.admin_name || (a.admin_id ? String(a.admin_id).slice(0, 8) + '…' : 'System');
        const details = a.details && typeof a.details === 'object' && Object.keys(a.details).length ? JSON.stringify(a.details) : '';
        return '<tr><td style="white-space:nowrap">' + esc(formatDateTime(a.created_at)) + '</td>' +
          '<td><strong>' + esc(a.action || '') + '</strong></td>' +
          '<td>' + (a.entity_type ? esc(a.entity_type) : '—') + (a.entity_id ? '<span class="sub">' + esc(c.textPreview(String(a.entity_id), 28)) + '</span>' : '') + '</td>' +
          '<td>' + esc(who) + '</td>' +
          '<td><span class="adm-small" style="word-break:break-word">' + esc(details || '—') + '</span></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  filterEl.addEventListener('input', paint);
  paint();
}

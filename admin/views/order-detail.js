/* Admin view: order detail — items, status flow, shipping, notes, refunds, payments, notifications. */
import * as c from '../core.js';
const { esc, attr, money, toast, formatDateTime } = c;

const TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['packed', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['delivered', 'returned'],
  delivered: ['returned'],
  returned: ['refunded'],
  cancelled: ['refunded'],
  refunded: []
};
const NOTIFY_EVENTS = ['confirmed', 'processing', 'packed', 'shipped', 'delivered', 'cancelled', 'return_requested', 'returned', 'refunded'];
const EVENT_FOR_STATUS = { confirmed: 'confirmed', processing: 'processing', packed: 'packed', shipped: 'shipped', delivered: 'delivered', cancelled: 'cancelled', returned: 'returned', refunded: 'refunded' };
const PAY_METHOD_LABEL = { created: 'Created', pending: 'Pending', paid: 'Paid', failed: 'Failed', refunded: 'Refunded' };

export async function renderOrderDetail(orderId) {
  const rid = c.nextRenderId();
  c.setTitle('Order', 'Order details');
  c.setActiveNav('orders');
  c.loadingView('Loading order…');
  let orders;
  try { orders = await c.admin().listOrders(); } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, () => renderOrderDetail(orderId)); return; }
  if (!c.isCurrent(rid)) return;
  const order = (orders || []).find((o) => o.id === orderId);
  if (!order) {
    c.setView(c.sectionHead('Order not found', '', '<a class="adm-btn" href="#/orders">ALL ORDERS</a>') +
      c.emptyBlock('This order no longer exists', 'It may have been removed or the link is out of date.', '<a class="adm-btn adm-btn--primary" href="#/orders">BACK TO ORDERS</a>'));
    return;
  }

  const items = Array.isArray(order.order_items) ? order.order_items.slice().sort((a, b) => (typeof a.id === 'number' && typeof b.id === 'number' ? a.id - b.id : String(a.id).localeCompare(String(b.id)))) : [];
  const payments = Array.isArray(order.payments) ? order.payments : [];
  const creationClaim = Array.isArray(order.razorpay_order_creation_claims)
    ? order.razorpay_order_creation_claims[0]
    : order.razorpay_order_creation_claims;
  const creationRecoveryRequired = Boolean(
    creationClaim &&
    creationClaim.status === 'creating' &&
    creationClaim.lease_expires_at &&
    Date.parse(creationClaim.lease_expires_at) <= Date.now()
  );
  const refunds = Array.isArray(order.order_refunds) ? order.order_refunds.slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))) : [];
  const latePaymentReviews = Array.isArray(order.late_payment_reviews) ? order.late_payment_reviews : [];
  const pendingLateReviews = latePaymentReviews.filter((r) => r.status === 'pending_review');
  const notes = Array.isArray(order.order_notes) ? order.order_notes.slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))) : [];
  const history = Array.isArray(order.order_status_history) ? order.order_status_history.slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))) : [];
  const addr = order.shipping_address || {};
  const transitions = TRANSITIONS[order.status] || [];
  const units = items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
  const total = Number(order.total_paise) || 0;
  const paymentStatus = order.payment_status || 'pending';
  const committedRefunds = refunds.filter((r) => ['approved', 'pending', 'processed'].includes(r.status))
    .reduce((sum, r) => sum + (Number(r.amount_paise) || 0), 0);
  const remainingRefundable = Math.max(0, total - committedRefunds);
  const canApproveRefund = pendingLateReviews.length === 0
    && ['paid', 'partially_refunded'].includes(paymentStatus)
    && ['returned', 'cancelled'].includes(order.status)
    && remainingRefundable > 0;
  const defaultEvent = EVENT_FOR_STATUS[order.status] || 'confirmed';

  c.setTitle('Order ' + (order.order_number || ''), items.length + ' item line' + (items.length === 1 ? '' : 's') + ' · ' + money(total) + ' · placed ' + c.formatDate(order.created_at));

  /* ------------------------------- left column ------------------------------ */
  const itemsHtml = '<div class="adm-table-wrap" style="border:0"><table class="adm-table"><thead><tr>' +
    '<th scope="col">Item</th><th scope="col">SKU</th><th scope="col" class="num">Unit price</th><th scope="col" class="num">Qty</th><th scope="col" class="num">Line total</th>' +
    '</tr></thead><tbody>' + (items.length ? items.map((it) => {
      const nameHtml = (it.product_id && it.product_slug)
        ? '<a class="adm-link" href="/product.html?slug=' + attr(encodeURIComponent(it.product_slug)) + '" target="_blank" rel="noopener">' + esc(it.product_name || 'Product') + '</a>'
        : '<strong>' + esc(it.product_name || 'Product') + '</strong>';
      return '<tr><td><div style="display:flex;gap:10px;align-items:center">' +
        (it.image_url ? '<img class="adm-thumb" src="' + attr(it.image_url) + '" alt="">' : '<span class="adm-thumb" aria-hidden="true"></span>') +
        '<div>' + nameHtml + '<span class="sub">' + esc([it.size, it.color].filter(Boolean).join(' / ') || '—') + (it.product_id ? '' : ' · product removed from catalogue') + '</span></div></div></td>' +
        '<td><code>' + esc(it.sku || '—') + '</code></td>' +
        '<td class="num">' + money(it.unit_price_paise || 0) + (it.mrp_paise > it.unit_price_paise ? '<span class="sub">MRP ' + money(it.mrp_paise) + '</span>' : '') + '</td>' +
        '<td class="num">' + (Number(it.qty) || 0) + '</td>' +
        '<td class="num"><strong>' + money(it.line_total_paise || 0) + '</strong></td></tr>';
    }).join('') : '<tr><td colspan="5" class="adm-muted">No item lines are recorded on this order.</td></tr>') +
    '</tbody></table></div>' +
    '<div class="adm-totals">' +
      '<div><span>Subtotal (' + units + ' unit' + (units === 1 ? '' : 's') + ')</span><span>' + money(order.subtotal_paise || 0) + '</span></div>' +
      (Number(order.discount_paise) > 0 ? '<div class="is-saving"><span>Discount' + (order.coupon_code ? ' · <code>' + esc(order.coupon_code) + '</code>' : '') + '</span><span>− ' + money(order.discount_paise) + '</span></div>' : '') +
      '<div><span>Shipping</span><span>' + (Number(order.shipping_paise) > 0 ? money(order.shipping_paise) : 'Free') + '</span></div>' +
      '<div class="is-total"><span>Order total</span><span>' + money(total) + '</span></div>' +
      (['refunded', 'partially_refunded'].includes(paymentStatus) ? '<div class="is-saving"><span>Refund processed' + (order.refund_reference ? ' · <code>' + esc(order.refund_reference) + '</code>' : '') + '</span><span>− ' + money(order.refund_amount_paise || 0) + '</span></div>' : '') +
    '</div>';

  /* status form */
  const selectable = transitions.filter((s) => s !== 'refunded');
  let statusFormHtml;
  if (selectable.length) {
    const options = '<option value="">Choose the next status…</option>' + selectable.map((s) => '<option value="' + attr(s) + '">' + esc(c.statusLabel(s)) + '</option>').join('');
    statusFormHtml = '<form id="odStatusForm" novalidate>' +
      '<div class="adm-form-grid">' +
        '<div class="adm-field"><label for="odNext">New status</label><select class="adm-select" id="odNext" name="next">' + options + '</select><p class="adm-field__hint" id="odNextHint"></p></div>' +
        '<div class="adm-field"><label for="odNote">Note for the status history <span class="adm-muted">(optional)</span></label><input class="adm-input" id="odNote" name="note" maxlength="400" placeholder="e.g. Packed for dispatch · 2 items"></div>' +
      '</div>' +
      '<div id="odShipFields" hidden>' +
        '<hr class="adm-hr">' +
        '<p class="adm-subhead">Dispatch details</p>' +
        '<div class="adm-form-grid">' +
          '<div class="adm-field"><label for="odCourier">Courier name</label><input class="adm-input" id="odCourier" name="courier" maxlength="80" value="' + attr(order.courier_name || '') + '" placeholder="e.g. Delhivery"><p class="adm-field__error" data-err="courier" hidden></p></div>' +
          '<div class="adm-field"><label for="odTracking">Tracking number</label><input class="adm-input" id="odTracking" name="tracking" maxlength="120" value="' + attr(order.tracking_number || '') + '" placeholder="Courier tracking / AWB number"><p class="adm-field__error" data-err="tracking" hidden></p></div>' +
          '<div class="adm-field adm-field--full"><label for="odTrackingUrl">Tracking link <span class="adm-muted">(optional)</span></label><input class="adm-input" id="odTrackingUrl" name="tracking_url" maxlength="500" value="' + attr(order.tracking_url || '') + '" placeholder="https://…"><p class="adm-field__hint">Must start with http:// or https://. Leave blank if the courier has no tracking page.</p><p class="adm-field__error" data-err="tracking_url" hidden></p></div>' +
        '</div>' +
      '</div>' +
      '<p class="adm-field__error" data-err="form" hidden style="margin-top:8px"></p>' +
      '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="odStatusSave">UPDATE STATUS</button></div>' +
    '</form>';
  } else if (canApproveRefund) {
    statusFormHtml = '<p class="adm-small adm-muted" style="margin:0">The order is eligible for an owner-approved manual refund. Approve the amount below, then initiate it in Razorpay Dashboard.</p>';
  } else {
    statusFormHtml = '<p class="adm-small adm-muted" style="margin:0">' + (order.status === 'refunded' ? 'This order is fully closed — it was refunded and no further status changes are possible.' : 'No further status changes are available for this order.') + '</p>';
  }

  const refundFormHtml = canApproveRefund
    ? '<p class="adm-small adm-muted" style="margin:0 0 10px">Approval only. This does not move money. After approval, manually initiate the exact amount in your Razorpay Dashboard. ASH updates the refund status only after Razorpay confirms it through a verified webhook.</p>' +
      '<form id="odRefundForm" novalidate><div class="adm-form-grid">' +
      '<div class="adm-field"><label for="odRefundAmount">Amount to approve (₹)</label><input class="adm-input" id="odRefundAmount" name="amount" inputmode="decimal" value="' + attr(String(remainingRefundable / 100)) + '"><p class="adm-field__hint">Remaining refundable balance: ' + money(remainingRefundable) + '.</p><p class="adm-field__error" data-err="amount" hidden></p></div>' +
      '<div class="adm-field adm-field--full"><label for="odRefundNote">Approval note <span class="adm-muted">(optional)</span></label><input class="adm-input" id="odRefundNote" name="note" maxlength="300" placeholder="e.g. Full refund after return inspection"></div>' +
      '</div><p class="adm-field__error" data-err="form" hidden style="margin-top:8px"></p>' +
      '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--danger" id="odRefundSave">APPROVE MANUAL REFUND</button></div></form>'
    : '';

  const refundHistoryHtml = refunds.length
    ? '<div class="adm-note-list">' + refunds.map((r) => {
        const label = r.status === 'approved' ? 'Approved · waiting for manual Razorpay action'
          : r.status === 'pending' ? 'Pending at Razorpay'
          : r.status === 'processed' ? 'Processed by Razorpay'
          : r.status === 'failed' ? 'Failed at Razorpay'
          : r.status;
        return '<div class="adm-note"><strong>' + money(r.amount_paise || 0) + ' · ' + esc(label) + '</strong>' +
          (r.provider_refund_id ? '<div class="sub">Refund ID <code>' + esc(r.provider_refund_id) + '</code></div>' : '') +
          (r.approval_status === 'unapproved' ? '<div class="sub">Provider refund detected without an explicitly linked ASH approval. Owner review required.</div>' : '') +
          (r.approval_status === 'approved' && !r.provider_refund_id ? '<form class="odRefundLinkForm" data-refund-record-id="' + attr(r.id) + '" style="margin-top:8px"><label for="odRefundProviderId-' + attr(r.id) + '">Razorpay refund ID</label><div style="display:flex;gap:8px;flex-wrap:wrap"><input class="adm-input" style="max-width:260px" id="odRefundProviderId-' + attr(r.id) + '" name="provider_refund_id" maxlength="100" placeholder="rfnd_XXXXXXXX"><button type="submit" class="adm-btn adm-btn--sm">LINK REFUND ID</button></div><p class="adm-field__hint">Enter the ID shown by Razorpay after you manually create the refund. ASH waits for its verified webhook.</p><p class="adm-field__error" data-err="form" hidden></p></form>' : '') +
          (r.note ? '<div class="sub">' + esc(r.note) + '</div>' : '') +
          '<time datetime="' + attr(r.updated_at || r.created_at || '') + '">' + esc(formatDateTime(r.updated_at || r.created_at)) + '</time></div>';
      }).join('') + '</div>'
    : '<p class="adm-small adm-muted" style="margin:0">No refund approvals or provider refund events are recorded for this order.</p>';

  const latePaymentReviewHtml = pendingLateReviews.map((r) =>
    '<section class="adm-card" style="border-color:var(--adm-warning,#c18a2b)" aria-labelledby="odLateReview-' + attr(r.id) + '">' +
      '<div class="adm-card__head"><div><h2 id="odLateReview-' + attr(r.id) + '">Late payment needs your decision</h2><p>Razorpay confirmed a captured payment after the ASH reservation expired. Stock is not reserved. No refund has been initiated by ASH.</p></div></div>' +
      '<dl class="adm-kv"><div><dt>Payment ID</dt><dd><code>' + esc(r.provider_payment_id || '—') + '</code></dd></div><div><dt>Captured amount</dt><dd><strong>' + money(r.amount_paise || 0) + '</strong></dd></div></dl>' +
      '<form class="odLateReviewForm" data-review-id="' + attr(r.id) + '" novalidate><div class="adm-form-grid">' +
      '<div class="adm-field"><label for="odLateDecision-' + attr(r.id) + '">Owner decision</label><select class="adm-select" id="odLateDecision-' + attr(r.id) + '" name="decision"><option value="fulfil">Fulfil order (re-reserve stock)</option><option value="refund">Approve manual refund</option></select></div>' +
      '<div class="adm-field"><label for="odLateRefundAmount-' + attr(r.id) + '">Refund amount (₹, only for refund)</label><input class="adm-input" id="odLateRefundAmount-' + attr(r.id) + '" name="refund_amount" inputmode="decimal" value="' + attr(String((Number(r.amount_paise) || 0) / 100)) + '"></div>' +
      '<div class="adm-field adm-field--full"><label for="odLateNote-' + attr(r.id) + '">Decision note (optional)</label><input class="adm-input" id="odLateNote-' + attr(r.id) + '" name="note" maxlength="300"></div>' +
      '</div><p class="adm-field__error" data-err="form" hidden></p><div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary">SAVE OWNER DECISION</button></div></form></section>'
  ).join('');

  const notesHtml = '<form id="odNoteForm" novalidate style="margin-bottom:12px">' +
    '<label class="sr-only" for="odNewNote">Add internal note</label><textarea class="adm-textarea" id="odNewNote" name="note" maxlength="2000" rows="2" placeholder="Internal note — visible to admins only, never shown to the customer."></textarea>' +
    '<p class="adm-field__error" data-err="note" hidden></p>' +
    '<div class="adm-form-actions" style="margin-top:8px"><button type="submit" class="adm-btn adm-btn--sm" id="odNoteSave">ADD NOTE</button></div></form>' +
    (notes.length
      ? '<div class="adm-note-list">' + notes.map((n) => '<div class="adm-note">' + esc(n.note || '') + '<time datetime="' + attr(n.created_at || '') + '">' + esc(formatDateTime(n.created_at)) + '</time></div>').join('') + '</div>'
      : '<p class="adm-small adm-muted" style="margin:0">No internal notes yet. Use notes for packing details, customer calls or return inspection results.</p>');

  const historyHtml = '<div class="adm-timeline">' + (history.length ? history : [{ to_status: order.status, note: null, created_at: order.created_at }]).map((h) =>
    '<div class="adm-timeline__item"><span class="adm-timeline__dot" aria-hidden="true"></span>' +
    '<strong>' + esc(c.statusLabel(h.to_status)) + (h.from_status && h.from_status !== h.to_status ? ' <span class="adm-muted" style="font-weight:600">· from ' + esc(c.statusLabel(h.from_status)) + '</span>' : '') + '</strong>' +
    (h.note ? '<p>' + esc(h.note) + '</p>' : '') +
    '<time datetime="' + attr(h.created_at || '') + '">' + esc(formatDateTime(h.created_at)) + '</time></div>').join('') + '</div>';

  /* ------------------------------ right column ------------------------------ */
  const fullAddress = [addr.line1, addr.line2, addr.city, addr.state, addr.pincode].filter(Boolean);
  const accountHtml = order.user_id
    ? '<span>' + c.badge('Registered customer', 'ok') + '</span><span class="sub">Signed in when ordering — visible in their order history.</span>'
    : '<span>' + c.badge('Guest checkout', 'draft') + '</span><span class="sub">No account was used. Share order updates using the contact details above.</span>';

  const trackingHref = order.tracking_url && /^https?:\/\//i.test(order.tracking_url) ? order.tracking_url : '';
  const deliveryHtml = (order.courier_name || order.tracking_number)
    ? '<dl class="adm-kv">' +
      '<div><dt>Courier</dt><dd>' + esc(order.courier_name || '—') + '</dd></div>' +
      '<div><dt>Tracking no.</dt><dd>' + (trackingHref ? '<a class="adm-link" href="' + attr(trackingHref) + '" target="_blank" rel="noopener noreferrer">' + esc(order.tracking_number || 'Open tracking') + '</a>' : esc(order.tracking_number || '—')) + '</dd></div>' +
      '<div><dt>Dispatched</dt><dd>' + esc(order.dispatched_at ? formatDateTime(order.dispatched_at) : '—') + '</dd></div>' +
      '<div><dt>Delivered</dt><dd>' + esc(order.delivered_at ? formatDateTime(order.delivered_at) : 'Not delivered yet') + '</dd></div>' +
      '</dl>'
    : '<p class="adm-small adm-muted" style="margin:0">Not shipped yet. Courier and tracking details are added when you move the order to Shipped.</p>';

  const cancellationBits = [];
  if (order.cancelled_at) cancellationBits.push('<div><dt>Cancelled</dt><dd>' + esc(formatDateTime(order.cancelled_at)) + '</dd></div>' + (order.cancel_reason ? '<div><dt>Reason</dt><dd>' + esc(order.cancel_reason) + '</dd></div>' : ''));
  if (order.return_requested_at) cancellationBits.push('<div><dt>Return asked</dt><dd>' + esc(formatDateTime(order.return_requested_at)) + '</dd></div>' + (order.return_reason ? '<div><dt>Return reason</dt><dd>' + esc(order.return_reason) + '</dd></div>' : ''));
  if (order.refunded_at) cancellationBits.push('<div><dt>Refunded</dt><dd>' + esc(formatDateTime(order.refunded_at)) + '</dd></div>' + (order.refund_reference ? '<div><dt>Reference</dt><dd><code>' + esc(order.refund_reference) + '</code></dd></div>' : ''));
  const cancellationHtml = cancellationBits.length ? '<dl class="adm-kv">' + cancellationBits.join('') + '</dl>' : '';

  const paymentsHtml = payments.length
    ? payments.map((p) => '<div class="adm-payment-block">' +
        '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:4px"><strong>' + money(p.amount_paise || 0) + '</strong>' + c.badge(PAY_METHOD_LABEL[p.status] || p.status || '—', p.status === 'paid' ? 'paid' : p.status === 'failed' ? 'failed' : p.status === 'refunded' ? 'refunded' : 'pending') + '</div>' +
        '<dl class="adm-kv">' +
          '<div><dt>Provider</dt><dd>' + esc(p.provider || 'razorpay') + (p.method ? ' · ' + esc(p.method) : '') + '</dd></div>' +
          '<div><dt>Order ID</dt><dd>' + (p.provider_order_id ? '<code>' + esc(p.provider_order_id) + '</code>' : '<span class="adm-muted">Not created</span>') + '</dd></div>' +
          '<div><dt>Payment ID</dt><dd>' + (p.provider_payment_id ? '<code>' + esc(p.provider_payment_id) + '</code>' : '<span class="adm-muted">—</span>') + '</dd></div>' +
          '<div><dt>Verified</dt><dd>' + (p.signature_verified ? 'Signature verified' : '<span class="adm-muted">No verified payment signature</span>') + '</dd></div>' +
          (p.refund_id ? '<div><dt>Refund ref</dt><dd><code>' + esc(p.refund_id) + '</code>' + (p.refund_amount_paise ? ' · ' + money(p.refund_amount_paise) : '') + '</dd></div>' : '') +
          (p.failure_reason ? '<div><dt>Failure</dt><dd>' + esc(p.failure_reason) + '</dd></div>' : '') +
          '<div><dt>Updated</dt><dd>' + esc(formatDateTime(p.updated_at || p.created_at)) + '</dd></div>' +
        '</dl></div>').join('')
    : '<p class="adm-small adm-muted" style="margin:0">No payment records for this order.</p>';

  const notifyHtml = '<div class="adm-field"><label for="odNotifyEvent">Notification event</label><select class="adm-select" id="odNotifyEvent" name="event">' +
      NOTIFY_EVENTS.map((ev) => '<option value="' + attr(ev) + '"' + (ev === defaultEvent ? ' selected' : '') + '>' + esc(c.statusLabel(ev)) + (ev === defaultEvent ? ' (current status)' : '') + '</option>').join('') + '</select>' +
      '<p class="adm-field__hint">Sends the selected update to the customer’s email / WhatsApp only when a delivery provider is configured in the backend. The result below is the provider’s actual response.</p></div>' +
    '<div class="adm-form-actions" style="margin-top:0"><button type="button" class="adm-btn" id="odNotifySend">SEND NOTIFICATION</button></div>' +
    '<div id="odNotifyResult" style="margin-top:10px" role="status" aria-live="polite"></div>';

  const html = c.sectionHead('Order ' + (order.order_number || ''), '', '<a class="adm-btn" href="#/orders">← ALL ORDERS</a>') +
    c.mockNotice() +
    '<div class="adm-card" style="margin-bottom:16px"><div style="display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center">' +
      '<div><span class="adm-label">Placed</span><div>' + esc(formatDateTime(order.created_at)) + '</div></div>' +
      '<div><span class="adm-label">Status</span><div>' + c.orderBadge(order.status) + '</div></div>' +
      '<div><span class="adm-label">Payment</span><div>' + c.payBadge(paymentStatus) + '</div></div>' +
      '<div><span class="adm-label">Total</span><div><strong>' + money(total) + '</strong> · ' + units + ' unit' + (units === 1 ? '' : 's') + '</div></div>' +
      (order.reservation_expires_at && order.status === 'pending' && paymentStatus === 'pending' ? '<div><span class="adm-label">Payment window</span><div>' + esc(formatDateTime(order.reservation_expires_at)) + '</div></div>' : '') +
    '</div></div>' +
    (creationRecoveryRequired
      ? '<section class="adm-card" style="margin-bottom:16px;border-color:var(--adm-warning,#c18a2b)" aria-labelledby="odPaymentRecovery"><div class="adm-card__head"><div><h2 id="odPaymentRecovery">Payment setup needs owner review</h2><p>The Razorpay order-creation request timed out or had an uncertain result. ASH did not return Checkout details. Check Razorpay Dashboard using this order number before releasing the retry lock.</p></div></div>' +
        '<dl class="adm-kv"><div><dt>ASH order</dt><dd><code>' + esc(order.order_number || order.id) + '</code></dd></div><div><dt>Claim lease expired</dt><dd>' + esc(formatDateTime(creationClaim.lease_expires_at)) + '</dd></div></dl>' +
        '<form id="odCreationRecoveryForm" novalidate><div class="adm-field"><label for="odCreationRecoveryNote">Dashboard verification note</label><input class="adm-input" id="odCreationRecoveryNote" name="note" maxlength="300" placeholder="Checked Razorpay: no payment completed; safe to retry"><p class="adm-field__hint">12–300 characters. Only release after confirming that no payment/provider order was successfully used.</p><p class="adm-field__error" data-err="form" hidden></p></div><div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--danger" id="odCreationRecoverySave">RELEASE PAYMENT SETUP LOCK</button></div></form></section>'
      : '') +
    '<div class="adm-order-grid">' +
      '<div class="adm-stack">' +
        '<section class="adm-card" aria-labelledby="odItems"><div class="adm-card__head"><div><h2 id="odItems">Items</h2><p>What the customer ordered, at the prices stored when the order was placed.</p></div></div>' + itemsHtml + '</section>' +
        '<section class="adm-card" aria-labelledby="odFulfil"><div class="adm-card__head"><div><h2 id="odFulfil">Fulfilment</h2><p>Status changes are validated by the server. Stock is released when an order is cancelled.</p></div></div>' + statusFormHtml + '</section>' +
        (latePaymentReviewHtml ? latePaymentReviewHtml : '') +
        ((canApproveRefund || refunds.length) ? '<section class="adm-card" aria-labelledby="odRefund"><div class="adm-card__head"><div><h2 id="odRefund">Manual refunds</h2><p>Owner approval, provider processing and confirmed refund history.</p></div></div>' + (canApproveRefund ? refundFormHtml : '') + refundHistoryHtml + '</section>' : '') +
        '<section class="adm-card" aria-labelledby="odNotes"><div class="adm-card__head"><div><h2 id="odNotes">Internal notes</h2><p>Only admins can read these notes. Customers never see them.</p></div></div>' + notesHtml + '</section>' +
        '<section class="adm-card" aria-labelledby="odHistory"><div class="adm-card__head"><div><h2 id="odHistory">Status history</h2><p>Timestamped record of every status change.</p></div></div>' + historyHtml + '</section>' +
      '</div>' +
      '<div class="adm-stack">' +
        '<section class="adm-card" aria-labelledby="odCust"><div class="adm-card__head"><div><h2 id="odCust">Customer</h2></div></div><dl class="adm-kv">' +
          '<div><dt>Name</dt><dd><strong>' + esc(order.full_name || '—') + '</strong></dd></div>' +
          '<div><dt>Email</dt><dd><a class="adm-link" href="mailto:' + attr(order.email || '') + '">' + esc(order.email || '—') + '</a></dd></div>' +
          '<div><dt>Phone</dt><dd>' + (order.phone ? '<a class="adm-link" href="tel:+91' + attr(String(order.phone).replace(/\D/g, '').slice(-10)) + '">+91 ' + esc(order.phone) + '</a>' : '—') + '</dd></div>' +
          '<div><dt>Account</dt><dd>' + accountHtml + '</dd></div>' +
          (order.customer_note ? '<div><dt>Order note</dt><dd>' + esc(order.customer_note) + '</dd></div>' : '') +
        '</dl></section>' +
        '<section class="adm-card" aria-labelledby="odShip"><div class="adm-card__head"><div><h2 id="odShip">Shipping address</h2></div></div>' +
          (fullAddress.length ? '<address style="font-style:normal;font-size:12.5px;line-height:1.65">' + [order.full_name, addr.line1, addr.line2, [addr.city, addr.state].filter(Boolean).join(', '), addr.pincode, order.phone ? '+91 ' + esc(order.phone) : ''].filter(Boolean).map((l) => esc(l)).join('<br>') + '</address>' : '<p class="adm-small adm-muted" style="margin:0">No shipping address is stored on this order.</p>') +
        '</section>' +
        '<section class="adm-card" aria-labelledby="odTrack"><div class="adm-card__head"><div><h2 id="odTrack">Delivery &amp; tracking</h2></div></div>' + deliveryHtml + '</section>' +
        (cancellationHtml ? '<section class="adm-card" aria-labelledby="odCancel"><div class="adm-card__head"><div><h2 id="odCancel">Cancellation &amp; returns</h2></div></div>' + cancellationHtml + '</section>' : '') +
        '<section class="adm-card" aria-labelledby="odPay"><div class="adm-card__head"><div><h2 id="odPay">Payments</h2><p>Provider-verified records. Payment status cannot be changed manually here.</p></div></div>' + paymentsHtml + '</section>' +
        '<section class="adm-card" aria-labelledby="odNotify"><div class="adm-card__head"><div><h2 id="odNotify">Customer notifications</h2><p>Order updates via your configured email / WhatsApp provider.</p></div></div>' + notifyHtml + '</section>' +
      '</div>' +
    '</div>';

  const v = c.setView(html);

  /* --------------------------- status transitions -------------------------- */
  const statusForm = v.querySelector('#odStatusForm');
  if (statusForm) {
    const nextSel = statusForm.elements.next;
    const hint = v.querySelector('#odNextHint');
    const shipFields = v.querySelector('#odShipFields');
    const HINTS = {
      confirmed: 'Only paid orders can be confirmed. Payment status is set by verified Razorpay payments, never manually.',
      processing: 'Mark when the order is being prepared.',
      packed: 'Mark when the order is packed and ready for handover.',
      shipped: 'Requires the courier name and tracking number. The customer sees this in Track Order and their account.',
      delivered: 'Mark once the customer has received the order. This opens the return / refund options.',
      cancelled: 'Cancels the order, releases reserved stock and restores coupon usage. Paid orders move to Refund pending.',
      return_requested: 'Use when the customer asks to return a delivered order. Inspect the item before marking it Returned.',
      returned: 'Mark once the returned item is back and inspected. The next step is recording the refund.',
      refund_pending: 'A refund is due. Record it with the Razorpay reference in the Record refund section.'
    };
    function syncNext() {
      const val = nextSel.value;
      hint.textContent = HINTS[val] || 'Choose what should happen to this order next.';
      shipFields.hidden = val !== 'shipped';
    }
    nextSel.addEventListener('change', syncNext);
    syncNext();
    statusForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      ['courier', 'tracking', 'tracking_url', 'form'].forEach((f) => c.markError(statusForm, f, ''));
      const next = nextSel.value;
      if (!next) { c.markError(statusForm, 'form', 'Choose the next status for this order.'); nextSel.focus(); return; }
      const note = statusForm.elements.note.value.trim();
      const opts = {};
      if (note) opts.note = note;
      if (next === 'shipped') {
        const courier = statusForm.elements.courier.value.trim();
        const tracking = statusForm.elements.tracking.value.trim();
        const url = statusForm.elements.tracking_url.value.trim();
        let bad = false;
        if (!courier) { c.markError(statusForm, 'courier', 'Enter the courier name.'); bad = true; }
        if (!tracking) { c.markError(statusForm, 'tracking', 'Enter the tracking number.'); bad = true; }
        if (url && !/^https?:\/\//i.test(url)) { c.markError(statusForm, 'tracking_url', 'Tracking link must start with http:// or https://.'); bad = true; }
        if (bad) { c.markError(statusForm, 'form', 'Add the courier name and tracking number before marking as shipped.'); return; }
        opts.courier = courier; opts.tracking = tracking; if (url) opts.tracking_url = url;
      }
      let msg = 'Change the status from ' + c.statusLabel(order.status) + ' to ' + c.statusLabel(next) + '? Every status change is timestamped in the order history.';
      if (next === 'cancelled') msg = 'Cancel this order? The existing database helper restores stock and releases coupon usage. If payment was captured, process the refund in Razorpay after the return/cancellation decision, then record it here.';
      else if (next === 'shipped') msg = 'Mark as shipped via ' + opts.courier + ' · tracking ' + opts.tracking + '? The customer will see this tracking information.';
      else if (next === 'delivered') msg = 'Mark this order as delivered? Only do this once the customer has actually received it.';
      else if (next === 'confirmed') msg = 'Confirm this order? Only paid orders can be confirmed.';

      const ok = await c.confirmModal({ title: 'Update order status', message: msg, confirmLabel: 'MARK ' + String(c.statusLabel(next)).toUpperCase() });
      if (!ok) return;
      const btn = v.querySelector('#odStatusSave');
      c.setBusy(btn, true, 'UPDATING…');
      try {
        const res = await c.admin().updateOrderStatus(order.id, next, opts);
        if (res && res.ok === false) throw new c.ApiError(res.error || 'Could not update the order.', res.code || 'ERROR');
        toast('Order marked ' + c.statusLabel(next) + '.');
        renderOrderDetail(order.id);
      } catch (err) {
        c.setBusy(btn, false);
        c.markError(statusForm, 'form', c.errMsg(err));
        toast(c.errMsg(err), { error: true });
      }
    });
  }

  /* -------------------------- manual refund approval ----------------------- */
  const refundForm = v.querySelector('#odRefundForm');
  if (refundForm) {
    const btn = v.querySelector('#odRefundSave');
    refundForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      ['amount', 'form'].forEach((f) => c.markError(refundForm, f, ''));
      const amount = c.parseRupees(refundForm.elements.amount.value);
      const note = refundForm.elements.note.value.trim();
      if (amount == null || amount < 1) {
        c.markError(refundForm, 'amount', 'Enter a valid refund amount greater than zero.');
        return;
      }
      if (amount > remainingRefundable) {
        c.markError(refundForm, 'amount', 'Amount cannot exceed the remaining refundable balance of ' + money(remainingRefundable) + '.');
        return;
      }
      const ok = await c.confirmModal({
        title: 'Approve manual refund',
        danger: true,
        confirmLabel: 'APPROVE REFUND',
        message: 'Approve ' + money(amount) + ' for manual processing? This does not move money. You must initiate exactly this amount in Razorpay Dashboard. ASH will wait for Razorpay confirmation.'
      });
      if (!ok) return;
      c.setBusy(btn, true, 'APPROVING…');
      try {
        const res = await c.admin().approveManualRefund(order.id, amount, note || undefined);
        if (res && res.ok === false) throw new c.ApiError(res.error || 'Could not approve the refund.', res.code || 'ERROR');
        toast('Manual refund approved. Process the same amount in Razorpay Dashboard.');
        renderOrderDetail(order.id);
      } catch (err) {
        c.setBusy(btn, false);
        c.markError(refundForm, 'form', c.errMsg(err));
        toast(c.errMsg(err), { error: true });
      }
    });
  }

  /* -------------------------- link manual refund IDs ----------------------- */
  v.querySelectorAll('.odRefundLinkForm').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      c.markError(form, 'form', '');
      const refundRecordId = form.getAttribute('data-refund-record-id');
      const providerRefundId = form.elements.provider_refund_id.value.trim();
      if (!/^rfnd_[A-Za-z0-9]{1,95}$/.test(providerRefundId)) {
        c.markError(form, 'form', 'Enter a valid Razorpay refund ID beginning with rfnd_.');
        return;
      }
      const ok = await c.confirmModal({
        title: 'Link Razorpay refund',
        confirmLabel: 'LINK REFUND ID',
        message: 'Link ' + providerRefundId + ' to this previously approved refund? ASH will still require Razorpay provider confirmation before marking it processed.'
      });
      if (!ok) return;
      const btn = form.querySelector('button[type="submit"]');
      c.setBusy(btn, true, 'LINKING…');
      try {
        const res = await c.admin().linkManualRefund(refundRecordId, providerRefundId);
        if (res && res.ok === false) throw new c.ApiError(res.error || 'Could not link the refund ID.', res.code || 'ERROR');
        toast('Razorpay refund ID linked. Waiting for provider confirmation.');
        renderOrderDetail(order.id);
      } catch (err) {
        c.setBusy(btn, false);
        c.markError(form, 'form', c.errMsg(err));
        toast(c.errMsg(err), { error: true });
      }
    });
  });

  /* ---------------------------- late payment decision ---------------------- */
  v.querySelectorAll('.odLateReviewForm').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      c.markError(form, 'form', '');
      const reviewId = form.getAttribute('data-review-id');
      const decision = form.elements.decision.value;
      const note = form.elements.note.value.trim();
      let refundAmount = null;
      if (decision === 'refund') {
        refundAmount = c.parseRupees(form.elements.refund_amount.value);
        const review = pendingLateReviews.find((item) => item.id === reviewId);
        const maximum = Number(review && review.amount_paise) || 0;
        if (refundAmount == null || refundAmount < 1 || refundAmount > maximum) {
          c.markError(form, 'form', 'Enter a refund amount between ₹0.01 and ' + money(maximum) + '.');
          return;
        }
      }
      const message = decision === 'fulfil'
        ? 'Approve fulfilment? ASH will atomically re-reserve every item. If any stock is unavailable, the entire operation will fail without partial stock changes.'
        : 'Approve a manual refund of ' + money(refundAmount) + '? No money moves from ASH. You must initiate it manually in Razorpay Dashboard.';
      const ok = await c.confirmModal({ title: 'Resolve late payment', danger: decision === 'refund', confirmLabel: decision === 'fulfil' ? 'APPROVE FULFILMENT' : 'APPROVE REFUND', message });
      if (!ok) return;
      const btn = form.querySelector('button[type="submit"]');
      c.setBusy(btn, true, 'SAVING…');
      try {
        const res = await c.admin().resolveLatePaymentReview(reviewId, decision, refundAmount, note || undefined);
        if (res && res.ok === false) throw new c.ApiError(res.error || 'Could not save the decision.', res.code || 'ERROR');
        toast(decision === 'fulfil' ? 'Late payment approved for fulfilment.' : 'Manual refund approved. Process it in Razorpay Dashboard.');
        renderOrderDetail(order.id);
      } catch (err) {
        c.setBusy(btn, false);
        c.markError(form, 'form', c.errMsg(err));
        toast(c.errMsg(err), { error: true });
      }
    });
  });

  /* --------------------- stale payment-creation recovery ------------------- */
  const creationRecoveryForm = v.querySelector('#odCreationRecoveryForm');
  if (creationRecoveryForm) {
    creationRecoveryForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      c.markError(creationRecoveryForm, 'form', '');
      const note = creationRecoveryForm.elements.note.value.trim();
      if (note.length < 12 || note.length > 300) {
        c.markError(creationRecoveryForm, 'form', 'Enter a 12–300 character note confirming the Razorpay Dashboard was checked.');
        return;
      }
      const ok = await c.confirmModal({
        title: 'Release payment setup lock',
        danger: true,
        confirmLabel: 'RELEASE LOCK',
        message: 'Only proceed after checking Razorpay Dashboard for order ' + (order.order_number || order.id) + ' and confirming no payment was completed. This allows ASH to create a fresh provider order; it does not issue or refund money.'
      });
      if (!ok) return;
      const btn = v.querySelector('#odCreationRecoverySave');
      c.setBusy(btn, true, 'CHECKING…');
      try {
        const res = await c.admin().resetRazorpayOrderCreation(order.id, note);
        if (res && res.ok === false) throw new c.ApiError(res.error || 'Could not release the payment setup lock.', res.code || 'ERROR');
        toast('Payment setup lock released. The customer can safely retry checkout.');
        renderOrderDetail(order.id);
      } catch (err) {
        c.setBusy(btn, false);
        c.markError(creationRecoveryForm, 'form', c.errMsg(err));
        toast(c.errMsg(err), { error: true });
      }
    });
  }

  /* ------------------------------- notes form ------------------------------ */
  const noteForm = v.querySelector('#odNoteForm');
  if (noteForm) {
    noteForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = v.querySelector('#odNoteSave');
      c.markError(noteForm, 'note', '');
      const text = noteForm.elements.note.value.trim();
      if (text.length < 1) { c.markError(noteForm, 'note', 'Write a note first.'); noteForm.elements.note.focus(); return; }
      if (text.length > 2000) { c.markError(noteForm, 'note', 'Notes can be up to 2000 characters.'); return; }
      c.setBusy(btn, true, 'SAVING…');
      try {
        await c.admin().addOrderNote(order.id, text);
        toast('Note added.');
        renderOrderDetail(order.id);
      } catch (err) {
        c.setBusy(btn, false);
        c.markError(noteForm, 'note', c.errMsg(err));
        toast(c.errMsg(err), { error: true });
      }
    });
  }

  /* ---------------------------- notifications ------------------------------ */
  const notifyBtn = v.querySelector('#odNotifySend');
  const notifySel = v.querySelector('#odNotifyEvent');
  const notifyOut = v.querySelector('#odNotifyResult');
  function paintNotify(res, event) {
    if (!res || res.ok === false) {
      notifyOut.innerHTML = c.notice('error', '<strong>Notification was not sent.</strong> ' + esc((res && res.error) || 'The notification service did not confirm delivery.'));
      return;
    }
    const results = Array.isArray(res.results) ? res.results : [];
    const rows = results.map((r) => '<li style="display:flex;gap:8px;justify-content:space-between;align-items:baseline"><span>' + esc(r.channel || 'channel') + (r.detail ? ' <span class="adm-muted">· ' + esc(c.textPreview(String(r.detail), 140)) + '</span>' : '') + '</span>' + c.badge(r.status || 'unknown', r.status === 'sent' ? 'ok' : r.status === 'failed' ? 'failed' : 'draft') + '</li>').join('');
    const sentCount = results.filter((r) => r.status === 'sent').length;
    const summary = res.any_sent
      ? '<strong>Provider accepted ' + sentCount + ' ' + esc(event) + ' notification' + (sentCount === 1 ? '' : 's') + '.</strong> Only channels marked Sent were accepted by their provider.'
      : '<strong>No notification was sent.</strong> No delivery channel is configured yet, or every configured channel failed. Add the provider secrets in Supabase before relying on notifications.';
    notifyOut.innerHTML = c.notice(res.any_sent ? 'ok' : 'warn', summary + (rows ? '<ul style="margin-top:8px;display:flex;flex-direction:column;gap:4px">' + rows + '</ul>' : ''));
  }
  if (notifyBtn) notifyBtn.addEventListener('click', async () => {
    const event = notifySel.value;
    if (!event) return;
    c.setBusy(notifyBtn, true, 'SENDING…');
    notifyOut.innerHTML = c.loadingBlockInline('Contacting notification service…');
    try {
      const res = await c.admin().notifyOrder(order.id, event);
      paintNotify(res, event);
    } catch (err) {
      paintNotify({ ok: false, error: c.errMsg(err) }, event);
    } finally {
      c.setBusy(notifyBtn, false);
    }
  });
  return v;
}

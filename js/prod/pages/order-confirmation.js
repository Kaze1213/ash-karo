/* Order confirmation / guest order view. Access requires either the signed-in
   owner session or the secret guest token from the order URL. */
import { Store } from '../store.js';
import { initShell } from '../shell.js';
import {
  $, $$, esc, attr, ICONS, money, picture, emptyState, errorBlock, loadingBlock, toast,
  statusLabel, ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS, formatDateTime
} from '../util.js';
import { bootPage, timelineHtml } from './common.js';
import { isMockBackend, payWithRazorpay } from '../pay.js';

const state = { loading: true, error: '', data: null, paying: false, payError: '', payMessage: '' };
let orderId = ''; let token = '';
let verifyRequested = false;
let verifyUntil = 0;
let verifyTimer = null;

function statusClass(status) { return 'status-pill status-pill--' + String(status || '').replace(/[^a-z_]/g, ''); }

function payActionHtml(o) {
  if (o.status === 'cancelled' || o.payment_status === 'failed') {
    return '<div class="order-pay-panel"><span class="badge badge--warn">SESSION EXPIRED</span><h2>Payment session expired</h2><p>Your payment was not completed. Your cart has been saved, so you do not need to add these items again.</p><div class="order-pay-panel__actions"><a class="btn btn--dark" href="cart.html">Return to cart and checkout again</a></div></div>';
  }
  if (o.payment_failure_pending || (verifyRequested && o.payment_status === 'pending')) {
    return '<div class="order-pay-panel"><span class="badge badge--warn">VERIFYING PAYMENT</span><h2>Please do not pay again yet</h2><p>Razorpay is confirming the final UPI status. Your cart is saved. This order will either be confirmed or expire automatically. Do not start another payment for this order.</p></div>';
  }
  if (o.payment_status !== 'pending' || o.status !== 'pending') return '';
  if (state.paying) return '<div class="order-pay-panel">' + loadingBlock('Opening secure payment…') + '</div>';
  const err = state.payError ? '<p class="field-error" role="alert">' + esc(state.payError) + '</p>' : '';
  const msg = state.payMessage ? '<p class="notice notice--warn" role="status">' + esc(state.payMessage) + '</p>' : '';
  if (isMockBackend()) {
    return '<div class="order-pay-panel"><span class="badge badge--warn">TEST BUILD</span><h2>Complete your test payment</h2><p>No real payment is taken in this mock build. This button marks the test order as paid in your browser only.</p>' +
      err + msg + '<div class="order-pay-panel__actions"><button class="btn btn--dark" type="button" data-pay-mock>Pay ' + money(o.total_paise) + ' (mock)</button></div></div>';
  }
  if (!Store.paymentsEnabled()) return '<div class="order-pay-panel"><span class="badge badge--warn">PAYMENT PENDING</span><h2>Online payment is not available right now</h2><p>Your order is recorded with payment pending. Please contact customer care with your order number.</p>' + err + msg + '</div>';
  return '<div class="order-pay-panel"><span class="badge badge--warn">PAYMENT PENDING</span><h2>Your order is awaiting payment</h2><p>Your items stay reserved for a limited time. Complete payment to confirm the order.</p>' +
    err + msg + '<div class="order-pay-panel__actions"><button class="btn btn--dark" type="button" data-pay-live>Pay ' + money(o.total_paise) + ' securely ' + ICONS.arrow + '</button></div></div>';
}

function render() {
  const main = $('#main');
  if (state.loading) { main.innerHTML = '<div class="container section">' + loadingBlock('Loading your order…') + '</div>'; return; }
  if (state.error || !state.data?.order) {
    main.innerHTML = '<div class="container section">' +
      (state.error ? errorBlock(state.error, 'data-retry-order') : emptyState(ICONS.bag, 'Order not found.', 'We could not find an order for this link. If you placed an order, use the link from your confirmation or track it with your order number.', '<a class="btn btn--dark" href="track.html">Track an order</a>')) +
      (token ? '<p class="center-note"><a class="text-link" href="track.html">Track an order</a> · <a class="text-link" href="shop.html">Continue shopping</a></p>' : '') + '</div>';
    return;
  }
  const { order: o, items, history } = state.data;
  const paid = o.payment_status === 'paid';
  const failed = o.payment_status === 'failed' || o.status === 'cancelled';
  document.title = 'Order ' + o.order_number + ' | Ashcollection';
  const addr = o.shipping_address || {};
  const canCancel = Store.user && ['pending', 'confirmed'].includes(o.status);
  const trackHtml = (o.courier_name || o.tracking_number) ? '<div class="order-track-box"><h3>Shipping details</h3><dl class="order-facts">' +
    (o.courier_name ? '<div><dt>Courier</dt><dd>' + esc(o.courier_name) + '</dd></div>' : '') +
    (o.tracking_number ? '<div><dt>Tracking number</dt><dd>' + esc(o.tracking_number) + '</dd></div>' : '') +
    (o.tracking_url ? '<div><dt>Tracking link</dt><dd><a class="text-link" href="' + attr(o.tracking_url) + '" target="_blank" rel="noopener noreferrer">Track shipment</a></dd></div>' : '') +
    (o.dispatched_at ? '<div><dt>Dispatched</dt><dd>' + esc(formatDateTime(o.dispatched_at)) + '</dd></div>' : '') +
    (o.delivered_at ? '<div><dt>Delivered</dt><dd>' + esc(formatDateTime(o.delivered_at)) + '</dd></div>' : '') + '</dl></div>' : '';
  main.innerHTML = '<div class="container section order-page">' +
    '<div class="order-head order-head--' + (paid ? 'paid' : failed ? 'failed' : 'pending') + '">' +
    '<div class="success-mark' + (paid ? '' : ' success-mark--warn') + '">' + (paid ? ICONS.check : failed ? ICONS.close : ICONS.refresh) + '</div>' +
    '<p class="success-kicker">' + (paid ? 'Payment received' : failed ? 'Session expired' : 'Order placed') + '</p>' +
    '<h1 class="success-title">' + (paid ? 'Thank you for your order' : 'Order') + ' <span class="accent">' + esc(o.order_number) + '</span></h1>' +
    '<p class="success-lead">' + (paid ? 'Your payment is confirmed and your order is being prepared. Keep your order number handy for tracking.' : failed ? 'This payment session has expired. Your cart is still saved. Return to your cart and start a fresh checkout.' : 'We have recorded this order. It is confirmed once payment is received.') + '</p>' +
    '<div class="order-head__meta"><span class="' + statusClass(o.status) + '">' + esc(statusLabel(o.status)) + '</span><span class="status-pill status-pill--pay-' + attr(o.payment_status) + '">Payment: ' + esc(PAYMENT_STATUS_LABELS[o.payment_status] || o.payment_status) + '</span><span class="order-date">Placed ' + esc(formatDateTime(o.created_at)) + '</span></div>' +
    '</div>' +
    payActionHtml(o) +
    '<div class="order-grid"><div class="order-main">' +
    '<section class="order-card" aria-labelledby="orderItemsHeading"><h2 id="orderItemsHeading">Items in this order</h2>' +
    items.map((it) => {
      const href = 'product.html?slug=' + encodeURIComponent(it.product_slug || '');
      return '<div class="order-item"><span class="order-item__media">' + (it.image_url ? picture(it.image_url, { alt: it.product_name }) : '<span class="img-placeholder" role="img" aria-label="No image"><span>ASH</span></span>') + '</span>' +
        '<span class="order-item__body"><a href="' + attr(href) + '">' + esc(it.product_name) + '</a><span>' + esc(it.color) + ' / ' + esc(it.size) + ' · Qty ' + it.qty + (it.sku ? ' · SKU ' + esc(it.sku) : '') + '</span></span>' +
        '<span class="order-item__price">' + money(it.line_total_paise) + '</span></div>';
    }).join('') +
    '<div class="summary-lines"><div class="summary-line"><span>Subtotal</span><strong>' + money(o.subtotal_paise) + '</strong></div>' +
    (o.discount_paise > 0 ? '<div class="summary-line summary-line--saving"><span>Coupon' + (o.coupon_code ? ' (' + esc(o.coupon_code) + ')' : '') + '</span><strong>−' + money(o.discount_paise) + '</strong></div>' : '') +
    '<div class="summary-line"><span>Shipping</span><strong>' + (o.shipping_paise > 0 ? money(o.shipping_paise) : 'FREE') + '</strong></div>' +
    '<div class="summary-line summary-line--total"><span>Total</span><strong>' + money(o.total_paise) + '</strong></div></div></section>' +
    (trackHtml ? '<section class="order-card">' + trackHtml + '</section>' : '') +
    (history && history.length ? '<section class="order-card" aria-labelledby="orderProgressHeading"><h2 id="orderProgressHeading">Order progress</h2>' + timelineHtml(history, (s) => ORDER_STATUS_LABELS[s] || statusLabel(s)) + '</section>' : '') +
    (canCancel && o.status !== 'cancelled' ? '<section class="order-card order-card--actions"><h2>Need to change something?</h2><p>Orders can be cancelled before they are packed. If your order has already shipped, you can request a return from your account after delivery.</p><a class="btn btn--light" href="account.html#orders">Manage this order in your account</a></section>' : '') +
    '</div>' +
    '<aside class="order-side"><section class="order-card"><h2>Delivery details</h2><dl class="order-facts">' +
    '<div><dt>Recipient</dt><dd>' + esc(o.full_name) + '</dd></div><div><dt>Email</dt><dd>' + esc(o.email) + '</dd></div><div><dt>Mobile</dt><dd>' + esc(o.phone) + '</dd></div>' +
    '<div><dt>Address</dt><dd>' + esc(addr.line1 || '') + (addr.line2 ? '<br>' + esc(addr.line2) : '') + '<br>' + esc(addr.city || '') + ', ' + esc(addr.state || '') + ' — ' + esc(addr.pincode || '') + '</dd></div>' +
    (o.customer_note ? '<div><dt>Order note</dt><dd>' + esc(o.customer_note) + '</dd></div>' : '') +
    (o.courier_name ? '<div><dt>Courier</dt><dd>' + esc(o.courier_name) + (o.tracking_number ? ' · ' + esc(o.tracking_number) : '') + '</dd></div>' : '') +
    (o.cancel_reason ? '<div><dt>Cancellation reason</dt><dd>' + esc(o.cancel_reason) + '</dd></div>' : '') +
    (o.return_reason ? '<div><dt>Return reason</dt><dd>' + esc(o.return_reason) + '</dd></div>' : '') +
    (o.refund_amount_paise ? '<div><dt>Refund recorded</dt><dd>' + money(o.refund_amount_paise) + (o.refund_reference ? ' · Ref ' + esc(o.refund_reference) : '') + '</dd></div>' : '') +
    '</dl></section>' +
    '<section class="order-card order-card--help"><h2>Keep this order handy</h2><p>Save your order number to track progress at any time.</p><div class="order-actions"><a class="btn btn--light" href="track.html?order=' + encodeURIComponent(o.order_number) + '">Track order</a>' + (token ? '<button class="btn btn--ghost" type="button" data-copy-link>Copy order link</button>' : '') + '</div>' +
    '<p class="order-help">Questions? Visit <a class="text-link" href="contact.html">Contact us</a> or read <a class="text-link" href="shipping-policy.html">Shipping</a> and <a class="text-link" href="returns-policy.html">Returns</a>.</p></section></aside></div>' +
    '<div class="order-footer"><a class="btn btn--dark" href="shop.html">Continue shopping</a>' + (!Store.user ? '<a class="btn btn--light" href="register.html">Create an account to track orders</a>' : '') + '</div></div>';
  wire();
}

function wire() {
  const main = $('#main');
  if (main.dataset.wiredOrder === '1') return; main.dataset.wiredOrder = '1';
  main.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null; if (!t) return;
    if (t.closest('[data-retry-order]')) { load(); return; }
    if (t.closest('[data-copy-link]')) {
      try { await navigator.clipboard.writeText(location.href); toast('Order link copied.'); } catch { toast('Could not copy the link.', { error: true }); }
      return;
    }
    const mockPay = t.closest('[data-pay-mock]');
    if (mockPay && !state.paying) {
      state.paying = true; state.payError = ''; render();
      try {
        const res = await Store.api.mockMarkPaid(orderId, token || undefined);
        if (!res || res.ok === false) throw new Error(res?.error || 'Test payment could not be completed.');
        toast('Test payment completed.');
        await load(true);
      } catch (err) { state.paying = false; state.payError = err?.message || 'Test payment could not be completed.'; render(); }
      return;
    }
    const livePay = t.closest('[data-pay-live]');
    if (livePay && !state.paying) {
      state.paying = true; state.payError = ''; state.payMessage = ''; render();
      const res = await payWithRazorpay({ orderId, token: token || null });
      state.paying = false;
      if (res.status === 'paid') { toast('Payment received.'); await load(true); return; }
      state.payError = res.status === 'failed' ? (res.message || 'Payment failed.') : '';
      state.payMessage = res.status === 'pending' ? (res.message || 'Payment was not completed.') : '';
      render();
      return;
    }
  });
}

function scheduleVerificationPoll() {
  if (verifyTimer) clearTimeout(verifyTimer);
  const order = state.data?.order;
  if (!order || order.payment_status !== 'pending' || order.status !== 'pending') return;
  if (!verifyRequested && !order.payment_failure_pending) return;
  if (!verifyUntil) verifyUntil = Date.now() + 4 * 60 * 1000;
  // Poll quickly for the first four minutes, then more gently until the server
  // confirms payment or its reservation-expiry job closes the order. Never
  // re-enable Retry Pay just because the fast polling window elapsed.
  const interval = Date.now() < verifyUntil ? 2500 : 15000;
  verifyTimer = setTimeout(() => load(true), interval);
}

async function load(silent) {
  if (!silent) { state.loading = true; render(); }
  try {
    const res = await Store.api.getOrder(orderId, token || undefined);
    if (!res || !res.ok) { state.error = res?.error || 'Order not found.'; state.data = null; }
    else {
      state.error = '';
      state.data = res;
      const order = res.order || {};
      if (order.payment_status === 'paid') {
        Store.completeOrderCart(orderId);
        verifyRequested = false;
        if (verifyTimer) clearTimeout(verifyTimer);
      } else if (order.payment_status === 'failed' || order.status === 'cancelled') {
        Store.forgetOrderCart(orderId);
        verifyRequested = false;
        if (verifyTimer) clearTimeout(verifyTimer);
      }
    }
  } catch (err) { state.error = err?.message || 'Could not load this order.'; state.data = null; }
  state.loading = false;
  render();
  scheduleVerificationPoll();
}

async function boot() {
  const { ok } = await bootPage('');
  if (!ok) return;
  const p = new URLSearchParams(location.search);
  orderId = p.get('id') || ''; token = p.get('token') || '';
  if (p.get('paid') === '1') setTimeout(() => toast('Payment received.'), 100);
  verifyRequested = p.get('verify') === '1';
  if (verifyRequested) verifyUntil = Date.now() + 4 * 60 * 1000;
  if (!orderId) { state.loading = false; state.error = ''; render(); return; }
  await load();
}

boot().catch((err) => { console.error(err); const main = $('#main'); if (main) main.innerHTML = '<div class="container section">' + errorBlock(err.message, 'data-retry-order') + '</div>'; });

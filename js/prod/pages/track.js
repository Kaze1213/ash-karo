/* Public order tracking: order number + the email or mobile used at checkout. */
import { Store } from '../store.js';
import { initShell } from '../shell.js';
import {
  $, esc, attr, ICONS, money, picture, emptyState, errorBlock, setFieldError, setFormBusy, statusLabel,
  ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS, EMAIL_RE, PHONE_RE, formatDateTime
} from '../util.js';
import { bootPage, pageHead, timelineHtml } from './common.js';

function formHtml(prefill) {
  return '<section class="track-card"><form id="trackForm" class="account-form" novalidate>' +
    '<div class="form-grid">' +
    '<div class="field"><label for="trackOrder">Order number</label><input id="trackOrder" name="order" type="text" placeholder="e.g. ASH-261218-0001" value="' + attr(prefill || '') + '" autocomplete="off" maxlength="40" required aria-describedby="trackOrderError"><p class="field__error" id="trackOrderError" data-error-for="order" hidden></p></div>' +
    '<div class="field"><label for="trackContact">Email or mobile used at checkout</label><input id="trackContact" name="contact" type="text" placeholder="you@example.com or 9876543210" autocomplete="email" maxlength="254" required aria-describedby="trackContactError"><p class="field__error" id="trackContactError" data-error-for="contact" hidden></p></div>' +
    '</div><button class="btn btn--dark" type="submit">Track order ' + ICONS.arrow + '</button>' +
    '<p class="field__hint">For your privacy, both the order number and the matching email or mobile are required. Signed-in customers can also see all orders in <a class="text-link" href="account.html#orders">their account</a>.</p>' +
    '</form></section>';
}

function resultHtml(res) {
  const o = res.order; const items = res.items || []; const history = res.history || [];
  return '<section class="order-card track-result" aria-labelledby="trackResultHeading">' +
    '<div class="track-result__head"><div><p class="eyebrow">Order ' + esc(o.order_number) + '</p><h2 id="trackResultHeading">' + esc(statusLabel(o.status)) + '<span class="accent">.</span></h2><p class="track-result__meta">Placed ' + esc(formatDateTime(o.created_at)) + ' · Total ' + money(o.total_paise) + ' · Payment ' + esc(PAYMENT_STATUS_LABELS[o.payment_status] || o.payment_status) + '</p></div>' +
    '<div class="account-order__badges"><span class="status-pill status-pill--' + attr(String(o.status).replace(/[^a-z_]/g, '')) + '">' + esc(statusLabel(o.status)) + '</span></div></div>' +
    (o.courier_name || o.tracking_number ? '<div class="order-track-box"><h3>Shipping details</h3><dl class="order-facts">' +
      (o.courier_name ? '<div><dt>Courier</dt><dd>' + esc(o.courier_name) + '</dd></div>' : '') +
      (o.tracking_number ? '<div><dt>Tracking number</dt><dd>' + esc(o.tracking_number) + '</dd></div>' : '') +
      (o.tracking_url ? '<div><dt>Tracking link</dt><dd><a class="text-link" href="' + attr(o.tracking_url) + '" target="_blank" rel="noopener noreferrer">Track with courier</a></dd></div>' : '') +
      (o.dispatched_at ? '<div><dt>Dispatched</dt><dd>' + esc(formatDateTime(o.dispatched_at)) + '</dd></div>' : '') +
      (o.delivered_at ? '<div><dt>Delivered</dt><dd>' + esc(formatDateTime(o.delivered_at)) + '</dd></div>' : '') +
      '</dl></div>' : '<p class="track-note">Dispatch and courier details will appear here once the store marks your order as shipped.</p>') +
    '<div class="track-items">' + items.map((it) => '<div class="order-item"><span class="order-item__media">' + (it.image_url ? picture(it.image_url, { alt: it.product_name }) : '<span class="img-placeholder" role="img" aria-label="No image"><span>ASH</span></span>') + '</span><span class="order-item__body"><strong>' + esc(it.product_name) + '</strong><span>' + esc(it.color) + ' / ' + esc(it.size) + ' · Qty ' + it.qty + '</span></span></div>').join('') + '</div>' +
    (history.length ? '<div class="track-history"><h3>Progress</h3>' + timelineHtml(history, (s) => ORDER_STATUS_LABELS[s] || statusLabel(s)) + '</div>' : '') +
    '<p class="track-note">Need help with this order? Visit <a class="text-link" href="contact.html">Contact us</a> and share your order number.</p>' +
    '</section>';
}

function wire() {
  const main = $('#main');
  let last = null;
  main.addEventListener('submit', async (e) => {
    const form = e.target.closest('#trackForm'); if (!form) return;
    e.preventDefault();
    const order = form.elements.order.value.trim().toUpperCase(); const contact = form.elements.contact.value.trim();
    setFieldError(form, 'order', ''); setFieldError(form, 'contact', '');
    let bad = false;
    if (order.length < 4) { setFieldError(form, 'order', 'Enter your order number.'); bad = true; }
    const digits = contact.replace(/\D/g, '');
    if (!EMAIL_RE.test(contact.toLowerCase()) && !(PHONE_RE.test(digits) && /^[+\d\s-]+$/.test(contact))) { setFieldError(form, 'contact', 'Enter the email address or 10-digit mobile number used at checkout.'); bad = true; }
    if (bad) { (form.querySelector('[aria-invalid="true"]') || form.elements.order).focus(); return; }
    setFormBusy(form, true, 'Checking…');
    const out = $('#trackResult'); out.innerHTML = '';
    try {
      const res = await Store.api.trackOrder(order, contact);
      if (!res || !res.ok) { out.innerHTML = '<div class="notice notice--error" role="alert"><p>' + esc(res?.error || 'No order matched those details. Check the order number and contact details.') + '</p></div>'; }
      else { last = res; out.innerHTML = resultHtml(res); out.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    } catch (err) { out.innerHTML = errorBlock(err?.message || 'Could not check this order right now.'); }
    finally { setFormBusy(form, false); }
  });
}

async function boot() {
  const { ok } = await bootPage('');
  if (!ok) return;
  const pre = new URLSearchParams(location.search).get('order') || '';
  $('#main').innerHTML = pageHead({
    crumbs: [{ label: 'Home', href: 'index.html' }, { label: 'Track order' }],
    eyebrow: 'Order status', title: 'Track your order',
    aside: '<p>Enter your order number and the email or mobile used at checkout to see the latest status and courier details.</p>'
  }) + '<section class="section"><div class="container track-layout">' + formHtml(pre) + '<div id="trackResult" aria-live="polite"></div></div></section>';
  wire();
}

boot().catch((err) => { console.error(err); const main = $('#main'); if (main) main.innerHTML = '<div class="container section">' + errorBlock(err.message) + '</div>'; });

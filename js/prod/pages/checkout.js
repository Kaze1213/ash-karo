/* Checkout: guest-first (no account required), optional sign-in, saved
   addresses for account holders, server-validated order creation and
   Razorpay payment (or an unmistakable mock button in test builds only). */
import { Store } from '../store.js';
import { initShell } from '../shell.js';
import {
  $, $$, esc, attr, ICONS, money, picture, emptyState, errorBlock, loadingBlock, toast,
  EMAIL_RE, PHONE_RE, PIN_RE, INDIAN_STATES, setFieldError, setFormBusy, productPath
} from '../util.js';
import { bootPage, pageHead } from './common.js';
import { isMockBackend, payWithRazorpay } from '../pay.js';

const COUPON_KEY = 'ash.coupon.v1';
const state = {
  loading: true, quote: null, quoteError: '', addresses: [], addressesLoaded: false,
  order: null, paying: false, payMessage: '', payError: '', coupon: '', placing: false, notice: '', saveAddress: true,
  form: { full_name: '', email: '', phone: '', line1: '', line2: '', city: '', state: '', pincode: '', note: '' }
};
try { state.coupon = sessionStorage.getItem(COUPON_KEY) || ''; } catch { /* ignore */ }

function readPage() {
  const crumbs = [{ label: 'Home', href: 'index.html' }, { label: 'Bag', href: 'cart.html' }, { label: 'Checkout' }];
  return pageHead({
    crumbs, eyebrow: 'Secure checkout', title: 'Checkout',
    aside: '<p>Guest checkout is available — an account is optional. Your details are used only to process and deliver this order.</p>'
  }) + '<section class="checkout-section" aria-label="Checkout"><div class="container" id="checkoutRoot">' + loadingBlock('Preparing checkout…') + '</div></section>';
}

function payBlockedHtml() {
  return '<div class="checkout-empty-wrap"><div class="state-block state-block--notice" role="status">' + ICONS.shield +
    '<div><strong>Online ordering is not open yet.</strong><p>Payments are not enabled on this store yet, so orders cannot be placed right now. Your bag is saved on this device. Please check back soon or contact customer care for help.</p>' +
    '<p class="state-block__actions"><a class="btn btn--light" href="cart.html">Back to bag</a> <a class="btn btn--dark" href="contact.html">Contact us</a></p></div></div></div>';
}

function mockPayHtml() {
  if (!state.order) return '';
  const o = state.order;
  return '<div class="checkout-success-panel" role="status"><div class="success-mark">' + ICONS.check + '</div>' +
    '<p class="success-kicker">Order created</p><h2 class="success-title">Almost done<span class="accent">.</span></h2>' +
    '<p class="success-lead">Order <strong>' + esc(o.order_number) + '</strong> is reserved for you. Complete the payment of <strong>' + money(o.total_paise) + '</strong> to confirm it.</p>' +
    '<div class="checkout-mock-pay"><span class="badge badge--warn">TEST BUILD</span><p>This is the mock/test build. No real payment is taken here. The button below only marks this test order as paid in your own browser storage so the order workflow can be verified.</p>' +
    '<div class="checkout-mock-pay__actions"><button class="btn btn--dark" type="button" data-mock-pay' + (state.paying ? ' disabled' : '') + '>' + (state.paying ? 'Processing…' : 'Complete test payment (mock) · ' + money(o.total_paise)) + '</button>' +
    '<a class="btn btn--light" href="order-confirmation.html?id=' + encodeURIComponent(o.id) + '&token=' + encodeURIComponent(o.token) + '">View order (pay later)</a></div>' +
    (state.payError ? '<p class="field-error" role="alert">' + esc(state.payError) + '</p>' : '') + '</div></div>';
}

function summaryHtml(q) {
  const savings = Math.max(0, (q.mrp_total_paise || 0) - q.subtotal_paise);
  const threshold = Number(q.free_shipping_threshold_paise) || 0; const fee = Number(q.shipping_fee_paise) || 0;
  const net = Math.max(0, q.subtotal_paise - q.discount_paise);
  const remaining = Math.max(0, threshold - net);
  return '<div class="checkout-summary-wrap"><section class="order-summary checkout-summary" aria-labelledby="checkoutSummaryTitle">' +
    '<h2 class="order-summary__title" id="checkoutSummaryTitle">Your order <span>INR ₹</span></h2>' +
    (fee > 0 && threshold > 0 ? '<div class="shipping-meter"><p class="shipping-meter__text">' + ICONS.truck + '<span>' + (remaining > 0 ? 'Add ' + money(remaining) + ' more for free shipping.' : 'Free shipping unlocked.') + '</span></p><div class="shipping-meter__track"><div class="shipping-meter__bar" style="width:' + Math.min(100, Math.round(net / threshold * 100)) + '%"></div></div></div>' : '') +
    '<div class="checkout-items">' + q.items.map((it) => '<div class="checkout-item"><span class="checkout-item__media">' + (it.image_url ? picture(it.image_url, { alt: it.name }) : '<span class="img-placeholder" role="img" aria-label="No image"><span>ASH</span></span>') + '<span class="checkout-item__qty" aria-label="Quantity ' + it.qty + '">' + it.qty + '</span></span>' +
      '<span class="checkout-item__body"><strong>' + esc(it.name) + '</strong><span>' + esc(it.color) + ' / ' + esc(it.size) + '</span></span><span class="checkout-item__price">' + money(it.line_total_paise) + '</span></div>').join('') + '</div>' +
    '<div class="summary-lines"><div class="summary-line"><span>Subtotal</span><strong>' + money(q.subtotal_paise) + '</strong></div>' +
    (q.discount_paise > 0 ? '<div class="summary-line summary-line--saving"><span>Coupon' + (q.coupon?.code ? ' (' + esc(q.coupon.code) + ')' : '') + '</span><strong>−' + money(q.discount_paise) + '</strong></div>' : '') +
    (savings > 0 ? '<div class="summary-line summary-line--saving"><span>You save on MRP</span><strong>' + money(savings) + '</strong></div>' : '') +
    '<div class="summary-line"><span>Shipping</span><strong>' + (q.shipping_paise > 0 ? money(q.shipping_paise) : 'FREE') + '</strong></div>' +
    '<div class="summary-line summary-line--total"><span>Total payable</span><strong>' + money(q.total_paise) + '</strong></div></div>' +
    '<p class="summary-tax">Inclusive of all taxes. The store re-verifies prices, coupon and stock when the order is placed.</p>' +
    '<div class="checkout-reassurance"><span>' + ICONS.shield + ' Payment handled by Razorpay</span><span>' + ICONS.truck + ' Tracking added when your order ships</span></div>' +
    '<div class="summary-links"><a href="cart.html">Edit bag</a><a href="contact.html">Need help?</a></div>' +
    '</section></div>';
}

function addressChipsHtml() {
  if (!Store.user || !state.addresses.length) return '';
  return '<div class="saved-addresses" role="group" aria-label="Saved addresses"><p class="filter-label">Saved addresses</p>' + state.addresses.map((a) =>
    '<button type="button" class="saved-address" data-use-address="' + attr(a.id) + '"><strong>' + esc(a.label || 'Address') + (a.is_default ? ' · Default' : '') + '</strong><span>' + esc(a.full_name) + ' · ' + esc(a.phone) + '</span><span>' + esc(a.line1) + (a.line2 ? ', ' + esc(a.line2) : '') + ', ' + esc(a.city) + ', ' + esc(a.state) + ' — ' + esc(a.pincode) + '</span></button>').join('') + '</div>';
}

function formHtml() {
  const f = state.form; const loggedIn = Boolean(Store.user);
  const locked = Boolean(state.order);
  return '<form class="checkout-form" id="checkoutForm" novalidate>' +
    (state.notice ? '<div class="notice notice--warn" role="alert"><p>' + esc(state.notice) + '</p></div>' : '') +
    (!loggedIn ? '<div class="checkout-account"><div><strong>Checking out as a guest.</strong><p>No account needed. Want to save your addresses and track orders? <a href="login.html?next=' + encodeURIComponent('/checkout.html') + '">Sign in</a> or <a href="register.html?next=' + encodeURIComponent('/checkout.html') + '">create an account</a>.</p></div></div>'
      : '<div class="checkout-account"><div><strong>Signed in as ' + esc(Store.user.email) + '.</strong><p>Your order will be linked to your account. <a href="account.html">Manage addresses</a></p></div></div>') +
    '<fieldset class="checkout-fieldset"' + (locked ? ' disabled' : '') + '>' +
    '<section class="checkout-block" aria-labelledby="contactHeading"><div class="checkout-block__head"><span class="checkout-step" aria-hidden="true">01</span><div><h2 id="contactHeading">Contact details</h2><p>Order updates and receipts are sent here.</p></div></div>' +
    '<div class="form-grid">' +
    '<div class="field"><label for="coName">Full name</label><input id="coName" name="full_name" type="text" autocomplete="name" maxlength="120" value="' + attr(f.full_name) + '" aria-describedby="coNameError" required><p class="field__error" id="coNameError" data-error-for="full_name" hidden></p></div>' +
    '<div class="field"><label for="coPhone">Mobile number</label><input id="coPhone" name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="10" placeholder="10-digit Indian mobile" value="' + attr(f.phone) + '" aria-describedby="coPhoneError" required><p class="field__error" id="coPhoneError" data-error-for="phone" hidden></p></div>' +
    '<div class="field field--full"><label for="coEmail">Email address</label><input id="coEmail" name="email" type="email" autocomplete="email" maxlength="254" value="' + attr(f.email) + '" aria-describedby="coEmailError"' + (loggedIn ? ' readonly' : '') + ' required><p class="field__error" id="coEmailError" data-error-for="email" hidden></p>' + (loggedIn ? '<p class="field__hint">Order receipts are sent to your account email.</p>' : '<p class="field__hint">We only use this for order confirmation and delivery updates.</p>') + '</div>' +
    '</div></section>' +
    '<section class="checkout-block" aria-labelledby="addressHeading"><div class="checkout-block__head"><span class="checkout-step" aria-hidden="true">02</span><div><h2 id="addressHeading">Delivery address</h2><p>Currently shipping within India only.</p></div></div>' +
    addressChipsHtml() +
    '<div class="form-grid">' +
    '<div class="field field--full"><label for="coLine1">Flat, house no., building, street</label><input id="coLine1" name="line1" type="text" autocomplete="address-line1" maxlength="200" value="' + attr(f.line1) + '" aria-describedby="coLine1Error" required><p class="field__error" id="coLine1Error" data-error-for="line1" hidden></p></div>' +
    '<div class="field field--full"><label for="coLine2">Area, landmark (optional)</label><input id="coLine2" name="line2" type="text" autocomplete="address-line2" maxlength="200" value="' + attr(f.line2) + '"></div>' +
    '<div class="field"><label for="coCity">City</label><input id="coCity" name="city" type="text" autocomplete="address-level2" maxlength="80" value="' + attr(f.city) + '" aria-describedby="coCityError" required><p class="field__error" id="coCityError" data-error-for="city" hidden></p></div>' +
    '<div class="field"><label for="coState">State</label><select id="coState" name="state" autocomplete="address-level1" aria-describedby="coStateError" required><option value="">Select state</option>' + INDIAN_STATES.map((s) => '<option value="' + attr(s) + '"' + (f.state === s ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + '</select><p class="field__error" id="coStateError" data-error-for="state" hidden></p></div>' +
    '<div class="field"><label for="coPin">PIN code</label><input id="coPin" name="pincode" type="text" inputmode="numeric" autocomplete="postal-code" maxlength="6" value="' + attr(f.pincode) + '" aria-describedby="coPinError" required><p class="field__error" id="coPinError" data-error-for="pincode" hidden></p></div>' +
    (loggedIn ? '<div class="field field--full"><label class="filter-check"><input type="checkbox" name="save_address"' + (state.saveAddress ? ' checked' : '') + '><span>Save this address to my account for next time</span></label></div>' : '') +
    '</div></section>' +
    '<section class="checkout-block" aria-labelledby="noteHeading"><div class="checkout-block__head"><span class="checkout-step" aria-hidden="true">03</span><div><h2 id="noteHeading">Order note (optional)</h2><p>Anything the store should know about this order?</p></div></div>' +
    '<div class="field"><label class="sr-only" for="coNote">Order note</label><textarea id="coNote" name="note" rows="2" maxlength="500" placeholder="Optional note for the store">' + esc(f.note) + '</textarea><p class="field__error" data-error-for="note" hidden></p></div></section>' +
    '</fieldset>' +
    '<div class="checkout-submit"><button class="btn btn--dark btn--block" type="submit" data-place-order' + (locked || state.placing ? ' disabled' : '') + '>' + (state.placing ? 'Placing order…' : 'Place order · ' + money(state.quote.total_paise)) + '</button>' +
    '<p class="checkout-consent">By placing this order you agree to our <a href="terms.html">Terms</a>, <a href="privacy.html">Privacy Policy</a>, <a href="shipping-policy.html">Shipping Policy</a> and <a href="returns-policy.html">Returns &amp; Refunds Policy</a>. ' + (Store.paymentsEnabled() ? 'Payment is collected securely through Razorpay.' : 'Online payment is currently disabled.') + '</p></div>' +
    '</form>';
}

function render() {
  const root = $('#checkoutRoot'); if (!root) return;
  if (state.loading) { root.innerHTML = loadingBlock('Preparing checkout…'); return; }
  if (!Store.paymentsEnabled() && !state.order) { root.innerHTML = payBlockedHtml(); return; }
  if (!state.quote && !state.order) {
    if (state.quoteError) { root.innerHTML = errorBlock(state.quoteError, 'data-retry-quote') + '<p class="center-note"><a class="text-link" href="cart.html">Back to bag</a></p>'; return; }
    root.innerHTML = '<div class="checkout-empty-wrap">' + emptyState(ICONS.bag, 'Nothing to check out.', 'Your bag is empty. Add a piece or two and come back when you are ready.', '<a class="btn btn--dark" href="shop.html">Shop the collection</a>') + '</div>';
    return;
  }
  if (state.order && isMockBackend()) { root.innerHTML = mockPayHtml(); return; }
  if (state.order) { // live order created, payment window finished/cancelled -> confirmation page handles retry
    root.innerHTML = '<div class="checkout-success-panel">' + loadingBlock('Opening your order…') + '</div>';
    location.replace('order-confirmation.html?id=' + encodeURIComponent(state.order.id) + '&token=' + encodeURIComponent(state.order.token));
    return;
  }
  if (!Store.paymentsEnabled()) { root.innerHTML = payBlockedHtml(); return; }
  root.innerHTML = '<div class="checkout-layout" id="checkoutView">' + formHtml() + summaryHtml(state.quote) + '</div>';
  wireForm();
}

function collectForm() {
  const form = $('#checkoutForm'); if (!form) return;
  const f = state.form;
  ['full_name', 'email', 'phone', 'line1', 'line2', 'city', 'state', 'pincode', 'note'].forEach((name) => {
    const el = form.elements[name]; if (el) f[name] = el.value;
  });
}

function validate(f) {
  const errors = {};
  if (f.full_name.trim().length < 2 || f.full_name.trim().length > 120) errors.full_name = 'Enter your full name.';
  if (!EMAIL_RE.test(f.email.trim())) errors.email = 'Enter a valid email address.';
  const phone = f.phone.replace(/\D/g, '');
  if (!PHONE_RE.test(phone)) errors.phone = 'Enter a valid 10-digit Indian mobile number.';
  if (f.line1.trim().length < 5 || f.line1.trim().length > 200) errors.line1 = 'Enter your full street address (house / flat, building, street).';
  if (f.city.trim().length < 2 || f.city.trim().length > 80) errors.city = 'Enter your city.';
  if (!INDIAN_STATES.includes(f.state.trim())) errors.state = 'Select your state.';
  if (!PIN_RE.test(f.pincode.trim())) errors.pincode = 'Enter a valid 6-digit PIN code.';
  if (f.note && f.note.trim().length > 500) errors.note = 'Order note must be 500 characters or fewer.';
  return errors;
}

function clearErrors(form) {
  ['full_name', 'email', 'phone', 'line1', 'city', 'state', 'pincode', 'note'].forEach((n) => setFieldError(form, n, ''));
}

function applyServerError(res) {
  const form = $('#checkoutForm'); const code = res?.code || '';
  const fieldMap = { INVALID_NAME: 'full_name', INVALID_EMAIL: 'email', INVALID_PHONE: 'phone', INVALID_ADDRESS: 'line1', INVALID_CITY: 'city', INVALID_STATE: 'state', INVALID_PINCODE: 'pincode', INVALID_NOTE: 'note' };
  if (fieldMap[code]) {
    setFieldError(form, fieldMap[code], res.error || 'Please check this field.');
    const el = form.elements[fieldMap[code]]; if (el && el.focus) el.focus();
    return;
  }
  state.notice = res?.error || 'We could not place your order. Please try again.';
  state.loading = false;
  render();
  $('#checkoutRoot .notice')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function placeOrder() {
  if (!Store.paymentsEnabled()) {
    state.notice = 'Online ordering is not open yet. Your bag is still saved on this device.';
    render();
    return;
  }
  if (state.placing) return;
  const form = $('#checkoutForm'); if (!form) return;
  collectForm(); clearErrors(form); state.notice = '';
  const errors = validate(state.form);
  const keys = Object.keys(errors);
  if (keys.length) {
    keys.forEach((k) => setFieldError(form, k, errors[k]));
    const first = form.elements[keys[0]]; if (first) first.focus();
    return;
  }
  // guest email must not be silently allowed to be blank; ensure coupon is still valid
  state.placing = true;
  const btn = $('[data-place-order]', form); if (btn) { btn.disabled = true; btn.textContent = 'Placing order…'; }
  const f = state.form;
  const contact = { full_name: f.full_name.trim(), phone: f.phone.replace(/\D/g, '') };
  if (!Store.user) contact.email = f.email.trim().toLowerCase();
  const address = { line1: f.line1.trim(), line2: f.line2.trim() || null, city: f.city.trim(), state: f.state.trim(), pincode: f.pincode.trim() };
  try {
    const res = await Store.api.createOrder({
      items: Store.cart.map((it) => ({ variant_id: it.variant_id, qty: it.qty })),
      contact, address, coupon: state.quote.coupon?.code || null, note: f.note.trim() || null
    });
    if (!res || !res.ok) {
      state.placing = false;
      if (/^COUPON_/.test(res?.code || '')) {
        state.coupon = ''; try { sessionStorage.removeItem(COUPON_KEY); } catch { /* ignore */ }
        await refreshQuote();
      }
      applyServerError(res || {});
      return;
    }
    // Order created: stock reserved, coupon redemption logged, totals fixed server-side.
    state.order = { id: res.order_id, token: res.guest_token, order_number: res.order_number, total_paise: res.total_paise };
    try { sessionStorage.removeItem(COUPON_KEY); } catch { /* ignore */ }
    Store.cart = []; // order owns these items now
    Store._saveCart(false);
    Store.updateHeaderCounts();
    // Optionally save the address for signed-in customers (non-blocking).
    if (Store.user && state.saveAddress) {
      try { await Store.api.saveAddress({ label: 'Home', full_name: f.full_name.trim(), phone: f.phone.replace(/\D/g, ''), ...address, is_default: state.addresses.length === 0 }); } catch { /* never block the order on this */ }
    }
    if (isMockBackend()) {
      state.placing = false; state.paying = false; state.payError = '';
      render();
      return;
    }
    state.placing = false;
    await runLivePayment();
  } catch (err) {
    state.placing = false;
    applyServerError({ error: err?.message || 'We could not place your order. Please try again.' });
  }
}

async function runLivePayment() {
  if (!state.order) return;
  const root = $('#checkoutRoot');
  root.innerHTML = '<div class="checkout-success-panel">' + loadingBlock('Opening secure payment…') + '</div>';
  const result = await payWithRazorpay({ orderId: state.order.id, token: state.order.token });
  if (result.status === 'paid') {
    root.innerHTML = '<div class="checkout-success-panel"><div class="success-mark">' + ICONS.check + '</div><p class="success-kicker">Payment received</p><h2 class="success-title">Order confirmed<span class="accent">.</span></h2><p class="success-lead">Taking you to your order details…</p></div>';
    location.replace('order-confirmation.html?id=' + encodeURIComponent(state.order.id) + '&token=' + encodeURIComponent(state.order.token));
    return;
  }
  if (result.status === 'failed') {
    state.payError = result.message || 'The payment did not go through.';
    root.innerHTML = '<div class="checkout-success-panel"><div class="success-mark success-mark--warn">!</div><p class="success-kicker">Payment not completed</p><h2 class="success-title">Your order is still reserved<span class="accent">.</span></h2><p class="success-lead">' + esc(state.payError) + '</p><div class="checkout-mock-pay__actions"><button class="btn btn--dark" type="button" data-retry-payment>Try payment again</button><a class="btn btn--light" href="order-confirmation.html?id=' + encodeURIComponent(state.order.id) + '&token=' + encodeURIComponent(state.order.token) + '">View order</a></div></div>';
    $('[data-retry-payment]')?.addEventListener('click', runLivePayment);
    return;
  }
  state.payMessage = result.message || '';
  root.innerHTML = '<div class="checkout-success-panel"><p class="success-kicker">Order created</p><h2 class="success-title">Order ' + esc(state.order.order_number) + ' is awaiting payment<span class="accent">.</span></h2><p class="success-lead">' + esc(state.payMessage || 'Payment was not completed.') + ' Your items stay reserved for a short time. You can complete payment from your order page.</p><div class="checkout-mock-pay__actions"><a class="btn btn--dark" href="order-confirmation.html?id=' + encodeURIComponent(state.order.id) + '&token=' + encodeURIComponent(state.order.token) + '">View order &amp; pay</a></div></div>';
}

async function refreshQuote() {
  if (!Store.paymentsEnabled()) {
    state.quote = null; state.quoteError = ''; state.loading = false; render();
    return;
  }
  state.loading = true; state.quoteError = '';
  try {
    if (!Store.cart.length) { state.quote = null; state.loading = false; render(); return; }
    let res = await Store.quote(state.coupon || null);
    if (res && !res.ok && /^COUPON_/.test(res.code || '') && state.coupon) {
      state.coupon = ''; try { sessionStorage.removeItem(COUPON_KEY); } catch { /* ignore */ }
      state.notice = res.error || 'Your coupon is no longer valid and was removed.';
      res = await Store.quote(null);
    }
    if (res && res.ok) { state.quote = res; state.quoteError = ''; } else { state.quote = null; state.quoteError = res?.error || 'Could not price your bag.'; }
  } catch (err) { state.quote = null; state.quoteError = err?.message || 'Could not price your bag.'; }
  state.loading = false; render();
}

function wireForm() {
  const form = $('#checkoutForm'); if (!form || form.dataset.wired === '1') return;
  form.dataset.wired = '1';
  form.addEventListener('submit', (e) => { e.preventDefault(); placeOrder(); });
  form.addEventListener('input', (e) => {
    const t = e.target; if (!t.name) return;
    if (t.name === 'save_address') { state.saveAddress = t.checked; return; }
    state.form[t.name] = t.value;
    if (t.getAttribute('aria-invalid') === 'true' && t.name !== 'save_address') setFieldError(form, t.name, '');
  });
  form.addEventListener('change', (e) => {
    const t = e.target; if (t.name === 'save_address') state.saveAddress = t.checked;
    if (t.name === 'state' || t.name === 'pincode') { collectForm(); }
  });
  // digits only conveniences
  ['phone', 'pincode'].forEach((name) => {
    const el = form.elements[name]; if (!el) return;
    el.addEventListener('input', () => { const cleaned = el.value.replace(/\D/g, ''); if (cleaned !== el.value) el.value = cleaned; });
  });
  form.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null; if (!t) return;
    const use = t.closest('[data-use-address]');
    if (use) {
      const a = state.addresses.find((x) => x.id === use.dataset.useAddress); if (!a) return;
      state.form = { ...state.form, full_name: a.full_name || '', phone: a.phone || '', line1: a.line1 || '', line2: a.line2 || '', city: a.city || '', state: a.state || '', pincode: a.pincode || '' };
      $$('[data-use-address]', form).forEach((b) => b.classList.toggle('is-active', b === use));
      // update inputs in place (keeps focus & avoids rebuilding the form)
      ['full_name', 'phone', 'line1', 'line2', 'city', 'state', 'pincode'].forEach((n) => { if (form.elements[n]) form.elements[n].value = state.form[n] || ''; });
      clearErrors(form);
      toast('Saved address filled in.');
    }
  });
}

function wireMockPay() {
  const root = $('#checkoutRoot');
  root.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null; if (!t) return;
    if (t.closest('[data-retry-quote]')) { await refreshQuote(); return; }
    const mock = t.closest('[data-mock-pay]');
    if (mock && state.order && !state.paying) {
      state.paying = true; state.payError = '';
      const panel = mock.closest('.checkout-mock-pay'); if (panel) { mock.disabled = true; mock.textContent = 'Processing test payment…'; }
      try {
        const res = await Store.api.mockMarkPaid(state.order.id, state.order.token);
        if (!res || res.ok === false) throw new Error(res?.error || 'Test payment could not be completed.');
        Store.updateHeaderCounts();
        location.href = 'order-confirmation.html?id=' + encodeURIComponent(state.order.id) + '&token=' + encodeURIComponent(state.order.token) + '&paid=1';
      } catch (err) {
        state.paying = false; state.payError = err?.message || 'Test payment could not be completed.';
        if (panel) {
          const old = panel.querySelector('[data-mock-pay]'); if (old) { old.disabled = false; old.textContent = 'Complete test payment (mock) · ' + money(state.order.total_paise); }
          let errEl = panel.querySelector('.field-error'); if (!errEl) { errEl = document.createElement('p'); errEl.className = 'field-error'; errEl.setAttribute('role', 'alert'); panel.appendChild(errEl); }
          errEl.textContent = state.payError;
        }
      }
    }
  });
}

async function prefill() {
  const f = state.form;
  if (Store.user) {
    f.email = Store.user.email || '';
    const p = Store.profile || {};
    if (p.full_name) f.full_name = p.full_name;
    if (p.phone) f.phone = p.phone;
    try {
      state.addresses = (await Store.api.listAddresses()) || [];
      state.addressesLoaded = true;
      const def = state.addresses.find((a) => a.is_default) || state.addresses[0];
      if (def) {
        f.full_name = f.full_name || def.full_name || ''; f.phone = f.phone || def.phone || '';
        f.line1 = def.line1 || ''; f.line2 = def.line2 || ''; f.city = def.city || ''; f.state = def.state || ''; f.pincode = def.pincode || '';
      }
    } catch { state.addresses = []; }
  }
}

async function boot() {
  const { ok } = await bootPage('');
  if (!ok) return;
  $('#main').innerHTML = readPage();
  wireMockPay();
  Store.on('auth', async () => { if (!state.order) { await prefill(); render(); } });
  await prefill();
  await refreshQuote();
}

boot().catch((err) => { console.error(err); const root = $('#checkoutRoot'); if (root) root.innerHTML = errorBlock(err.message, 'data-retry-quote'); });

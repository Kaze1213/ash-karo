/* Customer account dashboard: profile, orders (statuses, cancel, return),
   saved addresses and wishlist. Requires a signed-in Supabase session. */
import { Store } from '../store.js';
import { initShell, openModal, closeModal } from '../shell.js';
import {
  $, $$, esc, attr, ICONS, money, picture, emptyState, errorBlock, loadingBlock, toast,
  EMAIL_RE, PHONE_RE, PIN_RE, INDIAN_STATES, setFieldError, setFormBusy, formatDate, formatDateTime,
  statusLabel, ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS, normalizeProduct, productCard
} from '../util.js';
import { bootPage, pageHead, statusBadge, timelineHtml, promptModal } from './common.js';

const state = { tab: 'profile', orders: null, ordersError: '', addresses: null, addressesError: '', wishlist: null, wishlistError: '' };

function tabsHtml() {
  const tabs = [['profile', 'Profile'], ['orders', 'Orders'], ['addresses', 'Addresses'], ['wishlist', 'Wishlist']];
  return '<nav class="account-tabs" aria-label="Account sections">' + tabs.map(([key, label]) =>
    '<a href="#' + key + '" class="account-tab' + (state.tab === key ? ' is-active' : '') + '" data-account-tab="' + key + '"' + (state.tab === key ? ' aria-current="page"' : '') + '>' + esc(label) + '</a>').join('') + '</nav>';
}

function profileHtml() {
  const p = Store.profile || {}; const u = Store.user || {};
  return '<section class="account-panel" aria-labelledby="profileHeading"><div class="account-panel__head"><div><h2 id="profileHeading">Profile details</h2><p>Keep your contact details up to date for order updates.</p></div></div>' +
    '<form id="profileForm" class="account-form" novalidate>' +
    '<div id="profileMsg" hidden></div>' +
    '<div class="form-grid">' +
    '<div class="field"><label for="accName">Full name</label><input id="accName" name="full_name" type="text" autocomplete="name" maxlength="120" value="' + attr(p.full_name || '') + '" aria-describedby="accNameError" required><p class="field__error" id="accNameError" data-error-for="full_name" hidden></p></div>' +
    '<div class="field"><label for="accPhone">Mobile number</label><input id="accPhone" name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="10" placeholder="10-digit Indian mobile" value="' + attr(p.phone || '') + '" aria-describedby="accPhoneError"><p class="field__error" id="accPhoneError" data-error-for="phone" hidden></p></div>' +
    '<div class="field"><label for="accEmail">Email address</label><input id="accEmail" name="email" type="email" value="' + attr(u.email || '') + '" readonly><p class="field__hint">Your sign-in email cannot be changed here. ' + (u.email_confirmed_at ? 'Email verified.' : 'Email not verified yet — check your inbox.') + '</p></div>' +
    '<div class="field"><label for="accSince">Member since</label><input id="accSince" type="text" value="' + attr(p.created_at ? formatDate(p.created_at) : '') + '" readonly></div>' +
    '</div>' +
    '<div class="account-form__actions"><button class="btn btn--dark" type="submit">Save changes</button><button class="btn btn--light" type="button" data-sign-out>Sign out</button></div>' +
    '</form>' +
    '<div class="account-danger"><h3>Need help with your account?</h3><p>For order, delivery or privacy requests, contact customer care from the details on our <a class="text-link" href="contact.html">Contact page</a>.</p></div></section>';
}

function orderCardHtml(o) {
  const canCancel = ['pending', 'confirmed'].includes(o.status);
  const days = Store.shipping().return_window_days;
  const deliveredAt = o.delivered_at ? new Date(o.delivered_at).getTime() : 0;
  const canReturn = o.status === 'delivered' && days > 0 && deliveredAt && Date.now() <= deliveredAt + days * 86400000;
  const items = Array.isArray(o.order_items) ? o.order_items : [];
  return '<article class="account-order" data-order-id="' + attr(o.id) + '">' +
    '<header class="account-order__head"><div><p class="eyebrow">Order ' + esc(o.order_number) + '</p><p class="account-order__date">Placed ' + esc(formatDateTime(o.created_at)) + '</p></div>' +
    '<div class="account-order__badges">' + statusBadge(o.status) + '<span class="status-pill status-pill--pay-' + attr(o.payment_status) + '">Payment: ' + esc(PAYMENT_STATUS_LABELS[o.payment_status] || o.payment_status) + '</span></div></header>' +
    '<div class="account-order__items">' + items.map((it) => '<div class="account-order__item"><span class="account-order__media">' + (it.image_url ? picture(it.image_url, { alt: it.product_name }) : '<span class="img-placeholder" role="img" aria-label="No image"><span>ASH</span></span>') + '</span>' +
      '<span class="account-order__itembody"><a href="product.html?slug=' + encodeURIComponent(it.product_slug || '') + '">' + esc(it.product_name) + '</a><span>' + esc(it.color) + ' / ' + esc(it.size) + ' · Qty ' + it.qty + '</span></span><span>' + money(it.line_total_paise) + '</span></div>').join('') + '</div>' +
    '<div class="account-order__foot"><div><span class="account-order__total">Total <strong>' + money(o.total_paise) + '</strong></span>' + (o.courier_name ? '<span class="account-order__ship">' + esc(o.courier_name) + (o.tracking_number ? ' · ' + esc(o.tracking_number) : '') + '</span>' : '') + '</div>' +
    '<div class="account-order__actions">' +
    (o.payment_status === 'pending' && o.status === 'pending' ? '<a class="btn btn--dark btn--sm" href="order-confirmation.html?id=' + encodeURIComponent(o.id) + '">Pay now</a>' : '') +
    '<button class="btn btn--light btn--sm" type="button" data-toggle-order="' + attr(o.id) + '" aria-expanded="false">Details</button>' +
    (canCancel ? '<button class="btn btn--ghost btn--sm" type="button" data-cancel-order="' + attr(o.id) + '">Cancel</button>' : '') +
    (canReturn ? '<button class="btn btn--ghost btn--sm" type="button" data-return-order="' + attr(o.id) + '">Request return</button>' : '') +
    '</div></div>' +
    '<div class="account-order__details" data-order-details="' + attr(o.id) + '" hidden>' +
    '<div class="account-order__cols"><div><h4>Items</h4>' + items.map((it) => '<p>' + esc(it.product_name) + ' — ' + esc(it.color) + ' / ' + esc(it.size) + ' × ' + it.qty + ' · ' + money(it.line_total_paise) + (it.sku ? ' · SKU ' + esc(it.sku) : '') + '</p>').join('') +
    '<p class="account-order__sum">Subtotal ' + money(o.subtotal_paise) + (o.discount_paise > 0 ? ' · Discount −' + money(o.discount_paise) + (o.coupon_code ? ' (' + esc(o.coupon_code) + ')' : '') : '') + ' · Shipping ' + (o.shipping_paise > 0 ? money(o.shipping_paise) : 'FREE') + ' · <strong>Total ' + money(o.total_paise) + '</strong></p></div>' +
    '<div><h4>Delivery</h4>' + (o.shipping_address ? '<p>' + esc(o.shipping_address.line1 || '') + (o.shipping_address.line2 ? '<br>' + esc(o.shipping_address.line2) : '') + '<br>' + esc(o.shipping_address.city || '') + ', ' + esc(o.shipping_address.state || '') + ' — ' + esc(o.shipping_address.pincode || '') + '</p>' : '') +
    (o.tracking_url ? '<p><a class="text-link" href="' + attr(o.tracking_url) + '" target="_blank" rel="noopener noreferrer">Track with courier</a></p>' : '') +
    (o.cancel_reason ? '<p><strong>Cancellation:</strong> ' + esc(o.cancel_reason) + '</p>' : '') +
    (o.return_reason ? '<p><strong>Return reason:</strong> ' + esc(o.return_reason) + '</p>' : '') + '</div></div>' +
    (Array.isArray(o.order_status_history) && o.order_status_history.length ? '<div class="account-order__timeline"><h4>Progress</h4>' + timelineHtml(o.order_status_history, (s) => ORDER_STATUS_LABELS[s] || statusLabel(s)) + '</div>' : '') +
    '</div></article>';
}

function ordersHtml() {
  if (state.ordersError) return '<section class="account-panel">' + errorBlock(state.ordersError, 'data-retry-account="orders"') + '</section>';
  if (state.orders == null) return '<section class="account-panel">' + loadingBlock('Loading your orders…') + '</section>';
  if (!state.orders.length) return '<section class="account-panel">' + emptyState(ICONS.bag, 'No orders yet.', 'When you place an order while signed in, it will appear here with its status and tracking details.', '<a class="btn btn--dark" href="shop.html">Shop the collection</a>') + '</section>';
  return '<section class="account-panel" aria-labelledby="ordersHeading"><div class="account-panel__head"><div><h2 id="ordersHeading">Your orders</h2><p>Track progress, cancel eligible orders and request returns.</p></div></div><div class="account-orders">' + state.orders.map(orderCardHtml).join('') + '</div></section>';
}

function addressesHtml() {
  if (state.addressesError) return '<section class="account-panel">' + errorBlock(state.addressesError, 'data-retry-account="addresses"') + '</section>';
  if (state.addresses == null) return '<section class="account-panel">' + loadingBlock('Loading your addresses…') + '</section>';
  return '<section class="account-panel" aria-labelledby="addressesHeading"><div class="account-panel__head"><div><h2 id="addressesHeading">Saved addresses</h2><p>Use a saved address for faster checkout.</p></div><button class="btn btn--dark btn--sm" type="button" data-add-address>Add address</button></div>' +
    (state.addresses.length ? '<div class="address-grid">' + state.addresses.map((a) => '<article class="address-card' + (a.is_default ? ' is-default' : '') + '"><header><strong>' + esc(a.label || 'Address') + '</strong>' + (a.is_default ? '<span class="badge">DEFAULT</span>' : '') + '</header>' +
      '<p>' + esc(a.full_name) + '<br>' + esc(a.line1) + (a.line2 ? '<br>' + esc(a.line2) : '') + '<br>' + esc(a.city) + ', ' + esc(a.state) + ' — ' + esc(a.pincode) + '<br>Mobile: ' + esc(a.phone) + '</p>' +
      '<div class="address-card__actions"><button class="text-link" type="button" data-edit-address="' + attr(a.id) + '">Edit</button>' + (!a.is_default ? '<button class="text-link" type="button" data-default-address="' + attr(a.id) + '">Set as default</button>' : '') + '<button class="text-link text-link--danger" type="button" data-delete-address="' + attr(a.id) + '">Delete</button></div></article>').join('') + '</div>'
      : emptyState(ICONS.user, 'No saved addresses yet.', 'Add an address now, or save one during checkout.', '<button class="btn btn--dark" type="button" data-add-address>Add address</button>')) + '</section>';
}

function wishlistHtml() {
  if (state.wishlistError) return '<section class="account-panel">' + errorBlock(state.wishlistError, 'data-retry-account="wishlist"') + '</section>';
  if (state.wishlist == null) return '<section class="account-panel">' + loadingBlock('Loading your wishlist…') + '</section>';
  if (!state.wishlist.length) return '<section class="account-panel">' + emptyState(ICONS.heart, 'Your wishlist is empty.', 'Tap the heart on any piece to save it here. It syncs to your account automatically.', '<a class="btn btn--dark" href="shop.html">Shop the collection</a>') + '</section>';
  return '<section class="account-panel" aria-labelledby="accWishlistHeading"><div class="account-panel__head"><div><h2 id="accWishlistHeading">Saved pieces</h2><p>Your wishlist is stored with your account and synced across devices.</p></div></div><div class="product-grid product-grid--balanced">' + state.wishlist.map(productCard).join('') + '</div></section>';
}

function renderPanel() {
  const panel = $('#accountPanel'); if (!panel) return;
  if (state.tab === 'orders') panel.innerHTML = ordersHtml();
  else if (state.tab === 'addresses') panel.innerHTML = addressesHtml();
  else if (state.tab === 'wishlist') { panel.innerHTML = wishlistHtml(); Store.markWishlistButtons(panel); }
  else panel.innerHTML = profileHtml();
  $$('[data-account-tab]').forEach((a) => { const on = a.dataset.accountTab === state.tab; a.classList.toggle('is-active', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
}

async function loadTab(tab, force) {
  try {
    if (tab === 'orders' && (state.orders == null || force)) { state.ordersError = ''; try { state.orders = await Store.api.getMyOrders(); } catch (err) { state.ordersError = err?.message || 'Could not load your orders.'; state.orders = []; } }
    else if (tab === 'addresses' && (state.addresses == null || force)) { state.addressesError = ''; try { state.addresses = await Store.api.listAddresses(); } catch (err) { state.addressesError = err?.message || 'Could not load your addresses.'; state.addresses = []; } }
    else if (tab === 'wishlist' && (state.wishlist == null || force)) {
      state.wishlistError = '';
      try {
        const ids = (await Store.api.getWishlist()) || [];
        if (Array.isArray(ids) && ids.length !== Store.wishlist.length) { Store.wishlist = ids; Store.updateHeaderCounts(); }
        const res = await Promise.all(ids.map((id) => Store.api.getProduct(id).catch(() => null)));
        state.wishlist = res.filter(Boolean).map((r) => normalizeProduct(r)).filter((p) => p.status === 'published');
      } catch (err) { state.wishlistError = err?.message || 'Could not load your wishlist.'; state.wishlist = []; }
    }
  } catch (err) { console.warn(err); }
  if (state.tab === tab) renderPanel();
}

function switchTab(tab, fromHash) {
  const allowed = ['profile', 'orders', 'addresses', 'wishlist'];
  state.tab = allowed.includes(tab) ? tab : 'profile';
  if (!fromHash) history.replaceState(null, '', '#' + state.tab);
  renderPanel();
  if (state.tab !== 'profile') loadTab(state.tab);
}

/* -------------------------------- address modal ------------------------------- */
function addressFormModal(existing) {
  const a = existing || { label: 'Home', full_name: Store.profile?.full_name || '', phone: Store.profile?.phone || '', line1: '', line2: '', city: '', state: '', pincode: '', is_default: false };
  const content = '<form id="addressForm" class="account-form" novalidate>' +
    '<div class="form-grid">' +
    '<div class="field"><label for="adLabel">Label</label><input id="adLabel" name="label" type="text" maxlength="30" value="' + attr(a.label || 'Home') + '" placeholder="Home, Work…"><p class="field__error" data-error-for="label" hidden></p></div>' +
    '<div class="field"><label for="adName">Full name</label><input id="adName" name="full_name" type="text" autocomplete="name" maxlength="120" value="' + attr(a.full_name || '') + '" required><p class="field__error" data-error-for="full_name" hidden></p></div>' +
    '<div class="field"><label for="adPhone">Mobile number</label><input id="adPhone" name="phone" type="tel" inputmode="numeric" maxlength="10" autocomplete="tel-national" value="' + attr(a.phone || '') + '" required><p class="field__error" data-error-for="phone" hidden></p></div>' +
    '<div class="field field--full"><label for="adLine1">Flat, house no., building, street</label><input id="adLine1" name="line1" type="text" autocomplete="address-line1" maxlength="200" value="' + attr(a.line1 || '') + '" required><p class="field__error" data-error-for="line1" hidden></p></div>' +
    '<div class="field field--full"><label for="adLine2">Area, landmark (optional)</label><input id="adLine2" name="line2" type="text" autocomplete="address-line2" maxlength="200" value="' + attr(a.line2 || '') + '"></div>' +
    '<div class="field"><label for="adCity">City</label><input id="adCity" name="city" type="text" autocomplete="address-level2" maxlength="80" value="' + attr(a.city || '') + '" required><p class="field__error" data-error-for="city" hidden></p></div>' +
    '<div class="field"><label for="adState">State</label><select id="adState" name="state" required><option value="">Select state</option>' + INDIAN_STATES.map((s) => '<option value="' + attr(s) + '"' + (a.state === s ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + '</select><p class="field__error" data-error-for="state" hidden></p></div>' +
    '<div class="field"><label for="adPin">PIN code</label><input id="adPin" name="pincode" type="text" inputmode="numeric" maxlength="6" autocomplete="postal-code" value="' + attr(a.pincode || '') + '" required><p class="field__error" data-error-for="pincode" hidden></p></div>' +
    '<div class="field field--full"><label class="filter-check"><input type="checkbox" name="is_default"' + (a.is_default ? ' checked' : '') + '><span>Set as default address</span></label></div>' +
    '</div><div class="modal-actions"><button type="button" class="btn btn--light" data-close-modal>Cancel</button><button type="submit" class="btn btn--dark">Save address</button></div></form>';
  openModal({ title: existing ? 'Edit address' : 'Add address', eyebrow: 'Saved addresses', content, onReady(body) {
    const form = $('#addressForm', body);
    ['phone', 'pincode'].forEach((n) => form.elements[n].addEventListener('input', () => { const c = form.elements[n].value.replace(/\D/g, ''); if (c !== form.elements[n].value) form.elements[n].value = c; }));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      data.is_default = form.elements.is_default.checked;
      const errors = {};
      if ((data.label || '').trim().length > 30) errors.label = 'Label must be 30 characters or fewer.';
      if (data.full_name.trim().length < 2) errors.full_name = 'Enter the recipient’s full name.';
      if (!PHONE_RE.test(data.phone)) errors.phone = 'Enter a valid 10-digit Indian mobile number.';
      if (data.line1.trim().length < 5) errors.line1 = 'Enter your full street address.';
      if (data.city.trim().length < 2) errors.city = 'Enter your city.';
      if (!INDIAN_STATES.includes(data.state)) errors.state = 'Select your state.';
      if (!PIN_RE.test(data.pincode)) errors.pincode = 'Enter a valid 6-digit PIN code.';
      ['label', 'full_name', 'phone', 'line1', 'city', 'state', 'pincode'].forEach((n) => setFieldError(form, n, errors[n] || ''));
      if (Object.keys(errors).length) { (form.querySelector('[aria-invalid="true"]') || form.elements.full_name).focus(); return; }
      setFormBusy(form, true, 'Saving…');
      try {
        if (existing) data.id = existing.id;
        await Store.api.saveAddress(data);
        closeModal(); toast(existing ? 'Address updated.' : 'Address added.');
        state.addresses = null; await loadTab('addresses', true); renderPanel();
      } catch (err) { setFormBusy(form, false); toast(err?.message || 'Could not save the address.', { error: true }); const box = $('.modal__content', body) || body; let n = $('.notice--error', box); if (!n) { n = document.createElement('div'); n.className = 'notice notice--error'; n.setAttribute('role', 'alert'); form.prepend(n); } n.innerHTML = '<p>' + esc(err?.message || 'Could not save the address.') + '</p>'; }
    });
  } });
}

function confirmModal({ title, text, confirmLabel, danger, onConfirm }) {
  openModal({ title, eyebrow: 'Please confirm', content: '<p class="auth-lead">' + esc(text) + '</p><p class="field-error" data-confirm-error role="alert" hidden></p><div class="modal-actions"><button type="button" class="btn btn--light" data-close-modal>Keep it</button><button type="button" class="btn ' + (danger ? 'btn--danger' : 'btn--dark') + '" data-confirm>' + esc(confirmLabel || 'Confirm') + '</button></div>', onReady(body) {
    const btn = $('[data-confirm]', body); const err = $('[data-confirm-error]', body);
    btn.addEventListener('click', async () => {
      btn.disabled = true; const old = btn.textContent; btn.textContent = 'Please wait…'; err.hidden = true;
      try { await onConfirm(); closeModal(); } catch (ex) { err.textContent = ex?.message || 'Something went wrong.'; err.hidden = false; btn.disabled = false; btn.textContent = old; }
    });
  } });
}

function wireDashboard() {
  const main = $('#main');
  if (main.dataset.wiredAccount === '1') return;
  main.dataset.wiredAccount = '1';
  main.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null; if (!t) return;
    const tab = t.closest('[data-account-tab]');
    if (tab) { e.preventDefault(); switchTab(tab.dataset.accountTab); return; }
    const retry = t.closest('[data-retry-account]');
    if (retry) { const which = retry.dataset.retryAccount; state[which] = null; await loadTab(which, true); return; }
    if (t.closest('[data-sign-out]')) { await Store.signOut(); toast('Signed out.'); location.href = 'index.html'; return; }
    // orders
    const tog = t.closest('[data-toggle-order]');
    if (tog) { const d = $('[data-order-details="' + tog.dataset.toggleOrder + '"]'); if (d) { const open = d.hidden; d.hidden = !open; tog.setAttribute('aria-expanded', String(open)); tog.textContent = open ? 'Hide details' : 'Details'; } return; }
    const cancelBtn = t.closest('[data-cancel-order]');
    if (cancelBtn) {
      const id = cancelBtn.dataset.cancelOrder;
      promptModal({ title: 'Cancel this order?', eyebrow: 'Cancel order', label: 'Tell us why you are cancelling (optional)', placeholder: 'Changed my mind, ordered the wrong size…', confirmLabel: 'Cancel order', danger: true, required: false, maxlength: 300, onSubmit: async (reason) => {
        const res = await Store.api.cancelMyOrder(id, reason || 'Cancelled by customer');
        if (res && res.ok === false) return { ok: false, error: res.error || 'This order can no longer be cancelled.' };
        toast('Order cancelled.'); state.orders = await Store.api.getMyOrders(); renderPanel();
        return { ok: true };
      } });
      return;
    }
    const returnBtn = t.closest('[data-return-order]');
    if (returnBtn) {
      const id = returnBtn.dataset.returnOrder;
      promptModal({ title: 'Request a return', eyebrow: 'Returns', label: 'Briefly tell us why you want to return this order', placeholder: 'Size too small, item damaged, wrong item received…', confirmLabel: 'Submit return request', minlength: 5, maxlength: 500, onSubmit: async (reason) => {
        const res = await Store.api.requestReturn(id, reason);
        if (res && res.ok === false) return { ok: false, error: res.error || 'This return could not be requested.' };
        toast('Return request submitted.'); state.orders = await Store.api.getMyOrders(); renderPanel();
        return { ok: true };
      } });
      return;
    }
    // addresses
    if (t.closest('[data-add-address]')) { addressFormModal(null); return; }
    const edit = t.closest('[data-edit-address]');
    if (edit) { const a = (state.addresses || []).find((x) => x.id === edit.dataset.editAddress); if (a) addressFormModal(a); return; }
    const def = t.closest('[data-default-address]');
    if (def) { try { await Store.api.setDefaultAddress(def.dataset.defaultAddress); state.addresses = await Store.api.listAddresses(); renderPanel(); toast('Default address updated.'); } catch (err) { toast(err?.message || 'Could not update the default address.', { error: true }); } return; }
    const del = t.closest('[data-delete-address]');
    if (del) {
      const id = del.dataset.deleteAddress;
      confirmModal({ title: 'Delete this address?', text: 'This saved address will be removed from your account.', confirmLabel: 'Delete address', danger: true, onConfirm: async () => { await Store.api.deleteAddress(id); state.addresses = await Store.api.listAddresses(); renderPanel(); toast('Address deleted.'); } });
      return;
    }
  });
  main.addEventListener('submit', async (e) => {
    const form = e.target.closest('#profileForm'); if (!form) return;
    e.preventDefault();
    const full_name = form.elements.full_name.value.trim(); const phone = form.elements.phone.value.replace(/\D/g, ''); const msg = $('#profileMsg');
    setFieldError(form, 'full_name', ''); setFieldError(form, 'phone', ''); msg.hidden = true;
    let bad = false;
    if (full_name.length < 2 || full_name.length > 120) { setFieldError(form, 'full_name', 'Enter your full name.'); bad = true; }
    if (phone && !PHONE_RE.test(phone)) { setFieldError(form, 'phone', 'Enter a valid 10-digit Indian mobile number, or leave it blank.'); bad = true; }
    if (bad) { (form.querySelector('[aria-invalid="true"]') || form.elements.full_name).focus(); return; }
    setFormBusy(form, true, 'Saving…');
    try {
      const updated = await Store.api.updateProfile({ full_name, phone: phone || null });
      Store.profile = { ...(Store.profile || {}), ...(updated || { full_name, phone }) };
      Store.updateAccountUI();
      msg.hidden = false; msg.innerHTML = '<div class="notice notice--ok" role="status"><p>Profile updated.</p></div>';
      toast('Profile saved.');
    } catch (err) { msg.hidden = false; msg.innerHTML = '<div class="notice notice--error" role="alert"><p>' + esc(err?.message || 'Could not save your profile.') + '</p></div>'; }
    finally { setFormBusy(form, false); }
  });
  main.addEventListener('input', (e) => { if (e.target && e.target.name === 'phone') { const c = e.target.value.replace(/\D/g, ''); if (c !== e.target.value) e.target.value = c; } });
}

function renderSignedOut() {
  $('#main').innerHTML = pageHead({ crumbs: [{ label: 'Home', href: 'index.html' }, { label: 'Account' }], eyebrow: 'Your account', title: 'Your account' }) +
    '<section class="section"><div class="container">' + emptyState(ICONS.user, 'Sign in to view your account.', 'Your orders, saved addresses and wishlist live here once you sign in. Guest checkout is always available without an account.', '<a class="btn btn--dark" href="login.html?next=' + encodeURIComponent('/account.html') + '">Sign in</a> <a class="btn btn--light" href="register.html?next=' + encodeURIComponent('/account.html') + '">Create account</a>') + '</div></section>';
}

async function renderSignedIn() {
  const name = Store.profile?.full_name || Store.user.email || 'there';
  $('#main').innerHTML = pageHead({
    crumbs: [{ label: 'Home', href: 'index.html' }, { label: 'Account' }],
    eyebrow: 'Your account', title: 'Hello, ' + String(name).split(/\s+/)[0], accent: true,
    aside: '<p>Manage your profile, orders, saved addresses and wishlist in one place.</p><p class="page-head__count">Signed in as ' + esc(Store.user.email) + '</p>'
  }) + '<section class="section account-section"><div class="container"><div class="account-layout">' + tabsHtml() + '<div id="accountPanel"></div></div></div></section>';
  const hash = (location.hash || '#profile').slice(1);
  state.tab = ['profile', 'orders', 'addresses', 'wishlist'].includes(hash) ? hash : 'profile';
  const oldMain = $('#main');
  wireDashboard();
  renderPanel();
  if (state.tab !== 'profile') loadTab(state.tab);
  window.addEventListener('hashchange', () => { const h = (location.hash || '#profile').slice(1); switchTab(h, true); });
}

async function boot() {
  const { ok } = await bootPage('');
  if (!ok) return;
  const paint = async () => {
    if (!Store.user) { renderSignedOut(); return; }
    await renderSignedIn();
  };
  Store.on('auth', async () => { await paint(); });
  await paint();
}

boot().catch((err) => { console.error(err); const main = $('#main'); if (main) main.innerHTML = '<div class="container section">' + errorBlock(err.message, 'data-retry-account') + '</div>'; });

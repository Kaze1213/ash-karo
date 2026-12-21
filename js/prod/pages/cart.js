/* Bag page: live server re-pricing via quote_cart, quantity edits, removal,
   coupon apply/remove, shipping meter, recommendations and empty state. */
import { Store } from '../store.js';
import { initShell } from '../shell.js';
import {
  $, $$, esc, attr, ICONS, normalizeProduct, productCard, money, picture, emptyState,
  errorBlock, loadingBlock, toast, productPath
} from '../util.js';
import { bootPage, pageHead } from './common.js';

const COUPON_KEY = 'ash.coupon.v1';
let couponCode = '';
try { couponCode = sessionStorage.getItem(COUPON_KEY) || ''; } catch { /* ignore */ }
let quote = null; let loading = true; let quoteError = ''; let removedNotice = '';
let blockedCatalog = new Map();

function saveCoupon(code) {
  couponCode = code || '';
  try { if (couponCode) sessionStorage.setItem(COUPON_KEY, couponCode); else sessionStorage.removeItem(COUPON_KEY); } catch { /* ignore */ }
}

function renderSkeletonShell() {
  $('#main').innerHTML = pageHead({
    crumbs: [{ label: 'Home', href: 'index.html' }, { label: 'Bag' }],
    eyebrow: 'Your edit / held for you', title: 'Your bag',
    aside: '<p>Your pieces, ready when you are. Shipping and any discounts are confirmed by the store before payment.</p><p class="page-head__count" id="cartCountLabel" aria-live="polite">Loading…</p>'
  }) + '<section class="cart-section" aria-label="Shopping bag"><div class="container" id="cartRoot">' + loadingBlock('Checking your bag…') + '</div>' +
    '<section class="section section--grey cart-recommend" id="cartRecommend" aria-labelledby="cartRecommendHeading" hidden><div class="container"><div class="section-head"><div class="section-head__copy"><p class="eyebrow">More to consider</p><h2 class="section-title" id="cartRecommendHeading">Keep looking<span class="accent">.</span></h2></div><a class="section-link" href="shop.html">Shop all pieces ' + ICONS.arrow + '</a></div><div class="product-grid product-grid--balanced" id="cartRecommendGrid"></div></div></section></section>';
}

async function fetchQuote() {
  if (!Store.cart.length) { quote = null; quoteError = ''; loading = false; return; }
  try {
    const res = await Store.quote(couponCode || null);
    if (res && res.ok) {
      quote = res; quoteError = '';
      if (res.coupon?.code) saveCoupon(res.coupon.code);
      return;
    }
    // Coupon problem? Retry without the coupon so the bag still shows.
    if (couponCode && res && /^COUPON_/.test(res.code || '')) {
      saveCoupon('');
      const retry = await Store.quote(null);
      if (retry && retry.ok) {
        quote = retry; quoteError = '';
        toast(res.error || 'Coupon removed — it is no longer valid.', { error: true });
        return;
      }
    }
    // Bag contains unavailable lines: identify valid lines individually.
    const valid = []; const bad = [];
    for (const it of Store.cart) {
      try {
        const one = await Store.api.quoteCart([{ variant_id: it.variant_id, qty: 1 }], null);
        if (one && one.ok) valid.push({ variant_id: it.variant_id, qty: it.qty }); else bad.push({ ...it, reason: one?.error || 'No longer available.' });
      } catch { bad.push({ ...it, reason: 'No longer available.' }); }
    }
    if (bad.length) {
      removedNotice = bad.map((b) => b.reason).filter(Boolean)[0] || 'Some items were removed because they are no longer available.';
      Store.cart = valid;
      Store._saveCart(true);
    }
    if (!valid.length) { quote = null; quoteError = res?.error || 'Your bag has no available items.'; loading = false; return; }
    const res2 = await Store.api.quoteCart(valid, null);
    if (res2 && res2.ok) { if (couponCode) saveCoupon(''); quote = res2; quoteError = ''; } else { quote = null; quoteError = res2?.error || res?.error || 'Could not price your bag.'; }
  } catch (err) {
    quote = null; quoteError = err?.message || 'Could not price your bag. Check your connection and try again.';
  } finally { loading = false; }
}


async function loadBlockedCatalog() {
  blockedCatalog = new Map();
  try {
    const result = await Store.api.listProducts({});
    for (const product of result.items || []) {
      for (const variant of product.product_variants || []) {
        blockedCatalog.set(variant.id, { product, variant });
      }
    }
  } catch { /* the bag remains visible even if catalogue details are unavailable */ }
}

function blockedBagHtml() {
  const count = Store.cart.reduce((sum, item) => sum + item.qty, 0);
  const lines = Store.cart.map((item) => {
    const found = blockedCatalog.get(item.variant_id);
    const product = found?.product;
    const variant = found?.variant;
    const title = product?.name || 'Saved item';
    const details = [variant?.color, variant?.size].filter(Boolean).join(' / ');
    const href = product?.slug ? 'product.html?slug=' + encodeURIComponent(product.slug) : 'shop.html';
    return '<article class="cart-line" data-variant="' + attr(item.variant_id) + '">' +
      '<div class="cart-line__body"><a class="cart-line__name" href="' + attr(href) + '">' + esc(title) + '</a>' +
      '<p class="cart-line__meta">' + esc(details || 'Product details will be confirmed when ordering opens.') + '</p>' +
      '<div class="cart-line__controls"><div class="qty-control qty-control--sm" role="group" aria-label="Quantity for ' + attr(title) + '">' +
      '<button class="qty-btn" type="button" data-cart-dec="' + attr(item.variant_id) + '"' + (item.qty <= 1 ? ' disabled' : '') + ' aria-label="Decrease quantity">−</button>' +
      '<span class="qty-value" aria-live="polite">' + item.qty + '</span>' +
      '<button class="qty-btn" type="button" data-cart-inc="' + attr(item.variant_id) + '"' + (item.qty >= 10 ? ' disabled' : '') + ' aria-label="Increase quantity">+</button>' +
      '</div><button class="text-link cart-line__remove" type="button" data-cart-remove="' + attr(item.variant_id) + '">Remove</button></div></div></article>';
  }).join('');
  return '<div class="cart-layout"><div><div class="cart-items-head"><span>Your saved pieces (' + count + ')</span><span>Quantity</span></div>' +
    '<div id="cartItems">' + lines + '</div><a class="cart-continue" href="shop.html">' + ICONS.arrowLeft + ' Continue shopping</a></div>' +
    '<section class="order-summary" aria-labelledby="cartSummaryTitle"><h2 class="order-summary__title" id="cartSummaryTitle">Ordering status</h2>' +
    '<div class="notice notice--warn" role="status"><p><strong>Online ordering is not open yet.</strong> Your bag is saved on this device. Prices, shipping and stock will be rechecked by the store when checkout is enabled.</p></div>' +
    '<button class="btn btn--dark btn--block" type="button" disabled aria-disabled="true">Checkout unavailable</button>' +
    '<p class="summary-secure">' + ICONS.shield + ' No order or payment has been placed.</p>' +
    '<div class="summary-links"><a href="contact.html">Contact us</a><a href="shop.html">Browse collection</a></div></section></div>';
}

function shippingMeterHtml(q) {
  const threshold = Number(q.free_shipping_threshold_paise) || 0; const fee = Number(q.shipping_fee_paise) || 0;
  if (!fee) return '';
  if (!threshold) return '<div class="shipping-meter"><p class="shipping-meter__text">' + ICONS.truck + '<span>Shipping of ' + money(fee) + ' applies to this order.</span></p></div>';
  const net = Math.max(0, q.subtotal_paise - q.discount_paise);
  const remaining = Math.max(0, threshold - net);
  const pct = Math.min(100, Math.round((net / threshold) * 100));
  return '<div class="shipping-meter"><p class="shipping-meter__text">' + ICONS.truck + '<span>' + (remaining > 0 ? 'Add ' + money(remaining) + ' more for free shipping.' : 'You have unlocked free shipping.') + '</span></p><div class="shipping-meter__track"><div class="shipping-meter__bar" style="width:' + pct + '%"></div></div></div>';
}

function linesHtml(q) {
  return q.items.map((it) => {
    const href = 'product.html?slug=' + encodeURIComponent(it.slug || '');
    const img = it.image_url;
    const low = it.stock > 0 && it.stock <= 5;
    return '<article class="cart-line" data-variant="' + attr(it.variant_id) + '">' +
      '<a class="cart-line__media" href="' + attr(href) + '" aria-label="View ' + attr(it.name) + '">' + (img ? picture(img, { alt: it.name + ' — ' + it.color + ' / ' + it.size }) : '<span class="img-placeholder" role="img" aria-label="No image"><span>ASH</span></span>') + '</a>' +
      '<div class="cart-line__body"><a class="cart-line__name" href="' + attr(href) + '">' + esc(it.name) + '</a>' +
      '<p class="cart-line__meta">' + esc(it.color) + ' / ' + esc(it.size) + (it.sku ? ' · SKU ' + esc(it.sku) : '') + '</p>' +
      '<p class="cart-line__price">' + money(it.unit_price_paise) + (it.mrp_paise > it.unit_price_paise ? ' <span class="mrp">' + money(it.mrp_paise) + '</span>' : '') + '</p>' +
      (low ? '<p class="cart-line__stock">Only ' + it.stock + ' left in stock</p>' : '') +
      '<div class="cart-line__controls">' +
      '<div class="qty-control qty-control--sm" role="group" aria-label="Quantity for ' + attr(it.name) + '">' +
      '<button class="qty-btn" type="button" data-cart-dec="' + attr(it.variant_id) + '" aria-label="Decrease quantity of ' + attr(it.name) + '"' + (it.qty <= 1 ? ' disabled' : '') + '>' + ICONS.minus + '</button>' +
      '<span class="qty-value" data-line-qty aria-live="polite">' + it.qty + '</span>' +
      '<button class="qty-btn" type="button" data-cart-inc="' + attr(it.variant_id) + '" aria-label="Increase quantity of ' + attr(it.name) + '"' + (it.qty >= Math.min(10, it.stock) ? ' disabled' : '') + '>' + ICONS.plus + '</button>' +
      '</div>' +
      '<button class="text-link cart-line__remove" type="button" data-cart-remove="' + attr(it.variant_id) + '" aria-label="Remove ' + attr(it.name) + ' from bag">Remove</button>' +
      '</div></div>' +
      '<div class="cart-line__total"><strong>' + money(it.line_total_paise) + '</strong>' + (it.mrp_paise > it.unit_price_paise ? '<span class="cart-line__saved">Save ' + money((it.mrp_paise - it.unit_price_paise) * it.qty) + '</span>' : '') + '</div>' +
      '</article>';
  }).join('');
}

function summaryHtml(q) {
  const count = q.quantity || q.items.reduce((s, it) => s + it.qty, 0);
  const savings = Math.max(0, (q.mrp_total_paise || 0) - q.subtotal_paise);
  return '<div class="cart-layout" id="cartLayout">' +
    '<div><div class="cart-items-head"><span>Your pieces (' + count + ')</span><span>Qty / Total</span></div>' +
    (removedNotice ? '<div class="notice notice--warn" role="status"><p>' + esc(removedNotice) + '</p><button type="button" class="notice__close" data-dismiss-notice aria-label="Dismiss">' + ICONS.close + '</button></div>' : '') +
    '<div id="cartItems">' + linesHtml(q) + '</div>' +
    '<div class="cart-help"><span>' + ICONS.shield + ' Secure checkout</span><span>' + ICONS.refresh + ' ' + (Store.shipping().return_window_days > 0 ? Store.shipping().return_window_days + '-day returns' : 'Returns per policy') + '</span><span>' + ICONS.truck + ' Tracked dispatch updates</span></div>' +
    '<a class="cart-continue" href="shop.html">' + ICONS.arrowLeft + ' Continue shopping</a></div>' +
    '<section class="order-summary" aria-labelledby="cartSummaryTitle"><h2 class="order-summary__title" id="cartSummaryTitle">Order summary <span>INR ₹</span></h2>' +
    shippingMeterHtml(q) +
    '<div class="summary-lines">' +
    '<div class="summary-line"><span>Subtotal</span><strong>' + money(q.subtotal_paise) + '</strong></div>' +
    (q.discount_paise > 0 ? '<div class="summary-line summary-line--saving"><span>Coupon' + (q.coupon?.code ? ' (' + esc(q.coupon.code) + ')' : '') + '</span><strong>−' + money(q.discount_paise) + '</strong></div>' : '') +
    (savings > 0 ? '<div class="summary-line summary-line--saving"><span>You save on MRP</span><strong>' + money(savings) + '</strong></div>' : '') +
    '<div class="summary-line"><span>Shipping</span><strong>' + (q.shipping_paise > 0 ? money(q.shipping_paise) : 'FREE') + '</strong></div>' +
    '<div class="summary-line summary-line--total"><span>Total</span><strong data-cart-total>' + money(q.total_paise) + '</strong></div></div>' +
    '<p class="summary-tax">Inclusive of all taxes. Final price, discounts and stock are re-verified by the store when you place the order.</p>' +
    '<div class="coupon-box">' +
    (q.coupon?.code
      ? '<div class="coupon-applied"><div><span class="eyebrow">Coupon applied</span><strong>' + esc(q.coupon.code) + '</strong><p>You save ' + money(q.coupon.discount_paise) + ' on this order.</p></div><button class="btn btn--light btn--sm" type="button" data-remove-coupon>Remove</button></div>'
      : '<form class="coupon-form" data-coupon-form novalidate><label for="couponCode">Have a coupon?</label><div class="coupon-form__row"><input id="couponCode" name="code" type="text" maxlength="30" placeholder="Enter coupon code" autocomplete="off" autocapitalize="characters"><button class="btn btn--light btn--sm" type="submit">Apply</button></div><p class="field__error" data-coupon-error role="alert" hidden></p></form>') +
    '</div>' +
    '<a class="btn btn--dark btn--block" href="checkout.html" data-checkout-link>Proceed to checkout ' + ICONS.arrow + '</a>' +
    '<p class="summary-secure">' + ICONS.shield + ' Guest checkout available — no account required</p>' +
    '<div class="summary-links"><a href="shop.html">Add more pieces</a><a href="track.html">Track an order</a></div>' +
    '</section></div>';
}

function render() {
  const root = $('#cartRoot'); if (!root) return;
  const countLabel = $('#cartCountLabel');
  if (loading) { root.innerHTML = loadingBlock('Checking your bag…'); return; }
  if (countLabel) countLabel.textContent = quote ? (quote.quantity || quote.items.length) + ' item' + ((quote.quantity || quote.items.length) === 1 ? '' : 's') : '0 items';
  const recommend = $('#cartRecommend');
  if (!Store.cart.length && !quote) {
    root.innerHTML = '<div id="cartEmpty">' + emptyState(ICONS.bag, 'Your bag is empty.', 'Nothing in here yet. Explore the collection and add something you like.', '<a class="btn btn--dark" href="shop.html">Shop the collection</a>') + '</div>';
    if (recommend) loadRecommend();
    return;
  }
  if (!Store.paymentsEnabled()) {
    root.innerHTML = blockedBagHtml();
    return;
  }
  if (quoteError || !quote) {
    root.innerHTML = errorBlock(quoteError || 'Could not price your bag.', 'data-retry-quote') +
      '<div class="cart-error-actions"><button class="btn btn--dark" type="button" data-retry-quote>Try again</button>' +
      '<button class="btn btn--light" type="button" data-empty-bag>Empty bag and start over</button></div>';
    return;
  }
  root.innerHTML = summaryHtml(quote);
  Store.markWishlistButtons(root);
}

async function loadRecommend() {
  const section = $('#cartRecommend'); const grid = $('#cartRecommendGrid'); if (!section || !grid) return;
  try {
    let items = (await Store.api.listProducts({ featured: true })).items;
    if (items.length < 4) { const all = (await Store.api.listProducts({})).items; const seen = new Set(items.map((i) => i.id)); items = items.concat(all.filter((i) => !seen.has(i.id))); }
    const inBag = new Set((quote?.items || []).map((it) => it.variant_id));
    const products = items.map((r) => normalizeProduct(r)).filter((p) => p.variants.some((v) => !inBag.has(v.id))).slice(0, 4);
    if (!products.length) { section.hidden = true; return; }
    grid.innerHTML = products.map(productCard).join('');
    Store.markWishlistButtons(grid);
    section.hidden = false;
  } catch { section.hidden = true; }
}

async function refresh(newCoupon) {
  if (newCoupon !== undefined) saveCoupon(newCoupon);
  if (!Store.paymentsEnabled()) {
    loading = true; quote = null; quoteError = ''; render();
    await loadBlockedCatalog();
    loading = false; render();
    return;
  }
  loading = true; render();
  await fetchQuote();
  render();
}

function wire() {
  const main = $('#main');
  main.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null; if (!t) return;
    if (t.closest('[data-retry-quote]')) { await refresh(); return; }
    if (t.closest('[data-empty-bag]')) { Store.clearCart(); await refresh(''); return; }
    if (t.closest('[data-dismiss-notice]')) { removedNotice = ''; render(); return; }
    const dec = t.closest('[data-cart-dec]'); const inc = t.closest('[data-cart-inc]'); const rem = t.closest('[data-cart-remove]');
    if (dec) { const id = dec.dataset.cartDec; const item = Store.cart.find((it) => it.variant_id === id); if (item && item.qty > 1) { Store.setQty(id, item.qty - 1); await refresh(); } return; }
    if (inc) { const id = inc.dataset.cartInc; const item = Store.cart.find((it) => it.variant_id === id); if (item) { if (item.qty >= 10) { toast('Maximum 10 units per item.', { error: true }); return; } Store.setQty(id, item.qty + 1); await refresh(); } return; }
    if (rem) { Store.removeFromCart(rem.dataset.cartRemove); await refresh(); return; }
    if (t.closest('[data-remove-coupon]')) { await refresh(''); toast('Coupon removed.'); return; }
  });
  main.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-coupon-form]'); if (!form) return;
    e.preventDefault();
    const input = form.elements.code; const err = $('[data-coupon-error]', form);
    const code = (input.value || '').trim().toUpperCase();
    err.hidden = true; input.setAttribute('aria-invalid', 'false');
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) { err.textContent = 'Enter a valid coupon code.'; err.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
    const btn = $('button[type="submit"]', form); btn.disabled = true; btn.textContent = 'Checking…';
    try {
      const res = await Store.quote(code);
      if (!res || !res.ok) { err.textContent = res?.error || 'This coupon could not be applied.'; err.hidden = false; input.setAttribute('aria-invalid', 'true'); return; }
      saveCoupon(code); quote = res; removedNotice = '';
      toast('Coupon applied — you save ' + money(res.discount_paise) + '.');
      render();
    } catch (ex) { err.textContent = ex?.message || 'Could not apply this coupon right now.'; err.hidden = false; }
    finally { btn.disabled = false; btn.textContent = 'Apply'; }
  });
  Store.on('cart', () => { /* changes are driven by our own refresh calls */ });
}

async function boot() {
  const { ok } = await bootPage('');
  if (!ok) return;
  renderSkeletonShell();
  wire();
  await refresh();
}

boot().catch((err) => { console.error(err); const root = $('#cartRoot'); if (root) root.innerHTML = errorBlock(err.message, 'data-retry-quote'); });

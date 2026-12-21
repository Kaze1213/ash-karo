/* Product detail page: real data, real variant stock, gallery, wishlist,
   buy now, related pieces, size guide, shipping/returns answers and
   product + breadcrumb structured data generated from actual fields. */
import { Store } from '../store.js';
import { initShell, openSizeGuide } from '../shell.js';
import {
  $, $$, esc, attr, ICONS, normalizeProduct, productCard, galleryFor, money, discountPct,
  picture, emptyState, errorBlock, toast, ORDER_STATUS_LABELS
} from '../util.js';
import { bootPage, setMeta } from './common.js';

const state = { product: null, color: null, size: null, qty: 1, imageIndex: 0 };

function jsonLdScript(obj) {
  const s = document.createElement('script');
  s.type = 'application/ld+json';
  s.textContent = JSON.stringify(obj).replace(/</g, '\\u003c');
  return s;
}

function injectStructuredData(product, canonical) {
  document.querySelectorAll('script[data-pdp-ld]').forEach((n) => n.remove());
  const site = Store.setting('store.profile', {}).name || 'Ashcollection';
  const origin = window.ASH_CONFIG?.siteUrl || location.origin;
  const crumbs = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: origin + '/' },
      { '@type': 'ListItem', position: 2, name: 'Shop', item: origin + '/shop.html' },
      ...(product.category ? [{ '@type': 'ListItem', position: 3, name: product.category.name, item: origin + '/shop.html?category=' + encodeURIComponent(product.category.slug) }] : []),
      { '@type': 'ListItem', position: product.category ? 4 : 3, name: product.name, item: canonical }
    ]
  };
  const offer = { '@type': 'Offer', priceCurrency: 'INR', price: (product.price_paise / 100).toFixed(2), url: canonical, availability: product.in_stock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', itemCondition: 'https://schema.org/NewCondition' };
  if (product.sku) offer.sku = product.sku;
  const ld = {
    '@context': 'https://schema.org', '@type': 'Product', name: product.name,
    description: product.short_description || product.description || product.name,
    ...(product.sku ? { sku: product.sku } : {}),
    ...(product.category ? { category: product.category.name } : {}),
    ...(product.images.length ? { image: product.images.slice(0, 6).map((i) => i.url) } : {}),
    brand: { '@type': 'Brand', name: site },
    offers: offer
  };
  [ld, crumbs].forEach((obj) => { const s = jsonLdScript(obj); s.dataset.pdpLd = '1'; document.head.appendChild(s); });
}

function selectedVariant() {
  if (!state.product || !state.color || !state.size) return null;
  return state.product.variants.find((v) => v.color === state.color && v.size === state.size) || null;
}

function galleryHtml() {
  const p = state.product;
  const imgs = galleryFor(p, state.color);
  if (!imgs.length) return '<div class="gallery-main"><span class="img-placeholder" role="img" aria-label="No product photo uploaded yet"><span>ASH</span></span></div>';
  const idx = Math.min(state.imageIndex, imgs.length - 1);
  const active = imgs[idx];
  const alt = active.alt_text || (p.name + (active.color ? ' in ' + active.color : '') + ' — photo ' + (idx + 1));
  return '<div class="gallery-main" data-gallery-main>' + picture(active.url, { alt, eager: true, fetchPriority: 'high', className: 'gallery-main__image' }) + '</div>' +
    (imgs.length > 1 ? '<div class="gallery-thumbs" role="list" aria-label="Product images">' + imgs.map((im, i) =>
      '<button class="gallery-thumb' + (i === idx ? ' is-active' : '') + '" type="button" role="listitem" data-gallery-index="' + i + '" aria-label="Show image ' + (i + 1) + ' of ' + imgs.length + '"' + (i === idx ? ' aria-current="true"' : '') + '>' +
      picture(im.url, { alt: im.alt_text || (p.name + ' thumbnail ' + (i + 1)) }) + '</button>').join('') + '</div>' : '');
}

function infoHtml() {
  const p = state.product;
  const v = selectedVariant();
  const shipping = Store.shipping();
  const price = v && v.price_override_paise ? v.price_override_paise : p.price_paise;
  const mrp = Math.max(p.mrp_paise || 0, price);
  const pct = discountPct(price, mrp);
  const color = p.colors.find((c) => c.name === state.color);
  const sizes = color ? color.variants.map((x) => x.size) : [];
  const stock = v ? Number(v.stock) || 0 : null;
  const stockText = stock == null ? '' : stock <= 0 ? 'Out of stock' : stock <= 5 ? 'Only ' + stock + ' left' : 'In stock';
  const saveLabel = Store.isWishlisted(p.id) ? 'SAVED TO WISHLIST' : 'SAVE TO WISHLIST';
  const productCrumbs = [{ label: 'Home', href: 'index.html' }, { label: 'Shop', href: 'shop.html' }];
  if (p.category) productCrumbs.push({ label: p.category.name, href: 'shop.html?category=' + encodeURIComponent(p.category.slug) });
  const returnDays = shipping.return_window_days;
  return '<nav class="breadcrumbs pdp-breadcrumbs" aria-label="Breadcrumb">' + productCrumbs.map((c) => '<a href="' + attr(c.href) + '">' + esc(c.label) + '</a><span aria-hidden="true">/</span>').join('') + '<span aria-current="page">' + esc(p.name) + '</span></nav>' +
    '<div class="pdp-topline">' + (p.category ? '<p class="eyebrow"><a href="shop.html?category=' + encodeURIComponent(p.category.slug) + '">' + esc(p.category.name) + '</a></p>' : '') +
    (p.is_new ? '<span class="badge badge--new">NEW</span>' : '') + (p.is_featured ? '<span class="badge">FEATURED</span>' : '') + (!p.in_stock ? '<span class="badge badge--oos">SOLD OUT</span>' : '') + '</div>' +
    '<h1 class="pdp-title">' + esc(p.name) + '</h1>' +
    (p.short_description ? '<p class="pdp-short">' + esc(p.short_description) + '</p>' : '') +
    '<div class="pdp-price-row"><span class="pdp-price" data-pdp-price>' + money(price) + '</span>' + (mrp > price ? '<span class="pdp-mrp">MRP ' + money(mrp) + '</span><span class="pdp-off">' + pct + '% off</span>' : '') + '</div>' +
    (p.sku ? '<p class="pdp-tax-note">Style code: <span data-pdp-sku>' + esc(p.sku) + '</span></p>' : '') +
    (p.colors.length ? '<div class="option-block"><div class="option-head"><span class="option-label">Colour: <strong data-selected-color>' + esc(state.color || '') + '</strong></span></div><div class="color-swatches" role="group" aria-label="Choose colour">' +
      p.colors.map((c) => '<button type="button" class="color-swatch' + (c.name === state.color ? ' is-active' : '') + '" data-color="' + attr(c.name) + '" aria-label="' + attr(c.name) + '" aria-pressed="' + (c.name === state.color) + '" title="' + attr(c.name) + '" style="--swatch:' + attr(c.hex) + '"><span></span></button>').join('') +
      '</div></div>' : '') +
    (p.colors.length ? '<div class="option-block"><div class="option-head"><span class="option-label">Size</span><button type="button" class="text-link" data-size-guide>Size guide</button></div><div class="size-grid" role="group" aria-label="Choose size">' +
      sizes.map((sz) => { const vv = color.variants.find((x) => x.size === sz); const out = !vv || (vv.stock || 0) <= 0; return '<button type="button" class="size-btn' + (state.size === sz ? ' is-active' : '') + '" data-size="' + attr(sz) + '" aria-pressed="' + (state.size === sz) + '"' + (out ? ' disabled aria-label="Size ' + attr(sz) + ' out of stock"' : ' aria-label="Size ' + attr(sz) + '"') + '>' + esc(sz) + '</button>'; }).join('') +
      '</div>' + (p.colors.some((c) => c.variants.every((x) => (x.stock || 0) <= 0)) ? '<p class="pdp-stock pdp-stock--out">Some colours are fully sold out.</p>' : '') + '</div>' : '') +
    (!p.variants.length ? '<p class="pdp-stock pdp-stock--out">This piece is not available in any size yet.</p>' : '') +
    '<div class="pdp-buy-row">' +
    '<div class="qty-control" role="group" aria-label="Quantity"><button class="qty-btn" type="button" data-qty="-1" aria-label="Decrease quantity"' + (state.qty <= 1 ? ' disabled' : '') + '>' + ICONS.minus + '</button><span class="qty-value" data-qty-value aria-live="polite">' + state.qty + '</span><button class="qty-btn" type="button" data-qty="1" aria-label="Increase quantity">' + ICONS.plus + '</button></div>' +
    '<button type="button" class="btn btn--dark btn--lg pdp-add" data-add-to-bag' + (!p.in_stock ? ' disabled' : '') + '>' + (p.in_stock ? 'ADD TO BAG' : 'SOLD OUT') + '</button>' +
    '</div>' +
    '<p class="pdp-stock' + (stock === 0 ? ' pdp-stock--out' : '') + '" data-pdp-stock aria-live="polite">' + esc(stockText || (p.in_stock ? 'Select a colour and size to see availability.' : 'Currently out of stock.')) + '</p>' +
    (p.in_stock ? '<button type="button" class="btn btn--light btn--block buy-now" data-buy-now>BUY IT NOW ' + ICONS.arrow + '</button>' : '') +
    '<button type="button" class="btn btn--ghost btn--block pdp-save' + (Store.isWishlisted(p.id) ? ' is-active' : '') + '" data-wishlist="' + attr(p.id) + '" aria-pressed="' + Store.isWishlisted(p.id) + '">' + ICONS.heart + ' <span data-wishlist-label>' + saveLabel + '</span></button>' +
    '<div class="pdp-error field-error" data-pdp-error role="alert" hidden></div>' +
    '<div class="pdp-perks">' +
    '<div class="pdp-perk">' + ICONS.truck + '<div><strong>Shipping</strong><span>' + (shipping.fee_paise > 0 ? 'Calculated at checkout' + (shipping.free_threshold_paise > 0 ? ' · free above ' + money(shipping.free_threshold_paise) : '') : 'Shipping details shown at checkout') + '</span></div></div>' +
    '<div class="pdp-perk">' + ICONS.refresh + '<div><strong>Returns</strong><span>' + (returnDays > 0 ? returnDays + '-day return window on eligible orders' : 'See our returns policy or contact support') + '</span></div></div>' +
    '<div class="pdp-perk">' + ICONS.shield + '<div><strong>Secure payment</strong><span>Payments processed by Razorpay when online checkout is enabled.</span></div></div>' +
    '</div>';
}

function detailsHtml(p, returnDays) {
  const rows = [];
  if (p.description) rows.push(['Description', '<p>' + esc(p.description).replace(/\n/g, '<br>') + '</p>']);
  if (p.fabric) rows.push(['Fabric', '<p>' + esc(p.fabric) + '</p>']);
  if (p.fit) rows.push(['Fit', '<p>' + esc(p.fit) + '</p>']);
  if (p.care) rows.push(['Care', '<p>' + esc(p.care) + '</p>']);
  if (Array.isArray(p.tags) && p.tags.length) rows.push(['Tags', '<p>' + p.tags.map((t) => esc(t)).join(' · ') + '</p>']);
  const acc = rows.map(([title, body], i) => '<details class="pdp-detail"' + (i === 0 ? ' open' : '') + '><summary>' + esc(title) + '<span class="pdp-detail__icon" aria-hidden="true">' + ICONS.plus + '</span></summary><div class="pdp-detail__body">' + body + '</div></details>').join('');
  const shippingAnswer = '<p>Shipping charges and any free-shipping threshold are shown in your bag and at checkout before you pay. Orders are packed and handed to a courier after payment is confirmed. Tracking details appear on your order once the store marks it as shipped.</p><p><a class="text-link" href="shipping-policy.html">Read the shipping policy</a></p>';
  const returnsAnswer = '<p>' + (returnDays > 0 ? 'Return requests can be raised from your account within ' + returnDays + ' days of delivery, subject to the returns policy.' : 'Return eligibility and the return window are set by the store. Check the returns policy or contact support before ordering.') + '</p><p><a class="text-link" href="returns-policy.html">Read the returns &amp; refunds policy</a></p>';
  return (acc ? '<div class="pdp-details">' + acc + '</div>' : '') +
    '<div class="pdp-accordions">' +
    '<details class="pdp-detail"><summary>Shipping<span class="pdp-detail__icon" aria-hidden="true">' + ICONS.plus + '</span></summary><div class="pdp-detail__body">' + shippingAnswer + '</div></details>' +
    '<details class="pdp-detail"><summary>Returns &amp; refunds<span class="pdp-detail__icon" aria-hidden="true">' + ICONS.plus + '</span></summary><div class="pdp-detail__body">' + returnsAnswer + '</div></details>' +
    '<details class="pdp-detail"><summary>Size guide<span class="pdp-detail__icon" aria-hidden="true">' + ICONS.plus + '</span></summary><div class="pdp-detail__body"><p>Not sure about sizing? <button type="button" class="text-link" data-size-guide>Open the size guide</button> for measurements and fit notes.</p></div></details>' +
    '</div>';
}

function renderDetails() {
  const host = $('#productDetails');
  if (!host || !state.product) return;
  host.innerHTML = detailsHtml(state.product, Store.shipping().return_window_days);
  wireDetails();
}

function wireDetails() {
  const host = $('#productDetails');
  if (!host || host.dataset.wired === '1') return;
  host.dataset.wired = '1';
  host.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('[data-size-guide]')) {
      openSizeGuide(state.product, state.product.category?.slug);
    }
  });
}

function renderInfo() {
  const info = $('#productInfo'); if (!info) return;
  info.innerHTML = infoHtml();
  Store.markWishlistButtons(info);
  wireInfo();
}

function wireInfo() {
  const info = $('#productInfo'); if (!info || info.dataset.wired === '1') return;
  info.dataset.wired = '1';
  info.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null; if (!t) return;
    const p = state.product;
    const cb = t.closest('[data-color]');
    if (cb) {
      state.color = cb.dataset.color; state.size = null; state.qty = 1; state.imageIndex = 0;
      renderGallery(); renderInfo(); return;
    }
    const sb = t.closest('[data-size]');
    if (sb && !sb.disabled) { state.size = sb.dataset.size; state.qty = 1; renderInfo(); return; }
    if (t.closest('[data-size-guide]')) { openSizeGuide(p, p.category?.slug); return; }
    const qb = t.closest('[data-qty]');
    if (qb && !qb.disabled) {
      const v = selectedVariant(); const max = Math.min(10, Math.max(1, v ? v.stock || 1 : 10));
      state.qty = Math.max(1, Math.min(max, state.qty + Number(qb.dataset.qty)));
      renderInfo(); return;
    }
    const add = t.closest('[data-add-to-bag]');
    const buy = t.closest('[data-buy-now]');
    if (add || buy) {
      const err = $('[data-pdp-error]', info);
      if (!state.color || !state.size) { showError(!state.size ? 'Please choose a size.' : 'Please choose a colour.'); return; }
      const v = selectedVariant();
      if (!v || (v.stock || 0) <= 0) { showError('That combination is out of stock. Try another size or colour.'); return; }
      if (state.qty > (v.stock || 0)) { showError('Only ' + v.stock + ' left in stock for this option.'); return; }
      if (err) err.hidden = true;
      Store.addToCart(v.id, state.qty);
      if (buy) { location.href = 'checkout.html'; return; }
      toast('Added to your bag.', { href: 'cart.html', label: 'VIEW BAG' });
      return;
    }
  });
}

function showError(msg) {
  const err = $('[data-pdp-error]'); if (!err) return;
  err.textContent = msg; err.hidden = false;
  err.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function renderGallery() {
  const g = $('#productGallery'); if (!g) return;
  const imgs = state.product ? galleryFor(state.product, state.color) : [];
  g.classList.toggle('has-thumbs', imgs.length > 1);
  g.innerHTML = galleryHtml();
  g.querySelectorAll('[data-gallery-index]').forEach((b) => b.addEventListener('click', () => { state.imageIndex = Number(b.dataset.galleryIndex) || 0; renderGallery(); }));
}

async function loadRelated() {
  const section = $('[data-related-section]'); const grid = $('[data-related-products]'); if (!section || !grid) return;
  try {
    const p = state.product;
    let items = (await Store.api.listProducts({ category: p.category?.slug })).items.map((r) => normalizeProduct(r)).filter((x) => x.id !== p.id).slice(0, 4);
    if (items.length < 4) {
      const all = (await Store.api.listProducts({})).items.map((r) => normalizeProduct(r)).filter((x) => x.id !== p.id && !items.some((i) => i.id === x.id));
      items = items.concat(all).slice(0, 4);
    }
    if (!items.length) { section.hidden = true; return; }
    grid.innerHTML = items.map(productCard).join('');
    Store.markWishlistButtons(grid);
    section.hidden = false;
  } catch { section.hidden = true; }
}

function renderNotFound() {
  const main = $('#main');
  main.innerHTML = '<div class="container section"><div class="empty-state"><div class="empty-state__icon">' + ICONS.search + '</div><h1>Piece not found.</h1><p>This piece may have sold out, been unpublished, or the link may be incorrect.</p><a class="btn btn--dark" href="shop.html">Shop the collection</a></div></div>';
  document.title = 'Product not found | Ashcollection';
}

function syncMeta() {
  const p = state.product;
  const siteUrl = (window.ASH_CONFIG?.siteUrl || location.origin).replace(/\/+$/, '');
  const url = siteUrl + '/product.html?slug=' + encodeURIComponent(p.slug);
  const desc = (p.short_description || p.description || (p.name + ' at Ashcollection.')).slice(0, 158);
  const img = p.primary_image?.url || '';
  setMeta({ title: p.name + ' | Ashcollection', description: desc, canonical: url, image: img.startsWith('http') || img.startsWith('data:') ? img : (img ? siteUrl + img : undefined), imageAlt: p.primary_image?.alt_text || p.name, type: 'product' });
  injectStructuredData(p, url);
}

async function boot() {
  const { ok } = await bootPage('');
  if (!ok) return;
  const slug = new URLSearchParams(location.search).get('slug') || '';
  const wrap = $('#pdpMain');
  if (!slug) { renderNotFound(); return; }
  try {
    const product = await Store.getProduct(slug);
    if (!product || !product.variants.length && !product.colors.length) { renderNotFound(); return; }
    state.product = product;
    state.color = product.colors.find((c) => c.variants.some((v) => (v.stock || 0) > 0))?.name || product.colors[0]?.name || null;
    syncMeta();
    const main = $('#main');
    main.innerHTML = '<div class="container pdp-wrap"><div class="pdp-main" id="productView"><div class="pdp-layout">' +
      '<div class="pdp-gallery" id="productGallery" aria-label="Product images"></div>' +
      '<div class="pdp-info" id="productInfo"></div>' +
      '</div>' +
      '<section class="pdp-details-full" id="productDetails" aria-label="Product details"></section>' +
      '</div></div>' +
      '<section class="related" data-related-section hidden aria-labelledby="relatedHeading"><div class="container"><div class="section-head"><div class="section-head__copy"><p class="eyebrow">Complete the look</p><h2 class="section-title" id="relatedHeading">You may also like<span class="accent">.</span></h2></div><a class="section-link" href="shop.html">Shop all pieces ' + ICONS.arrow + '</a></div><div class="product-grid product-grid--balanced" data-related-products></div></div></section>';
    renderGallery(); renderInfo(); renderDetails();
    loadRelated();
  } catch (err) {
    $('#main').innerHTML = '<div class="container section">' + errorBlock(err?.message || 'Could not load this product.', 'data-retry') + '</div>';
    $('[data-retry]')?.addEventListener('click', () => location.reload());
  }
}

boot().catch((err) => { console.error(err); const main = $('#main'); if (main) main.innerHTML = '<div class="container section">' + errorBlock(err.message, 'data-retry') + '</div>'; });

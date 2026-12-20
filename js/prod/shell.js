/* Shared storefront shell: announcement/header/footer, search, wishlist panel,
   quick-add, modals, newsletter forms and global event delegation. */
import { Store } from './store.js';
import {
  $, $$, esc, attr, money, toast, ICONS, BRAND_SVG, picture, normalizeProduct,
  productPath, productCard, galleryFor, discountPct, debounce, EMAIL_RE, wirePasswordToggles,
  loadingBlock, emptyState, statusLabel
} from './util.js';

const DEFAULT_CATS = [
  { slug: 'tshirts', name: 'T-Shirts' }, { slug: 'shirts', name: 'Shirts' }, { slug: 'jeans', name: 'Jeans' }, { slug: 'cargo', name: 'Cargo' }
];

function profile() { return Store.profileInfo() || {}; }
function profileName() { return profile().name || 'Ashcollection'; }

/* ------------------------------- header ---------------------------------- */
function homeAnnouncements() {
  const raw = Store.setting('home.announcements', []);
  return Array.isArray(raw) ? raw.filter((a) => a && a.text) : [];
}

function renderAnnouncement() {
  const anns = homeAnnouncements();
  if (document.body.dataset.page === 'home') {
    // The editorial homepage hero stays clean unless the store owner adds
    // announcements in Admin → Homepage → Announcements.
    if (!anns.length) return '';
    return '<div class="offer-slider" data-offer-slider aria-label="Store offers">' +
      '<div class="container offer-slider__inner">' +
      '<button class="offer-nav offer-nav--prev" type="button" data-offer-prev aria-label="Previous announcement">' + ICONS.arrowLeft + '</button>' +
      '<div class="offer-slider__viewport"><div class="offer-slider__track" data-offer-track>' +
      anns.map((a) => '<div class="offer-slide"><span class="offer-slide__text">' + esc(a.text) + '</span>' +
        (a.link_label && a.link_href ? '<a class="offer-slide__link" href="' + attr(a.link_href) + '">' + esc(a.link_label) + ' ' + ICONS.arrow + '</a>' : '') + '</div>').join('') +
      '</div></div>' +
      '<div class="offer-controls">' +
      '<button class="offer-toggle" type="button" data-offer-toggle aria-label="Pause announcements" aria-pressed="false"><span class="icon-pause" aria-hidden="true">II</span><span class="icon-play" aria-hidden="true">&#9654;</span></button>' +
      '<div class="offer-dots" role="tablist" aria-label="Announcements">' + anns.map((_, i) => '<button class="offer-dot" type="button" role="tab" data-offer-dot="' + i + '" aria-label="Announcement ' + (i + 1) + '"' + (i === 0 ? ' aria-current="true"' : '') + '></button>').join('') + '</div>' +
      '</div>' +
      '<button class="offer-nav offer-nav--next" type="button" data-offer-next aria-label="Next announcement">' + ICONS.arrowRight + '</button>' +
      '</div></div>';
  }
  const first = anns[0];
  return '<aside class="announcement" aria-label="Store announcement"><div class="container announcement__inner">' +
    '<p class="announcement__meta">INDIA · INR \u20B9</p>' +
    '<p class="announcement__center">' + esc(first ? first.text : 'Menswear essentials · ASH Collection') + '</p>' +
    (first && first.link_label && first.link_href ? '<a class="announcement__side" href="' + attr(first.link_href) + '">' + esc(first.link_label) + '</a>' : '<a class="announcement__side" href="shop.html">Explore the collection</a>') +
    '</div></aside>';
}

function pageCategories() {
  return (Store.categories.length ? Store.categories : DEFAULT_CATS).filter((c) => c.show_in_nav !== false).slice(0, 6);
}

function navLinks() {
  const cats = pageCategories();
  return [
    { key: 'home', href: 'index.html', label: 'Home' },
    { key: 'shop', href: 'shop.html', label: 'Shop' },
    {
      key: 'collections', href: 'shop.html', label: 'Collections',
      sub: cats.map((c) => ({ href: 'shop.html?category=' + encodeURIComponent(c.slug), label: c.name }))
    },
    { key: 'about', href: 'about.html', label: 'About Us' },
    { key: 'contact', href: 'contact.html', label: 'Contact' }
  ];
}

function renderHeader(active) {
  const isHome = document.body.dataset.page === 'home';
  const overlay = isHome && homeAnnouncements().length === 0;
  const links = navLinks();
  const navHtml = links.map((l) => {
    const activeAttr = l.key === active ? ' class="is-active" aria-current="page"' : '';
    const sub = l.sub && l.sub.length
      ? '<div class="nav-drop"><p class="nav-drop__label">Shop by category</p><ul>' +
        l.sub.map((s) => '<li><a href="' + attr(s.href) + '">' + esc(s.label) + '</a></li>').join('') +
        '<li class="nav-drop__all"><a href="' + attr(l.href) + '">Shop all pieces</a></li></ul></div>'
      : '';
    return '<li' + (sub ? ' class="has-sub"' : '') + '><a href="' + attr(l.href) + '" data-nav="' + attr(l.key) + '"' + activeAttr + '>' + esc(l.label) + '</a>' + sub + '</li>';
  }).join('');
  const mobileNav = links.map((l) => {
    const activeAttr = l.key === active ? ' class="is-active" aria-current="page"' : '';
    const sub = l.sub && l.sub.length
      ? '<div class="mobile-menu__sub">' + l.sub.map((s) => '<a href="' + attr(s.href) + '">' + esc(s.label) + '</a>').join('') + '</div>'
      : '';
    return '<a href="' + attr(l.href) + '" data-nav="' + attr(l.key) + '"' + activeAttr + '><span>' + esc(l.label) + '</span><span aria-hidden="true">' + ICONS.arrow + '</span></a>' + sub;
  }).join('');
  return renderAnnouncement() +
    '<header class="site-header' + (overlay ? ' site-header--overlay' : '') + '" data-site-header>' +
    '<div class="header__inner">' +
    '<a class="brand" href="index.html" aria-label="' + attr(profileName()) + ' home">' + BRAND_SVG + '</a>' +
    '<nav class="main-nav" aria-label="Primary"><ul class="main-nav__list">' + navHtml + '</ul></nav>' +
    '<div class="header-actions">' +
    '<button class="icon-btn header-search" type="button" data-open-search aria-label="Search ' + attr(profileName()) + '" aria-haspopup="dialog">' + ICONS.search + '</button>' +
    '<a class="icon-btn header-account" href="login.html" data-account-link aria-label="Sign in or create an account" title="Sign in or create an account">' + ICONS.user + '<span class="sr-only" data-account-label="header">SIGN IN</span></a>' +
    '<a class="header-bag" href="cart.html" data-cart-link aria-label="Bag, 0 items"><span>Bag</span><span class="header-bag__count">(<span data-cart-count>0</span>)</span></a>' +
    '<button class="icon-btn menu-toggle" type="button" data-menu-toggle aria-label="Open menu" aria-expanded="false" aria-controls="mobileMenu">' + ICONS.menu + '</button>' +
    '</div></div></header>' +
    '<div class="mobile-menu" id="mobileMenu" hidden role="dialog" aria-modal="true" aria-label="Menu">' +
    '<div class="mobile-menu__head"><a class="brand" href="index.html" aria-label="' + attr(profileName()) + ' home">' + BRAND_SVG + '</a><button class="icon-btn" type="button" data-close-menu aria-label="Close menu">' + ICONS.close + '</button></div>' +
    '<div class="mobile-menu__scroll"><nav class="mobile-menu__nav" aria-label="Mobile">' + mobileNav + '</nav>' +
    '<div class="mobile-menu__foot">' +
    '<a class="mobile-menu__action" href="account.html" data-account-link>' + ICONS.user + '<span data-account-label="mobile">Sign in</span></a>' +
    '<a class="mobile-menu__action" href="track.html">' + ICONS.truck + '<span>Track order</span></a>' +
    '<button class="mobile-menu__action" type="button" data-open-wishlist>' + ICONS.heart + '<span>Wishlist</span><span class="mobile-menu__count" data-menu-wishlist-count>0</span></button>' +
    '<a class="mobile-menu__action" href="cart.html">' + ICONS.bag + '<span>Your bag</span><span class="mobile-menu__count" data-menu-cart-count>0</span></a>' +
    '<p class="mobile-menu__note">Secure payments by Razorpay when online checkout is enabled.</p>' +
    '</div></div></div>';
}

/* ------------------------------- footer ---------------------------------- */
function renderFooter() {
  const p = profile();
  const socials = p.socials || {};
  const contactBits = [];
  if (p.support_email) contactBits.push('<li><a href="mailto:' + attr(p.support_email) + '">' + esc(p.support_email) + '</a></li>');
  if (p.support_phone) contactBits.push('<li><a href="tel:' + attr(String(p.support_phone).replace(/[^\d+]/g, '')) + '">' + esc(p.support_phone) + '</a></li>');
  if (p.business_address) contactBits.push('<li>' + esc(p.business_address) + '</li>');
  if (p.support_hours) contactBits.push('<li>' + esc(p.support_hours) + '</li>');
  const socialLinks = [];
  if (socials.instagram) socialLinks.push('<a href="' + attr(socials.instagram) + '" target="_blank" rel="noopener noreferrer" aria-label="Instagram">' + ICONS.instagram + '</a>');
  if (socials.pinterest) socialLinks.push('<a href="' + attr(socials.pinterest) + '" target="_blank" rel="noopener noreferrer" aria-label="Pinterest">' + ICONS.pinterest + '</a>');
  if (socials.whatsapp) socialLinks.push('<a href="' + attr(socials.whatsapp) + '" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp">' + ICONS.mail + '</a>');
  const cats = (Store.categories.length ? Store.categories : DEFAULT_CATS).slice(0, 5);
  const pay = Store.paymentsEnabled();
  const payLabel = pay ? (Store.setting('checkout.test_mode', true) ? 'Payments in test mode' : 'Secure payments by Razorpay') : 'Online checkout coming soon';
  return '<footer class="site-footer"><div class="container">' +
    '<div class="footer-top">' +
    '<div class="footer-brand"><a class="brand" href="index.html" aria-label="' + attr(profileName()) + ' home">' + BRAND_SVG + '</a>' +
    '<p class="footer-tagline">' + esc(p.tagline || 'Menswear essentials, honestly priced.') + '</p>' +
    (contactBits.length ? '<ul class="footer-contact">' + contactBits.join('') + '</ul>' : '') +
    (p.legal_name || p.gstin ? '<div class="footer-meta">' + (p.legal_name ? '<span>' + esc(p.legal_name) + '</span>' : '') + (p.gstin ? '<span>GSTIN ' + esc(p.gstin) + '</span>' : '') + '</div>' : '') +
    (socialLinks.length ? '<div class="footer-social">' + socialLinks.join('') + '</div>' : '') +
    '</div>' +
    '<nav class="footer-cols" aria-label="Footer">' +
    '<div class="footer-col"><h2>Shop</h2><ul>' +
    '<li><a href="shop.html">Shop all</a></li><li><a href="shop.html?sort=newest&new=1">New arrivals</a></li>' +
    cats.map((c) => '<li><a href="shop.html?category=' + encodeURIComponent(c.slug) + '">' + esc(c.name) + '</a></li>').join('') +
    '<li><a href="shop.html?sort=popular">Best sellers</a></li></ul></div>' +
    '<div class="footer-col"><h2>Help</h2><ul>' +
    '<li><button type="button" data-open-size-guide>Size guide</button></li>' +
    '<li><a href="track.html">Track order</a></li><li><a href="faq.html">FAQs</a></li>' +
    '<li><a href="contact.html">Contact</a></li><li><a href="shipping-policy.html">Shipping</a></li><li><a href="returns-policy.html">Returns &amp; refunds</a></li></ul></div>' +
    '<div class="footer-col"><h2>Company</h2><ul>' +
    '<li><a href="about.html">Our story</a></li><li><a href="shop.html">The collection</a></li>' +
    '<li><a href="wishlist.html">Your wishlist</a></li><li><a href="account.html" data-account-footer>Sign in</a></li></ul></div>' +
    '<div class="footer-col"><h2>Legal</h2><ul>' +
    '<li><a href="privacy.html">Privacy policy</a></li><li><a href="terms.html">Terms &amp; conditions</a></li>' +
    '<li><a href="shipping-policy.html">Shipping policy</a></li><li><a href="returns-policy.html">Returns &amp; refunds</a></li><li><a href="cancellation-policy.html">Cancellation policy</a></li></ul></div>' +
    '</nav></div>' +
    '<svg class="footer-wordmark" viewBox="0 0 1200 103.4" aria-hidden="true" focusable="false"><text x="600" y="100" text-anchor="middle">ASHCOLLECTION</text></svg>' +
    '<div class="footer-bottom"><p>© <span data-year>2026</span> ' + esc(profileName()) + '. All rights reserved.</p>' +
    '<div class="footer-bottom__links"><a href="shop.html">Shop</a><a href="privacy.html">Privacy</a><a href="terms.html">Terms</a>' +
    '<span class="footer-promise">' + ICONS.shield + ' ' + esc(payLabel) + '</span></div></div>' +
    '</div></footer>';
}

/* --------------------------- offer slider (home) -------------------------- */
function initOfferSlider() {
  const slider = $('[data-offer-slider]');
  if (!slider) return;
  const track = $('[data-offer-track]', slider);
  const slides = $$('.offer-slide', track);
  const dots = $$('[data-offer-dot]', slider);
  if (slides.length < 2) { slider.classList.add('is-single'); return; }
  let index = 0; let paused = false; let timer = null;
  function go(i) {
    index = (i + slides.length) % slides.length;
    track.style.transform = 'translateX(-' + (index * 100) + '%)';
    dots.forEach((d, di) => { if (di === index) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
  }
  function start() { stop(); if (!paused) timer = setInterval(() => go(index + 1), 5200); }
  function stop() { if (timer) clearInterval(timer); timer = null; }
  $('[data-offer-prev]', slider)?.addEventListener('click', () => { go(index - 1); start(); });
  $('[data-offer-next]', slider)?.addEventListener('click', () => { go(index + 1); start(); });
  dots.forEach((d) => d.addEventListener('click', () => { go(Number(d.dataset.offerDot)); start(); }));
  $('[data-offer-toggle]', slider)?.addEventListener('click', (e) => {
    paused = !paused; slider.classList.toggle('is-paused', paused);
    e.currentTarget.setAttribute('aria-pressed', String(paused));
    e.currentTarget.setAttribute('aria-label', paused ? 'Play announcements' : 'Pause announcements');
    if (paused) stop(); else start();
  });
  slider.addEventListener('mouseenter', stop); slider.addEventListener('mouseleave', start);
  slider.addEventListener('focusin', stop); slider.addEventListener('focusout', start);
  start();
}

/* --------------------------------- modals --------------------------------- */
let modalEl = null; let modalPanel = null; let lastFocus = null;
function ensureModal() {
  if (modalEl) return modalEl;
  modalEl = document.createElement('div');
  modalEl.id = 'ashModal'; modalEl.className = 'modal'; modalEl.hidden = true;
  modalEl.innerHTML = '<div class="modal__backdrop" data-close-modal></div>' +
    '<div class="modal__panel" role="dialog" aria-modal="true" aria-labelledby="ashModalTitle" tabindex="-1">' +
    '<button class="icon-btn modal__close" type="button" data-close-modal aria-label="Close dialog">' + ICONS.close + '</button>' +
    '<p class="eyebrow modal__eyebrow" data-modal-eyebrow hidden></p>' +
    '<h2 class="modal__title" id="ashModalTitle" data-modal-title></h2>' +
    '<div class="modal__content" data-modal-content></div></div>';
  document.body.appendChild(modalEl);
  modalPanel = $('.modal__panel', modalEl);
  modalEl.addEventListener('mousedown', (e) => { if (e.target === modalEl || e.target.classList.contains('modal__backdrop')) closeModal(); });
  return modalEl;
}
export function openModal({ title, eyebrow, content, onReady }) {
  ensureModal();
  if (!modalEl.hidden) lastFocus = lastFocus || document.activeElement;
  else lastFocus = document.activeElement;
  $('[data-modal-title]', modalEl).textContent = title || '';
  const eye = $('[data-modal-eyebrow]', modalEl);
  eye.textContent = eyebrow || ''; eye.hidden = !eyebrow;
  const body = $('[data-modal-content]', modalEl);
  body.innerHTML = content || '';
  modalEl.hidden = false;
  document.documentElement.style.overflow = 'hidden';
  wirePasswordToggles(body);
  modalPanel.focus();
  if (onReady) onReady(body, modalEl);
}
export function closeModal() {
  if (!modalEl || modalEl.hidden) return;
  modalEl.hidden = true; modalEl.classList.remove('modal--wide');
  document.documentElement.style.overflow = '';
  if (lastFocus && document.contains(lastFocus)) { try { lastFocus.focus(); } catch { /* ignore */ } }
  lastFocus = null;
}
function trapFocus(container, event) {
  if (!container) return;
  const focusables = $$('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', container).filter((el) => el.offsetParent !== null);
  if (!focusables.length) { event.preventDefault(); container.focus(); return; }
  const first = focusables[0]; const last = focusables[focusables.length - 1];
  if (event.shiftKey && (document.activeElement === first || document.activeElement === container)) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}

/* ------------------------------- size guide ------------------------------- */
function sizeGuideHtml(product, categorySlug) {
  const guides = Store.setting('content.size_guides', []);
  const list = Array.isArray(guides) ? guides : [];
  const guide = list.find((g) => g && (g.category_slug === categorySlug || g.category === categorySlug || (product && g.product_id === product.id)));
  if (!guide || !Array.isArray(guide.columns) || !guide.columns.length || !Array.isArray(guide.rows) || !guide.rows.length) {
    return '<p class="modal-muted">A size chart has not been published yet. Please contact customer care for measurements before ordering.</p>';
  }
  return '<p class="modal-muted">' + esc(guide.note || 'Measurements are in centimetres unless stated otherwise.') + '</p>' +
    '<div class="table-wrap"><table class="size-table"><thead><tr>' + guide.columns.map((c) => '<th scope="col">' + esc(c) + '</th>').join('') + '</tr></thead><tbody>' +
    guide.rows.map((r) => '<tr>' + (Array.isArray(r) ? r : guide.columns.map((c) => r[c])).map((cell, i) => i === 0 ? '<th scope="row">' + esc(cell) + '</th>' : '<td>' + esc(cell) + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
}
export function openSizeGuide(product, categorySlug) {
  openModal({ title: 'Size guide', eyebrow: 'Find your fit', content: '<div class="modal-copy">' + sizeGuideHtml(product, categorySlug) + '</div>' + (product ? '<p class="modal-note"><a href="' + attr(productPath(product)) + '">Back to ' + esc(product.name) + '</a></p>' : '') });
}

/* ------------------------------- wishlist --------------------------------- */
export async function openWishlist() {
  openModal({ title: 'Your wishlist', eyebrow: 'Saved pieces', content: loadingBlock('Loading your wishlist…') });
  const body = $('[data-modal-content]', modalEl);
  const ids = Store.wishlist.slice(0, 50);
  let products = [];
  try { products = (await Promise.all(ids.map((id) => Store.api.getProduct(id).catch(() => null)))).filter(Boolean).map((r) => normalizeProduct(r)); } catch { products = []; }
  if (!Store.wishlist.length) {
    body.innerHTML = emptyState(ICONS.heart, 'Your wishlist is empty.', 'Tap the heart on any piece to save it here.', '<a class="btn btn--dark" href="shop.html">Shop the collection</a>');
    return;
  }
  if (!products.length) {
    body.innerHTML = '<p class="modal-muted">Saved pieces are no longer available.</p><div class="modal-actions"><a class="btn btn--dark btn--sm" href="shop.html">Shop the collection</a></div>';
    return;
  }
  body.innerHTML = '<div class="wishlist">' + products.map((p) => {
    const href = productPath(p); const img = p.primary_image;
    return '<div class="wishlist-item"><a class="wishlist-item__link" href="' + attr(href) + '"><span class="wishlist-item__media">' + picture(img?.url, { alt: img?.alt_text || p.name }) + '</span>' +
      '<span class="wishlist-item__body"><strong>' + esc(p.name) + '</strong><span>' + money(p.price_paise) + (p.in_stock ? '' : ' · Out of stock') + '</span></span></a>' +
      '<button type="button" class="wishlist-item__remove" data-wishlist-remove="' + attr(p.id) + '" aria-label="Remove ' + attr(p.name) + ' from wishlist">' + ICONS.close + '</button></div>';
  }).join('') + '</div>' +
    '<p class="modal-note">' + (Store.user ? 'Your wishlist is saved to your account and synced across devices.' : 'Your wishlist is saved in this browser. <a href="login.html">Sign in</a> to keep it across devices.') + '</p>' +
    '<div class="modal-actions"><a class="btn btn--dark btn--sm" href="shop.html">Continue shopping</a><a class="btn btn--light btn--sm" href="wishlist.html">Open wishlist page</a></div>';
}

/* ------------------------------- quick add -------------------------------- */
async function openQuickAdd(productId) {
  let product = null;
  try { product = normalizeProduct(await Store.api.getProduct(productId)); } catch { /* ignore */ }
  if (!product || !product.variants.length) { toast('This piece is not available right now.', { error: true }); return; }
  const firstColor = product.colors.find((c) => c.variants.some((v) => v.stock > 0))?.name || product.colors[0].name;
  const state = { color: firstColor, size: null, qty: 1 };
  const img = product.primary_image;
  const content = '<div class="quick-add">' +
    '<div class="quick-add__media">' + picture(img?.url, { alt: img?.alt_text || product.name }) + '</div>' +
    '<div class="quick-add__body"><p class="eyebrow">' + esc(product.category?.name || '') + '</p><h3 class="quick-add__name">' + esc(product.name) + '</h3>' +
    '<p class="quick-add__price">' + money(product.price_paise) + '</p>' +
    '<div class="option-block"><div class="option-head"><span class="option-label">Colour: <span data-qa-color>' + esc(state.color) + '</span></span></div><div class="color-swatches" data-qa-colors>' +
    product.colors.map((c) => '<button type="button" class="color-swatch' + (c.name === state.color ? ' is-active' : '') + '" data-qa-color-btn="' + attr(c.name) + '" aria-label="Colour ' + attr(c.name) + '" aria-pressed="' + (c.name === state.color) + '" style="--swatch:' + attr(c.hex) + '"><span></span></button>').join('') +
    '</div></div>' +
    '<div class="option-block"><div class="option-head"><span class="option-label">Size</span><button type="button" class="text-link" data-open-size-guide-inline>Size guide</button></div><div class="size-grid size-grid--compact" data-qa-sizes></div></div>' +
    '<div class="field-error" data-qa-error role="alert" hidden></div>' +
    '<button type="button" class="btn btn--dark btn--block" data-qa-add>ADD TO BAG</button>' +
    '<a class="quick-add__link" href="' + attr(productPath(product)) + '">View full details ' + ICONS.arrow + '</a>' +
    '</div></div>';
  openModal({ title: 'Quick add', content, onReady(body) {
    const renderSizes = () => {
      const color = product.colors.find((c) => c.name === state.color);
      $('[data-qa-color]', body).textContent = state.color;
      const validSizes = color ? color.variants.map((v) => v.size) : [];
      if (!validSizes.includes(state.size)) state.size = null;
      $('[data-qa-sizes]', body).innerHTML = validSizes.map((sz) => {
        const v = color.variants.find((x) => x.size === sz); const out = !v || v.stock <= 0;
        return '<button type="button" class="size-btn' + (state.size === sz ? ' is-active' : '') + '" data-qa-size="' + attr(sz) + '" aria-pressed="' + (state.size === sz) + '"' + (out ? ' disabled aria-label="Size ' + attr(sz) + ' out of stock"' : '') + '>' + esc(sz) + '</button>';
      }).join('');
    };
    renderSizes();
    body.addEventListener('click', (e) => {
      const cb = e.target.closest('[data-qa-color-btn]');
      if (cb) { state.color = cb.dataset.qaColorBtn; $$('[data-qa-color-btn]', body).forEach((b) => { const on = b === cb; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); }); renderSizes(); return; }
      const sb = e.target.closest('[data-qa-size]');
      if (sb && !sb.disabled) { state.size = sb.dataset.qaSize; $$('[data-qa-size]', body).forEach((b) => { const on = b === sb; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); }); return; }
      if (e.target.closest('[data-open-size-guide-inline]')) { openSizeGuide(product, product.category?.slug); return; }
      const add = e.target.closest('[data-qa-add]');
      if (add) {
        const err = $('[data-qa-error]', body);
        if (!state.size) { err.textContent = 'Please choose a size.'; err.hidden = false; return; }
        const v = product.variants.find((x) => x.color === state.color && x.size === state.size);
        if (!v || v.stock <= 0) { err.textContent = 'That size is out of stock.'; err.hidden = false; return; }
        Store.addToCart(v.id, state.qty || 1);
        closeModal();
        toast('Added to your bag.', { href: 'cart.html', label: 'VIEW BAG' });
      }
    });
  } });
}

/* ------------------------------- search ----------------------------------- */
let searchEl = null; let searchReturnFocus = null;
function ensureSearch() {
  if (searchEl) return searchEl;
  searchEl = document.createElement('div');
  searchEl.className = 'search-overlay'; searchEl.hidden = true; searchEl.setAttribute('role', 'dialog'); searchEl.setAttribute('aria-modal', 'true'); searchEl.setAttribute('aria-label', 'Search products');
  searchEl.innerHTML = '<div class="search-top"><div class="search-top__inner">' +
    '<a class="brand search-brand" href="index.html" aria-label="' + attr(profileName()) + ' home">' + BRAND_SVG + '</a>' +
    '<form class="search-form" role="search" data-search-form><span class="search-form__icon">' + ICONS.search + '</span>' +
    '<label class="sr-only" for="searchInput">Search products</label><input id="searchInput" name="q" type="search" placeholder="Search tees, shirts, denim…" autocomplete="off" maxlength="80">' +
    '<button class="search-submit" type="submit">SEARCH</button></form>' +
    '<button class="icon-btn" type="button" data-close-search aria-label="Close search">' + ICONS.close + '</button>' +
    '</div></div><div class="search-body"><div class="search-body__inner" data-search-body></div></div>';
  document.body.appendChild(searchEl);
  const input = $('input', searchEl);
  const body = $('[data-search-body]', searchEl);
  let seq = 0;
  const run = debounce(async () => {
    const q = input.value.trim(); const mine = ++seq;
    if (!q) { renderSearchIntro(body); return; }
    body.innerHTML = '<p class="search-summary">Searching…</p>';
    let items = [];
    try { items = (await Store.api.listProducts({ q })).items.map((r) => normalizeProduct(r)).slice(0, 8); } catch { items = []; }
    if (mine !== seq) return;
    if (!items.length) {
      body.innerHTML = '<p class="search-summary">Results for “' + esc(q) + '”</p><div class="search-results"><div class="search-empty"><strong>No pieces matched “' + esc(q) + '”.</strong><p class="search-empty__hint">Try a different word, or browse the full collection.</p></div></div><a class="search-viewall" href="shop.html">Browse the collection ' + ICONS.arrow + '</a>';
      return;
    }
    body.innerHTML = '<p class="search-summary">' + items.length + ' result' + (items.length === 1 ? '' : 's') + ' for “' + esc(q) + '”</p><div class="search-results">' +
      items.map((p) => { const im = p.primary_image; return '<a class="search-result" href="' + attr(productPath(p)) + '"><span class="search-result__media">' + picture(im?.url, { alt: im?.alt_text || p.name }) + '</span><span class="search-result__body"><span class="search-result__cat">' + esc(p.category?.name || '') + '</span><span class="search-result__name">' + esc(p.name) + '</span><span class="search-result__price">' + money(p.price_paise) + '</span></span><span class="search-result__arrow" aria-hidden="true">→</span></a>'; }).join('') +
      '</div><a class="search-viewall" href="shop.html?q=' + encodeURIComponent(q) + '">View all results for “' + esc(q) + '” ' + ICONS.arrow + '</a>';
  }, 220);
  input.addEventListener('input', run);
  $('[data-search-form]', searchEl).addEventListener('submit', (e) => {
    e.preventDefault(); const q = input.value.trim(); if (!q) { input.focus(); return; }
    window.location.href = 'shop.html?q=' + encodeURIComponent(q);
  });
  searchEl.addEventListener('click', (e) => { const chip = e.target.closest('[data-search-chip]'); if (chip) { input.value = chip.dataset.searchChip; input.focus(); run(); } });
  return searchEl;
}
function renderSearchIntro(body) {
  const cats = Store.categories.length ? Store.categories : DEFAULT_CATS;
  body.innerHTML = '<div class="search-intro"><div><p class="eyebrow">Search</p><h2>What are you looking for?</h2></div></div>' +
    '<div class="search-trending"><span class="eyebrow">Browse categories</span><div class="search-chips">' +
    cats.map((c) => '<button type="button" class="chip" data-search-chip="' + attr(c.name) + '">' + esc(c.name) + '</button>').join('') + '</div></div>' +
    '<p class="search-empty__hint" style="margin-top:18px;color:var(--muted);font-size:13px">Search by product name, category, SKU or description.</p>';
}
function openSearch() {
  ensureSearch(); searchReturnFocus = document.activeElement;
  searchEl.hidden = false; document.documentElement.style.overflow = 'hidden';
  const input = $('input', searchEl); renderSearchIntro($('[data-search-body]', searchEl)); input.value = '';
  setTimeout(() => input.focus(), 30);
}
function closeSearch() {
  if (!searchEl || searchEl.hidden) return;
  searchEl.hidden = true; document.documentElement.style.overflow = '';
  if (searchReturnFocus && document.contains(searchReturnFocus)) searchReturnFocus.focus();
}
function isSearchOpen() { return searchEl && !searchEl.hidden; }

/* --------------------------------- shell ---------------------------------- */
export async function initShell(active) {
  const page = document.body.dataset.page || '';
  const headerHost = $('[data-ash-header]'); const footerHost = $('[data-ash-footer]');
  if (headerHost) {
    const auto = page === 'home' ? 'home' : (page === 'shop' || page === 'product') ? 'shop' : page === 'about' ? 'about' : page === 'contact' ? 'contact' : '';
    headerHost.innerHTML = renderHeader(active || auto);
  }
  if (footerHost) footerHost.innerHTML = renderFooter();
  $$('[data-year]').forEach((n) => { n.textContent = String(new Date().getFullYear()); });
  Store.updateHeaderCounts();
  Store.on('cart', () => Store.updateHeaderCounts());
  Store.on('wishlist', () => Store.updateHeaderCounts());
  Store.on('auth', () => { Store.updateHeaderCounts(); Store.markWishlistButtons(); });
  initOfferSlider();

  const header = $('[data-site-header]');
  const onScroll = () => { if (header) header.classList.toggle('is-scrolled', window.scrollY > (header.classList.contains('site-header--overlay') ? 24 : 8)); };
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  const mobile = $('#mobileMenu');
  function setMenu(open) {
    if (!mobile) return;
    mobile.hidden = !open;
    const toggle = $('[data-menu-toggle]'); if (toggle) { toggle.setAttribute('aria-expanded', String(open)); toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); }
    document.documentElement.style.overflow = open ? 'hidden' : (modalEl && !modalEl.hidden) || isSearchOpen() ? 'hidden' : '';
    if (open) { const first = $('a,button', mobile); if (first) first.focus(); }
  }

  document.addEventListener('click', async (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-menu-toggle]')) { setMenu(Boolean(mobile && mobile.hidden)); return; }
    if (t.closest('[data-close-menu]')) { setMenu(false); return; }
    if (t.closest('[data-open-search]')) { e.preventDefault(); setMenu(false); openSearch(); return; }
    if (t.closest('[data-close-search]')) { closeSearch(); return; }
    if (t.closest('[data-open-wishlist]')) { e.preventDefault(); setMenu(false); openWishlist(); return; }
    if (t.closest('[data-open-size-guide]')) { e.preventDefault(); openSizeGuide(null, null); return; }
    if (t.closest('[data-close-modal]')) { closeModal(); return; }
    const wish = t.closest('[data-wishlist]');
    if (wish) { e.preventDefault(); await Store.toggleWishlist(wish.getAttribute('data-wishlist')); Store.markWishlistButtons(); return; }
    const wrem = t.closest('[data-wishlist-remove]');
    if (wrem) { await Store.toggleWishlist(wrem.getAttribute('data-wishlist-remove')); openWishlist(); return; }
    const qa = t.closest('[data-quick-add]');
    if (qa) { e.preventDefault(); openQuickAdd(qa.getAttribute('data-quick-add')); return; }
    const link = t.closest('a[href]');
    if (link && mobile && !mobile.hidden && link.closest('#mobileMenu') && !link.hasAttribute('data-open-wishlist')) setMenu(false);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (modalEl && !modalEl.hidden) closeModal();
      else if (isSearchOpen()) closeSearch();
      else if (mobile && !mobile.hidden) { setMenu(false); $('[data-menu-toggle]')?.focus(); }
    }
    if (e.key === 'Tab') {
      if (modalEl && !modalEl.hidden) trapFocus(modalPanel, e);
      else if (isSearchOpen()) trapFocus(searchEl, e);
      else if (mobile && !mobile.hidden) trapFocus(mobile, e);
    }
  });

  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-newsletter-form]');
    if (!form) return;
    e.preventDefault();
    const input = $('input[type="email"]', form); const email = (input.value || '').trim().toLowerCase();
    const err = $('[data-newsletter-error]', form); const ok = $('[data-newsletter-success]', form);
    const showErr = (msg) => { if (err) { err.textContent = msg; err.hidden = false; } if (input) input.setAttribute('aria-invalid', 'true'); if (ok) ok.hidden = true; };
    if (!EMAIL_RE.test(email)) { showErr('Enter a valid email address.'); input.focus(); return; }
    if (err) err.hidden = true; input.setAttribute('aria-invalid', 'false');
    const btn = $('button[type="submit"]', form); if (btn) btn.disabled = true;
    try {
      const res = await Store.api.subscribeNewsletter(email);
      if (!res || !res.ok) throw new Error(res?.error || 'Could not subscribe right now.');
      form.reset();
      if (ok) { ok.hidden = false; ok.textContent = 'You’re on the list. Watch your inbox for the next drop.'; }
    } catch (ex) { showErr(ex.message || 'Could not subscribe right now.'); }
    finally { if (btn) btn.disabled = false; }
  });
}

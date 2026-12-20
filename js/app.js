/* Ashcollection — shared storefront state, storage and templates. Frontend only. */
(function () {
  'use strict';

  const DATA = window.ASH_DATA || { products: [], categories: {}, homeNewArrivals: [] };
  const PRODUCTS = DATA.products;
  const CATEGORIES = DATA.categories;
  const FREE_SHIPPING_AT = 999;
  const SHIPPING_FEE = 79;
  const MAX_QTY = 10;

  const KEYS = {
    cart: 'ash.cart.v1',
    wishlist: 'ash.wishlist.v1',
    newsletter: 'ash.newsletter.v1',
    checkoutDraft: 'ash.checkoutDraft.v1',
    lastOrder: 'ash.lastOrder.v1',
    accounts: 'ash.accounts.v1',
    session: 'ash.session.v1',
    orders: 'ash.orders.v1'
  };

  /* Intrinsic image dimensions - [width, height] per source. Images live at the repository root. */
  const IMAGE_META = {
    'detail-cargo': [[320, 376], [640, 753], [960, 1129]],
    'detail-casual-shirt': [[320, 403], [640, 805], [960, 1208]],
    'detail-graphic-tee': [[320, 407], [640, 815], [960, 1222]],
    'detail-jeans': [[320, 378], [640, 756], [960, 1135]],
    'detail-overshirt': [[320, 407], [640, 815], [960, 1222]],
    'detail-printed-shirt': [[320, 413], [640, 826], [960, 1238]],
    'detail-wide-leg-trousers': [[320, 417], [640, 833], [960, 1250]],
    'hero-editorial': [[480, 600], [800, 1000], [1200, 1500], [1400, 1750]],
    'product-black-tee-flat': [[320, 448], [640, 896], [960, 1344]],
    'product-cargo-pants': [[320, 480], [640, 960], [960, 1440]],
    'product-cargo-pants-black': [[320, 367], [640, 733], [960, 1100]],
    'product-casual-shirt-navy': [[320, 480], [640, 960], [960, 1440]],
    'product-essential-black-tee': [[320, 480], [640, 960], [960, 1440]],
    'product-minimal-white-tee': [[320, 397], [640, 794], [960, 1192]],
    'product-oversized-graphic-tee': [[320, 480], [640, 960], [960, 1440]],
    'product-printed-shirt': [[320, 427], [640, 853], [960, 1280]],
    'product-utility-jeans-detail': [[320, 400], [640, 800], [712, 890]],
    'product-utility-overshirt': [[320, 480], [640, 960], [960, 1440]],
    'product-white-tee-flat': [[320, 213], [640, 427], [960, 640]],
    'product-wide-leg-trousers': [[320, 411], [640, 822], [960, 1234]],
    'promo-editorial': [[480, 720], [800, 1200], [1067, 1600]]
  };

  const CARD_SIZES = '(min-width: 1360px) 320px, (min-width: 1100px) 24vw, (min-width: 700px) 31vw, 48vw';

  const memory = {};
  const numberFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
  const reducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.prototype.slice.call((root || document).querySelectorAll(selector));

  const icons = {
    search: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-4-4"></path></svg>',
    user: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"></path></svg>',
    bag: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 8h14l-1 13H6L5 8z"></path><path d="M9 8V6a3 3 0 0 1 6 0v2"></path></svg>',
    menu: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 7h18M3 12h18M3 17h18"></path></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 5l14 14M19 5L5 19"></path></svg>',
    heart: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8z"></path></svg>',
    arrow: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 12h16M14 6l6 6-6 6"></path></svg>',
    arrowLeft: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 12H4M10 6l-6 6 6 6"></path></svg>',
    arrowRight: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 12h16M14 6l6 6-6 6"></path></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12l4.5 4.5L19 7"></path></svg>',
    minus: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12h14"></path></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"></path></svg>'
  };

  /* Vector wordmark used by JS-generated overlays. */
  const brandSvg = '<svg class="brand__svg" viewBox="0 0 106 42" aria-hidden="true" focusable="false"><text class="brand__ash" x="0" y="32" textLength="93" lengthAdjust="spacingAndGlyphs">ASH</text><rect class="brand__dot" x="97.5" y="22.5" width="6.5" height="6.5"></rect><text class="brand__collection" x="0" y="41" textLength="104" lengthAdjust="spacing">COLLECTION</text></svg>';

  function readStore(key, fallback, session) {
    try {
      const store = session ? window.sessionStorage : window.localStorage;
      const raw = store.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (error) {
      return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : fallback;
    }
  }

  function writeStore(key, value, session) {
    memory[key] = value;
    try {
      const store = session ? window.sessionStorage : window.localStorage;
      store.setItem(key, JSON.stringify(value));
    } catch (error) {
      /* Memory fallback keeps the current session usable. */
    }
  }

  function removeStore(key, session) {
    delete memory[key];
    try {
      const store = session ? window.sessionStorage : window.localStorage;
      store.removeItem(key);
    } catch (error) {
      /* Ignore storage restrictions. */
    }
  }

  function getCurrentUser() { return null; }
  function updateAccountUI() {}
  function signUp() { return Promise.resolve({ ok: false }); }
  function signIn() { return Promise.resolve({ ok: false }); }
  function signOut() {}
  function updateAccountProfile() { return false; }
  function addAccountOrder() { return null; }
  function getAccountOrders() { return []; }

  function money(value) {
    return '\u20B9' + numberFormatter.format(Number(value) || 0);
  }

  function discountPct(product) {
    if (!product || !product.mrp || product.mrp <= product.price) return 0;
    return Math.round((1 - product.price / product.mrp) * 100);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[character];
    });
  }

  function getProduct(id) {
    return PRODUCTS.find(function (product) { return product.id === id; }) || null;
  }

  function availableStock(product, size, color) {
    const variant = (product.variants || []).find(function (v) {
      return v.size === size && v.color === color;
    });
    return variant ? Math.max(0, variant.stock) : 0;
  }

  function categoryLabel(category) {
    return (CATEGORIES[category] && CATEGORIES[category].label) || category;
  }

  function ready(callback) {
    /* Page scripts sit at the end of <body>: initialise as soon as the parsed body exists,
       before the browser can paint an empty grid or an un-hydrated product view. */
    if (document.readyState === 'loading' && !document.body) {
      document.addEventListener('DOMContentLoaded', callback, { once: true });
    } else {
      callback();
    }
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, Number(value) || min));
  }

  function endBoot() {
    document.documentElement.classList.remove('is-booting');
  }

  function setActiveNav(key) {
    $$('.main-nav a, .mobile-menu [data-nav]').forEach(function (link) {
      const active = link.getAttribute('data-nav') === key;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  /* ---------- Responsive pictures ---------- */

  function imageBase(src) {
    const file = String(src || '').split('/').pop().replace(/\.(jpe?g|png|webp)$/i, '');
    return file.replace(/-\d+$/, '');
  }

  function picture(src, options) {
    const opts = options || {};
    const base = imageBase(src);
    const meta = IMAGE_META[base];
    const alt = opts.alt == null ? '' : String(opts.alt);
    const loading = opts.eager ? 'eager' : 'lazy';
    const decoding = opts.eager ? 'sync' : 'async';
    const fetchPriority = opts.fetchPriority ? ' fetchpriority="' + escapeHtml(opts.fetchPriority) + '"' : '';
    const className = opts.className ? ' class="' + escapeHtml(opts.className) + '"' : '';
    /* Originals live at the repository root; <picture> is kept as the styling wrapper. */
    const file = meta && meta.length ? base + '.jpg' : String(src);
    const size = meta && meta.length ? ' width="' + meta[meta.length - 1][0] + '" height="' + meta[meta.length - 1][1] + '"' : '';
    return [
      '<picture>',
      '<img src="' + escapeHtml(file) + '" alt="' + escapeHtml(alt) + '"' + size + className + ' loading="' + loading + '" decoding="' + decoding + '"' + fetchPriority + '>',
      '</picture>'
    ].join('');
  }

  /* ---------- Cart / wishlist state ---------- */

  let cart = readStore(KEYS.cart, []);
  if (!Array.isArray(cart)) cart = [];
  cart = cart.map(function (item) {
    const product = getProduct(item && item.id);
    if (!product) return null;
    const size = product.sizes.indexOf(item.size) > -1 ? item.size : null;
    if (!size) return null;
    const color = product.colors.find(function (option) { return option.name === item.color; }) || product.colors[0];
    return { id: product.id, size: size, color: color.name, qty: clamp(parseInt(item.qty, 10) || 1, 1, MAX_QTY) };
  }).filter(Boolean);

  let wishlist = readStore(KEYS.wishlist, []);
  if (!Array.isArray(wishlist)) wishlist = [];
  wishlist = wishlist.filter(function (id) { return Boolean(getProduct(id)); });

  function cartCount() {
    return cart.reduce(function (total, item) { return total + item.qty; }, 0);
  }

  function updateHeaderCounts() {
    const count = cartCount();
    $$('[data-home-bag-count]').forEach(function (node) { node.textContent = String(count); });
    $$('[data-cart-count]').forEach(function (node) {
      node.textContent = String(count);
      node.hidden = count === 0;
    });
    $$('[data-menu-cart-count]').forEach(function (node) { node.textContent = String(count); });
    $$('[data-cart-link]').forEach(function (link) {
      link.setAttribute('aria-label', 'Bag, ' + count + (count === 1 ? ' item' : ' items'));
    });
    const saved = wishlist.length;
    $$('[data-wishlist-count]').forEach(function (node) {
      node.textContent = String(saved);
      node.hidden = saved === 0;
    });
    $$('[data-menu-wishlist-count]').forEach(function (node) { node.textContent = String(saved); });
    $$('[data-open-wishlist]').forEach(function (button) {
      button.setAttribute('aria-label', 'Wishlist, ' + saved + (saved === 1 ? ' saved item' : ' saved items'));
    });
  }

  function getCart() {
    return cart;
  }

  function getCartDetails() {
    const items = cart.map(function (item, index) {
      const product = getProduct(item.id);
      if (!product) return null;
      const color = product.colors.find(function (option) { return option.name === item.color; }) || product.colors[0];
      return {
        index: index,
        id: item.id,
        size: item.size,
        color: color.name,
        qty: item.qty,
        product: product,
        image: color.images[0],
        lineTotal: product.price * item.qty,
        lineMrp: product.mrp * item.qty
      };
    }).filter(Boolean);
    const subtotal = items.reduce(function (total, item) { return total + item.lineTotal; }, 0);
    const mrpTotal = items.reduce(function (total, item) { return total + item.lineMrp; }, 0);
    const quantity = items.reduce(function (total, item) { return total + item.qty; }, 0);
    const shipping = items.length === 0 || subtotal >= FREE_SHIPPING_AT ? 0 : SHIPPING_FEE;
    return {
      items: items,
      quantity: quantity,
      subtotal: subtotal,
      savings: Math.max(0, mrpTotal - subtotal),
      shipping: shipping,
      total: subtotal + shipping,
      remainingForFreeShipping: Math.max(0, FREE_SHIPPING_AT - subtotal)
    };
  }

  function announceCartChange() {
    writeStore(KEYS.cart, cart);
    updateHeaderCounts();
    document.dispatchEvent(new CustomEvent('ash:cart-changed'));
  }

  function addToCart(id, size, colorName, qty) {
    const product = getProduct(id);
    if (!product) return null;
    if (product.sizes.indexOf(size) === -1) return null;
    const color = product.colors.find(function (option) { return option.name === colorName; }) || product.colors[0];
    const stock = availableStock(product, size, color.name);
    if (!stock) return null;
    const quantity = clamp(parseInt(qty, 10) || 1, 1, Math.min(MAX_QTY, stock));
    const existing = cart.find(function (item) {
      return item.id === id && item.size === size && item.color === color.name;
    });
    if (existing) {
      existing.qty = clamp(existing.qty + quantity, 1, Math.min(MAX_QTY, stock));
    } else {
      cart.push({ id: id, size: size, color: color.name, qty: quantity });
    }
    announceCartChange();
    return { product: product, color: color, size: size };
  }

  function updateCartQty(index, delta) {
    const item = cart[index];
    if (!item) return false;
    const product = getProduct(item.id);
    const stock = product ? availableStock(product, item.size, item.color) : 0;
    item.qty = clamp(item.qty + delta, 1, Math.max(1, Math.min(MAX_QTY, stock)));
    announceCartChange();
    return true;
  }

  function removeCartItem(index) {
    if (!cart[index]) return false;
    cart.splice(index, 1);
    announceCartChange();
    return true;
  }

  function clearCart() {
    cart = [];
    announceCartChange();
  }

  function refreshWishlistState() {
    wishlist = wishlist.filter(function (id) { return Boolean(getProduct(id)); });
  }

  function isWishlisted(id) {
    return wishlist.indexOf(id) > -1;
  }

  function updateWishlistButtons() {
    $$('[data-wishlist]').forEach(function (button) {
      const product = getProduct(button.getAttribute('data-wishlist'));
      if (!product) return;
      const active = isWishlisted(product.id);
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
      const label = $('[data-wishlist-label]', button);
      if (label) {
        label.textContent = active ? 'SAVED TO WISHLIST' : 'SAVE TO WISHLIST';
        button.removeAttribute('aria-label');
      } else {
        button.setAttribute('aria-label', active ? 'Remove ' + product.name + ' from wishlist' : 'Save ' + product.name + ' to wishlist');
      }
    });
    updateHeaderCounts();
  }

  function toggleWishlist(id) {
    const product = getProduct(id);
    if (!product) return;
    const index = wishlist.indexOf(id);
    if (index > -1) {
      wishlist.splice(index, 1);
      showToast('Removed from your wishlist.');
    } else {
      wishlist.unshift(id);
      showToast('Saved to your wishlist.');
    }
    writeStore(KEYS.wishlist, wishlist);
    updateWishlistButtons();
    document.dispatchEvent(new CustomEvent('ash:wishlist-changed'));
  }

  /* ---------- Templates ---------- */

  function ratingMarkup(product) {
    const rating = Number(product && product.rating);
    const reviews = Number(product && product.reviews);
    if (!rating || rating <= 0) return '';
    const count = reviews > 0 ? '<span class="rating-count">(' + reviews + ')</span>' : '';
    return '<p class="rating-row" aria-label="Rated ' + rating.toFixed(1) + ' out of 5' + (reviews > 0 ? ' from ' + reviews + ' reviews' : '') + '"><span class="stars" aria-hidden="true">\u2605</span><span>' + rating.toFixed(1) + '</span>' + count + '</p>';
  }

  function renderProductCard(product) {
    if (!product) return '';
    const color = product.colors[0];
    const image = color.images[0];
    const discount = discountPct(product);
    const inStock = product.variants.some(function (v) { return v.stock > 0; });
    const badge = product.availabilityKnown === false ? '<span class="badge">Availability unavailable</span>' : !inStock ? '<span class="badge">Out of stock</span>' : product.badge ? '<span class="badge badge--new">' + escapeHtml(product.badge) + '</span>' : '';
    const active = isWishlisted(product.id);
    const href = 'product.html?id=' + encodeURIComponent(product.id);
    return [
      '<article class="product-card">',
      '  <div class="product-media">',
      '    <a class="product-media__link" href="' + href + '" aria-label="View ' + escapeHtml(product.name) + '" tabindex="-1">',
      '      ' + picture(image, { alt: product.name + ' in ' + color.name, sizes: CARD_SIZES }),
      '    </a>',
      badge ? '    <div class="product-badges">' + badge + '</div>' : '',
      '    <button class="wishlist-btn' + (active ? ' is-active' : '') + '" type="button" data-wishlist="' + product.id + '" aria-pressed="' + active + '" aria-label="' + (active ? 'Remove ' : 'Save ') + escapeHtml(product.name) + (active ? ' from' : ' to') + ' wishlist">' + icons.heart + '</button>',
      inStock ? '    <button class="quick-add-btn" type="button" data-quick-add="' + product.id + '" aria-haspopup="dialog">QUICK ADD</button>' : '',
      '  </div>',
      '  <div class="product-info">',
      '    <p class="product-cat">' + escapeHtml(categoryLabel(product.category)) + '</p>',
      '    <h3 class="product-name"><a href="' + href + '">' + escapeHtml(product.name) + '</a></h3>',
      '    <div class="price-row"><span class="price">' + money(product.price) + '</span>' + (discount ? '<span class="mrp">' + money(product.mrp) + '</span><span class="discount">' + discount + '% off</span>' : '') + '</div>',
      ratingMarkup(product),
      '  </div>',
      '</article>'
    ].join('');
  }

  function renderProductGrid(container, products) {
    if (!container) return;
    container.innerHTML = products.map(renderProductCard).join('');
    updateWishlistButtons();
  }

  function ensureToastRegion() {
    let region = $('#ashToasts');
    if (!region) {
      region = document.createElement('div');
      region.id = 'ashToasts';
      region.className = 'toast-region';
      region.setAttribute('aria-live', 'polite');
      region.setAttribute('aria-atomic', 'false');
      document.body.appendChild(region);
    }
    return region;
  }

  function showToast(message, options) {
    const settings = options || {};
    const region = ensureToastRegion();
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    const text = document.createElement('span');
    text.textContent = message;
    toast.appendChild(text);
    if (settings.href && settings.label) {
      const link = document.createElement('a');
      link.href = settings.href;
      link.textContent = settings.label;
      toast.appendChild(link);
    }
    region.appendChild(toast);
    window.setTimeout(function () {
      toast.classList.add('is-leaving');
      window.setTimeout(function () { toast.remove(); }, reducedMotion ? 0 : 220);
    }, settings.duration || 4000);
  }

  window.ASH = {
    products: PRODUCTS,
    categories: CATEGORIES,
    homeNewArrivals: DATA.homeNewArrivals,
    keys: KEYS,
    freeShippingAt: FREE_SHIPPING_AT,
    shippingFee: SHIPPING_FEE,
    maxQty: MAX_QTY,
    reducedMotion: reducedMotion,
    icons: icons,
    brandSvg: brandSvg,
    $: $,
    $$: $$,
    money: money,
    discountPct: discountPct,
    escapeHtml: escapeHtml,
    getProduct: getProduct,
    availableStock: availableStock,
    categoryLabel: categoryLabel,
    picture: picture,
    readLocal: function (key, fallback) { return readStore(key, fallback, false); },
    writeLocal: function (key, value) { writeStore(key, value, false); },
    removeLocal: function (key) { removeStore(key, false); },
    readSession: function (key, fallback) { return readStore(key, fallback, true); },
    writeSession: function (key, value) { writeStore(key, value, true); },
    removeSession: function (key) { removeStore(key, true); },
    getCart: getCart,
    getCartDetails: getCartDetails,
    cartCount: cartCount,
    addToCart: addToCart,
    updateCartQty: updateCartQty,
    removeCartItem: removeCartItem,
    clearCart: clearCart,
    updateHeaderCounts: updateHeaderCounts,
    getWishlist: function () { return wishlist.slice(); },
    isWishlisted: isWishlisted,
    toggleWishlist: toggleWishlist,
    updateWishlistButtons: updateWishlistButtons,
    ratingMarkup: ratingMarkup,
    renderProductCard: renderProductCard,
    renderProductGrid: renderProductGrid,
    showToast: showToast,
    getCurrentUser: getCurrentUser,
    signUp: signUp,
    signIn: signIn,
    signOut: signOut,
    updateAccountUI: updateAccountUI,
    updateAccountProfile: updateAccountProfile,
    addAccountOrder: addAccountOrder,
    getAccountOrders: getAccountOrders,
    ready: ready,
    endBoot: endBoot,
    setActiveNav: setActiveNav,
    clamp: clamp
  };
})();

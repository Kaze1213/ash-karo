/* Shared helpers, formatting, icons and safe templates. */

export class ApiError extends Error {
  constructor(message, code, extra) {
    super(message || 'Something went wrong. Please try again.');
    this.name = 'ApiError';
    this.code = code || 'ERROR';
    this.extra = extra || {};
  }
}

export const $ = (sel, root) => (root || document).querySelector(sel);
export const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

export function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function attr(value) {
  return esc(value).replace(/\n/g, ' ');
}

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
export function money(paise) {
  const n = Number(paise) || 0;
  return '\u20B9' + inr.format(Math.round(n) / 100);
}
/** Plain rupee string (no symbol) for inputs and messages. */
export function rupees(paise) {
  const n = Number(paise) || 0;
  return n % 100 === 0 ? String(n / 100) : (n / 100).toFixed(2);
}
export function toPaise(value) {
  const n = Number(String(value).replace(/[^0-9.]/g, ''));
  if (!isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}
export function discountPct(price, mrp) {
  if (!mrp || mrp <= price) return 0;
  return Math.round((1 - price / mrp) * 100);
}

const DATE_FMT = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const DATETIME_FMT = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
export function formatDate(value) {
  if (!value) return '';
  const d = new Date(value);
  return isNaN(d.getTime()) ? '' : DATE_FMT.format(d);
}
export function formatDateTime(value) {
  if (!value) return '';
  const d = new Date(value);
  return isNaN(d.getTime()) ? '' : DATETIME_FMT.format(d);
}

export function debounce(fn, wait) {
  let t;
  return function (...args) {
    clearTimeout(t);
    t = setTimeout(() => fn.apply(this, args), wait);
  };
}

export function slugify(value) {
  return String(value || '').toLowerCase().trim().replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-');
}

export function queryParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}

export const ICONS = {
  search: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-4-4"></path></svg>',
  user: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"></path></svg>',
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8z"></path></svg>',
  bag: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 8h14l-1 13H6L5 8z"></path><path d="M9 8V6a3 3 0 0 1 6 0v2"></path></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 7h18M3 12h18M3 17h18"></path></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"></path></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 12h16M14 6l6 6-6 6"></path></svg>',
  arrowLeft: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 12H4M10 6l-6 6 6 6"></path></svg>',
  arrowRight: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 12h16M14 6l6 6-6 6"></path></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"></path></svg>',
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12h14"></path></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12l4.5 4.5L19 7"></path></svg>',
  shield: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3l7 3v5c0 4.5-2.9 8.3-7 10-4.1-1.7-7-5.5-7-10V6l7-3z"></path><path d="M9 12l2 2 4-4"></path></svg>',
  refresh: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 12a8 8 0 1 0 3-6.2"></path><path d="M4 4v5h5"></path></svg>',
  truck: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z"></path><circle cx="7" cy="18" r="2"></circle><circle cx="18" cy="18" r="2"></circle></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3l2.6 5.6 6.1.8-4.5 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.3 9.4l6.1-.8z"></path></svg>',
  mail: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3.5" y="5.5" width="17" height="13" rx="1.5"></rect><path d="M4 7l8 6 8-6"></path></svg>',
  instagram: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3.5" y="3.5" width="17" height="17" rx="4.5"></rect><circle cx="12" cy="12" r="4"></circle><circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none"></circle></svg>',
  pinterest: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5"></circle><path d="M10.4 17.2l1.7-6.4M9.6 10.2c.4-1.4 1.6-2.3 3-2.3 1.7 0 2.9 1.1 2.9 2.7 0 1.9-1.1 3.4-2.6 3.4-.9 0-1.5-.6-1.3-1.5"></path></svg>'
};

export const BRAND_SVG = '<svg class="brand__svg" viewBox="0 0 275 42" aria-hidden="true" focusable="false"><text class="brand__ash" x="-1" y="35" textLength="84" lengthAdjust="spacingAndGlyphs">ASH</text><text class="brand__collection" x="93" y="34" textLength="182" lengthAdjust="spacing">COLLECTION &amp; JEANS</text></svg>';

/** <picture> wrapper kept for the existing CSS; no fake fallback images. */
export function picture(url, options = {}) {
  if (!url) return '<span class="img-placeholder" role="img" aria-label="' + attr(options.alt || 'Image coming soon') + '"><span>ASH</span></span>';
  const loading = options.eager ? 'eager' : 'lazy';
  const decoding = options.eager ? 'sync' : 'async';
  const cls = options.className ? ' class="' + attr(options.className) + '"' : '';
  const fp = options.fetchPriority ? ' fetchpriority="' + attr(options.fetchPriority) + '"' : '';
  return '<picture><img src="' + attr(url) + '" alt="' + attr(options.alt || '') + '"' + cls + ' loading="' + loading + '" decoding="' + decoding + '"' + fp + '></picture>';
}

/** Render product/media cards without any rating or invented badge. */
export function normalizeProduct(row, options = {}) {
  if (!row) return null;
  const images = (row.product_images || row.images || []).slice().sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const allVariants = (row.product_variants || row.variants || []).slice().sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const variants = options.includeInactive ? allVariants : allVariants.filter((v) => v.is_active !== false);
  const colors = [];
  for (const v of variants) {
    if (v.is_active === false) continue;
    let c = colors.find((x) => x.name === v.color);
    if (!c) { c = { name: v.color, hex: v.color_hex || '#0c0c0d', variants: [] }; colors.push(c); }
    c.variants.push(v);
  }
  const primaryImage = images.find((i) => i.is_primary) || images[0] || null;
  const active = variants.filter((v) => v.is_active !== false);
  const prices = active.map((v) => v.price_override_paise || row.price_paise).filter(Boolean);
  return {
    ...row,
    department: ['male', 'female', 'kids'].includes(String(row.department || '').toLowerCase()) ? String(row.department).toLowerCase() : 'male',
    category: row.category || row.categories || null,
    images,
    variants,
    all_variants: allVariants,
    colors,
    primary_image: primaryImage,
    price_paise: prices.length ? Math.min(...prices) : row.price_paise,
    mrp_paise: row.mrp_paise,
    total_stock: active.reduce((s, v) => s + (v.stock || 0), 0),
    in_stock: active.some((v) => (v.stock || 0) > 0)
  };
}

/** Images for a colour first, then neutral, then the rest. Always real uploads. */
export function galleryFor(product, colorName) {
  if (!product || !product.images.length) return [];
  const sorted = product.images.slice().sort((a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)) || (a.sort_order ?? 0) - (b.sort_order ?? 0));
  if (!colorName) return sorted;
  const exact = sorted.filter((i) => i.color === colorName);
  const neutral = sorted.filter((i) => !i.color);
  const rest = sorted.filter((i) => i.color && i.color !== colorName);
  return [...exact, ...neutral, ...rest];
}

export function variantFor(product, colorName, size) {
  return product.variants.find((v) => v.color === colorName && v.size === size) || null;
}

export function productPath(product) {
  return 'product.html?slug=' + encodeURIComponent(product.slug || product.id);
}

export function productCard(product) {
  if (!product) return '';
  const image = product.primary_image;
  const pct = discountPct(product.price_paise, product.mrp_paise);
  const badges = [];
  if (product.is_new) badges.push('<span class="badge badge--new">NEW</span>');
  if (product.is_featured) badges.push('<span class="badge">FEATURED</span>');
  if (!product.in_stock) badges.push('<span class="badge badge--oos">SOLD OUT</span>');
  const alt = image?.alt_text || (product.name + (product.colors[0] ? ' in ' + product.colors[0].name : ''));
  const href = productPath(product);
  return [
    '<article class="product-card" data-product-id="' + attr(product.id) + '">',
    '  <div class="product-media">',
    '    <a class="product-media__link" href="' + attr(href) + '" aria-label="View ' + attr(product.name) + '" tabindex="-1">' + picture(image?.url, { alt, eager: false }) + '</a>',
    badges.length ? '    <div class="product-badges">' + badges.join('') + '</div>' : '',
    '    <button class="wishlist-btn" type="button" data-wishlist="' + attr(product.id) + '" aria-pressed="false" aria-label="Save ' + attr(product.name) + ' to wishlist">' + ICONS.heart + '</button>',
    product.in_stock ? '    <button class="quick-add-btn" type="button" data-quick-add="' + attr(product.id) + '" aria-haspopup="dialog">QUICK ADD</button>' : '',
    '  </div>',
    '  <div class="product-info">',
    '    <p class="product-cat">' + esc(product.category?.name || '') + '</p>',
    '    <h3 class="product-name"><a href="' + attr(href) + '">' + esc(product.name) + '</a></h3>',
    '    <div class="price-row"><span class="price">' + money(product.price_paise) + '</span>' + (product.mrp_paise > product.price_paise ? '<span class="mrp">' + money(product.mrp_paise) + '</span><span class="discount">' + pct + '% off</span>' : '') + '</div>',
    !product.in_stock ? '    <p class="card-stock-note">Currently out of stock</p>' : '',
    '  </div>',
    '</article>'
  ].join('');
}

export function emptyState(icon, title, text, actionHtml) {
  return '<div class="empty-state"><div class="empty-state__icon">' + (icon || ICONS.search) + '</div><h2>' + esc(title) + '</h2><p>' + esc(text) + '</p>' + (actionHtml || '') + '</div>';
}

export function skeletonCards(count) {
  return Array.from({ length: count || 4 }, () => '<div class="product-card skeleton-card" aria-hidden="true"><div class="product-media skeleton-block"></div><div class="product-info"><span class="skeleton-line" style="width:32%"></span><span class="skeleton-line" style="width:72%"></span><span class="skeleton-line" style="width:44%"></span></div></div>').join('');
}

let toastRegion = null;
export function toast(message, options = {}) {
  if (!toastRegion) {
    toastRegion = document.createElement('div');
    toastRegion.id = 'ashToasts';
    toastRegion.className = 'toast-region';
    toastRegion.setAttribute('aria-live', 'polite');
    toastRegion.setAttribute('aria-atomic', 'false');
    document.body.appendChild(toastRegion);
  }
  const el = document.createElement('div');
  el.className = 'toast' + (options.error ? ' toast--error' : '');
  el.setAttribute('role', options.error ? 'alert' : 'status');
  const span = document.createElement('span');
  span.textContent = message;
  el.appendChild(span);
  if (options.href && options.label) {
    const a = document.createElement('a');
    a.href = options.href; a.textContent = options.label;
    el.appendChild(a);
  }
  toastRegion.appendChild(el);
  setTimeout(() => { el.classList.add('is-leaving'); setTimeout(() => el.remove(), 220); }, options.duration || 4200);
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PHONE_RE = /^[6-9]\d{9}$/;
export const PIN_RE = /^[1-9]\d{5}$/;
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const SKU_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,79}$/;
export const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'
];

export const ORDER_STATUS_LABELS = {
  pending: 'Pending', confirmed: 'Confirmed', processing: 'Processing', packed: 'Packed', shipped: 'Shipped',
  delivered: 'Delivered', cancelled: 'Cancelled', return_requested: 'Return requested', returned: 'Returned',
  refund_pending: 'Refund pending', refunded: 'Refunded'
};
export const PAYMENT_STATUS_LABELS = { pending: 'Pending', paid: 'Paid', partially_refunded: 'Partially refunded', failed: 'Failed', refund_pending: 'Refund pending', refunded: 'Refunded' };

export function statusLabel(status) {
  return ORDER_STATUS_LABELS[status] || String(status || '').replace(/_/g, ' ');
}

/** Safe, small Markdown-subset renderer. Escapes everything before formatting. */
export function renderMarkdown(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  let html = '';
  let inList = false;
  const inline = (s) => esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { if (inList) { html += '</ul>'; inList = false; } continue; }
    if (/^[-*]\s+/.test(line)) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += '<li>' + inline(line.replace(/^[-*]\s+/, '')) + '</li>';
    } else {
      if (inList) { html += '</ul>'; inList = false; }
      if (/^###\s+/.test(line)) html += '<h3>' + inline(line.replace(/^###\s+/, '')) + '</h3>';
      else if (/^##\s+/.test(line)) html += '<h2>' + inline(line.replace(/^##\s+/, '')) + '</h2>';
      else if (/^#\s+/.test(line)) html += '<h2>' + inline(line.replace(/^#\s+/, '')) + '</h2>';
      else html += '<p>' + inline(line) + '</p>';
    }
  }
  if (inList) html += '</ul>';
  return html;
}

export function setFieldError(form, name, message) {
  const field = form.elements[name];
  const node = form.querySelector('[data-error-for="' + name + '"]') || (form.querySelector('#' + name + 'Error'));
  if (field) field.setAttribute('aria-invalid', message ? 'true' : 'false');
  if (node) { node.textContent = message || ''; node.hidden = !message; }
}

export function setFormBusy(form, busy, busyLabel) {
  const buttons = $$('button[type="submit"], button[data-busy]', form);
  buttons.forEach((b) => {
    if (busy) { b.dataset.label = b.innerHTML; b.disabled = true; b.classList.add('is-busy'); if (b === buttons[0] && busyLabel) b.textContent = busyLabel; }
    else if (b.dataset.label) { b.disabled = false; b.innerHTML = b.dataset.label; b.classList.remove('is-busy'); }
  });
}

export function passwordToggle() {
  return '<button type="button" class="pw-toggle" data-pw-toggle aria-label="Show password" aria-pressed="false">SHOW</button>';
}

export function wirePasswordToggles(scope) {
  $$('[data-pw-toggle]', scope).forEach((btn) => {
    if (btn.dataset.wired) return;
    btn.dataset.wired = '1';
    btn.addEventListener('click', () => {
      const input = btn.closest('.pw-wrap, .password-field')?.querySelector('input');
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'HIDE' : 'SHOW';
      btn.setAttribute('aria-pressed', String(show));
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });
}

export function loadingBlock(label) {
  return '<div class="state-block state-block--loading" role="status"><span class="spinner" aria-hidden="true"></span><span>' + esc(label || 'Loadingâ€¦') + '</span></div>';
}

export function errorBlock(message, retryAttr) {
  return '<div class="state-block state-block--error" role="alert">' + ICONS.close + '<div><strong>Something went wrong.</strong><p>' + esc(message || 'Please try again.') + '</p>' + (retryAttr ? '<button class="btn btn--light btn--sm" type="button" ' + retryAttr + '>Try again</button>' : '') + '</div></div>';
}

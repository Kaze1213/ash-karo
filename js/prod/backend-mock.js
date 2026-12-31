/* MOCK / TEST BACKEND — never included in production builds.
   Mirrors the Supabase RPC contract in localStorage so storefront, admin and
   end-to-end tests can run without live credentials. Never use in production.
   window.__ashMock exposes test-only helpers to seed/reset the local database. */
import { ApiError, normalizeProduct } from './util.js';

const DB_KEY = 'ash.mock.db.v1';
const SESSION_KEY = 'ash.mock.session.v1';
const UUID = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); }));
const nowIso = () => new Date().toISOString();
const clone = (v) => JSON.parse(JSON.stringify(v));
const INDIAN_STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[6-9]\d{9}$/;
const PIN_RE = /^[1-9]\d{5}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SKU_RE = /^[A-Z0-9][A-Z0-9_-]{1,49}$/;
const fail = (code, error, extra) => { throw new ApiError(error, code, extra); };

function defaultSettings() {
  return {
    'store.profile': { name: 'Ashcollection', tagline: 'Menswear essentials — tees, shirts, jeans and cargo.', support_email: null, support_phone: null, support_hours: null, business_address: null, legal_name: null, gstin: null, socials: { instagram: null, pinterest: null, whatsapp: null } },
    'home.announcements': [],
    'home.hero': { kicker: 'PREMIUM LOOK. AFFORDABLE PRICES.', title_line1: 'STYLE THAT', title_line2: 'DEFINES YOU', subtitle: 'Everyday essentials. Modern fits. Honest prices.', text: '', image_url: null, image_alt: '', tag: '', primary_cta: { label: 'SHOP NOW', href: 'shop.html' }, secondary_cta: { label: 'NEW ARRIVALS', href: 'shop.html?sort=newest' } },
    'home.sections': { order: ['categories', 'featured', 'new', 'story', 'trust', 'newsletter'], enabled: { categories: true, featured: true, new: true, story: true, trust: true, newsletter: true } },
    'home.story': { eyebrow: '04 / Our story', title: 'THE ASHCOLLECTION EDIT', lead: 'Ashcollection is an online menswear store for tees, shirts, jeans and cargo trousers.', body: 'Each listed product shows its price, available sizes and colours, and current stock. Orders are confirmed after payment is verified, and order updates appear on the Track Order page.', image_url: null, image_alt: '', values: [{ title: 'Clear pricing', text: 'Prices and MRP are shown in Indian rupees on each listed product.' }, { title: 'Size and colour stock', text: 'Availability is tracked per size and colour variant.' }, { title: 'Verified payments', text: 'Payments are verified on our server before an order is confirmed.' }, { title: 'Order updates', text: 'Order status and any courier tracking are shown on the Track Order page.' }], cta_label: 'EXPLORE THE COLLECTION', cta_href: 'shop.html' },
    'home.trust': [{ title: 'Verified payments', text: 'Payments are verified on our server before an order is confirmed.' }, { title: 'Returns & refunds', text: 'Check our Returns & Refunds page for the policy that applies to your order.' }, { title: 'Product details', text: 'Each listed product page shows its price, sizes, colours and stock.' }, { title: 'Order tracking', text: 'Follow your order status and courier tracking on the Track Order page.' }],
    'home.newsletter': { eyebrow: 'Ashcollection mailing list', title: 'STAY IN STYLE', copy: 'Occasional store news and product updates by email.', button: 'JOIN THE LIST' },
    'shipping.fee_paise': 0, 'shipping.free_threshold_paise': 0, 'shipping.return_window_days': 0, 'shipping.reservation_minutes': 30,
    'shipping.notes': { dispatch_note: null, delivery_note: null, courier_note: null },
    'checkout.online_payments_enabled': false, 'checkout.test_mode': true, 'checkout.accepting_orders': true, 'checkout.allow_customer_cancel': true, 'ops.low_stock_threshold': 3,
    'content.policies': {
      privacy: { title: 'Privacy Policy', body: '', published: false, updated_at: null },
      terms: { title: 'Terms & Conditions', body: '', published: false, updated_at: null },
      shipping: { title: 'Shipping Policy', body: '', published: false, updated_at: null },
      returns: { title: 'Returns & Refunds', body: '', published: false, updated_at: null },
      cancellation: { title: 'Cancellation Policy', body: '', published: false, updated_at: null }
    },
    'content.about': { title: 'About Ashcollection', body: '', published: false, image_url: null, image_alt: '' },
    'content.faq': { items: [], published: false },
    'content.size_guides': [],
    'content.contact': { intro: '', published: false }
  };
}
function defaultCategories() {
  const t = nowIso();
  return [
    { id: UUID(), slug: 'tshirts', name: 'T-Shirts', description: 'Tees and everyday tops.', image_url: null, sort_order: 1, is_active: true, show_in_nav: true, created_at: t, updated_at: t },
    { id: UUID(), slug: 'shirts', name: 'Shirts', description: 'Casual and formal shirts.', image_url: null, sort_order: 2, is_active: true, show_in_nav: true, created_at: t, updated_at: t },
    { id: UUID(), slug: 'jeans', name: 'Jeans', description: 'Denim jeans in the fits we list.', image_url: null, sort_order: 3, is_active: true, show_in_nav: true, created_at: t, updated_at: t },
    { id: UUID(), slug: 'cargo', name: 'Cargo', description: 'Cargo trousers and utility bottoms.', image_url: null, sort_order: 4, is_active: true, show_in_nav: true, created_at: t, updated_at: t }
  ];
}
function blankDb() {
  return {
    settings: defaultSettings(), categories: defaultCategories(), products: [], coupons: [], orders: [], order_notes: [],
    addresses: [], wishlists: {}, carts: {}, users: [], adminIds: [], activity: [], subscribers: [], movements: [],
    rate_limits: {}, order_seq: 1000, orders_by_id: {}
  };
}
function loadDb() {
  try { const raw = localStorage.getItem(DB_KEY); if (raw) { const parsed = JSON.parse(raw); if (parsed && parsed.products) return parsed; } } catch { /* ignore */ }
  const db = blankDb();
  saveDb(db);
  return db;
}
function saveDb(db) { try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch (e) { console.warn('Mock storage full', e); } }
function rateLimit(db, bucket, max, windowSec) {
  const step = Math.max(1, windowSec) * 1000;
  const win = Math.floor(Date.now() / step) * step;
  const key = String(bucket).slice(0, 180) + ':' + win;
  db.rate_limits[key] = (db.rate_limits[key] || 0) + 1;
  return db.rate_limits[key] <= max;
}
function publicUser(u) { return u ? { id: u.id, email: u.email, email_confirmed_at: u.email_confirmed_at || null, user_metadata: { full_name: u.full_name || '', phone: u.phone || '' } } : null; }

function svgImage(name, colorA, colorB, label) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${colorA}"/><stop offset="1" stop-color="${colorB}"/></linearGradient></defs><rect width="600" height="800" fill="url(#g)"/><text x="40" y="90" font-family="Arial Black,Arial" font-size="60" font-weight="900" fill="#111">ASH.</text><text x="40" y="640" font-family="Arial" font-size="30" font-weight="700" fill="#111">${label}</text><text x="40" y="700" font-family="Arial" font-size="26" fill="#111">${name}</text><text x="40" y="750" font-family="Arial" font-size="18" letter-spacing="3" fill="#333">TEST CATALOGUE · MOCK BACKEND</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export async function createBackend() {
  let db = loadDb();
  let currentUserId = null;
  try { currentUserId = localStorage.getItem(SESSION_KEY) || null; } catch { /* ignore */ }
  const listeners = [];
  const persist = () => saveDb(db);
  const reload = () => { db = loadDb(); };
  const user = () => db.users.find((u) => u.id === currentUserId) || null;
  const isAdminUser = (u) => Boolean(u && db.adminIds.includes(u.id));
  const requireUser = () => { const u = user(); if (!u) fail('UNAUTHORIZED', 'Please sign in to continue.'); return u; };
  const requireAdmin = () => { const u = requireUser(); if (!isAdminUser(u)) fail('FORBIDDEN', 'Admin access is required for this action.'); return u; };
  const setSession = (uid) => { currentUserId = uid || null; try { if (uid) localStorage.setItem(SESSION_KEY, uid); else localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ } };
  const emitAuth = (event) => { const u = user(); listeners.forEach((cb) => { try { cb({ event, session: u ? { user: publicUser(u) } : null }); } catch (e) { console.error(e); } }); };
  const categoryById = (id) => db.categories.find((c) => c.id === id) || null;
  const enrichProduct = (p) => ({ ...p, category: categoryById(p.category_id), product_images: db.products.find((x) => x.id === p.id)?.product_images || [], product_variants: db.products.find((x) => x.id === p.id)?.product_variants || [] });
  const variantInfo = (variantId) => {
    for (const p of db.products) { const v = p.product_variants.find((x) => x.id === variantId); if (v) return { p, v }; }
    return null;
  };
  const variantImage = (p, v) => {
    const imgs = p.product_images.slice().sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.sort_order - b.sort_order);
    return (imgs.find((i) => i.color && i.color === v.color) || imgs[0] || {}).url || null;
  };
  const logAdmin = (action, entity_type, entity_id, details) => {
    db.activity.unshift({ id: UUID(), admin_id: currentUserId, action, entity_type, entity_id: entity_id == null ? null : String(entity_id), details: details || {}, created_at: nowIso() });
    db.activity = db.activity.slice(0, 400);
  };
  const setting = (key, fallback) => (db.settings[key] === undefined || db.settings[key] === null ? fallback : db.settings[key]);

  function priceCart(items, couponCode, u, opts = {}) {
    if (!Array.isArray(items) || !items.length) return { ok: false, code: 'CART_EMPTY', error: 'Your bag is empty.' };
    if (items.length > 30) return { ok: false, code: 'CART_TOO_LARGE', error: 'Your bag has too many different items.' };
    const seen = new Set(); const lines = []; let subtotal = 0; let mrpTotal = 0; let count = 0;
    for (const raw of items) {
      const qty = Number(raw && raw.qty);
      if (!raw || typeof raw.variant_id !== 'string' || !Number.isInteger(qty) || qty < 1 || qty > 10) return { ok: false, code: 'INVALID_QTY', error: 'Quantity must be between 1 and 10.' };
      if (seen.has(raw.variant_id)) return { ok: false, code: 'DUPLICATE_ITEM', error: 'Your bag contains a duplicate item.' };
      seen.add(raw.variant_id);
      const info = variantInfo(raw.variant_id);
      if (!info || info.p.status !== 'published' || !info.v.is_active) return { ok: false, code: 'UNAVAILABLE', error: 'An item in your bag is no longer available. Please remove it and try again.' };
      if (info.v.stock < qty) return { ok: false, code: 'OUT_OF_STOCK', variant_id: info.v.id, error: `${info.p.name} (${info.v.size} / ${info.v.color}) has only ${info.v.stock} left in stock.` };
      const unit = info.v.price_override_paise || info.p.price_paise;
      const mrp = Math.max(info.p.mrp_paise, unit);
      subtotal += unit * qty; mrpTotal += mrp * qty; count += qty;
      lines.push({ variant_id: info.v.id, product_id: info.p.id, name: info.p.name, slug: info.p.slug, sku: info.v.sku, size: info.v.size, color: info.v.color, color_hex: info.v.color_hex, image_url: variantImage(info.p, info.v), unit_price_paise: unit, mrp_paise: mrp, qty, stock: info.v.stock, line_total_paise: unit * qty });
    }
    let discount = 0; let couponOut = null;
    const code = String(couponCode || '').trim().toUpperCase();
    if (code) {
      const c = db.coupons.find((x) => x.code === code);
      if (!c || !c.is_active) return { ok: false, code: 'COUPON_INVALID', error: 'This coupon code is not valid.' };
      const now = Date.now();
      if (c.starts_at && now < new Date(c.starts_at).getTime()) return { ok: false, code: 'COUPON_INVALID', error: 'This coupon is not active yet.' };
      if (c.expires_at && now > new Date(c.expires_at).getTime()) return { ok: false, code: 'COUPON_EXPIRED', error: 'This coupon has expired.' };
      if (subtotal < (c.min_order_paise || 0)) return { ok: false, code: 'COUPON_MIN_ORDER', error: 'This coupon needs a higher order value.' };
      if (c.usage_limit != null && c.used_count >= c.usage_limit) return { ok: false, code: 'COUPON_LIMIT', error: 'This coupon has reached its usage limit.' };
      if ((c.per_customer_limit || 0) > 0) {
        const email = (u ? u.email : (opts.email || '')).toLowerCase();
        const used = db.orders.filter((o) => o.coupon_code === c.code && o.status !== 'cancelled').filter((o) => (u && o.user_id === u.id) || (email && o.email === email)).length;
        if (used >= c.per_customer_limit) return { ok: false, code: 'COUPON_USED', error: 'You have already used this coupon.' };
      }
      discount = c.discount_type === 'percent' ? Math.floor(subtotal * c.discount_value / 100) : c.discount_value;
      if (c.discount_type === 'percent' && c.max_discount_paise) discount = Math.min(discount, c.max_discount_paise);
      discount = Math.min(discount, Math.max(0, subtotal - 1));
      couponOut = { id: c.id, code: c.code, discount_paise: discount };
    }
    const fee = Math.max(0, Number(setting('shipping.fee_paise', 0)) || 0);
    const threshold = Math.max(0, Number(setting('shipping.free_threshold_paise', 0)) || 0);
    const shipping = fee === 0 || (threshold > 0 && subtotal - discount >= threshold) ? 0 : fee;
    return { ok: true, items: lines, item_count: lines.length, quantity: count, subtotal_paise: subtotal, mrp_total_paise: mrpTotal, discount_paise: discount, shipping_paise: shipping, total_paise: Math.max(0, subtotal - discount) + shipping, coupon: couponOut, free_shipping_threshold_paise: threshold, shipping_fee_paise: fee };
  }

  function releaseStock(order) {
    if (!order.stock_reserved) return;
    for (const it of order.order_items) {
      if (!it.variant_id) continue;
      const info = variantInfo(it.variant_id);
      if (info) {
        info.v.stock += it.qty; info.v.updated_at = nowIso();
        db.movements.unshift({ id: UUID(), variant_id: it.variant_id, order_id: order.id, delta: it.qty, movement_type: 'release', reason: 'Order ' + order.order_number + ' cancelled', note: null, created_at: nowIso() });
      }
    }
    order.stock_reserved = false;
  }
  function addHistory(order, from, to, note) { order.order_status_history.push({ id: UUID(), order_id: order.id, from_status: from, to_status: to, note: note || null, created_at: nowIso() }); order.updated_at = nowIso(); }
  function refreshOrder(order) {
    const idx = db.orders.findIndex((o) => o.id === order.id);
    if (idx >= 0) db.orders[idx] = order;
  }

  /* ----------------------------- admin operations -------------------------- */
  const admin = {
    async stats() {
      requireAdmin();
      const paid = db.orders.filter((o) => o.payment_status === 'paid' && !['cancelled', 'refunded'].includes(o.status));
      const revenue = paid.reduce((s, o) => s + o.total_paise, 0);
      const threshold = Number(setting('ops.low_stock_threshold', 3)) || 0;
      const allVariants = db.products.flatMap((p) => p.product_variants.filter((v) => v.is_active).map((v) => ({ ...v, product_id: p.id, product_name: p.name, product_slug: p.slug, product_status: p.status })));
      const publishedVariants = allVariants.filter((v) => v.product_status === 'published');
      const low = publishedVariants.filter((v) => v.stock > 0 && v.stock <= threshold);
      const out = publishedVariants.filter((v) => v.stock === 0);
      const statusCounts = {}; db.orders.forEach((o) => { statusCounts[o.status] = (statusCounts[o.status] || 0) + 1; });
      const payCounts = {}; db.orders.forEach((o) => { payCounts[o.payment_status] = (payCounts[o.payment_status] || 0) + 1; });
      const bestMap = new Map();
      paid.forEach((o) => o.order_items.forEach((it) => { if (!it.product_id) return; const b = bestMap.get(it.product_id) || { product_id: it.product_id, product_name: it.product_name, units: 0, revenue_paise: 0 }; b.units += it.qty; b.revenue_paise += it.line_total_paise; bestMap.set(it.product_id, b); }));
      const best = Array.from(bestMap.values()).sort((a, b) => b.units - a.units || b.revenue_paise - a.revenue_paise).slice(0, 5);
      const days = []; const today = new Date();
      for (let i = 29; i >= 0; i--) { const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i); const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); const dayOrders = paid.filter((o) => String(o.created_at).slice(0, 10) === key); days.push({ day: key, revenue_paise: dayOrders.reduce((s, o) => s + o.total_paise, 0), paid_orders: dayOrders.length }); }
      return {
        ok: true, revenue_paid_paise: revenue, paid_orders: paid.length, aov_paise: paid.length ? Math.round(revenue / paid.length) : 0,
        refunds_paise: db.orders.filter((o) => o.payment_status === 'refunded').reduce((s, o) => s + (o.refund_amount_paise || 0), 0),
        orders_total: db.orders.length, status_counts: statusCounts, payment_counts: payCounts,
        products_total: db.products.length, products_published: db.products.filter((p) => p.status === 'published').length,
        products_draft: db.products.filter((p) => p.status === 'draft').length, products_archived: db.products.filter((p) => p.status === 'archived').length,
        customers_total: db.users.length, low_stock_count: low.length, out_of_stock_count: out.length,
        low_stock: clone(low).slice(0, 25), out_of_stock: clone(out).slice(0, 25),
        recent_orders: clone(db.orders).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 8).map((o) => ({ id: o.id, order_number: o.order_number, full_name: o.full_name, email: o.email, total_paise: o.total_paise, status: o.status, payment_status: o.payment_status, created_at: o.created_at })),
        best_sellers: best, sales_series: days, low_stock_threshold: threshold,
        activity: clone(db.activity).slice(0, 8).map((a) => ({ ...a, admin_name: (db.users.find((u) => u.id === a.admin_id) || {}).full_name || 'Admin' }))
      };
    },
    async listProducts() { requireAdmin(); return clone(db.products).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).map((p) => ({ ...p, department: p.department || 'male', category: categoryById(p.category_id) })); },
    async saveProduct({ product, variants, images }) {
      requireAdmin();
      const p = product || {};
      const name = String(p.name || '').trim(); const slug = String(p.slug || '').trim().toLowerCase(); const sku = String(p.sku || '').trim().toUpperCase();
      if (name.length < 2 || name.length > 140) fail('INVALID_INPUT', 'Product name must be 2–140 characters.');
      if (!SLUG_RE.test(slug) || slug.length > 120) fail('INVALID_INPUT', 'URL slug must use lowercase letters, numbers and single hyphens.');
      if (!SKU_RE.test(sku)) fail('INVALID_INPUT', 'Product SKU must be 2–50 characters (letters, numbers, hyphen, underscore).');
      const price = Number(p.price_paise); const mrp = Number(p.mrp_paise);
      if (!Number.isInteger(price) || price <= 0) fail('INVALID_INPUT', 'Enter a valid selling price.');
      if (!Number.isInteger(mrp) || mrp < price) fail('INVALID_INPUT', 'Regular price (MRP) must be greater than or equal to the selling price.');
      if (p.weight_grams != null && p.weight_grams !== '' && (Number(p.weight_grams) <= 0 || Number(p.weight_grams) > 100000)) fail('INVALID_INPUT', 'Weight must be between 1 and 100000 grams.');
      if (!p.category_id || !categoryById(p.category_id)) fail('INVALID_CATEGORY', 'Choose a valid category.');
      if (!['male', 'female', 'kids'].includes(String(p.department || 'male').toLowerCase())) fail('INVALID_DEPARTMENT', 'Choose Male, Female or Kids for this product.');
      if (db.products.some((x) => x.slug === slug && x.id !== p.id)) fail('SLUG_TAKEN', 'That URL slug is already used by another product.');
      if (db.products.some((x) => x.sku === sku && x.id !== p.id)) fail('SKU_TAKEN', 'That SKU is already used by another product.');
      const status = ['draft', 'published', 'archived'].includes(p.status) ? p.status : 'draft';
      const imgs = Array.isArray(images) ? images : [];
      const vars = Array.isArray(variants) ? variants : [];
      imgs.forEach((im) => {
        if (!im || !im.url || String(im.url).trim().length < 8) fail('INVALID_IMAGE', 'Every image needs a valid uploaded file.');
        if (String(im.alt_text || '').length > 160) fail('INVALID_IMAGE', 'Image alt text must be 160 characters or fewer.');
      });
      if (vars.length > 200) fail('INVALID_VARIANTS', 'Too many variants.');
      const seenPairs = new Set(); const seenSkus = new Set();
      vars.forEach((v) => {
        const size = String(v.size || '').trim(); const color = String(v.color || '').trim(); const vsku = String(v.sku || '').trim().toUpperCase();
        if (size.length < 1 || size.length > 20) fail('INVALID_VARIANTS', 'Every variant needs a size.');
        if (color.length < 1 || color.length > 40) fail('INVALID_VARIANTS', 'Every variant needs a colour name.');
        if (!/^[A-Z0-9][A-Z0-9_-]{1,79}$/.test(vsku)) fail('INVALID_VARIANTS', 'Variant SKU must be 2–80 characters (A–Z, 0–9, hyphen, underscore).');
        if (!HEX_RE.test(String(v.color_hex || ''))) fail('INVALID_VARIANTS', 'Colour hex must look like #0c0c0d.');
        if (v.price_override_paise != null && v.price_override_paise !== '' && !(Number(v.price_override_paise) > 0)) fail('INVALID_VARIANTS', 'Variant price override must be greater than zero.');
        const key = (size + '|' + color).toLowerCase();
        if (seenPairs.has(key)) fail('INVALID_VARIANTS', `Duplicate variant for size ${size} / colour ${color}.`);
        seenPairs.add(key);
        if (seenSkus.has(vsku)) fail('INVALID_VARIANTS', `Duplicate variant SKU ${vsku}.`);
        seenSkus.add(vsku);
        const clash = db.products.some((prod) => prod.id !== p.id && prod.product_variants.some((x) => x.sku === vsku));
        if (clash) fail('SKU_TAKEN', `Variant SKU ${vsku} is already used by another product.`);
      });
      const activeVars = vars.filter((v) => v.is_active !== false);
      if (status === 'published') {
        if (!imgs.length) fail('PUBLISH_REQUIREMENTS', 'Add at least one product image before publishing.');
        if (!activeVars.length) fail('PUBLISH_REQUIREMENTS', 'Add at least one active size/colour variant before publishing.');
      }
      const t = nowIso();
      let existing = p.id ? db.products.find((x) => x.id === p.id) : null;
      const isNew = !existing;
      if (p.id && !existing) fail('NOT_FOUND', 'Product not found.');
      const productId = existing ? existing.id : UUID();
      const prevVariants = existing ? existing.product_variants : [];
      const newVariants = vars.map((v, idx) => {
        const prev = v.id ? prevVariants.find((x) => x.id === v.id) : null;
        const stock = prev ? prev.stock : Math.max(0, Math.floor(Number(v.stock) || 0));
        const newId = prev ? prev.id : UUID();
        if (!prev && stock > 0) db.movements.unshift({ id: UUID(), variant_id: newId, order_id: null, delta: stock, movement_type: 'initial', reason: 'Initial stock', note: null, created_at: t });
        return {
          id: newId, product_id: productId, sku: String(v.sku).trim().toUpperCase(), size: String(v.size).trim(), color: String(v.color).trim(),
          color_hex: String(v.color_hex).toLowerCase(), price_override_paise: v.price_override_paise != null && v.price_override_paise !== '' ? Number(v.price_override_paise) : null,
          stock, is_active: v.is_active !== false, sort_order: idx + 1, created_at: prev ? prev.created_at : t, updated_at: t
        };
      });
      const newImages = imgs.map((im, idx) => ({ id: im.id && (existing || {}).product_images?.some((x) => x.id === im.id) ? im.id : UUID(), product_id: productId, url: String(im.url).trim(), storage_path: im.storage_path || null, alt_text: String(im.alt_text || '').trim().slice(0, 160), color: im.color ? String(im.color).trim() : null, sort_order: idx + 1, is_primary: false, created_at: t }));
      let primaryIdx = imgs.findIndex((im) => im.is_primary);
      if (primaryIdx < 0 && newImages.length) primaryIdx = 0;
      if (primaryIdx >= 0) newImages[primaryIdx].is_primary = true;
      // Carry stock forward for deactivated (removed) variants so order history keeps variant ids valid
      const removed = prevVariants.filter((pv) => !newVariants.some((nv) => nv.id === pv.id)).map((pv) => ({ ...pv, is_active: false, updated_at: t }));
      const record = {
        id: productId, department: String(p.department || 'male').toLowerCase(), category_id: p.category_id, name, slug, short_description: (p.short_description || '').trim().slice(0, 300) || null,
        description: (p.description || '').trim().slice(0, 5000) || null, sku, price_paise: price, mrp_paise: mrp,
        fabric: (p.fabric || '').trim().slice(0, 200) || null, fit: (p.fit || '').trim().slice(0, 200) || null, care: (p.care || '').trim().slice(0, 400) || null,
        tags: Array.isArray(p.tags) ? p.tags.map((x) => String(x).trim()).filter(Boolean).slice(0, 20) : [],
        weight_grams: p.weight_grams ? Number(p.weight_grams) : null, status, is_featured: Boolean(p.is_featured), is_new: Boolean(p.is_new),
        published_at: status === 'published' ? (existing?.published_at || t) : (existing?.published_at || null),
        created_at: existing ? existing.created_at : t, updated_at: t, product_images: newImages, product_variants: [...newVariants, ...removed]
      };
      if (existing) db.products[db.products.findIndex((x) => x.id === productId)] = record; else db.products.unshift(record);
      logAdmin(isNew ? 'product.create' : 'product.update', 'product', productId, { name, sku, status });
      persist();
      return { ok: true, product_id: productId, slug, status, created: isNew };
    },
    async deleteProduct(id) {
      requireAdmin();
      const p = db.products.find((x) => x.id === id); if (!p) fail('NOT_FOUND', 'Product not found.');
      if (db.orders.some((o) => o.order_items.some((it) => it.product_id === id))) fail('PRODUCT_HAS_ORDERS', 'This product appears in existing orders and cannot be deleted. Archive it instead.');
      db.products = db.products.filter((x) => x.id !== id);
      logAdmin('product.delete', 'product', id, { name: p.name, sku: p.sku }); persist(); return { ok: true };
    },
    async duplicateProduct(id) {
      requireAdmin();
      const src = db.products.find((x) => x.id === id); if (!src) fail('NOT_FOUND', 'Product not found.');
      const suffix = UUID().slice(0, 6).toLowerCase(); const t = nowIso(); const newId = UUID();
      const copy = clone(src); copy.id = newId; copy.name = src.name.slice(0, 110) + ' (Copy)'; copy.slug = src.slug.slice(0, 100) + '-copy-' + suffix; copy.sku = src.sku.slice(0, 40) + '-C-' + suffix.toUpperCase();
      copy.status = 'draft'; copy.is_featured = false; copy.is_new = false; copy.published_at = null; copy.created_at = t; copy.updated_at = t;
      copy.product_images = src.product_images.map((im, i) => ({ ...im, id: UUID(), product_id: newId, is_primary: i === 0, created_at: t }));
      copy.product_variants = src.product_variants.filter((v) => v.is_active).map((v, i) => ({ ...v, id: UUID(), product_id: newId, sku: (v.sku.slice(0, 50) + '-C-' + suffix.toUpperCase() + '-' + i).slice(0, 80), stock: 0, created_at: t, updated_at: t }));
      db.products.unshift(copy); logAdmin('product.duplicate', 'product', newId, { source_id: id, sku: copy.sku }); persist(); return { ok: true, product_id: newId, slug: copy.slug };
    },
    async setPrimaryImage(productId, imageId) {
      requireAdmin(); const p = db.products.find((x) => x.id === productId); if (!p) fail('NOT_FOUND', 'Product not found.');
      if (!p.product_images.some((i) => i.id === imageId)) fail('NOT_FOUND', 'Image not found for this product.');
      p.product_images.forEach((i) => { i.is_primary = i.id === imageId; }); p.updated_at = nowIso(); logAdmin('product.image.primary', 'product', productId, { image_id: imageId }); persist(); return { ok: true };
    },
    async uploadImage(file, folder = 'products') {
      requireAdmin();
      const allowed = ['image/jpeg', 'image/png', 'image/webp'];
      if (!file || !allowed.includes(file.type)) fail('UPLOAD_FAILED', 'Only JPG, PNG or WebP images are allowed.');
      if (file.size > 5 * 1024 * 1024) fail('UPLOAD_FAILED', 'Images must be 5 MB or smaller.');
      const dataUrl = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(new Error('Could not read file')); r.readAsDataURL(file); });
      const path = (folder === 'site' ? 'site' : 'products') + '/' + UUID() + '.' + (file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg');
      return { url: dataUrl, path };
    },
    async listCategories() { requireAdmin(); return clone(db.categories).sort((a, b) => a.sort_order - b.sort_order); },
    async saveCategory(cat) {
      requireAdmin(); const name = String(cat.name || '').trim(); const slug = String(cat.slug || '').trim().toLowerCase();
      if (slug.length < 1 || slug.length > 60 || !SLUG_RE.test(slug)) fail('INVALID_INPUT', 'Category slug must use lowercase letters, numbers and hyphens.');
      if (name.length < 1 || name.length > 60) fail('INVALID_INPUT', 'Category name must be 1–60 characters.');
      if (db.categories.some((c) => c.slug === slug && c.id !== cat.id)) fail('SLUG_TAKEN', 'That category slug is already in use.');
      const t = nowIso();
      if (cat.id) {
        const c = db.categories.find((x) => x.id === cat.id); if (!c) fail('NOT_FOUND', 'Category not found.');
        Object.assign(c, { slug, name, description: cat.description || null, image_url: cat.image_url || null, sort_order: Number(cat.sort_order) || 0, is_active: cat.is_active !== false, show_in_nav: cat.show_in_nav !== false, updated_at: t });
        logAdmin('category.update', 'category', c.id, { name, slug }); persist(); return clone(c);
      }
      const c = { id: UUID(), slug, name, description: cat.description || null, image_url: cat.image_url || null, sort_order: Number(cat.sort_order) || 0, is_active: cat.is_active !== false, show_in_nav: cat.show_in_nav !== false, created_at: t, updated_at: t };
      db.categories.push(c); logAdmin('category.create', 'category', c.id, { name, slug }); persist(); return clone(c);
    },
    async deleteCategory(id) {
      requireAdmin(); const c = db.categories.find((x) => x.id === id); if (!c) fail('NOT_FOUND', 'Category not found.');
      if (db.products.some((p) => p.category_id === id)) fail('CATEGORY_IN_USE', 'Move or delete the products in this category before deleting it.');
      db.categories = db.categories.filter((x) => x.id !== id); logAdmin('category.delete', 'category', id, { name: c.name }); persist(); return { ok: true };
    },
    async listOrders() { requireAdmin(); return clone(db.orders).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).map((o) => ({ ...o, order_notes: db.order_notes.filter((n) => n.order_id === o.id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))) })); },
    async updateOrderStatus(id, status, opts = {}) {
      const adminUser = requireAdmin(); const o = db.orders.find((x) => x.id === id); if (!o) fail('NOT_FOUND', 'Order not found.');
      const transitions = { pending: ['confirmed', 'cancelled'], confirmed: ['processing', 'packed', 'cancelled'], processing: ['packed', 'cancelled'], packed: ['shipped', 'cancelled'], shipped: ['delivered'], delivered: ['return_requested', 'refund_pending'], return_requested: ['returned', 'delivered'], returned: ['refund_pending'], refund_pending: ['refunded'] };
      if (!status || status === o.status) fail('INVALID_TRANSITION', 'Choose a new status for this order.');
      if (!(transitions[o.status] || []).includes(status)) fail('INVALID_TRANSITION', `An order cannot move from ${o.status} to ${status}.`);
      if (status === 'confirmed' && o.payment_status !== 'paid') fail('PAYMENT_REQUIRED', 'Only paid orders can be confirmed. Payment is verified by the payment provider, not set manually.');
      const courier = String(opts.courier || '').trim(); const tracking = String(opts.tracking || '').trim(); const trackingUrl = String(opts.tracking_url || '').trim();
      if (status === 'shipped') { if (!courier || !tracking) fail('TRACKING_REQUIRED', 'Enter the courier name and tracking number before marking as shipped.'); if (trackingUrl && !/^https?:\/\//i.test(trackingUrl)) fail('INVALID_URL', 'Tracking link must start with http:// or https://.'); }
      if (status === 'refunded') fail('USE_REFUND_ACTION', 'Record the refund with the refund action so the amount and reference are stored.');
      const from = o.status; const t = nowIso();
      if (status === 'cancelled') {
        releaseStock(o);
        if (o.coupon_id) { const c = db.coupons.find((x) => x.id === o.coupon_id); if (c) c.used_count = Math.max(0, c.used_count - 1); }
        o.cancelled_at = t; o.cancel_reason = opts.note || 'Cancelled by store';
      }
      if (status === 'shipped') { o.courier_name = courier; o.tracking_number = tracking; o.tracking_url = trackingUrl || null; o.dispatched_at = t; }
      if (status === 'delivered') o.delivered_at = t;
      if (status === 'return_requested') { o.return_requested_at = t; o.return_reason = String(opts.note || '').trim() || o.return_reason || null; }
      if (status === 'cancelled' && o.payment_status === 'pending') o.payment_status = 'failed';
      // Match production: cancellation never records or initiates a refund.
      // Keep the captured payment paid until an owner-approved refund is actually
      // processed and a provider-confirmed event updates the ledger.
      o.status = status;
      addHistory(o, from, status, opts.note || (opts.courier ? `Shipped via ${opts.courier} · Tracking ${opts.tracking}` : null));
      db.activity.unshift({ id: UUID(), admin_id: adminUser.id, action: 'order.status', entity_type: 'order', entity_id: o.id, details: { order_number: o.order_number, from, to: status, note: opts.note || null }, created_at: t });
      refreshOrder(o); persist(); return { ok: true, status, payment_status: o.payment_status };
    },
    async approveManualRefund(id, amountPaise, note) {
      const adminUser = requireAdmin();
      const o = db.orders.find((x) => x.id === id);
      if (!o) fail('NOT_FOUND', 'Order not found.');
      if (!['paid', 'partially_refunded', 'refund_pending'].includes(o.payment_status) || !['returned', 'cancelled'].includes(o.status)) {
        fail('REFUND_NOT_READY', 'Only paid cancelled or returned orders can be approved for a manual refund.');
      }
      const rows = Array.isArray(o.order_refunds) ? o.order_refunds : (o.order_refunds = []);
      const committed = rows.filter((r) => ['approved', 'pending', 'processed'].includes(r.status))
        .reduce((sum, r) => sum + (Number(r.amount_paise) || 0), 0);
      if (!Number.isInteger(amountPaise) || amountPaise < 1 || amountPaise > o.total_paise - committed) {
        fail('INVALID_AMOUNT', 'Refund amount exceeds the remaining refundable balance.');
      }
      const t = nowIso();
      const refund = {
        id: UUID(), order_id: o.id, amount_paise: amountPaise,
        status: 'approved', approval_status: 'approved',
        approved_by: adminUser.id, approved_at: t, note: note || null,
        created_at: t, updated_at: t
      };
      rows.push(refund);
      db.activity.unshift({
        id: UUID(), admin_id: adminUser.id, action: 'refund.manual_approved',
        entity_type: 'order', entity_id: o.id,
        details: { order_number: o.order_number, amount_paise: amountPaise, money_moved: false },
        created_at: t
      });
      persist();
      return { ok: true, refund_record_id: refund.id, status: 'approved', amount_paise: amountPaise, money_moved: false };
    },
    async linkManualRefund(refundRecordId, providerRefundId) {
      const adminUser = requireAdmin();
      const id = String(providerRefundId || '').trim();
      if (!/^rfnd_[A-Za-z0-9]{1,95}$/.test(id)) fail('INVALID_REFUND_ID', 'Enter a valid Razorpay refund ID beginning with rfnd_.');
      const order = db.orders.find((o) => (o.order_refunds || []).some((r) => r.id === refundRecordId));
      if (!order) fail('NOT_FOUND', 'Refund approval not found.');
      const refund = order.order_refunds.find((r) => r.id === refundRecordId);
      if (refund.approval_status !== 'approved') fail('REFUND_NOT_APPROVED', 'Only an owner-approved refund can be linked.');
      if (refund.provider_refund_id && refund.provider_refund_id !== id) fail('REFUND_ALREADY_LINKED', 'This approval is already linked to another refund ID.');
      const duplicate = db.orders.some((o) => (o.order_refunds || []).some((r) => r.id !== refundRecordId && r.provider_refund_id === id));
      if (duplicate) fail('REFUND_IDENTITY_MISMATCH', 'This Razorpay refund ID is already linked.');
      refund.provider_refund_id = id;
      refund.updated_at = nowIso();
      db.activity.unshift({
        id: UUID(), admin_id: adminUser.id, action: 'refund.manual_linked',
        entity_type: 'order', entity_id: order.id,
        details: { refund_record_id: refundRecordId, provider_refund_id: id }, created_at: nowIso()
      });
      persist();
      return { ok: true, refund_record_id: refundRecordId, provider_refund_id: id, status: refund.status };
    },
    async listLatePaymentReviews() {
      requireAdmin();
      return clone(db.late_payment_reviews || []);
    },
    async resolveLatePaymentReview(reviewId, decision, refundAmountPaise, note) {
      const adminUser = requireAdmin();
      const reviews = Array.isArray(db.late_payment_reviews) ? db.late_payment_reviews : [];
      const review = reviews.find((r) => r.id === reviewId);
      if (!review) fail('NOT_FOUND', 'Late-payment review not found in the mock backend.');
      if (review.status !== 'pending_review') fail('REVIEW_ALREADY_RESOLVED', 'This review has already been decided.');
      const o = db.orders.find((x) => x.id === review.order_id);
      if (!o) fail('NOT_FOUND', 'Order not found.');
      const t = nowIso();
      if (decision === 'refund') {
        const amount = refundAmountPaise == null ? Number(review.amount_paise) : refundAmountPaise;
        if (!Number.isInteger(amount) || amount < 1 || amount > Number(review.amount_paise)) {
          fail('INVALID_AMOUNT', 'Refund amount exceeds the captured late payment.');
        }
        o.order_refunds ||= [];
        o.order_refunds.push({
          id: UUID(), order_id: o.id, amount_paise: amount, status: 'approved',
          approval_status: 'approved', approved_by: adminUser.id, approved_at: t,
          note: note || null, created_at: t, updated_at: t
        });
        review.status = 'refund_approved';
        review.decision = 'refund';
      } else if (decision === 'fulfil') {
        const lines = Array.isArray(o.order_items) ? o.order_items : [];
        const needs = new Map();
        for (const item of lines) {
          const variantId = String(item.variant_id || '');
          if (!variantId) fail('VARIANT_MISSING', 'An ordered variant no longer exists.');
          needs.set(variantId, (needs.get(variantId) || 0) + (Number(item.qty) || 0));
        }
        const stockRows = [...needs].map(([variantId, qty]) => {
          const info = variantInfo(variantId);
          if (!info) fail('VARIANT_MISSING', 'An ordered variant no longer exists.');
          if (Number(info.v.stock) < qty) fail('INSUFFICIENT_STOCK', 'Not enough stock is available to fulfil this late payment.');
          return { variantId, qty, info };
        });
        for (const row of stockRows) {
          row.info.v.stock -= row.qty;
          row.info.v.updated_at = t;
          db.movements.unshift({
            id: UUID(), variant_id: row.variantId, order_id: o.id,
            delta: -row.qty, movement_type: 'reservation',
            reason: 'Late payment fulfilment approved', note: note || null, created_at: t
          });
        }
        o.stock_reserved = true;
        if (o.coupon_id) {
          const coupon = db.coupons.find((item) => item.id === o.coupon_id);
          if (coupon) coupon.used_count = (Number(coupon.used_count) || 0) + 1;
        }
        const from = o.status;
        o.status = 'confirmed';
        o.payment_status = 'paid';
        addHistory(o, from, 'confirmed', note || 'Late captured payment approved for fulfilment');
        review.status = 'fulfilled';
        review.decision = 'fulfil';
      } else {
        fail('INVALID_DECISION', 'Choose fulfil or refund.');
      }
      review.decided_by = adminUser.id;
      review.decided_at = t;
      review.note = note || null;
      db.activity.unshift({
        id: UUID(), admin_id: adminUser.id,
        action: decision === 'fulfil' ? 'late_payment.fulfilled' : 'late_payment.refund_approved',
        entity_type: 'order', entity_id: o.id,
        details: { order_number: o.order_number, decision, money_moved: false }, created_at: t
      });
      persist();
      return { ok: true, decision, status: review.status, money_moved: false };
    },
    async addOrderNote(orderId, note) {
      requireAdmin(); const o = db.orders.find((x) => x.id === orderId); if (!o) fail('NOT_FOUND', 'Order not found.');
      const text = String(note || '').trim(); if (text.length < 1 || text.length > 2000) fail('INVALID_INPUT', 'Note must be 1–2000 characters.');
      db.order_notes.unshift({ id: UUID(), order_id: orderId, admin_id: currentUserId, note: text, created_at: nowIso() });
      logAdmin('order.note', 'order', orderId, { order_number: o.order_number }); persist(); return { ok: true };
    },
    async inventoryOverview() {
      requireAdmin(); const threshold = Number(setting('ops.low_stock_threshold', 3)) || 0;
      const variants = db.products.flatMap((p) => p.product_variants.map((v) => ({ ...v, product_id: p.id, product_name: p.name, product_slug: p.slug, product_status: p.status, price_paise: p.price_paise, stock_state: v.stock === 0 ? 'out' : v.stock <= threshold ? 'low' : 'ok' })));
      variants.sort((a, b) => a.stock - b.stock || a.product_name.localeCompare(b.product_name));
      const movements = db.movements.slice(0, 250).map((m) => { const info = variantInfo(m.variant_id); return { ...m, variant_sku: info?.v.sku || '—', size: info?.v.size || '', color: info?.v.color || '', product_name: info?.p.name || 'Removed product' }; });
      return { ok: true, threshold, variants: clone(variants), movements: clone(movements) };
    },
    async adjustInventory(variantId, delta, reason, note) {
      const adminUser = requireAdmin(); const info = variantInfo(variantId); if (!info) fail('NOT_FOUND', 'Variant not found.');
      if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000) fail('INVALID_INPUT', 'Enter a non-zero stock adjustment.');
      if (String(reason || '').trim().length < 2) fail('INVALID_INPUT', 'Enter a reason for the stock adjustment.');
      const before = info.v.stock; const after = before + delta; if (after < 0) fail('INSUFFICIENT_STOCK', `Only ${before} units in stock; cannot remove ${Math.abs(delta)}.`);
      info.v.stock = after; info.v.updated_at = nowIso();
      db.movements.unshift({ id: UUID(), variant_id: variantId, order_id: null, delta, movement_type: 'adjustment', reason: String(reason).trim().slice(0, 200), note: note ? String(note).trim().slice(0, 300) : null, created_at: nowIso() });
      logAdmin('inventory.adjust', 'product_variant', variantId, { delta, stock_before: before, stock_after: after, reason }); persist(); return { ok: true, stock: after };
    },
    async listCustomers(search) {
      requireAdmin(); const term = String(search || '').trim().toLowerCase();
      const rows = db.users.map((u) => {
        const orders = db.orders.filter((o) => o.user_id === u.id);
        const paid = orders.filter((o) => o.payment_status === 'paid' && !['cancelled', 'refunded'].includes(o.status));
        return { user_id: u.id, email: u.email, full_name: u.full_name || null, phone: u.phone || null, created_at: u.created_at, order_count: orders.length, total_spent_paise: paid.reduce((s, o) => s + o.total_paise, 0), last_order_at: orders.map((o) => o.created_at).sort().pop() || null };
      }).filter((c) => !term || `${c.full_name || ''} ${c.email} ${c.phone || ''}`.toLowerCase().includes(term)).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      return rows;
    },
    async listCoupons() { requireAdmin(); return clone(db.coupons).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))); },
    async saveCoupon(coupon) {
      requireAdmin(); const code = String(coupon.code || '').trim().toUpperCase();
      if (!/^[A-Z0-9_-]{3,30}$/.test(code)) fail('INVALID_INPUT', 'Coupon code must be 3–30 characters (A–Z, 0–9, hyphen, underscore).');
      if (db.coupons.some((c) => c.code === code && c.id !== coupon.id)) fail('CODE_TAKEN', 'That coupon code already exists.');
      const type = coupon.discount_type === 'fixed' ? 'fixed' : 'percent'; const value = Math.floor(Number(coupon.discount_value));
      if (!Number.isFinite(value) || value <= 0) fail('INVALID_INPUT', 'Enter a valid discount value.');
      if (type === 'percent' && value > 100) fail('INVALID_INPUT', 'Percentage discount cannot exceed 100%.');
      const min = Math.max(0, Math.floor(Number(coupon.min_order_paise) || 0));
      const max = coupon.max_discount_paise ? Math.floor(Number(coupon.max_discount_paise)) : null;
      if (max != null && max <= 0) fail('INVALID_INPUT', 'Maximum discount must be greater than zero.');
      if (coupon.starts_at && coupon.expires_at && new Date(coupon.expires_at) <= new Date(coupon.starts_at)) fail('INVALID_INPUT', 'Expiry must be after the start date.');
      const usageLimit = coupon.usage_limit ? Math.floor(Number(coupon.usage_limit)) : null; if (usageLimit != null && usageLimit <= 0) fail('INVALID_INPUT', 'Usage limit must be greater than zero.');
      const perCustomer = coupon.per_customer_limit == null || coupon.per_customer_limit === '' ? 1 : Math.floor(Number(coupon.per_customer_limit)); if (perCustomer < 0) fail('INVALID_INPUT', 'Per-customer limit cannot be negative.');
      const t = nowIso();
      if (coupon.id) {
        const c = db.coupons.find((x) => x.id === coupon.id); if (!c) fail('NOT_FOUND', 'Coupon not found.');
        Object.assign(c, { code, description: coupon.description || null, discount_type: type, discount_value: value, min_order_paise: min, max_discount_paise: max, starts_at: coupon.starts_at || null, expires_at: coupon.expires_at || null, usage_limit: usageLimit, per_customer_limit: perCustomer, is_active: coupon.is_active !== false, updated_at: t });
        logAdmin('coupon.update', 'coupon', c.id, { code }); persist(); return clone(c);
      }
      const c = { id: UUID(), code, description: coupon.description || null, discount_type: type, discount_value: value, min_order_paise: min, max_discount_paise: max, starts_at: coupon.starts_at || null, expires_at: coupon.expires_at || null, usage_limit: usageLimit, per_customer_limit: perCustomer, used_count: 0, is_active: coupon.is_active !== false, created_at: t, updated_at: t };
      db.coupons.unshift(c); logAdmin('coupon.create', 'coupon', c.id, { code }); persist(); return clone(c);
    },
    async deleteCoupon(id) {
      requireAdmin(); const c = db.coupons.find((x) => x.id === id); if (!c) fail('NOT_FOUND', 'Coupon not found.');
      if (db.orders.some((o) => o.coupon_id === id)) fail('COUPON_IN_USE', 'This coupon has been used on orders. Disable it instead of deleting.');
      db.coupons = db.coupons.filter((x) => x.id !== id); logAdmin('coupon.delete', 'coupon', id, { code: c.code }); persist(); return { ok: true };
    },
    async getSettings() { requireAdmin(); return Object.keys(db.settings).sort().map((key) => ({ key, value: clone(db.settings[key]), is_public: !['shipping.reservation_minutes', 'ops.low_stock_threshold'].includes(key), updated_at: null, updated_by: null })); },
    async saveSetting(key, value, isPublic, description) {
      requireAdmin(); db.settings[key] = clone(value); logAdmin('settings.update', 'setting', key, {}); persist(); return { key, value: clone(value), is_public: isPublic !== false, description: description || null, updated_at: nowIso() };
    },
    async listActivity() { requireAdmin(); return clone(db.activity).slice(0, 150); },
    async logActivity(action, entityType, entityId, details) { if (!isAdminUser(user())) return; db.activity.unshift({ id: UUID(), admin_id: currentUserId, action, entity_type: entityType || null, entity_id: entityId ? String(entityId) : null, details: details || {}, created_at: nowIso() }); persist(); },
    async report(from, to, granularity = 'day') {
      requireAdmin();
      if (!['day', 'week', 'month'].includes(granularity)) fail('INVALID_INPUT', 'Granularity must be day, week or month.');
      if (!from || !to || from > to) fail('INVALID_INPUT', 'Choose a valid date range.');
      const inRange = (iso) => { const d = String(iso || '').slice(0, 10); return d >= from && d <= to; };
      const orders = db.orders.filter((o) => inRange(o.created_at));
      const paid = orders.filter((o) => o.payment_status === 'paid' && !['cancelled', 'refunded'].includes(o.status));
      const bucketKey = (iso) => {
        const d = new Date(String(iso).slice(0, 10) + 'T00:00:00');
        if (granularity === 'month') return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01';
        if (granularity === 'week') { const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return d.toISOString().slice(0, 10); }
        return String(iso).slice(0, 10);
      };
      const map = new Map();
      orders.forEach((o) => { const k = bucketKey(o.created_at); const b = map.get(k) || { bucket: k, orders: 0, paid_orders: 0, revenue_paise: 0 }; b.orders++; if (o.payment_status === 'paid' && !['cancelled', 'refunded'].includes(o.status)) { b.paid_orders++; b.revenue_paise += o.total_paise; } map.set(k, b); });
      const rows = Array.from(map.values()).sort((a, b) => a.bucket.localeCompare(b.bucket));
      const bestMap = new Map(); paid.forEach((o) => o.order_items.forEach((it) => { const b = bestMap.get(it.product_name) || { product_name: it.product_name, units: 0, revenue_paise: 0 }; b.units += it.qty; b.revenue_paise += it.line_total_paise; bestMap.set(it.product_name, b); }));
      const best = Array.from(bestMap.values()).sort((a, b) => b.units - a.units || b.revenue_paise - a.revenue_paise).slice(0, 10);
      const threshold = Number(setting('ops.low_stock_threshold', 3)) || 0;
      const active = db.products.flatMap((p) => p.product_variants.filter((v) => v.is_active).map((v) => ({ p, v })));
      return {
        ok: true, granularity, from, to, rows, best_sellers: best,
        inventory: { total_units: active.reduce((s, x) => s + x.v.stock, 0), retail_value_paise: active.reduce((s, x) => s + x.v.stock * (x.v.price_override_paise || x.p.price_paise), 0), low_stock_count: active.filter((x) => x.v.stock <= threshold).length },
        totals: { orders: orders.length, paid_orders: paid.length, revenue_paise: paid.reduce((s, o) => s + o.total_paise, 0), refunds_paise: db.orders.filter((o) => o.refunded_at && String(o.refunded_at).slice(0, 10) >= from && String(o.refunded_at).slice(0, 10) <= to).reduce((s, o) => s + (o.refund_amount_paise || 0), 0) }
      };
    },
    async notifyOrder() { requireAdmin(); return { ok: false, error: 'Notifications are not configured in the mock backend (test mode).' }; }
  };

  /* ----------------------------- public backend ---------------------------- */
  const api = {
    async getSettings() { reload(); const out = {}; Object.keys(db.settings).forEach((k) => { out[k] = clone(db.settings[k]); }); return out; },
    async listCategories() { reload(); return clone(db.categories.filter((c) => c.is_active).sort((a, b) => a.sort_order - b.sort_order)); },
    async listProducts(params = {}) {
      reload();
      let rows = db.products.filter((p) => p.status === 'published').map((p) => enrichProduct({ ...p, department: p.department || 'male' }));
      if (params.department && ['male', 'female', 'kids'].includes(String(params.department).toLowerCase())) rows = rows.filter((p) => p.department === String(params.department).toLowerCase());
      if (params.category) { const c = db.categories.find((x) => x.slug === params.category && x.is_active); rows = c ? rows.filter((p) => p.category_id === c.id) : []; }
      const q = String(params.q || '').trim().toLowerCase();
      if (q) { const terms = q.split(/\s+/).filter(Boolean); rows = rows.filter((p) => { const hay = [p.name, p.short_description, p.description, p.sku, (p.tags || []).join(' '), p.category?.name].join(' ').toLowerCase(); return terms.every((t) => hay.includes(t)); }); }
      if (params.featured) rows = rows.filter((p) => p.is_featured);
      if (params.isNew) rows = rows.filter((p) => p.is_new);
      rows.sort((a, b) => Number(b.is_featured) - Number(a.is_featured) || String(b.created_at).localeCompare(String(a.created_at)));
      return { items: clone(rows), total: rows.length };
    },
    async getBestSellerIds() {
      reload(); const map = new Map();
      db.orders.filter((o) => o.payment_status === 'paid' && !['cancelled', 'refunded'].includes(o.status)).forEach((o) => o.order_items.forEach((it) => { if (it.product_id) map.set(it.product_id, (map.get(it.product_id) || 0) + it.qty); }));
      return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).map((e) => e[0]);
    },
    async getProduct(slugOrId) { reload(); const p = db.products.find((x) => (x.slug === slugOrId || x.id === slugOrId) && x.status === 'published'); return p ? clone(enrichProduct(p)) : null; },
    async quoteCart(items, coupon) { reload(); const u = user(); return clone(priceCart(items, coupon, u)); },
    async createOrder(payload) {
      reload(); const u = user();
      if (setting('checkout.accepting_orders', true) === false) return { ok: false, code: 'STORE_CLOSED', error: 'We are not accepting new orders right now. Please try again later.' };
      if (setting('checkout.online_payments_enabled', false) !== true) return { ok: false, code: 'PAYMENTS_UNAVAILABLE', error: 'Online payments are not enabled yet.' };
      const contact = payload.contact || {}; const address = payload.address || {};
      const name = String(contact.full_name || '').trim(); const email = (u ? u.email : String(contact.email || '').trim().toLowerCase());
      const phone = String(contact.phone || '').replace(/\D/g, '');
      if (name.length < 2 || name.length > 120) return { ok: false, code: 'INVALID_NAME', error: 'Enter your full name.' };
      if (!EMAIL_RE.test(email)) return { ok: false, code: 'INVALID_EMAIL', error: 'Enter a valid email address.' };
      if (!PHONE_RE.test(phone)) return { ok: false, code: 'INVALID_PHONE', error: 'Enter a valid 10-digit Indian mobile number.' };
      const line1 = String(address.line1 || '').trim(); const line2 = String(address.line2 || '').trim(); const city = String(address.city || '').trim(); const state = String(address.state || '').trim(); const pin = String(address.pincode || '').trim();
      if (line1.length < 5 || line1.length > 200) return { ok: false, code: 'INVALID_ADDRESS', error: 'Enter your full street address (house / flat, building, street).' };
      if (line2.length > 200) return { ok: false, code: 'INVALID_ADDRESS', error: 'Address line 2 is too long.' };
      if (city.length < 2 || city.length > 80) return { ok: false, code: 'INVALID_CITY', error: 'Enter your city.' };
      if (!INDIAN_STATES.includes(state)) return { ok: false, code: 'INVALID_STATE', error: 'Select your state.' };
      if (!PIN_RE.test(pin)) return { ok: false, code: 'INVALID_PINCODE', error: 'Enter a valid 6-digit PIN code.' };
      if (payload.note && String(payload.note).length > 500) return { ok: false, code: 'INVALID_NOTE', error: 'Order note must be 500 characters or fewer.' };
      const priced = priceCart(payload.items, payload.coupon, u, { email });
      if (!priced.ok) return priced;
      if (priced.total_paise < 100) return { ok: false, code: 'AMOUNT_TOO_LOW', error: 'Order total must be at least ₹1.00.' };
      const t = nowIso(); db.order_seq += 1;
      const d = new Date(); const num = 'ASH-' + String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '-' + String(db.order_seq).padStart(4, '0');
      const id = UUID(); const token = UUID(); const coupon = priced.coupon ? db.coupons.find((c) => c.id === priced.coupon.id) : null;
      const order = {
        id, order_number: num, user_id: u ? u.id : null, guest_token: token, email, phone, full_name: name,
        shipping_address: { line1, line2: line2 || null, city, state, pincode: pin },
        subtotal_paise: priced.subtotal_paise, discount_paise: priced.discount_paise, shipping_paise: priced.shipping_paise, total_paise: priced.total_paise,
        coupon_id: coupon ? coupon.id : null, coupon_code: coupon ? coupon.code : null,
        status: 'pending', payment_status: 'pending', payment_method: 'razorpay', customer_note: payload.note ? String(payload.note).trim().slice(0, 500) : null,
        courier_name: null, tracking_number: null, tracking_url: null, dispatched_at: null, delivered_at: null, cancelled_at: null, cancel_reason: null,
        return_requested_at: null, return_reason: null, refund_amount_paise: null, refund_reference: null, refunded_at: null,
        reservation_expires_at: new Date(Date.now() + Math.max(5, Number(setting('shipping.reservation_minutes', 30)) || 30) * 60000).toISOString(), stock_reserved: true,
        created_at: t, updated_at: t,
        order_items: priced.items.map((it) => ({ id: UUID(), order_id: id, product_id: it.product_id, variant_id: it.variant_id, product_name: it.name, product_slug: it.slug, sku: it.sku, size: it.size, color: it.color, image_url: it.image_url, unit_price_paise: it.unit_price_paise, mrp_paise: it.mrp_paise, qty: it.qty, line_total_paise: it.line_total_paise, created_at: t })),
        payments: [{ id: UUID(), order_id: id, provider: 'razorpay', provider_order_id: null, provider_payment_id: null, amount_paise: priced.total_paise, currency: 'INR', status: 'created', method: null, signature_verified: false, failure_reason: null, refund_id: null, refund_amount_paise: null, created_at: t, updated_at: t }],
        order_status_history: [{ id: UUID(), order_id: id, from_status: null, to_status: 'pending', note: 'Order placed', created_at: t }],
        order_notes: []
      };
      priced.items.forEach((it) => { const info = variantInfo(it.variant_id); info.v.stock -= it.qty; info.v.updated_at = t; db.movements.unshift({ id: UUID(), variant_id: it.variant_id, order_id: id, delta: -it.qty, movement_type: 'reservation', reason: 'Reserved for order ' + num, note: null, created_at: t }); });
      if (coupon) { coupon.used_count += 1; order.coupon_redemption = { coupon_id: coupon.id, user_id: u ? u.id : null, email }; }
      if (u) db.carts[u.id] = (db.carts[u.id] || []).filter((c) => !priced.items.some((it) => it.variant_id === c.variant_id));
      db.orders.unshift(order); persist();
      return { ok: true, order_id: id, order_number: num, guest_token: token, total_paise: priced.total_paise, status: 'pending', payment_status: 'pending', reservation_expires_at: order.reservation_expires_at };
    },
    async getOrder(id, token) {
      reload(); const u = user(); const o = db.orders.find((x) => x.id === id);
      if (!o) return { ok: false, code: 'NOT_FOUND', error: 'Order not found.' };
      const allowed = (u && o.user_id === u.id) || (token && o.guest_token === token) || isAdminUser(u);
      if (!allowed) return { ok: false, code: 'NOT_FOUND', error: 'Order not found.' };
      return { ok: true, order: clone(orderPublic(o)), items: clone(o.order_items), history: clone(o.order_status_history.map((h) => ({ status: h.to_status, note: h.note, created_at: h.created_at }))), guest_token: token && o.guest_token === token ? o.guest_token : undefined };
    },
    async trackOrder(orderNumber, contact) {
      reload(); const num = String(orderNumber || '').trim().toUpperCase(); const c = String(contact || '').trim(); const digits = c.replace(/\D/g, ''); const email = c.toLowerCase();
      if (!num || !c) return { ok: false, code: 'INVALID_INPUT', error: 'Enter your order number and the email or mobile used at checkout.' };
      if (!rateLimit(db, 'track:' + num + ':' + c.toLowerCase(), 50, 3600)) { persist(); return { ok: false, code: 'RATE_LIMITED', error: 'Too many tracking attempts. Please try again later.' }; }
      const o = db.orders.find((x) => x.order_number === num && (x.email === email || (PHONE_RE.test(digits) && x.phone === digits)));
      persist();
      if (!o) return { ok: false, code: 'NOT_FOUND', error: 'No order matched those details. Check the order number and contact.' };
      return { ok: true, order: { order_number: o.order_number, status: o.status, payment_status: o.payment_status, total_paise: o.total_paise, created_at: o.created_at, courier_name: o.courier_name, tracking_number: o.tracking_number, tracking_url: o.tracking_url, dispatched_at: o.dispatched_at, delivered_at: o.delivered_at, cancelled_at: o.cancelled_at, return_requested_at: o.return_requested_at }, items: o.order_items.map((i) => ({ product_name: i.product_name, size: i.size, color: i.color, qty: i.qty, image_url: i.image_url })), history: o.order_status_history.map((h) => ({ status: h.to_status, note: h.note, created_at: h.created_at })) };
    },
    async subscribeNewsletter(email) {
      reload(); const e = String(email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(e) || e.length > 254) return { ok: false, code: 'INVALID_EMAIL', error: 'Enter a valid email address.' };
      if (!db.subscribers.includes(e)) db.subscribers.push(e); persist(); return { ok: true };
    },
    /* ---- auth (mock only) ---- */
    async getSession() { reload(); const u = user(); return u ? { user: publicUser(u), session: { user: publicUser(u) } } : null; },
    onAuthChange(cb) { listeners.push(cb); },
    async signUp({ email, password, fullName, phone }) {
      reload(); const e = String(email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(e)) fail('INVALID_EMAIL', 'Enter a valid email address.');
      if (String(password || '').length < 8) fail('WEAK_PASSWORD', 'Password must be at least 8 characters.');
      if (db.users.some((u) => u.email === e)) fail('USER_EXISTS', 'An account with this email already exists. Try signing in instead.');
      if (phone && !PHONE_RE.test(phone)) fail('INVALID_PHONE', 'Enter a valid 10-digit Indian mobile number.');
      const u = { id: UUID(), email: e, password: String(password), full_name: String(fullName || '').trim().slice(0, 120) || null, phone: phone || null, email_confirmed_at: null, created_at: nowIso() };
      db.users.push(u); persist();
      return { user: publicUser(u), needsVerification: true };
    },
    async signIn(email, password) {
      reload(); const e = String(email || '').trim().toLowerCase(); const u = db.users.find((x) => x.email === e);
      if (!u || u.password !== String(password)) fail('INVALID_CREDENTIALS', 'Incorrect email or password.');
      if (!u.email_confirmed_at) fail('EMAIL_NOT_CONFIRMED', 'Please verify your email address before signing in.');
      setSession(u.id); emitAuth('SIGNED_IN'); return publicUser(u);
    },
    async signOut() { setSession(null); emitAuth('SIGNED_OUT'); },
    async requestPasswordReset(email) { reload(); const e = String(email || '').trim().toLowerCase(); if (!EMAIL_RE.test(e)) fail('INVALID_EMAIL', 'Enter a valid email address.'); return { ok: true }; },
    async updatePassword(password) { const u = requireUser(); if (String(password || '').length < 8) fail('WEAK_PASSWORD', 'Password must be at least 8 characters.'); u.password = String(password); persist(); return { ok: true }; },
    async resendVerification(email) { reload(); return { ok: true }; },
    async isAdmin() { reload(); return isAdminUser(user()); },
    async getProfile() { reload(); const u = requireUser(); return { id: u.id, email: u.email, full_name: u.full_name, phone: u.phone, created_at: u.created_at }; },
    async updateProfile(fields) {
      reload(); const u = requireUser(); const full_name = String(fields.full_name || '').trim();
      if (full_name.length < 2 || full_name.length > 120) fail('INVALID_INPUT', 'Enter your full name.');
      const phone = String(fields.phone || '').replace(/\D/g, ''); if (phone && !PHONE_RE.test(phone)) fail('INVALID_INPUT', 'Enter a valid 10-digit Indian mobile number.');
      u.full_name = full_name; u.phone = phone || null; persist(); return { id: u.id, email: u.email, full_name: u.full_name, phone: u.phone };
    },
    async deleteAccountData() { return { ok: false, error: 'Account deletion is handled by support.' }; },
    async getWishlist() { reload(); const u = requireUser(); return (db.wishlists[u.id] || []).filter((id) => db.products.some((p) => p.id === id && p.status === 'published')); },
    async mergeWishlist(ids) {
      reload(); const u = requireUser(); const set = new Set(db.wishlists[u.id] || []);
      (ids || []).forEach((id) => { if (db.products.some((p) => p.id === id && p.status === 'published')) set.add(id); });
      db.wishlists[u.id] = Array.from(set); persist(); return clone(db.wishlists[u.id]);
    },
    async addServerWishlist(productId) { reload(); const u = requireUser(); const set = new Set(db.wishlists[u.id] || []); if (db.products.some((p) => p.id === productId && p.status === 'published')) set.add(productId); db.wishlists[u.id] = Array.from(set); persist(); },
    async removeServerWishlist(productId) { reload(); const u = requireUser(); db.wishlists[u.id] = (db.wishlists[u.id] || []).filter((id) => id !== productId); persist(); },
    async getServerCart() { reload(); const u = user(); return u ? clone(db.carts[u.id] || []) : []; },
    async syncCart(items) { reload(); const u = requireUser(); const clean = []; (items || []).forEach((it) => { const info = variantInfo(it.variant_id); if (info && info.p.status === 'published' && info.v.is_active && info.v.stock > 0) { const q = Math.min(10, Math.max(1, parseInt(it.qty, 10) || 1)); const ex = clean.find((c) => c.variant_id === it.variant_id); if (ex) ex.qty = Math.min(10, ex.qty + q); else clean.push({ variant_id: it.variant_id, qty: Math.min(q, info.v.stock) }); } }); db.carts[u.id] = clean; persist(); return true; },
    async listAddresses() { reload(); const u = requireUser(); return clone(db.addresses.filter((a) => a.user_id === u.id).sort((a, b) => Number(b.is_default) - Number(a.is_default) || String(b.created_at).localeCompare(String(a.created_at)))); },
    async saveAddress(addr) {
      reload(); const u = requireUser(); const payload = validateAddress(addr); const t = nowIso();
      let row;
      if (addr.id) { row = db.addresses.find((a) => a.id === addr.id && a.user_id === u.id); if (!row) fail('NOT_FOUND', 'Address not found.'); Object.assign(row, payload, { updated_at: t }); }
      else { row = { id: UUID(), user_id: u.id, ...payload, created_at: t, updated_at: t }; db.addresses.push(row); }
      if (payload.is_default || db.addresses.filter((a) => a.user_id === u.id).length === 1) { db.addresses.filter((a) => a.user_id === u.id).forEach((a) => { a.is_default = a.id === row.id; }); }
      persist(); return clone(row);
    },
    async deleteAddress(id) { reload(); const u = requireUser(); db.addresses = db.addresses.filter((a) => !(a.id === id && a.user_id === u.id)); persist(); },
    async setDefaultAddress(id) { reload(); const u = requireUser(); const row = db.addresses.find((a) => a.id === id && a.user_id === u.id); if (!row) fail('NOT_FOUND', 'Address not found.'); db.addresses.filter((a) => a.user_id === u.id).forEach((a) => { a.is_default = a.id === id; }); persist(); },
    async getMyOrders() { reload(); const u = requireUser(); return clone(db.orders.filter((o) => o.user_id === u.id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))).map((o) => ({ ...o, order_status_history: o.order_status_history.slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))) })); },
    async cancelMyOrder(id, reason) {
      reload(); const u = requireUser(); if (setting('checkout.allow_customer_cancel', true) === false) return { ok: false, code: 'CANCEL_DISABLED', error: 'Please contact support to cancel this order.' };
      const o = db.orders.find((x) => x.id === id && x.user_id === u.id); if (!o) return { ok: false, code: 'NOT_FOUND', error: 'Order not found.' };
      if (!['pending', 'confirmed'].includes(o.status)) return { ok: false, code: 'CANNOT_CANCEL', error: 'This order can no longer be cancelled online. Please contact support.' };
      const wasPaid = o.payment_status === 'paid'; const from = o.status;
      releaseStock(o); if (o.coupon_id) { const c = db.coupons.find((x) => x.id === o.coupon_id); if (c) c.used_count = Math.max(0, c.used_count - 1); }
      o.status = 'cancelled'; o.cancelled_at = nowIso(); o.cancel_reason = String(reason || '').trim().slice(0, 300) || 'Cancelled by customer';
      if (wasPaid) { o.payment_status = 'refund_pending'; o.payments.forEach((p) => { if (p.status === 'paid') p.status = 'refund_pending'; }); }
      addHistory(o, from, 'cancelled', o.cancel_reason); refreshOrder(o); persist(); return { ok: true, status: 'cancelled', payment_status: o.payment_status };
    },
    async requestReturn(id, reason) {
      reload(); const u = requireUser(); const text = String(reason || '').trim(); const days = Number(setting('shipping.return_window_days', 0)) || 0;
      if (days <= 0) return { ok: false, code: 'RETURNS_DISABLED', error: 'Online return requests are not available. Please contact support.' };
      if (text.length < 5 || text.length > 500) return { ok: false, code: 'INVALID_REASON', error: 'Tell us briefly why you want to return this order (5–500 characters).' };
      const o = db.orders.find((x) => x.id === id && x.user_id === u.id); if (!o) return { ok: false, code: 'NOT_FOUND', error: 'Order not found.' };
      if (o.status !== 'delivered' || !o.delivered_at) return { ok: false, code: 'CANNOT_RETURN', error: 'Only delivered orders can be returned.' };
      if (Date.now() > new Date(o.delivered_at).getTime() + days * 86400000) return { ok: false, code: 'RETURN_WINDOW_CLOSED', error: 'The return window for this order has closed.' };
      o.status = 'return_requested'; o.return_requested_at = nowIso(); o.return_reason = text; addHistory(o, 'delivered', 'return_requested', text); refreshOrder(o); persist(); return { ok: true, status: 'return_requested' };
    },
    /* ---- mock payment helper (only used by mock checkout UI) ---- */
    async mockMarkPaid(orderId, token) {
      reload(); const o = db.orders.find((x) => x.id === orderId); if (!o) fail('NOT_FOUND', 'Order not found.');
      const u = user(); const allowed = (u && o.user_id === u.id) || (token && o.guest_token === token);
      if (!allowed) fail('NOT_FOUND', 'Order not found.');
      if (o.payment_status !== 'pending' || o.status !== 'pending') fail('NOT_PAYABLE', 'This order is not awaiting payment.');
      if (o.reservation_expires_at && new Date(o.reservation_expires_at).getTime() < Date.now()) fail('RESERVATION_EXPIRED', 'The payment window for this order has expired. Please place a new order.');
      const t = nowIso(); const payId = 'pay_mock_' + UUID().slice(0, 12);
      const p = o.payments.find((x) => ['created', 'pending', 'failed'].includes(x.status)) || o.payments[0];
      p.status = 'paid'; p.provider_payment_id = payId; p.provider_order_id = 'order_mock_' + UUID().slice(0, 8); p.signature_verified = true; p.method = 'mock'; p.updated_at = t;
      o.payment_status = 'paid'; o.reservation_expires_at = null;
      if (o.status === 'pending') { o.status = 'confirmed'; addHistory(o, 'pending', 'confirmed', 'Payment received · ' + payId + ' (mock backend)'); }
      refreshOrder(o); persist(); return { ok: true, order_status: o.status, payment_status: 'paid' };
    },
    admin
  };
  return api;
}

function validateAddress(addr) {
  const label = String(addr.label || 'Home').trim() || 'Home'; const full_name = String(addr.full_name || '').trim(); const phone = String(addr.phone || '').replace(/\D/g, '');
  const line1 = String(addr.line1 || '').trim(); const line2 = String(addr.line2 || '').trim(); const city = String(addr.city || '').trim(); const state = String(addr.state || '').trim(); const pincode = String(addr.pincode || '').trim();
  if (label.length > 30) fail('ADDRESS_INVALID', 'Label must be 30 characters or fewer.');
  if (full_name.length < 2 || full_name.length > 120) fail('ADDRESS_INVALID', 'Enter the recipient’s full name.');
  if (!PHONE_RE.test(phone)) fail('ADDRESS_INVALID', 'Enter a valid 10-digit Indian mobile number.');
  if (line1.length < 5 || line1.length > 200) fail('ADDRESS_INVALID', 'Enter your full street address (house / flat, building, street).');
  if (line2.length > 200) fail('ADDRESS_INVALID', 'Address line 2 is too long.');
  if (city.length < 2 || city.length > 80) fail('ADDRESS_INVALID', 'Enter your city.');
  if (!INDIAN_STATES.includes(state)) fail('ADDRESS_INVALID', 'Select your state.');
  if (!PIN_RE.test(pincode)) fail('ADDRESS_INVALID', 'Enter a valid 6-digit PIN code.');
  return { label, full_name, phone, line1, line2: line2 || null, city, state, pincode, is_default: Boolean(addr.is_default) };
}
function orderPublic(o) {
  return {
    id: o.id, order_number: o.order_number, status: o.status, payment_status: o.payment_status, subtotal_paise: o.subtotal_paise, discount_paise: o.discount_paise, shipping_paise: o.shipping_paise, total_paise: o.total_paise, coupon_code: o.coupon_code,
    full_name: o.full_name, email: o.email, phone: o.phone, shipping_address: o.shipping_address, customer_note: o.customer_note, courier_name: o.courier_name, tracking_number: o.tracking_number, tracking_url: o.tracking_url,
    dispatched_at: o.dispatched_at, delivered_at: o.delivered_at, cancelled_at: o.cancelled_at, cancel_reason: o.cancel_reason, return_requested_at: o.return_requested_at, return_reason: o.return_reason,
    refund_amount_paise: o.refund_amount_paise, refunded_at: o.refunded_at, created_at: o.created_at, reservation_expires_at: o.reservation_expires_at
  };
}

/* ------------------------- test-only helpers (mock) ------------------------ */
function testDb(mutator) { const db = loadDb(); const out = mutator(db); saveDb(db); return out; }
function makeProduct(db, { name, slug, sku, category, price, mrp, featured, isNew, sizes, colors, stock, description }) {
  const t = nowIso(); const cat = db.categories.find((c) => c.slug === category);
  const id = UUID(); const product = {
    id, category_id: cat.id, name, slug, sku, short_description: description || 'Test catalogue item for automated verification.', description: description || 'Test catalogue item for automated verification. Not a real product.',
    price_paise: price, mrp_paise: mrp, fabric: '100% cotton', fit: 'Relaxed fit', care: 'Machine wash cold', tags: ['test'], weight_grams: 300,
    status: 'published', is_featured: Boolean(featured), is_new: Boolean(isNew), published_at: t, created_at: t, updated_at: t, product_images: [], product_variants: []
  };
  let vi = 0;
  colors.forEach((c, ci) => {
    const imgId = UUID();
    product.product_images.push({ id: imgId, product_id: id, url: svgImage(name, c.hex, c.altHex || '#d9d6cf', `Test image ${ci + 1}`), storage_path: null, alt_text: `${name} test image in ${c.name}`, color: c.name, sort_order: ci + 1, is_primary: ci === 0, created_at: t });
    sizes.forEach((s) => {
      vi += 1;
      product.product_variants.push({ id: UUID(), product_id: id, sku: `${sku}-${c.name.slice(0, 3).toUpperCase()}-${s}`.slice(0, 40), size: s, color: c.name, color_hex: c.hex, price_override_paise: null, stock: stock == null ? 12 : stock, is_active: true, sort_order: vi, created_at: t, updated_at: t });
    });
  });
  db.products.push(product);
  return product;
}
if (typeof window !== 'undefined') {
  window.__ashMock = {
    reset() { saveDb(blankDb()); try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ } location.reload(); },
    raw() { return loadDb(); },
    mutate(fn) { return testDb(fn); },
    seedCatalogue() {
      return testDb((db) => {
        if (db.products.some((p) => p.slug === 'test-heavyweight-tee')) return 'exists';
        makeProduct(db, { name: 'Test Heavyweight Tee', slug: 'test-heavyweight-tee', sku: 'TST-TEE-01', category: 'tshirts', price: 79900, mrp: 129900, featured: true, isNew: true, sizes: ['S', 'M', 'L', 'XL'], colors: [{ name: 'Black', hex: '#171717' }, { name: 'Off White', hex: '#efeae0' }] });
        makeProduct(db, { name: 'Test Relaxed Shirt', slug: 'test-relaxed-shirt', sku: 'TST-SHR-01', category: 'shirts', price: 119900, mrp: 169900, featured: true, isNew: true, sizes: ['M', 'L', 'XL'], colors: [{ name: 'Navy', hex: '#1d2a44' }, { name: 'Sand', hex: '#cbb999' }] });
        makeProduct(db, { name: 'Test Straight Jeans', slug: 'test-straight-jeans', sku: 'TST-JNS-01', category: 'jeans', price: 149900, mrp: 219900, featured: true, isNew: false, sizes: ['30', '32', '34', '36'], colors: [{ name: 'Indigo', hex: '#2b3d5c' }] });
        makeProduct(db, { name: 'Test Utility Cargo', slug: 'test-utility-cargo', sku: 'TST-CRG-01', category: 'cargo', price: 139900, mrp: 199900, featured: false, isNew: true, sizes: ['30', '32', '34'], colors: [{ name: 'Olive', hex: '#4b5138' }, { name: 'Black', hex: '#171717' }] });
        makeProduct(db, { name: 'Test Striped Tee', slug: 'test-striped-tee', sku: 'TST-TEE-02', category: 'tshirts', price: 69900, mrp: 99900, featured: false, isNew: true, sizes: ['S', 'M', 'L'], colors: [{ name: 'Grey', hex: '#8c8c8c' }] });
        makeProduct(db, { name: 'Test Oxford Shirt', slug: 'test-oxford-shirt', sku: 'TST-SHR-02', category: 'shirts', price: 129900, mrp: 179900, featured: false, isNew: false, sizes: ['M', 'L', 'XL'], colors: [{ name: 'White', hex: '#f6f5f1' }] });
        makeProduct(db, { name: 'Test Wide Jeans', slug: 'test-wide-jeans', sku: 'TST-JNS-02', category: 'jeans', price: 159900, mrp: 229900, featured: false, isNew: false, sizes: ['30', '32', '34'], colors: [{ name: 'Washed Blue', hex: '#6f8bb0' }] });
        makeProduct(db, { name: 'Test Cargo Trouser', slug: 'test-cargo-trouser', sku: 'TST-CRG-02', category: 'cargo', price: 129900, mrp: 189900, featured: false, isNew: false, sizes: ['30', '32', '34', '36'], colors: [{ name: 'Charcoal', hex: '#3b3b3d' }] });
        return 'seeded';
      });
    },
    seedAdmin(email = 'admin@ash.test', password = 'Admin#12345') {
      return testDb((db) => {
        let u = db.users.find((x) => x.email === email);
        if (!u) { u = { id: UUID(), email, password, full_name: 'Store Admin', phone: null, email_confirmed_at: nowIso(), created_at: nowIso() }; db.users.push(u); }
        if (!db.adminIds.includes(u.id)) db.adminIds.push(u.id);
        return { email, password, userId: u.id };
      });
    },
    seedCustomer(email = 'customer@ash.test', password = 'Customer#123', fullName = 'Test Customer', phone = '9876543210') {
      return testDb((db) => {
        let u = db.users.find((x) => x.email === email);
        if (!u) { u = { id: UUID(), email, password, full_name: fullName, phone, email_confirmed_at: nowIso(), created_at: nowIso() }; db.users.push(u); }
        else { u.email_confirmed_at = u.email_confirmed_at || nowIso(); u.password = password; }
        return { email, password, userId: u.id };
      });
    },
    confirmEmail(email) { return testDb((db) => { const u = db.users.find((x) => x.email === String(email).toLowerCase()); if (u) u.email_confirmed_at = nowIso(); return Boolean(u); }); }
  };
}

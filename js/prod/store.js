/* Global storefront state: settings, categories, auth session, cart, wishlist.
   Works with either the Supabase backend (live) or the local test backend. */
import { ApiError, toast, normalizeProduct } from './util.js';

const CONFIG = window.ASH_CONFIG || {};
const CART_KEY = 'ash.cart.v2';
const WISHLIST_KEY = 'ash.wishlist.v2';
const ORDER_CART_KEY = 'ash.order-cart-snapshots.v1';

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const value = JSON.parse(raw);
    return value == null ? fallback : value;
  } catch { return fallback; }
}
function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage may be full or blocked */ }
}
function cleanCart(items) {
  if (!Array.isArray(items)) return [];
  const seen = new Map();
  for (const it of items) {
    if (!it || typeof it.variant_id !== 'string') continue;
    const qty = Math.max(1, Math.min(10, parseInt(it.qty, 10) || 1));
    seen.set(it.variant_id, Math.min(10, (seen.get(it.variant_id) || 0) + qty));
  }
  return Array.from(seen, ([variant_id, qty]) => ({ variant_id, qty }));
}

export const Store = {
  config: CONFIG,
  api: null,
  ready: false,
  settings: {},
  categories: [],
  user: null,
  profile: null,
  isAdmin: false,
  cart: [],
  wishlist: [],
  _listeners: {},
  _initPromise: null,
  _authUserId: null,
  _syncTimer: null,

  on(event, cb) {
    (this._listeners[event] = this._listeners[event] || []).push(cb);
    return () => { this._listeners[event] = (this._listeners[event] || []).filter((fn) => fn !== cb); };
  },
  emit(event, detail) {
    (this._listeners[event] || []).forEach((fn) => { try { fn(detail); } catch (err) { console.error(err); } });
  },

  setting(key, fallback) {
    const value = this.settings[key];
    return value === undefined || value === null ? fallback : value;
  },
  profileInfo() {
    return this.setting('store.profile', {}) || {};
  },
  shipping() {
    const fee = Number(this.setting('shipping.fee_paise', 0)) || 0;
    const threshold = Number(this.setting('shipping.free_threshold_paise', 0)) || 0;
    return { fee_paise: Math.max(0, fee), free_threshold_paise: Math.max(0, threshold), return_window_days: Number(this.setting('shipping.return_window_days', 0)) || 0 };
  },
  paymentsEnabled() {
    return this.setting('checkout.online_payments_enabled', false) === true;
  },

  async init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = (async () => {
      try {
        const mod = CONFIG.backend === 'mock' ? await import('./backend-mock.js') : await import('./backend-live.js');
        this.api = await mod.createBackend(CONFIG);
      } catch (err) {
        console.error('Backend init failed', err);
        this.initError = 'The store could not connect to its backend. Please check your connection and try again.';
        this.api = null;
        return this;
      }
      try {
        const [settings, categories] = await Promise.all([this.api.getSettings(), this.api.listCategories()]);
        this.settings = settings || {};
        this.categories = categories || [];
      } catch (err) {
        console.error('Failed loading settings', err);
        this.initError = 'The store could not load its settings. Please try again shortly.';
      }
      this.cart = cleanCart(readJson(CART_KEY, []));
      const wl = readJson(WISHLIST_KEY, []);
      this.wishlist = Array.isArray(wl) ? wl.filter((x) => typeof x === 'string') : [];
      this.api.onAuthChange((evt) => { this._handleAuthEvent(evt).catch((e) => console.error('auth event', e)); });
      try {
        const session = await this.api.getSession();
        // Restoring an existing session on page load is not a fresh sign-in:
        // never re-merge the already-synced local bag/wishlist with the server copy.
        if (session?.user) await this._applySession(session.user, false);
      } catch (err) { console.warn('session check failed', err); }
      // Reconcile saved payment orders on reload. A successful payment removes
      // purchased quantities; a cancelled/failed session leaves the cart intact.
      await this._reconcileOrderCartSnapshots();
      this.ready = true;
      this.emit('ready');
      return this;
    })();
    return this._initPromise;
  },

  async _handleAuthEvent(evt) {
    if (!evt || !evt.event) return;
    if (evt.event === 'SIGNED_OUT') {
      this._authUserId = null;
      this.user = null; this.profile = null; this.isAdmin = false;
      this._emitAuth();
      return;
    }
    if ((evt.event === 'SIGNED_IN' || evt.event === 'TOKEN_REFRESHED' || evt.event === 'INITIAL_SESSION') && evt.session?.user) {
      const uid = evt.session.user.id;
      if (this._authUserId === uid && this.user) return;
      await this._applySession(evt.session.user, evt.event === 'SIGNED_IN');
    }
  },

  async _applySession(user, merge) {
    const first = this._authUserId !== user.id;
    this._authUserId = user.id;
    this.user = { id: user.id, email: user.email, email_confirmed_at: user.email_confirmed_at || null };
    try { this.profile = await this.api.getProfile(); } catch { this.profile = null; }
    try { this.isAdmin = await this.api.isAdmin(); } catch { this.isAdmin = false; }
    if (first) {
      // merge guest wishlist
      try {
        if (merge && this.wishlist.length) {
          const merged = await this.api.mergeWishlist(this.wishlist);
          this.wishlist = Array.isArray(merged) ? merged : this.wishlist;
          writeJson(WISHLIST_KEY, this.wishlist);
        } else {
          const serverIds = await this.api.getWishlist();
          if (Array.isArray(serverIds)) { this.wishlist = serverIds; writeJson(WISHLIST_KEY, this.wishlist); }
        }
      } catch (err) { console.warn('wishlist merge failed', err); }
      // merge guest cart with server cart. When a payment is pending, the
      // order-creation RPC has already removed purchased lines from server cart.
      // Keep the locally saved cart snapshot until the payment is resolved.
      try {
        const serverItems = await this.api.getServerCart();
        const local = this.cart.slice();
        const savedOrders = readJson(ORDER_CART_KEY, {});
        const hasUnresolvedOrder = Object.keys(savedOrders).length > 0;
        let merged = local;
        if ((merge && Array.isArray(serverItems) && serverItems.length) || hasUnresolvedOrder) {
          merged = cleanCart([...(Array.isArray(serverItems) ? serverItems : []), ...local]);
        }
        this.cart = merged;
        writeJson(CART_KEY, this.cart);
        // Do not sync while an order is unresolved: stock is still reserved and
        // syncCart may discard the reserved variants as unavailable.
        if (!hasUnresolvedOrder) await this.api.syncCart(this.cart);
      } catch (err) { console.warn('cart merge failed', err); }
    }
    this._emitAuth();
  },

  _emitAuth() {
    this.updateHeaderCounts();
    this.emit('auth');
  },

  async refreshUser() {
    if (!this.api) return;
    try {
      const session = await this.api.getSession();
      if (session?.user) await this._applySession(session.user, false);
    } catch (err) { console.warn(err); }
  },

  async signOut() {
    if (!this.api) return;
    await this.api.signOut();
    this._authUserId = null; this.user = null; this.profile = null; this.isAdmin = false;
    this._emitAuth();
    this.emit('auth');
  },

  /* ---------------- cart ---------------- */
  cartCount() { return this.cart.reduce((n, it) => n + it.qty, 0); },
  _saveCart(sync) {
    writeJson(CART_KEY, this.cart);
    this.updateHeaderCounts();
    this.emit('cart');
    if (sync && this.user && this.api) {
      clearTimeout(this._syncTimer);
      this._syncTimer = setTimeout(() => { this.api.syncCart(this.cart).catch(() => {}); }, 250);
    }
  },
  addToCart(variantId, qty) {
    const add = Math.max(1, Math.min(10, parseInt(qty, 10) || 1));
    const existing = this.cart.find((it) => it.variant_id === variantId);
    if (existing) existing.qty = Math.min(10, existing.qty + add);
    else this.cart.push({ variant_id: variantId, qty: add });
    this._saveCart(true);
  },
  setQty(variantId, qty) {
    const q = Math.max(1, Math.min(10, parseInt(qty, 10) || 1));
    const item = this.cart.find((it) => it.variant_id === variantId);
    if (!item) return;
    item.qty = q;
    this._saveCart(true);
  },
  removeFromCart(variantId) {
    const before = this.cart.length;
    this.cart = this.cart.filter((it) => it.variant_id !== variantId);
    if (this.cart.length !== before) this._saveCart(true);
  },
  clearCart() {
    // Explicit cart clearing is reserved for user-initiated empty-cart actions.
    this.cart = [];
    this._saveCart(true);
  },
  rememberOrderCart(orderId, items, token) {
    if (!orderId || !Array.isArray(items) || !items.length) return;
    const snapshots = readJson(ORDER_CART_KEY, {});
    snapshots[orderId] = { items: cleanCart(items), token: token || null, created_at: Date.now() };
    // Bound local storage growth if a customer abandons multiple orders.
    const entries = Object.entries(snapshots).sort((a, b) => (b[1]?.created_at || 0) - (a[1]?.created_at || 0));
    for (const [id] of entries.slice(20)) delete snapshots[id];
    writeJson(ORDER_CART_KEY, snapshots);
  },
  getActiveOrderCart() {
    const snapshots = readJson(ORDER_CART_KEY, {});
    const entry = Object.entries(snapshots)
      .filter(([, value]) => Array.isArray(value?.items) && value.items.length)
      .sort((a, b) => (b[1]?.created_at || 0) - (a[1]?.created_at || 0))[0];
    if (!entry) return null;
    const [orderId, snapshot] = entry;
    return { orderId, token: snapshot.token || null, items: snapshot.items, created_at: snapshot.created_at };
  },
  async _reconcileOrderCartSnapshots() {
    if (!this.api?.getOrder) return;
    const snapshots = readJson(ORDER_CART_KEY, {});
    const entries = Object.entries(snapshots)
      .filter(([, value]) => Array.isArray(value?.items) && value.items.length)
      .sort((a, b) => (a[1]?.created_at || 0) - (b[1]?.created_at || 0));
    if (!entries.length) return;
    for (const [orderId, snapshot] of entries) {
      // The guest token is a bearer credential returned by create_order.
      // Without it, retain the snapshot rather than risk losing the cart.
      if (!snapshot.token) continue;
      try {
        const res = await this.api.getOrder(orderId, snapshot.token);
        if (!res?.ok || !res.order) continue;
        if (res.order.payment_status === 'paid') {
          this.completeOrderCart(orderId);
        } else if (res.order.payment_status === 'failed' || res.order.status === 'cancelled') {
          this.forgetOrderCart(orderId);
        }
      } catch (err) { console.warn('saved order reconciliation failed', err); }
    }
    // Re-sync a signed-in customer's saved cart only once all payment sessions
    // have reached a terminal state and their stock reservations are resolved.
    if (this.user && !Object.keys(readJson(ORDER_CART_KEY, {})).length) {
      try { await this.api.syncCart(this.cart); } catch (err) { console.warn('cart restore sync failed', err); }
    }
  },
  completeOrderCart(orderId) {
    const snapshots = readJson(ORDER_CART_KEY, {});
    const snapshot = snapshots[orderId];
    if (!snapshot || !Array.isArray(snapshot.items)) return false;
    const purchased = new Map(snapshot.items.map((item) => [item.variant_id, item.qty]));
    this.cart = this.cart
      .map((item) => ({ ...item, qty: Math.max(0, item.qty - (purchased.get(item.variant_id) || 0)) }))
      .filter((item) => item.qty > 0);
    delete snapshots[orderId];
    writeJson(ORDER_CART_KEY, snapshots);
    this._saveCart(Object.keys(snapshots).length === 0);
    return true;
  },
  forgetOrderCart(orderId) {
    const snapshots = readJson(ORDER_CART_KEY, {});
    if (!Object.prototype.hasOwnProperty.call(snapshots, orderId)) return;
    delete snapshots[orderId];
    writeJson(ORDER_CART_KEY, snapshots);
    if (!Object.keys(snapshots).length && this.user && this.api) this._saveCart(true);
  },

  /* ---------------- wishlist ---------------- */
  isWishlisted(productId) { return this.wishlist.includes(productId); },
  async toggleWishlist(productId) {
    const has = this.isWishlisted(productId);
    if (has) this.wishlist = this.wishlist.filter((id) => id !== productId);
    else this.wishlist = [productId, ...this.wishlist];
    writeJson(WISHLIST_KEY, this.wishlist);
    this.markWishlistButtons();
    this.updateHeaderCounts();
    this.emit('wishlist');
    if (this.user && this.api) {
      try {
        if (has) await this.api.removeServerWishlist(productId);
        else await this.api.addServerWishlist(productId);
      } catch (err) {
        console.warn('wishlist sync failed', err);
      }
    }
    toast(has ? 'Removed from your wishlist.' : 'Saved to your wishlist.');
    return !has;
  },
  markWishlistButtons(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-wishlist]').forEach((btn) => {
      const id = btn.getAttribute('data-wishlist');
      const active = this.isWishlisted(id);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      const label = btn.querySelector('[data-wishlist-label]');
      if (label) label.textContent = active ? 'SAVED TO WISHLIST' : 'SAVE TO WISHLIST';
      else btn.setAttribute('aria-label', active ? 'Remove from wishlist' : 'Save to wishlist');
    });
  },

  updateHeaderCounts() {
    const count = this.cartCount();
    const saved = this.wishlist.length;
    document.querySelectorAll('[data-cart-count]').forEach((n) => { n.textContent = String(count); });
    document.querySelectorAll('[data-menu-cart-count]').forEach((n) => { n.textContent = String(count); });
    document.querySelectorAll('[data-cart-link]').forEach((l) => l.setAttribute('aria-label', 'Cart, ' + count + (count === 1 ? ' item' : ' items')));
    document.querySelectorAll('[data-wishlist-count]').forEach((n) => { n.textContent = String(saved); n.hidden = saved === 0; });
    document.querySelectorAll('[data-menu-wishlist-count]').forEach((n) => { n.textContent = String(saved); });
    document.querySelectorAll('[data-open-wishlist]').forEach((b) => b.setAttribute('aria-label', 'Wishlist, ' + saved + (saved === 1 ? ' saved item' : ' saved items')));
    this.updateAccountUI();
  },

  updateAccountUI() {
    const label = this.user ? ((this.profile?.full_name || this.user.email || 'Account').split(/\s+/)[0]).toUpperCase() : 'SIGN IN';
    document.querySelectorAll('[data-account-label]').forEach((n) => { n.textContent = label; });
    document.querySelectorAll('[data-account-link]').forEach((a) => {
      a.setAttribute('href', this.user ? '/account.html' : '/login.html');
      a.setAttribute('aria-label', this.user ? 'Your account' : 'Sign in or create an account');
      a.setAttribute('title', this.user ? 'Your account' : 'Sign in or create an account');
      a.classList.toggle('is-signed-in', Boolean(this.user));
    });
    document.querySelectorAll('[data-account-footer]').forEach((a) => {
      a.textContent = this.user ? 'My account' : 'Sign in';
      a.setAttribute('href', this.user ? '/account.html' : '/login.html');
    });
  },

  /** Fetch and normalize one product. */
  async getProduct(slugOrId) {
    const row = await this.api.getProduct(slugOrId);
    return normalizeProduct(row);
  },

  /** Quote the current cart on the server. */
  async quote(couponCode) {
    if (!this.cart.length) return { ok: false, code: 'CART_EMPTY', error: 'Your cart is empty.' };
    return this.api.quoteCart(this.cart, couponCode || null);
  }
};

export { ApiError };

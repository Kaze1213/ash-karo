/* Live backend: Supabase Auth + Postgres (RLS) + Storage + Edge Functions.
   This is the only backend shipped in production builds. Never place a
   service_role key or Razorpay secret in this file or in window.ASH_CONFIG. */
import { ApiError } from './util.js';

// Keep the storefront readable against the pre-migration Supabase schema. The
// weight_grams and price_override_paise aliases are added by migration 001; the
// normalizer below falls back to legacy product/variant fields until it is applied.
const PRODUCT_SELECT_LEGACY = 'id,name,slug,short_description,description,sku,price_paise,mrp_paise,fabric,fit,care,tags,status,is_featured,is_new,created_at,published_at,category_id,category:categories(id,slug,name),product_images(id,url,storage_path,alt_text,color,sort_order,is_primary),product_variants(id,sku,size,color,color_hex,price_paise,stock,is_active,sort_order)';
const PRODUCT_SELECT = 'id,name,slug,short_description,description,sku,price_paise,mrp_paise,fabric,fit,care,tags,status,is_featured,is_new,created_at,published_at,category_id,department,category:categories(id,slug,name),product_images(id,url,storage_path,alt_text,color,sort_order,is_primary),product_variants(id,sku,size,color,color_hex,price_paise,stock,is_active,sort_order)';
const DEPARTMENTS = ['male', 'female', 'kids'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UPLOAD_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const LEGACY_ORDER_STATUS = {
  pending: 'Pending', confirmed: 'Confirmed', processing: 'Processing', packed: 'Packed',
  shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled',
  returned: 'Returned', refunded: 'Refunded'
};

function normalizeStatus(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, '_');
}

function normalizeCategory(row) {
  return row ? { ...row, show_in_nav: row.show_in_nav !== false } : row;
}

function missingDepartmentColumn(error) {
  const message = [error?.message, error?.details, error?.hint].filter(Boolean).join(' ');
  return ['42703', 'PGRST204'].includes(String(error?.code || '')) && /department/i.test(message);
}

function normalizeProduct(row) {
  if (!row) return row;
  return {
    ...row,
    department: DEPARTMENTS.includes(String(row.department || '').toLowerCase()) ? String(row.department).toLowerCase() : 'male',
    weight_grams: row.weight_grams ?? null,
    product_variants: (row.product_variants || []).map((variant) => ({
      ...variant,
      price_override_paise: variant.price_override_paise ?? variant.price_paise ?? null
    }))
  };
}

function normalizeOrder(row) {
  if (!row) return row;
  const address = row.shipping_address || {
    full_name: row.shipping_name || row.customer_name || row.full_name || '',
    phone: row.shipping_phone || row.customer_phone || row.phone || '',
    line1: row.shipping_line1 || row.line1 || '',
    line2: row.shipping_line2 || row.line2 || '',
    landmark: row.shipping_landmark || row.landmark || '',
    city: row.shipping_city || row.city || '',
    state: row.shipping_state || row.state || '',
    pincode: row.shipping_pincode || row.pincode || '',
    country: row.shipping_country || row.country || 'IN'
  };
  const items = (row.order_items || []).map((item) => ({
    ...item,
    qty: item.qty ?? item.quantity ?? 0,
    image_url: item.image_url ?? item.image_path ?? null
  })).sort((a, b) => (a.id || 0) - (b.id || 0));
  const history = (row.order_status_history || []).map((item) => ({
    ...item,
    status: normalizeStatus(item.status ?? item.to_status),
    from_status: item.from_status ? normalizeStatus(item.from_status) : null,
    to_status: item.to_status ? normalizeStatus(item.to_status) : undefined
  })).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  return {
    ...row,
    full_name: row.full_name || row.customer_name || row.shipping_name || '',
    email: row.email || row.customer_email || '',
    phone: row.phone || row.customer_phone || row.shipping_phone || '',
    shipping_address: address,
    status: normalizeStatus(row.status),
    payment_status: normalizeStatus(row.payment_status),
    dispatched_at: row.dispatched_at ?? row.shipped_at ?? null,
    order_items: items,
    order_notes: row.order_notes || [],
    order_status_history: history
  };
}

function friendly(error) {
  const msg = String(error?.message || 'Request failed.');
  const map = [
    [/Invalid login credentials/i, 'Incorrect email or password.'],
    [/Email not confirmed/i, 'Please verify your email address before signing in.'],
    [/User already registered/i, 'An account with this email already exists. Try signing in instead.'],
    [/Password should be at least/i, 'Password must be at least 8 characters.'],
    [/For security purposes/i, 'Too many attempts. Please wait a moment and try again.'],
    [/Failed to fetch|NetworkError|Load failed/i, 'Network error. Check your connection and try again.'],
    [/row-level security|permission denied/i, 'You do not have permission to perform this action.'],
    [/duplicate key/i, 'That value is already in use. Please choose another.']
  ];
  for (const [re, text] of map) if (re.test(msg)) return text;
  return msg;
}

export async function createBackend(config) {
  if (!window.supabase?.createClient) throw new Error('Supabase library failed to load.');
  if (!config.supabaseUrl || !config.supabaseAnonKey) throw new Error('Supabase URL / publishable key are not configured.');
  const sb = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  function must(res) {
    if (res.error) throw new ApiError(friendly(res.error), res.error.code || 'ERROR', { raw: res.error });
    return res.data;
  }
  function unwrapRpc(data, error) {
    if (error) throw new ApiError(friendly(error), error.code || 'ERROR', { raw: error });
    if (data && data.ok === false) throw new ApiError(data.error || 'Request failed.', data.code || 'ERROR', data);
    return data;
  }
  async function rpcCall(name, args) {
    const res = await sb.rpc(name, args || {});
    return unwrapRpc(res.data, res.error);
  }
  async function rpcSoft(name, args) {
    const res = await sb.rpc(name, args || {});
    if (res.error) return { ok: false, code: res.error.code || 'ERROR', error: friendly(res.error) };
    return res.data;
  }
  async function currentUser() {
    const { data } = await sb.auth.getUser();
    return data?.user || null;
  }
  async function requireUser() {
    const user = await currentUser();
    if (!user) throw new ApiError('Please sign in to continue.', 'UNAUTHORIZED');
    return user;
  }
  function cleanSearch(q) {
    return String(q || '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  }
  const todayIso = () => new Date().toISOString().slice(0, 10);

  const api = {
    /* ---------------- catalogue & settings ---------------- */
    async getSettings() {
      const rows = must(await sb.from('site_settings').select('key,value'));
      const out = {};
      for (const r of rows || []) out[r.key] = r.value;
      return out;
    },
    async listCategories() {
      return (must(await sb.from('categories').select('*').eq('is_active', true).order('sort_order', { ascending: true })) || []).map(normalizeCategory);
    },
    async listProducts(params = {}) {
      const requestedDepartment = DEPARTMENTS.includes(String(params.department || '').toLowerCase()) ? String(params.department).toLowerCase() : '';
      const queryRows = async (includeDepartment) => {
        let q = sb.from('products').select(includeDepartment ? PRODUCT_SELECT : PRODUCT_SELECT_LEGACY).eq('status', 'published');
        if (params.category) {
          const cats = must(await sb.from('categories').select('id').eq('slug', params.category).eq('is_active', true));
          if (!cats || !cats.length) return { data: [], error: null };
          q = q.eq('category_id', cats[0].id);
        }
        const search = cleanSearch(params.q);
        if (search) q = q.or('name.ilike.%' + search + '%,short_description.ilike.%' + search + '%,sku.ilike.%' + search + '%,description.ilike.%' + search + '%');
        if (params.featured) q = q.eq('is_featured', true);
        if (params.isNew) q = q.eq('is_new', true);
        if (includeDepartment && requestedDepartment) q = q.eq('department', requestedDepartment);
        return q.order('created_at', { ascending: false });
      };
      let result = await queryRows(true);
      if (result.error && missingDepartmentColumn(result.error)) result = await queryRows(false);
      const rows = must(result) || [];
      const items = rows.map(normalizeProduct);
      const filteredItems = requestedDepartment ? items.filter((p) => p.department === requestedDepartment) : items;
      return { items: filteredItems, total: filteredItems.length };
    },
    async getBestSellerIds() {
      const res = await sb.rpc('best_seller_ids', { p_limit: 200 });
      if (res.error) return [];
      return Array.isArray(res.data) ? res.data : [];
    },
    async getProduct(slugOrId) {
      const key = String(slugOrId || '').trim();
      if (!key) return null;
      const query = (select) => UUID_RE.test(key)
        ? sb.from('products').select(select).eq('id', key).maybeSingle()
        : sb.from('products').select(select).eq('slug', key).maybeSingle();
      let res = await query(PRODUCT_SELECT);
      if (res.error && missingDepartmentColumn(res.error)) res = await query(PRODUCT_SELECT_LEGACY);
      if (res.error) { if (res.error.code === 'PGRST116') return null; throw new ApiError(friendly(res.error), res.error.code); }
      return normalizeProduct(res.data) || null;
    },
    async quoteCart(items, coupon) {
      const res = await sb.rpc('quote_cart', { p_items: items, p_coupon: coupon || null });
      if (res.error) throw new ApiError(friendly(res.error), res.error.code || 'ERROR');
      return res.data || { ok: false, code: 'ERROR', error: 'Could not price your bag.' };
    },
    async createOrder(payload) {
      return rpcSoft('create_order', {
        p_items: payload.items, p_contact: payload.contact, p_address: payload.address,
        p_coupon: payload.coupon || null, p_note: payload.note || null
      });
    },
    async getOrder(id, token) { return rpcSoft('get_order', { p_order_id: id, p_token: token || null }); },
    async trackOrder(orderNumber, contact) { return rpcSoft('track_order', { p_order_number: orderNumber, p_contact: contact }); },
    async subscribeNewsletter(email) { return rpcSoft('subscribe_newsletter', { p_email: email }); },

    /* ---------------- payments (called by checkout; secrets stay server-side) --------------- */
    async startPayment({ orderId, token }) {
      try {
        const res = await sb.functions.invoke('razorpay-create', { body: { order_id: orderId, token: token || null } });
        if (res.error) {
          let detail = null;
          try { detail = await res.error.context?.json?.(); } catch { /* ignore */ }
          return { ok: false, error: detail?.error || res.error.message || 'PAYMENT_START_FAILED', message: detail?.message || 'Could not start payment. Please try again.' };
        }
        return res.data || { ok: false, error: 'PAYMENT_START_FAILED', message: 'Could not start payment. Please try again.' };
      } catch (err) {
        return { ok: false, error: 'PAYMENT_START_FAILED', message: err?.message || 'Could not start payment. Please try again.' };
      }
    },
    async verifyPayment(payload) {
      try {
        const res = await sb.functions.invoke('razorpay-verify', {
          body: {
            order_id: payload.orderId, token: payload.token || null,
            razorpay_order_id: payload.razorpay_order_id, razorpay_payment_id: payload.razorpay_payment_id,
            razorpay_signature: payload.razorpay_signature
          }
        });
        if (res.error) {
          let detail = null;
          try { detail = await res.error.context?.json?.(); } catch { /* ignore */ }
          return { ok: false, error: detail?.error || res.error.message || 'VERIFY_FAILED', message: detail?.message || 'We could not verify this payment yet. If money was debited, it will be confirmed automatically or refunded.' };
        }
        return res.data || { ok: false, error: 'VERIFY_FAILED' };
      } catch (err) {
        return { ok: false, error: 'VERIFY_FAILED', message: err?.message || 'We could not verify this payment yet.' };
      }
    },

    /* ---------------- auth ---------------- */
    async getSession() {
      const { data } = await sb.auth.getSession();
      return data?.session ? { user: data.session.user, session: data.session } : null;
    },
    onAuthChange(cb) {
      sb.auth.onAuthStateChange((event, session) => { cb({ event, session }); });
    },
    async signUp({ email, password, fullName, phone }) {
      const { data, error } = await sb.auth.signUp({
        email, password,
        options: { data: { full_name: fullName || '', phone: phone || '' }, emailRedirectTo: window.location.origin + '/verify-email.html' }
      });
      if (error) throw new ApiError(friendly(error), error.code || 'SIGNUP_FAILED');
      return { user: data.user, needsVerification: !data.session };
    },
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new ApiError(friendly(error), error.code || 'SIGNIN_FAILED');
      return data.user;
    },
    async signOut() { await sb.auth.signOut(); },
    async requestPasswordReset(email) {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/reset-password.html' });
      if (error) throw new ApiError(friendly(error), error.code || 'RESET_FAILED');
    },
    async updatePassword(password) {
      const { error } = await sb.auth.updateUser({ password });
      if (error) throw new ApiError(friendly(error), error.code || 'UPDATE_FAILED');
    },
    async resendVerification(email) {
      const { error } = await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: window.location.origin + '/verify-email.html' } });
      if (error) throw new ApiError(friendly(error), error.code || 'RESEND_FAILED');
    },
    async isAdmin() {
      const user = await currentUser();
      if (!user) return false;
      const { data, error } = await sb.from('user_roles').select('role').eq('user_id', user.id).in('role', ['super_admin', 'admin']).limit(1).maybeSingle();
      return !error && Boolean(data);
    },
    async getProfile() {
      const user = await currentUser();
      if (!user) return null;
      const { data, error } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
      if (error) throw new ApiError(friendly(error), error.code);
      return data;
    },
    async updateProfile(fields) {
      const user = await requireUser();
      const { data, error } = await sb.from('profiles').update({ full_name: fields.full_name, phone: fields.phone || null }).eq('id', user.id).select('*').single();
      if (error) throw new ApiError(friendly(error), error.code);
      return data;
    },

    /* ---------------- wishlist & cart ---------------- */
    async getWishlist() {
      const user = await requireUser();
      const wishlist = must(await sb.from('wishlists').select('id').eq('user_id', user.id).maybeSingle());
      if (!wishlist) return [];
      const rows = must(await sb.from('wishlist_items').select('product_id').eq('wishlist_id', wishlist.id)) || [];
      const ids = rows.map((row) => row.product_id);
      if (!ids.length) return [];
      const published = must(await sb.from('products').select('id').in('id', ids).eq('status', 'published')) || [];
      const allowed = new Set(published.map((row) => row.id));
      return ids.filter((id) => allowed.has(id));
    },
    async mergeWishlist(ids) {
      const user = await requireUser();
      let wishlist = must(await sb.from('wishlists').select('id').eq('user_id', user.id).maybeSingle());
      if (!wishlist) wishlist = must(await sb.from('wishlists').insert({ user_id: user.id }).select('id').single());
      const uniqueIds = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => UUID_RE.test(String(id))))];
      const published = uniqueIds.length
        ? (must(await sb.from('products').select('id').in('id', uniqueIds).eq('status', 'published')) || [])
        : [];
      if (published.length) {
        must(await sb.from('wishlist_items').upsert(
          published.map((row) => ({ wishlist_id: wishlist.id, product_id: row.id })),
          { onConflict: 'wishlist_id,product_id', ignoreDuplicates: true }
        ));
      }
      const rows = must(await sb.from('wishlist_items').select('product_id').eq('wishlist_id', wishlist.id)) || [];
      const idsAfterMerge = rows.map((row) => row.product_id);
      if (!idsAfterMerge.length) return [];
      const stillPublished = must(await sb.from('products').select('id').in('id', idsAfterMerge).eq('status', 'published')) || [];
      const allowed = new Set(stillPublished.map((row) => row.id));
      return idsAfterMerge.filter((id) => allowed.has(id));
    },
    async addServerWishlist(productId) {
      const user = await requireUser();
      const published = must(await sb.from('products').select('id').eq('id', productId).eq('status', 'published').maybeSingle());
      if (!published) return;
      let wishlist = must(await sb.from('wishlists').select('id').eq('user_id', user.id).maybeSingle());
      if (!wishlist) wishlist = must(await sb.from('wishlists').insert({ user_id: user.id }).select('id').single());
      must(await sb.from('wishlist_items').upsert({ wishlist_id: wishlist.id, product_id: productId }, { onConflict: 'wishlist_id,product_id', ignoreDuplicates: true }));
    },
    async removeServerWishlist(productId) {
      const user = await requireUser();
      const wishlist = must(await sb.from('wishlists').select('id').eq('user_id', user.id).maybeSingle());
      if (wishlist) must(await sb.from('wishlist_items').delete().eq('wishlist_id', wishlist.id).eq('product_id', productId));
    },
    async getServerCart() {
      const user = await currentUser();
      if (!user) return [];
      const cart = must(await sb.from('carts').select('id').eq('user_id', user.id).maybeSingle());
      if (!cart) return [];
      const rows = must(await sb.from('cart_items').select('variant_id,quantity').eq('cart_id', cart.id)) || [];
      return rows.map((row) => ({ variant_id: row.variant_id, qty: row.quantity }));
    },
    async syncCart(items) {
      const user = await requireUser();
      let cart = must(await sb.from('carts').select('id').eq('user_id', user.id).maybeSingle());
      if (!cart) cart = must(await sb.from('carts').insert({ user_id: user.id }).select('id').single());

      const requested = new Map();
      for (const item of Array.isArray(items) ? items : []) {
        const variantId = String(item?.variant_id || '');
        if (!UUID_RE.test(variantId)) continue;
        const qty = Math.max(1, Math.min(10, Number.parseInt(item?.qty, 10) || 1));
        requested.set(variantId, Math.min(10, (requested.get(variantId) || 0) + qty));
      }

      const ids = [...requested.keys()];
      const variants = ids.length
        ? (must(await sb.from('product_variants').select('id,product_id,stock,is_active').in('id', ids)) || [])
        : [];
      const productIds = [...new Set(variants.map((variant) => variant.product_id))];
      const published = productIds.length
        ? new Set((must(await sb.from('products').select('id').in('id', productIds).eq('status', 'published')) || []).map((row) => row.id))
        : new Set();
      const valid = new Map(variants
        .filter((variant) => variant.is_active && Number(variant.stock) > 0 && published.has(variant.product_id))
        .map((variant) => [variant.id, Math.min(requested.get(variant.id) || 1, Number(variant.stock))]));

      const existing = must(await sb.from('cart_items').select('id,variant_id').eq('cart_id', cart.id)) || [];
      const staleIds = existing.filter((row) => !valid.has(row.variant_id)).map((row) => row.id);
      if (staleIds.length) must(await sb.from('cart_items').delete().in('id', staleIds));
      const rows = [...valid].map(([variant_id, quantity]) => ({ cart_id: cart.id, variant_id, quantity }));
      if (rows.length) must(await sb.from('cart_items').upsert(rows, { onConflict: 'cart_id,variant_id' }));
      return true;
    },

    /* ---------------- customer account ---------------- */
    async listAddresses() {
      return must(await sb.from('addresses').select('*').order('is_default', { ascending: false }).order('created_at', { ascending: false })) || [];
    },
    async saveAddress(addr) {
      const user = await requireUser();
      const payload = {
        label: addr.label || 'Home', full_name: addr.full_name, phone: String(addr.phone || '').replace(/\D/g, ''),
        line1: addr.line1, line2: addr.line2 || null, city: addr.city, state: addr.state, pincode: addr.pincode, is_default: Boolean(addr.is_default)
      };
      let data;
      if (addr.id) {
        data = must(await sb.from('addresses').update(payload).eq('id', addr.id).select('*').single());
      } else {
        data = must(await sb.from('addresses').insert({ ...payload, user_id: user.id }).select('*').single());
      }
      if (payload.is_default) must(await sb.from('addresses').update({ is_default: false }).eq('user_id', user.id).neq('id', data.id));
      return data;
    },
    async deleteAddress(id) { must(await sb.from('addresses').delete().eq('id', id)); },
    async setDefaultAddress(id) {
      const user = await requireUser();
      must(await sb.from('addresses').update({ is_default: false }).eq('user_id', user.id));
      must(await sb.from('addresses').update({ is_default: true }).eq('id', id).eq('user_id', user.id));
    },
    async getMyOrders() {
      const rows = must(await sb.from('orders').select('*, order_items(*), order_status_history(*)').order('created_at', { ascending: false })) || [];
      return rows.map(normalizeOrder);
    },
    async cancelMyOrder(id, reason) { return rpcSoft('customer_cancel_order', { p_order_id: id, p_reason: reason || null }); },
    async requestReturn(id, reason) { return rpcSoft('request_return', { p_order_id: id, p_reason: reason }); },

    /* ---------------- admin ---------------- */
    admin: {
      async stats() { return rpcCall('admin_dashboard_stats'); },
      async listProducts() {
        return (must(await sb.from('products').select('*, category:categories(id,slug,name), product_images(*), product_variants(*)').order('updated_at', { ascending: false })) || []).map(normalizeProduct);
      },
      async saveProduct(payload) {
        const department = String(payload?.product?.department || 'male').trim().toLowerCase();
        if (!DEPARTMENTS.includes(department)) throw new ApiError('Choose Male, Female or Kids for this product.', 'INVALID_DEPARTMENT');
        if (department !== 'male') {
          const preflight = await sb.from('products').select('department').limit(1);
          if (preflight.error && missingDepartmentColumn(preflight.error)) {
            throw new ApiError('Apply Supabase migration 202612270001_product_departments.sql before saving Female or Kids products. No product data was changed.', 'DEPARTMENT_MIGRATION_REQUIRED');
          }
          must(preflight);
        }
        const variantRows = Array.isArray(payload.variants) ? payload.variants : [];
        const existingIds = variantRows.map((v) => v.id).filter((id) => UUID_RE.test(String(id || '')));
        const stockByVariant = new Map();
        if (existingIds.length) {
          const [inventoryRows, variantRowsCurrent, inventoryOverview] = await Promise.all([
            sb.from('inventory').select('variant_id,quantity').in('variant_id', existingIds),
            sb.from('product_variants').select('id,stock').in('id', existingIds),
            rpcCall('admin_inventory_overview')
          ]);
          const inventories = must(inventoryRows) || [];
          const currentVariants = must(variantRowsCurrent) || [];
          const legacyStockFallbackIds = new Set((inventoryOverview?.legacy_stock_fallback_ids || []).map(String));
          const fallbackStock = new Map(currentVariants.map((v) => [v.id, Number(v.stock) || 0]));
          for (const v of currentVariants) stockByVariant.set(v.id, fallbackStock.get(v.id));
          for (const row of inventories) {
            const inventoryQuantity = Number(row.quantity) || 0;
            const legacyVariantStock = fallbackStock.get(row.variant_id) || 0;
            // The security-definer inventory RPC confirms this row has no
            // movement or order history, so its old variant mirror is safer
            // than the legacy zero default until migration reconciliation.
            const isUninitializedLegacyRow = legacyStockFallbackIds.has(row.variant_id);
            stockByVariant.set(row.variant_id, isUninitializedLegacyRow ? legacyVariantStock : inventoryQuantity);
          }
        }
        // inventory.quantity is authoritative once the row has operational
        // history. An untouched legacy zero row falls back to variant.stock.
        const safeVariants = variantRows.map((variant) =>
          variant.id && stockByVariant.has(variant.id)
            ? { ...variant, stock: stockByVariant.get(variant.id) }
            : variant
        );
        // Send both field names: the existing RPC expects legacy price_paise,
        // while the migrated RPC uses price_override_paise.
        const rpcVariants = safeVariants.map((variant) => ({
          ...variant,
          price_paise: variant.price_override_paise ?? variant.price_paise ?? null
        }));
        const productId = await rpcCall('admin_save_catalogue_product', {
          p_product: payload.product, p_variants: rpcVariants, p_images: payload.images
        });
        // Keep the new alias in sync after migration. Before migration, fall back
        // to the existing price_paise column instead of failing product saves.
        for (const variant of safeVariants) {
          if (!variant?.sku) continue;
          const aliasUpdate = await sb.from('product_variants')
            .update({ price_override_paise: variant.price_override_paise ?? null })
            .eq('product_id', productId)
            .eq('sku', variant.sku);
          const aliasError = aliasUpdate.error;
          const aliasColumnMissing = aliasError && (
            aliasError.code === '42703' ||
            aliasError.code === 'PGRST204' ||
            /price_override_paise.*(does not exist|could not find)|could not find.*price_override_paise/i.test(aliasError.message || '')
          );
          if (aliasColumnMissing) {
            must(await sb.from('product_variants')
              .update({ price_paise: variant.price_override_paise ?? variant.price_paise ?? null })
              .eq('product_id', productId)
              .eq('sku', variant.sku));
          } else {
            must(aliasUpdate);
          }
        }
        return productId;
      },
      async deleteProduct(id) { return rpcCall('admin_delete_product', { p_product_id: id }); },
      async duplicateProduct(id) { return rpcCall('admin_duplicate_product', { p_product_id: id }); },
      async setPrimaryImage(productId, imageId) { return rpcCall('admin_set_primary_image', { p_product_id: productId, p_image_id: imageId }); },
      async uploadImage(file, folder = 'products') {
        if (!file || !UPLOAD_TYPES[file.type]) throw new ApiError('Only JPG, PNG or WebP images are allowed.', 'UPLOAD_FAILED');
        if (file.size > 5 * 1024 * 1024) throw new ApiError('Images must be 5 MB or smaller.', 'UPLOAD_FAILED');
        // The existing project has one approved public bucket. Site assets use
        // their own prefix inside it rather than a non-existent site-assets bucket.
        const bucket = 'product-images';
        const prefix = folder === 'site' ? 'site' : 'products';
        const path = prefix + '/' + new Date().toISOString().slice(0, 7) + '/' + crypto.randomUUID() + '.' + UPLOAD_TYPES[file.type];
        const up = await sb.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false, cacheControl: '31536000' });
        if (up.error) throw new ApiError(friendly(up.error), 'UPLOAD_FAILED');
        const { data } = sb.storage.from(bucket).getPublicUrl(path);
        return { url: data.publicUrl, path };
      },
      async listCategories() { return (must(await sb.from('categories').select('*').order('sort_order', { ascending: true })) || []).map(normalizeCategory); },
      async saveCategory(cat) {
        const payload = {
          slug: cat.slug, name: cat.name, description: cat.description || null, image_url: cat.image_url || null,
          sort_order: Number(cat.sort_order) || 0, is_active: cat.is_active !== false, show_in_nav: cat.show_in_nav !== false
        };
        if (cat.id) return must(await sb.from('categories').update(payload).eq('id', cat.id).select('*').single());
        return must(await sb.from('categories').insert(payload).select('*').single());
      },
      async deleteCategory(id) {
        const used = must(await sb.from('products').select('id').eq('category_id', id).limit(1));
        if (used && used.length) throw new ApiError('Move or delete the products in this category before deleting it.', 'CATEGORY_IN_USE');
        must(await sb.from('categories').delete().eq('id', id));
      },
      async listOrders() {
        const ordered = (query) => query.order('created_at', { ascending: false }).limit(500);
        let result = await ordered(sb.from('orders')
          .select('*, order_items(*), payments(*), order_notes(*), order_status_history(*), order_refunds(*), late_payment_reviews(*), razorpay_order_creation_claims(*)'));
        if (result.error && /razorpay_order_creation_claims/i.test(result.error.message || '')) {
          // Refund data can exist before the order-creation safety migration.
          result = await ordered(sb.from('orders')
            .select('*, order_items(*), payments(*), order_notes(*), order_status_history(*), order_refunds(*), late_payment_reviews(*)'));
        }
        if (result.error && /order_refunds|late_payment_reviews/i.test(result.error.message || '')) {
          // Preserve the legacy order list when the refund ledger migration is not applied.
          result = await ordered(sb.from('orders')
            .select('*, order_items(*), payments(*), order_notes(*), order_status_history(*)'));
        }
        return (must(result) || []).map(normalizeOrder);
      },
      async updateOrderStatus(id, status, opts = {}) {
        const legacyStatus = LEGACY_ORDER_STATUS[normalizeStatus(status)];
        if (!legacyStatus) throw new ApiError('This order status is not available in the current Supabase order_status enum.', 'STATUS_UNSUPPORTED');
        return rpcCall('admin_update_order_status', {
          p_order_id: id, p_status: legacyStatus, p_note: opts.note || null, p_courier: opts.courier || null,
          p_tracking_number: opts.tracking || null, p_tracking_url: opts.tracking_url || null
        });
      },
      async approveManualRefund(id, amountPaise, note) {
        return rpcCall('admin_approve_manual_refund', {
          p_order_id: id, p_amount_paise: amountPaise, p_note: note || null
        });
      },
      async linkManualRefund(refundRecordId, providerRefundId) {
        return rpcCall('admin_link_manual_refund', {
          p_refund_record_id: refundRecordId,
          p_provider_refund_id: providerRefundId
        });
      },
      async listLatePaymentReviews() {
        return must(await sb.from('late_payment_reviews').select('*, orders(order_number)')
          .eq('status', 'pending_review')
          .order('created_at', { ascending: false })) || [];
      },
      async resolveLatePaymentReview(reviewId, decision, refundAmountPaise, note) {
        return rpcCall('admin_resolve_late_payment_review', {
          p_review_id: reviewId,
          p_decision: decision,
          p_refund_amount_paise: refundAmountPaise == null ? null : refundAmountPaise,
          p_note: note || null
        });
      },
      async resetRazorpayOrderCreation(id, note) {
        return rpcCall('admin_reset_razorpay_order_creation', {
          p_order_id: id,
          p_note: note
        });
      },
      async addOrderNote(orderId, note) {
        return must(await sb.from('order_notes').insert({ order_id: orderId, note }).select('*').single());
      },
      async inventoryOverview() {
        const res = await rpcCall('admin_inventory_overview');
        return { variants: res.variants || [], movements: res.movements || [], threshold: res.threshold ?? 3 };
      },
      async adjustInventory(variantId, delta, reason, note) {
        return rpcCall('admin_adjust_inventory', { p_variant_id: variantId, p_delta: delta, p_reason: reason, p_note: note || null });
      },
      async listCustomers(search) { return (await rpcCall('admin_list_customers', { p_search: search || null })).customers || []; },
      async listCoupons() {
        return (must(await sb.from('coupons').select('*').order('created_at', { ascending: false })) || []).map((row) => ({
          ...row,
          discount_type: row.discount_type === 'flat' ? 'fixed' : row.discount_type,
          per_customer_limit: row.per_user_limit == null ? 0 : row.per_user_limit
        }));
      },
      async saveCoupon(coupon) {
        const payload = {
          code: String(coupon.code || '').trim().toUpperCase(), description: coupon.description || null,
          discount_type: coupon.discount_type === 'fixed' ? 'flat' : coupon.discount_type, discount_value: Number(coupon.discount_value) || 0,
          min_order_paise: Number(coupon.min_order_paise) || 0,
          max_discount_paise: coupon.max_discount_paise ? Number(coupon.max_discount_paise) : null,
          starts_at: coupon.starts_at || null, expires_at: coupon.expires_at || null,
          usage_limit: coupon.usage_limit ? Number(coupon.usage_limit) : null,
          per_user_limit: coupon.per_customer_limit == null || coupon.per_customer_limit === '' || Number(coupon.per_customer_limit) === 0 ? null : Number(coupon.per_customer_limit),
          is_active: coupon.is_active !== false
        };
        if (coupon.id) return must(await sb.from('coupons').update(payload).eq('id', coupon.id).select('*').single());
        return must(await sb.from('coupons').insert(payload).select('*').single());
      },
      async deleteCoupon(id) {
        const used = must(await sb.from('coupon_redemptions').select('id').eq('coupon_id', id).limit(1));
        if (used && used.length) throw new ApiError('This coupon has been used on orders. Disable it instead of deleting it.', 'COUPON_IN_USE');
        must(await sb.from('coupons').delete().eq('id', id));
      },
      async getSettings() { return must(await sb.from('site_settings').select('*').order('key', { ascending: true })) || []; },
      async saveSetting(key, value, isPublic, description) {
        const user = await requireUser();
        return must(await sb.from('site_settings').upsert({ key, value, is_public: Boolean(isPublic), description: description ?? null, updated_by: user.id }, { onConflict: 'key' }).select('*').single());
      },
      async listActivity() { return must(await sb.from('admin_activity_logs').select('*').order('created_at', { ascending: false }).limit(150)) || []; },
      async logActivity(action, entityType, entityId, details) {
        try { await sb.from('admin_activity_logs').insert({ action, entity_type: entityType || null, entity_id: entityId ? String(entityId) : null, details: details || {} }); } catch { /* non-critical */ }
      },
      async report(from, to, granularity) {
        return rpcCall('admin_sales_report', { p_from: from || todayIso(), p_to: to || todayIso(), p_granularity: granularity || 'day' });
      },
      async notifyOrder(orderId, event) {
        try {
          const res = await sb.functions.invoke('notify-order', { body: { order_id: orderId, event } });
          if (res.error) return { ok: false, error: res.error.message || 'Notification service unavailable.' };
          return res.data || { ok: false, error: 'No response from the notification service.' };
        } catch (err) { return { ok: false, error: err?.message || 'Notification service unavailable.' }; }
      }
    }
  };
  return api;
}

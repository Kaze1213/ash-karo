import { catalogueConfig } from './catalogue-config.mjs';

const SESSION_KEY = 'ash.admin.session.v1';

function safeJson(response) {
  return response.text().then(text => {
    if (!text) return null;
    try { return JSON.parse(text); } catch { return { message: text }; }
  });
}

export class SupabaseAdminApi {
  constructor(config = catalogueConfig) {
    if (!config.url || !config.publishableKey) {
      throw new Error('Supabase is not configured. Add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY to Vercel.');
    }
    this.url = config.url.replace(/\/+$/, '');
    this.key = config.publishableKey;
    this.session = this.readSession();
  }

  readSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  saveSession(session) {
    this.session = session;
    try {
      if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      else localStorage.removeItem(SESSION_KEY);
    } catch { /* The current tab can continue without persistent browser storage. */ }
  }

  authHeaders(token) {
    return {
      apikey: this.key,
      Authorization: 'Bearer ' + (token || this.key),
      'Content-Type': 'application/json'
    };
  }

  async parseOrThrow(response, label) {
    const data = await safeJson(response);
    if (!response.ok) {
      const message = data?.msg || data?.message || data?.error_description || data?.error || label;
      throw new Error(String(message) + ' (' + response.status + ')');
    }
    return data;
  }

  async refreshSession() {
    if (!this.session?.refresh_token) return null;
    const response = await fetch(this.url + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: this.authHeaders(),
      body: JSON.stringify({ refresh_token: this.session.refresh_token })
    });
    const data = await this.parseOrThrow(response, 'Could not refresh the admin session');
    const next = {
      ...data,
      expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000
    };
    this.saveSession(next);
    return next;
  }

  async accessToken() {
    if (!this.session?.access_token) throw new Error('Please sign in again.');
    if (Number(this.session.expires_at) < Date.now() + 60000) {
      await this.refreshSession();
    }
    if (!this.session?.access_token) throw new Error('Your admin session expired. Please sign in again.');
    return this.session.access_token;
  }

  async signIn(email, password) {
    const response = await fetch(this.url + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: this.authHeaders(),
      body: JSON.stringify({ email: email.trim(), password })
    });
    const data = await this.parseOrThrow(response, 'Sign-in failed');
    this.saveSession({
      ...data,
      expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000
    });
    try {
      await this.verifyAdmin();
    } catch (error) {
      await this.signOut();
      throw error;
    }
    return data.user;
  }

  async signOut() {
    const token = this.session?.access_token;
    if (token) {
      await fetch(this.url + '/auth/v1/logout', {
        method: 'POST',
        headers: this.authHeaders(token)
      }).catch(() => null);
    }
    this.saveSession(null);
  }

  async request(path, options = {}) {
    const token = options.public ? this.key : await this.accessToken();
    const headers = {
      apikey: this.key,
      Authorization: 'Bearer ' + token,
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers || {})
    };
    const response = await fetch(this.url + path, {
      method: options.method || 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: 'no-store'
    });
    return this.parseOrThrow(response, 'Supabase request failed');
  }

  async currentUser() {
    const token = await this.accessToken();
    const response = await fetch(this.url + '/auth/v1/user', {
      headers: this.authHeaders(token),
      cache: 'no-store'
    });
    return this.parseOrThrow(response, 'Could not verify your sign-in');
  }

  async verifyAdmin() {
    const user = await this.currentUser();
    const authorised = await this.request('/rest/v1/rpc/is_store_admin', {
      method: 'POST',
      body: {}
    });
    if (authorised !== true) {
      throw new Error('This account is not authorised to manage ASH. Ask the owner to grant admin or super_admin role in Supabase.');
    }
    return user;
  }

  publicImageUrl(value, bucket = 'product-images') {
    if (!value) return '';
    const raw = String(value).trim();
    if (/^https?:\/\//i.test(raw)) return raw;
    const path = raw.replace(/^\/+/, '').replace(new RegExp('^' + bucket + '\\/'), '');
    return this.url + '/storage/v1/object/public/' + bucket + '/' +
      path.split('/').map(encodeURIComponent).join('/');
  }

  async listCategories() {
    const rows = await this.request('/rest/v1/categories?select=id,slug,name,description,image_url,sort_order,is_active&order=sort_order.asc,name.asc');
    return rows.map(row => ({ ...row, image_url: this.publicImageUrl(row.image_url) }));
  }

  async saveCategory(category) {
    return this.request('/rest/v1/categories' + (category.id ? '?id=eq.' + encodeURIComponent(category.id) : ''), {
      method: category.id ? 'PATCH' : 'POST',
      headers: { Prefer: 'return=representation' },
      body: {
        slug: category.slug,
        name: category.name,
        description: category.description || null,
        sort_order: Number(category.sort_order) || 0,
        is_active: category.is_active !== false,
        image_url: category.image_url || null
      }
    });
  }

  async listStoreSettings() {
    const rows = await this.request('/rest/v1/store_settings?select=key,value', { public: true });
    return Object.fromEntries((rows || []).map(row => [row.key, row.value]));
  }

  async saveStoreSetting(key, value) {
    return this.request('/rest/v1/store_settings?on_conflict=key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: { key, value }
    });
  }

  async uploadAsset(folder, name, file) {
    const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
    const extension = extensions[file.type];
    if (!extension) throw new Error('Use JPG, PNG or WebP images.');
    if (file.size > 5 * 1024 * 1024) throw new Error('Each image must be 5 MB or smaller.');
    const token = await this.accessToken();
    const cleanFolder = String(folder).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    const cleanName = String(name).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    const path = 'site-assets/' + cleanFolder + '/' + cleanName + '-' + crypto.randomUUID() + '.' + extension;
    const url = this.url + '/storage/v1/object/product-images/' +
      path.split('/').map(encodeURIComponent).join('/');
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: this.key,
        Authorization: 'Bearer ' + token,
        'Content-Type': file.type,
        'cache-control': '3600',
        'x-upsert': 'false'
      },
      body: file
    });
    await this.parseOrThrow(response, 'Store image upload failed');
    return this.url + '/storage/v1/object/public/product-images/' +
      path.split('/').map(encodeURIComponent).join('/');
  }

  async listProducts() {
    const rows = await this.request('/rest/v1/products?select=id,slug,name,sku,status,price_paise,mrp_paise,category_id,short_description,description,fabric,fit,care,tags,is_featured,is_new,product_variants(sku,size,color,color_hex,stock,is_active,sort_order),product_images(url,color,sort_order,is_primary)&order=name.asc');
    return rows.map(row => ({
      ...row,
      product_images: (row.product_images || []).map(image => ({
        ...image,
        url: this.publicImageUrl(image.url)
      }))
    }));
  }

  async saveProduct(product, variants, images) {
    return this.request('/rest/v1/rpc/admin_save_catalogue_product', {
      method: 'POST',
      body: {
        p_product: product,
        p_variants: variants,
        p_images: images
      }
    });
  }

  async uploadImage(productId, color, file) {
    const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
    const extension = extensions[file.type];
    if (!extension) throw new Error('Use JPG, PNG or WebP product photos.');
    if (file.size > 5 * 1024 * 1024) throw new Error('Each product photo must be 5 MB or smaller.');
    const token = await this.accessToken();
    const cleanColor = String(color).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'colour';
    const path = productId + '/' + cleanColor + '-' + crypto.randomUUID() + '.' + extension;
    const url = this.url + '/storage/v1/object/product-images/' +
      path.split('/').map(encodeURIComponent).join('/');
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: this.key,
        Authorization: 'Bearer ' + token,
        'Content-Type': file.type,
        'cache-control': '3600',
        'x-upsert': 'false'
      },
      body: file
    });
    await this.parseOrThrow(response, 'Product photo upload failed');
    return this.url + '/storage/v1/object/public/product-images/' +
      path.split('/').map(encodeURIComponent).join('/');
  }

  async deleteProduct(productId) {
    return this.request('/rest/v1/products?id=eq.' + encodeURIComponent(productId), {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: { status: 'archived' }
    });
  }
}

/* Admin view: products list with filters and quick actions. */
import * as c from '../core.js';
const { esc, attr, money, debounce } = c;

export function sortedImages(p) {
  return (p && p.product_images ? p.product_images : []).slice().sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));
}
export function sortedVariants(p) {
  return (p && p.product_variants ? p.product_variants : []).slice().sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));
}
/** Map a stored product back to the admin_save_product payload. Removed variants are
    carried forward as is_active:false so the server can deactivate them safely. */
export function productToPayload(p, status, variantsOverride) {
  const variants = variantsOverride || sortedVariants(p).filter((v) => v.is_active !== false);
  return {
    product: {
      id: p.id, department: p.department || 'male', category_id: p.category_id, name: p.name, slug: p.slug, sku: p.sku,
      short_description: p.short_description || '', description: p.description || '',
      price_paise: p.price_paise, mrp_paise: p.mrp_paise, fabric: p.fabric || '', fit: p.fit || '', care: p.care || '',
      tags: Array.isArray(p.tags) ? p.tags : [], weight_grams: p.weight_grams == null ? null : p.weight_grams,
      status: status || p.status, is_featured: Boolean(p.is_featured), is_new: Boolean(p.is_new)
    },
    variants: variants.map((v) => ({
      id: v.id || undefined, sku: v.sku, size: v.size, color: v.color, color_hex: v.color_hex,
      price_override_paise: v.price_override_paise == null || v.price_override_paise === '' ? null : v.price_override_paise,
      is_active: v.is_active !== false, stock: v.stock
    })),
    images: sortedImages(p).map((im) => ({
      id: im.id, url: im.url, storage_path: im.storage_path || null, alt_text: im.alt_text || '',
      color: im.color || null, is_primary: Boolean(im.is_primary)
    }))
  };
}
export function productStatusBadge(status) {
  if (status === 'published') return c.badge('Published', 'published');
  if (status === 'archived') return c.badge('Archived', 'archived');
  return c.badge('Draft', 'draft');
}

export async function renderProducts() {
  const rid = c.nextRenderId();
  c.setTitle('Products', 'Catalogue, pricing, variants and publishing');
  c.setActiveNav('products');
  c.loadingView('Loading products…');
  let products, categories;
  try {
    [products, categories] = await Promise.all([c.admin().listProducts(), c.admin().listCategories()]);
  } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, renderProducts); return; }
  if (!c.isCurrent(rid)) return;

  const filter = { q: '', category: '', status: '', stock: '' };
  const catName = (id) => { const cat = categories.find((x) => x.id === id); return cat ? cat.name : '—'; };

  const html = c.sectionHead('Products', 'Manage the full catalogue. Products stay hidden from the storefront until published with at least one image and one active variant.',
      '<a class="adm-btn" href="#/departments">DEPARTMENTS</a><a class="adm-btn" href="#/categories">CATEGORIES</a><a class="adm-btn adm-btn--primary" href="#/products/new">ADD PRODUCT</a>') +
    c.mockNotice() +
    '<div class="adm-card">' +
      '<div class="adm-toolbar">' +
        '<label class="sr-only" for="prodSearch">Search products</label><input class="adm-input" id="prodSearch" type="search" placeholder="Search name, SKU or slug…">' +
        '<label class="sr-only" for="prodCat">Category</label><select class="adm-select" id="prodCat"><option value="">All categories</option>' + categories.map((cat) => '<option value="' + attr(cat.id) + '">' + esc(cat.name) + '</option>').join('') + '</select>' +
        '<label class="sr-only" for="prodStatus">Status</label><select class="adm-select" id="prodStatus"><option value="">All statuses</option><option value="published">Published</option><option value="draft">Draft</option><option value="archived">Archived</option></select>' +
        '<label class="sr-only" for="prodStock">Stock</label><select class="adm-select" id="prodStock"><option value="">Any stock level</option><option value="in">In stock</option><option value="low">Low stock</option><option value="out">Out of stock</option></select>' +
        '<span class="adm-toolbar__spacer"></span><span class="adm-small adm-muted" id="prodCount"></span>' +
      '</div>' +
      '<div id="prodTable"></div>' +
    '</div>';
  const v = c.setView(html);
  const tableHost = v.querySelector('#prodTable');
  const countEl = v.querySelector('#prodCount');

  function variantStats(p) {
    const active = sortedVariants(p).filter((x) => x.is_active !== false);
    const stock = active.reduce((s, x) => s + (Number(x.stock) || 0), 0);
    return { count: active.length, stock, out: active.filter((x) => (Number(x.stock) || 0) <= 0).length };
  }

  function filtered() {
    const q = filter.q.trim().toLowerCase();
    return products.filter((p) => {
      if (q && ![p.name, p.sku, p.slug].join(' ').toLowerCase().includes(q)) return false;
      if (filter.category && p.category_id !== filter.category) return false;
      if (filter.status && p.status !== filter.status) return false;
      if (filter.stock) {
        const st = variantStats(p);
        const low = Number(c.state.stats && c.state.stats.low_stock_threshold != null ? c.state.stats.low_stock_threshold : 3);
        if (filter.stock === 'out' && st.out === 0) return false;
        if (filter.stock === 'in' && st.stock <= 0) return false;
        if (filter.stock === 'low' && !(st.stock > 0 && st.stock <= low * Math.max(1, st.count))) return false;
      }
      return true;
    });
  }

  async function quickStatus(p, status, btn) {
    c.setBusy(btn, true, 'SAVING…');
    try {
      const payload = productToPayload(p, status);
      const res = await c.admin().saveProduct(payload);
      if (res && res.ok === false) throw new Error(res.error || 'Could not update the product.');
      c.toast(p.name + ' is now ' + status + '.');
      c.loadingView('Refreshing products…');
      renderProducts();
    } catch (err) {
      c.setBusy(btn, false);
      if (c.errCode(err) === 'PUBLISH_REQUIREMENTS') {
        c.toastErr(err);
        const card = btn.closest('tr');
        if (card) btn.title = c.errMsg(err);
      } else c.toastErr(err);
    }
  }

  async function doDuplicate(p, btn) {
    c.setBusy(btn, true, '…');
    try {
      const res = await c.admin().duplicateProduct(p.id);
      c.toast('Duplicated as a draft: ' + p.name);
      location.hash = '#/products/' + (res.product_id || res.id || '');
    } catch (err) { c.setBusy(btn, false); c.toastErr(err); }
  }

  async function doDelete(p, btn) {
    const ok = await c.confirmModal({
      title: 'Delete product', danger: true, confirmLabel: 'DELETE PRODUCT',
      message: 'Delete "' + p.name + '"? This cannot be undone. Products that appear in any order cannot be deleted — archive those instead.'
    });
    if (!ok) return;
    c.setBusy(btn, true, '…');
    try {
      await c.admin().deleteProduct(p.id);
      products = products.filter((x) => x.id !== p.id);
      c.toast('Product deleted.');
      paint();
    } catch (err) {
      c.setBusy(btn, false);
      if (c.errCode(err) === 'PRODUCT_HAS_ORDERS') {
        c.toast('This product appears in orders, so it cannot be deleted. Archive it instead to hide it from the storefront.', { error: true });
      } else c.toastErr(err);
    }
  }

  function paint() {
    const rows = filtered();
    countEl.textContent = rows.length + ' of ' + products.length + ' product' + (products.length === 1 ? '' : 's');
    if (!products.length) {
      tableHost.innerHTML = c.emptyBlock('No products yet', 'Add your first product with real photos, sizes, colours and stock. Nothing is shown on the storefront until published.',
        '<a class="adm-btn adm-btn--primary" href="#/products/new">ADD PRODUCT</a>');
      return;
    }
    if (!rows.length) { tableHost.innerHTML = c.emptyBlock('No matching products', 'Try clearing or changing the filters above.'); return; }
    tableHost.innerHTML = '<div class="adm-table-wrap" style="border:0"><table class="adm-table"><thead><tr>' +
      '<th scope="col">Product</th><th scope="col">Department</th><th scope="col">Category</th><th scope="col" class="num">Price</th><th scope="col">Variants</th><th scope="col" class="num">Stock</th><th scope="col">Status</th><th scope="col" class="actions">Actions</th>' +
      '</tr></thead><tbody>' + rows.map((p) => {
        const imgs = sortedImages(p);
        const primary = imgs.find((im) => im.is_primary) || imgs[0];
        const st = variantStats(p);
        const flags = (p.is_featured ? ' ' + c.badge('Featured', 'ok') : '') + (p.is_new ? ' ' + c.badge('New', 'ok') : '');
        return '<tr data-id="' + attr(p.id) + '">' +
          '<td><div style="display:flex;gap:10px;align-items:center">' +
            (primary ? '<img class="adm-thumb" src="' + attr(primary.url) + '" alt="">' : '<span class="adm-thumb" aria-hidden="true"></span>') +
            '<div><a class="adm-link" href="#/products/' + attr(p.id) + '">' + esc(p.name) + '</a><span class="sub"><code>' + esc(p.sku) + '</code> · /' + esc(p.slug) + '</span></div></div></td>' +
          '<td>' + esc(({ male: 'Male', female: 'Female', kids: 'Kids' })[p.department || 'male'] || 'Male') + '</td>' +
          '<td>' + esc(catName(p.category_id)) + '</td>' +
          '<td class="num"><strong>' + money(p.price_paise) + '</strong>' + (p.mrp_paise > p.price_paise ? '<span class="sub">MRP ' + money(p.mrp_paise) + '</span>' : '') + '</td>' +
          '<td>' + st.count + ' active<span class="sub">' + imgs.length + ' image' + (imgs.length === 1 ? '' : 's') + '</span></td>' +
          '<td class="num">' + (st.stock <= 0 ? c.badge('0', 'out') : (st.out > 0 ? '<strong>' + st.stock + '</strong><span class="sub">' + st.out + ' size' + (st.out === 1 ? '' : 's') + ' out</span>' : '<strong>' + st.stock + '</strong>')) + '</td>' +
          '<td>' + productStatusBadge(p.status) + flags + '</td>' +
          '<td class="actions">' +
            '<a class="adm-btn adm-btn--sm" href="#/products/' + attr(p.id) + '">EDIT</a>' +
            (p.status === 'published'
              ? '<button class="adm-btn adm-btn--sm" type="button" data-act="unpublish">UNPUBLISH</button>'
              : '<button class="adm-btn adm-btn--sm" type="button" data-act="publish">PUBLISH</button>') +
            '<button class="adm-btn adm-btn--sm" type="button" data-act="duplicate">DUPLICATE</button>' +
            (p.status !== 'archived' ? '<button class="adm-btn adm-btn--sm" type="button" data-act="archive">ARCHIVE</button>' : '') +
            '<button class="adm-btn adm-btn--sm adm-btn--ghost" type="button" data-act="delete" aria-label="Delete ' + attr(p.name) + '">DELETE</button>' +
          '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  tableHost.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const tr = btn.closest('tr[data-id]');
    const p = tr && products.find((x) => x.id === tr.getAttribute('data-id'));
    if (!p) return;
    const act = btn.getAttribute('data-act');
    if (act === 'publish') quickStatus(p, 'published', btn);
    else if (act === 'unpublish') quickStatus(p, 'draft', btn);
    else if (act === 'archive') quickStatus(p, 'archived', btn);
    else if (act === 'duplicate') doDuplicate(p, btn);
    else if (act === 'delete') doDelete(p, btn);
  });

  v.querySelector('#prodSearch').addEventListener('input', debounce((e) => { filter.q = e.target.value; paint(); }, 180));
  v.querySelector('#prodCat').addEventListener('change', (e) => { filter.category = e.target.value; paint(); });
  v.querySelector('#prodStatus').addEventListener('change', (e) => { filter.status = e.target.value; paint(); });
  v.querySelector('#prodStock').addEventListener('change', (e) => { filter.stock = e.target.value; paint(); });
  paint();
}

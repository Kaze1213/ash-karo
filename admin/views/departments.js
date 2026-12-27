import * as c from '../core.js';
const DEPARTMENTS = [
  { key: 'male', title: 'Male', subtitle: "Men's collection" },
  { key: 'female', title: 'Female', subtitle: "Women's collection" },
  { key: 'kids', title: 'Kids', subtitle: "Kids' collection" }
];
function getDepartment(product) {
  const key = String(product?.department || 'male').toLowerCase();
  return DEPARTMENTS.some((item) => item.key === key) ? key : 'male';
}
function statusBadge(status) {
  const names = { published: 'Published', draft: 'Draft', archived: 'Archived' };
  const key = ['published', 'draft', 'archived'].includes(status) ? status : 'draft';
  return c.badge(names[key], key);
}
export async function renderDepartments(selectedKey = null) {
  const rid = c.nextRenderId();
  const selected = DEPARTMENTS.find((item) => item.key === String(selectedKey || '').toLowerCase()) || null;
  c.setTitle(selected ? selected.title + ' department' : 'Departments', selected ? selected.subtitle + ' · products and publishing' : 'Manage the catalogue by Male, Female and Kids.');
  c.setActiveNav('departments');
  c.loadingView('Loading departments…');
  let products = [], categories = [];
  try {
    [products, categories] = await Promise.all([c.admin().listProducts(), c.admin().listCategories()]);
  } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, () => renderDepartments(selectedKey)); return; }
  if (!c.isCurrent(rid)) return;
  const inDepartment = (key) => products.filter((product) => getDepartment(product) === key);
  const categoryName = (id) => categories.find((item) => item.id === id)?.name || '—';
  const counts = (rows) => {
    const published = rows.filter((p) => p.status === 'published').length;
    const drafts = rows.filter((p) => p.status === 'draft').length;
    return '<div class="adm-kpis"><div class="adm-kpi"><div class="adm-kpi__label">Total products</div><strong>' + rows.length + '</strong><small>All statuses</small></div>' +
      '<div class="adm-kpi"><div class="adm-kpi__label">Published</div><strong>' + published + '</strong><small>Visible in the store</small></div>' +
      '<div class="adm-kpi"><div class="adm-kpi__label">Drafts</div><strong>' + drafts + '</strong><small>Not visible to customers</small></div></div>';
  };
  if (!selected) {
    const cards = DEPARTMENTS.map((d) => {
      const rows = inDepartment(d.key);
      return '<section class="adm-card"><div class="adm-card__head"><div><h2>' + c.esc(d.title) + '</h2><p>' + c.esc(d.subtitle) + '</p></div>' + c.badge(rows.length + ' products', 'ok') + '</div>' +
        '<p class="adm-small"><strong>' + rows.filter((p) => p.status === 'published').length + '</strong> published · <strong>' + rows.filter((p) => p.status === 'draft').length + '</strong> drafts</p>' +
        '<div class="adm-section-head__actions"><a class="adm-btn" href="#/departments/' + d.key + '">OPEN DEPARTMENT</a><a class="adm-btn adm-btn--primary" href="#/products/new/' + d.key + '">ADD ' + d.title.toUpperCase() + ' PRODUCT</a></div></section>';
    }).join('');
    c.setView(c.sectionHead('Departments', 'Each product is assigned to one department and appears only in its matching live catalogue.', '<a class="adm-btn" href="#/products">ALL PRODUCTS</a>') + c.mockNotice() + counts(products) + '<div class="adm-two-col">' + cards + '</div>');
    return;
  }
  const rows = inDepartment(selected.key).sort((a,b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  const table = rows.length ? '<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Product</th><th>Category</th><th class="num">Price</th><th>Variants</th><th>Status</th><th class="actions">Action</th></tr></thead><tbody>' +
    rows.map((p) => {
      const images = (p.product_images || []).slice().sort((a,b) => (Number(a.sort_order)||0)-(Number(b.sort_order)||0));
      const image = images.find((x) => x.is_primary) || images[0];
      const activeVariants = (p.product_variants || []).filter((x) => x.is_active !== false).length;
      return '<tr><td><div style="display:flex;gap:10px;align-items:center">' + (image ? '<img class="adm-thumb" src="' + c.attr(image.url) + '" alt="">' : '<span class="adm-thumb" aria-hidden="true"></span>') +
        '<div><a class="adm-link" href="#/products/' + c.attr(p.id) + '">' + c.esc(p.name || 'Product') + '</a><span class="sub"><code>' + c.esc(p.sku || '') + '</code></span></div></div></td>' +
        '<td>' + c.esc(categoryName(p.category_id)) + '</td><td class="num"><strong>' + c.money(p.price_paise || 0) + '</strong></td><td>' + activeVariants + '</td><td>' + statusBadge(p.status) + '</td>' +
        '<td class="actions"><a class="adm-btn adm-btn--sm" href="#/products/' + c.attr(p.id) + '">EDIT</a></td></tr>';
    }).join('') + '</tbody></table></div>' :
    c.emptyBlock('No ' + selected.title + ' products yet', 'Add a product assigned to the ' + selected.title + ' department. It will appear here and in the live department once published.', '<a class="adm-btn adm-btn--primary" href="#/products/new/' + selected.key + '">ADD ' + selected.title.toUpperCase() + ' PRODUCT</a>');
  c.setView(c.sectionHead(selected.title + ' department', selected.subtitle, '<a class="adm-btn" href="#/departments">ALL DEPARTMENTS</a><a class="adm-btn adm-btn--primary" href="#/products/new/' + selected.key + '">ADD PRODUCT</a>') + c.mockNotice() + counts(rows) +
    '<div class="adm-card"><div class="adm-card__head"><div><h2>' + selected.title + ' catalogue</h2><p>Products assigned only to this department.</p></div></div>' + table + '</div>');
}

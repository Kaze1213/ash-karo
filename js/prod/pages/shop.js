/* Shop / catalogue listing: server-fetched published products, client-side
   search, category, price, size, colour, availability filters, sorting and
   pagination. Filter state lives in the URL so links are shareable. */
import { Store } from '../store.js';
import { initShell, openModal } from '../shell.js';
import {
  $, $$, esc, attr, ICONS, normalizeProduct, productCard, skeletonCards, emptyState, errorBlock, debounce
} from '../util.js';
import { bootPage, pageHead, safeRedirect } from './common.js';

const PER_PAGE = 12;
const state = {
  all: [], bestIds: [], loading: true, error: null,
  q: '', department: '', category: 'all', sort: 'featured', newOnly: false, featuredOnly: false,
  min: '', max: '', size: '', color: '', inStock: false, page: 1
};

function readParams() {
  const p = new URLSearchParams(location.search);
  state.q = (p.get('q') || '').slice(0, 80);
  const department = String(p.get('department') || '').toLowerCase();
  state.department = ['male', 'female', 'kids'].includes(department) ? department : '';
  state.category = p.get('category') || 'all';
  state.sort = p.get('sort') || 'featured';
  state.newOnly = p.get('new') === '1';
  state.featuredOnly = p.get('featured') === '1';
  state.min = p.get('min') || '';
  state.max = p.get('max') || '';
  state.size = p.get('size') || '';
  state.color = p.get('color') || '';
  state.inStock = p.get('stock') === '1';
  state.page = Math.max(1, parseInt(p.get('page'), 10) || 1);
}

function writeParams(replace) {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.department) p.set('department', state.department);
  if (state.category !== 'all') p.set('category', state.category);
  if (state.sort !== 'featured') p.set('sort', state.sort);
  if (state.newOnly) p.set('new', '1');
  if (state.featuredOnly) p.set('featured', '1');
  if (state.min) p.set('min', state.min);
  if (state.max) p.set('max', state.max);
  if (state.size) p.set('size', state.size);
  if (state.color) p.set('color', state.color);
  if (state.inStock) p.set('stock', '1');
  if (state.page > 1) p.set('page', String(state.page));
  const qs = p.toString();
  const url = location.pathname + (qs ? '?' + qs : '');
  history[replace ? 'replaceState' : 'pushState'](null, '', url);
}

function parsePrice(v) { const n = Number(String(v || '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null; }

function facets() {
  const sizes = []; const colors = new Map();
  state.all.forEach((p) => p.variants.forEach((v) => {
    if (!sizes.includes(v.size)) sizes.push(v.size);
    if (v.color && !colors.has(v.color)) colors.set(v.color, v.color_hex || '#0c0c0d');
  }));
  const sizeOrder = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '28', '30', '32', '34', '36', '38', '40', '42', '44'];
  sizes.sort((a, b) => { const ia = sizeOrder.indexOf(a); const ib = sizeOrder.indexOf(b); return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || String(a).localeCompare(String(b)); });
  return { sizes, colors: Array.from(colors, ([name, hex]) => ({ name, hex })) };
}

function filtered() {
  const bestRank = new Map(state.bestIds.map((id, i) => [id, i]));
  const min = parsePrice(state.min); const max = parsePrice(state.max);
  const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
  let rows = state.all.filter((p) => {
    if (state.department && (p.department || 'male') !== state.department) return false;
    if (state.category !== 'all' && p.category?.slug !== state.category) return false;
    if (state.newOnly && !p.is_new) return false;
    if (state.featuredOnly && !p.is_featured) return false;
    if (state.inStock && !p.in_stock) return false;
    if (min != null && p.price_paise < min) return false;
    if (max != null && p.price_paise > max) return false;
    if (state.size && !p.variants.some((v) => v.size === state.size && v.stock > 0)) return false;
    if (state.color && !p.variants.some((v) => v.color === state.color && v.stock > 0)) return false;
    if (words.length) {
      const hay = [p.name, p.short_description, p.description, p.sku, p.category?.name, (p.tags || []).join(' ')].join(' ').toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
  const sorters = {
    featured: (a, b) => Number(b.is_featured) - Number(a.is_featured) || Number(b.in_stock) - Number(a.in_stock) || String(b.created_at).localeCompare(String(a.created_at)),
    newest: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
    'price-asc': (a, b) => a.price_paise - b.price_paise,
    'price-desc': (a, b) => b.price_paise - a.price_paise,
    best: (a, b) => (bestRank.has(a.id) ? bestRank.get(a.id) : 1e9) - (bestRank.has(b.id) ? bestRank.get(b.id) : 1e9) || String(b.created_at).localeCompare(String(a.created_at)),
    name: (a, b) => a.name.localeCompare(b.name)
  };
  rows.sort(sorters[state.sort] || sorters.featured);
  return rows;
}

function hasActiveFilters() {
  return Boolean(state.q || state.department || state.category !== 'all' || state.newOnly || state.featuredOnly || state.min || state.max || state.size || state.color || state.inStock || state.sort !== 'featured');
}

function renderShellState() {
  const f = facets();
  const departmentTitles = { male: 'Male', female: 'Female', kids: 'Kids' };
  const departmentTitle = departmentTitles[state.department] || '';
  const title = state.q ? (departmentTitle ? 'Search results · ' + departmentTitle : 'Search results') : departmentTitle ? departmentTitle + ' collection' : state.newOnly ? 'New arrivals' : state.featuredOnly ? 'Featured pieces' : state.category !== 'all' ? (Store.categories.find((c) => c.slug === state.category)?.name || 'Shop') : 'Shop the collection';
  const crumbs = [{ label: 'Home', href: 'index.html' }, { label: 'Shop', href: state.category !== 'all' || state.q ? 'shop.html' : null }, ...(title !== 'Shop' && title !== 'Shop the collection' ? [{ label: title }] : title === 'Shop' ? [{ label: 'Shop' }] : [])];
  // Make breadcrumb simpler and accurate
  const crumbList = [{ label: 'Home', href: 'index.html' }, { label: 'Shop', href: 'shop.html' }];
  if (state.department) crumbList.push({ label: departmentTitles[state.department] + ' department' });
  if (state.category !== 'all' && state.category) crumbList.push({ label: Store.categories.find((c) => c.slug === state.category)?.name || 'Category' });
  if (state.q) crumbList.push({ label: 'Search' });
  const showContextHeading = Boolean(state.department || state.q || state.newOnly || state.featuredOnly || (state.category !== 'all' && state.category));
  $('#main').innerHTML = pageHead({
    crumbs: crumbList,
    eyebrow: showContextHeading ? (state.q ? 'Search / Ashcollection' : '') : '',
    title: showContextHeading ? title : '',
    aside: ''
  }) +
    '<div class="shop-toolbar"><div class="container shop-toolbar__inner">' +
    '<div class="shop-filters" role="group" aria-label="Shop by department">' +
    '<a class="filter-chip' + (!state.department ? ' is-active' : '') + '" href="shop.html"' + (!state.department ? ' aria-current="page"' : '') + '>ALL</a>' +
    '<a class="filter-chip' + (state.department === 'male' ? ' is-active' : '') + '" href="shop.html?department=male"' + (state.department === 'male' ? ' aria-current="page"' : '') + '>MALE</a>' +
    '<a class="filter-chip' + (state.department === 'female' ? ' is-active' : '') + '" href="shop.html?department=female"' + (state.department === 'female' ? ' aria-current="page"' : '') + '>FEMALE</a>' +
    '<a class="filter-chip' + (state.department === 'kids' ? ' is-active' : '') + '" href="shop.html?department=kids"' + (state.department === 'kids' ? ' aria-current="page"' : '') + '>KIDS</a>' +
    '</div><div class="shop-filters" role="group" aria-label="Filter by category">' +
    '<button class="filter-chip' + (state.category === 'all' ? ' is-active' : '') + '" type="button" data-category-filter="all" aria-pressed="' + (state.category === 'all') + '">All pieces</button>' +
    Store.categories.filter((c) => c.is_active !== false).map((c) => '<button class="filter-chip' + (state.category === c.slug ? ' is-active' : '') + '" type="button" data-category-filter="' + attr(c.slug) + '" aria-pressed="' + (state.category === c.slug) + '">' + esc(c.name) + '</button>').join('') +
    '</div><div class="shop-sorters">' +
    '<label class="sr-only" for="shopSort">Sort products</label><span class="select-wrap"><select id="shopSort">' +
    '<option value="featured">Sort: Featured</option><option value="newest">Newest first</option>' +
    (state.bestIds.length ? '<option value="best">Best selling</option>' : '') +
    '<option value="price-asc">Price: Low to high</option><option value="price-desc">Price: High to low</option><option value="name">Name: A–Z</option>' +
    '</select><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6"></path></svg></span>' +
    '<button class="shop-clear" type="button" data-clear-filters' + (hasActiveFilters() ? '' : ' hidden') + '>Clear all</button>' +
    '</div></div></div>' +
    '<section class="shop-section" aria-label="Products"><div class="container">' +
    '<div class="shop-count-row">' +
    '<button class="text-link shop-filter-toggle" type="button" data-toggle-filters aria-expanded="false" aria-controls="shopFilters">Filters</button></div>' +
    '<div class="shop-layout">' +
    '<aside class="shop-filters-panel" id="shopFilters" aria-label="Product filters">' +
    '<form class="filters-form" data-filters-form novalidate>' +
    '<div class="filter-group"><label class="filter-label" for="filterQ">Search</label><div class="filter-search"><input id="filterQ" name="q" type="search" placeholder="Tees, shirts, cargo…" maxlength="80" value="' + attr(state.q) + '" autocomplete="off"><button type="submit" class="btn btn--light btn--sm">Go</button></div></div>' +
    '<div class="filter-group"><span class="filter-label">Price (₹)</span><div class="filter-price"><label class="sr-only" for="filterMin">Minimum price in rupees</label><input id="filterMin" name="min" type="number" inputmode="numeric" min="0" step="1" placeholder="Min" value="' + attr(state.min) + '"><span aria-hidden="true">–</span><label class="sr-only" for="filterMax">Maximum price in rupees</label><input id="filterMax" name="max" type="number" inputmode="numeric" min="0" step="1" placeholder="Max" value="' + attr(state.max) + '"></div></div>' +
    '<div class="filter-group"><span class="filter-label">Availability</span><label class="filter-check"><input type="checkbox" name="inStock"' + (state.inStock ? ' checked' : '') + '><span>In stock only</span></label>' +
    '<label class="filter-check"><input type="checkbox" name="newOnly"' + (state.newOnly ? ' checked' : '') + '><span>New arrivals</span></label>' +
    '<label class="filter-check"><input type="checkbox" name="featuredOnly"' + (state.featuredOnly ? ' checked' : '') + '><span>Featured pieces</span></label></div>' +
    '<div class="filter-group"><span class="filter-label">Size</span><div class="filter-chips" role="group" aria-label="Filter by size">' +
    (f.sizes.length ? f.sizes.map((s) => '<button type="button" class="chip' + (state.size === s ? ' is-active' : '') + '" data-filter-size="' + attr(s) + '" aria-pressed="' + (state.size === s) + '">' + esc(s) + '</button>').join('') : '<span class="filter-muted">No sizes listed yet.</span>') +
    '</div></div>' +
    (f.colors.length ? '<div class="filter-group"><span class="filter-label">Colour</span><div class="filter-swatches" role="group" aria-label="Filter by colour">' +
      f.colors.map((c) => '<button type="button" class="color-swatch' + (state.color === c.name ? ' is-active' : '') + '" data-filter-color="' + attr(c.name) + '" aria-label="' + attr(c.name) + '" aria-pressed="' + (state.color === c.name) + '" title="' + attr(c.name) + '" style="--swatch:' + attr(c.hex) + '"><span></span></button>').join('') + '</div>' +
      (state.color ? '<p class="filter-muted">Colour: ' + esc(state.color) + '</p>' : '') + '</div>' : '') +
    '<div class="filter-actions"><button type="submit" class="btn btn--dark btn--sm">Apply filters</button><button type="button" class="btn btn--light btn--sm" data-clear-filters>Clear</button></div>' +
    '</form></aside>' +
    '<div class="shop-results">' +
    '<div id="shopGrid" class="product-grid shop-grid" aria-live="polite">' + skeletonCards(6) + '</div>' +
    '<div id="shopPagination" class="pagination" aria-label="Pagination"></div>' +
    '</div></div></div></section>';
  $('#shopSort').value = state.sort;
  wireShell();
}

function renderResults() {
  const grid = $('#shopGrid'); if (!grid) return;
  if (state.loading) { grid.innerHTML = skeletonCards(6); return; }
  if (state.error) { grid.innerHTML = errorBlock(state.error, 'data-retry-shop'); return; }
  const rows = filtered();
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  if (state.page > pages) state.page = pages;
  const slice = rows.slice((state.page - 1) * PER_PAGE, state.page * PER_PAGE);
  const clearBtn = $('[data-clear-filters]'); if (clearBtn) clearBtn.hidden = !hasActiveFilters();
  const toggle = $('[data-toggle-filters]'); if (toggle) toggle.textContent = (hasActiveFilters() ? 'Filters • ' : 'Filters');
  if (!rows.length) {
    grid.innerHTML = '<div class="shop-empty">' + (state.all.length
      ? emptyState(ICONS.search, 'Nothing matched those filters.', 'Try removing a filter or searching for something else.', '<button class="btn btn--dark" type="button" data-clear-filters>Clear all filters</button>')
      : emptyState(ICONS.bag, 'The collection is being prepared.', 'New pieces will appear here as soon as they are published. Check back soon.', '<a class="btn btn--dark" href="index.html">Back to home</a>')) + '</div>';
  } else {
    grid.innerHTML = slice.map(productCard).join('');
  }
  Store.markWishlistButtons(grid);
  const pag = $('#shopPagination');
  if (pag) pag.innerHTML = pages > 1 ? paginationHtml(pages) : '';
  const titleMap = { 'price-asc': 'price-low-to-high', 'price-desc': 'price-high-to-low' };
  // keep sort select in sync
  const sel = $('#shopSort'); if (sel) sel.value = state.sort;
}

function paginationHtml(pages) {
  const cur = state.page;
  const nums = [];
  for (let i = 1; i <= pages; i++) { if (i === 1 || i === pages || Math.abs(i - cur) <= 1) nums.push(i); else if (nums[nums.length - 1] !== '…') nums.push('…'); }
  return '<button class="page-btn" type="button" data-page="' + (cur - 1) + '"' + (cur <= 1 ? ' disabled' : '') + ' aria-label="Previous page">' + ICONS.arrowLeft + '</button>' +
    nums.map((n) => n === '…' ? '<span class="page-gap" aria-hidden="true">…</span>' : '<button class="page-btn' + (n === cur ? ' is-active' : '') + '" type="button" data-page="' + n + '"' + (n === cur ? ' aria-current="page"' : '') + ' aria-label="Page ' + n + '">' + n + '</button>').join('') +
    '<button class="page-btn" type="button" data-page="' + (cur + 1) + '"' + (cur >= pages ? ' disabled' : '') + ' aria-label="Next page">' + ICONS.arrowRight + '</button>';
}

function applyAndRender(push) {
  state.page = 1;
  writeParams(!push);
  renderResults();
}

function wireShell() {
  const main = $('#main');
  if (main.dataset.wired) { syncControls(); return; }
  main.dataset.wired = '1';
  main.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null; if (!t) return;
    const chip = t.closest('[data-category-filter]');
    if (chip) { state.category = chip.dataset.categoryFilter; $$('[data-category-filter]', main).forEach((b) => { const on = b === chip; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); }); applyAndRender(); return; }
    const sz = t.closest('[data-filter-size]');
    if (sz) { state.size = state.size === sz.dataset.filterSize ? '' : sz.dataset.filterSize; $$('[data-filter-size]', main).forEach((b) => { const on = b.dataset.filterSize === state.size && state.size; b.classList.toggle('is-active', Boolean(on)); b.setAttribute('aria-pressed', String(Boolean(on))); }); applyAndRender(); return; }
    const col = t.closest('[data-filter-color]');
    if (col) { state.color = state.color === col.dataset.filterColor ? '' : col.dataset.filterColor; syncControls(); applyAndRender(); return; }
    if (t.closest('[data-toggle-filters]')) { const panel = $('#shopFilters'); const open = !panel.classList.contains('is-open'); panel.classList.toggle('is-open', open); t.closest('[data-toggle-filters]').setAttribute('aria-expanded', String(open)); return; }
    if (t.closest('[data-clear-filters]')) { clearFilters(); return; }
    if (t.closest('[data-retry-shop]')) { load(); return; }
    const page = t.closest('[data-page]');
    if (page && !page.disabled) { state.page = Math.max(1, parseInt(page.dataset.page, 10) || 1); writeParams(); renderResults(); const grid = $('#shopGrid'); if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
  main.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'shopSort') { state.sort = t.value; applyAndRender(); return; }
    if (t.matches('[data-filters-form] input[type="checkbox"]')) {
      state.inStock = Boolean($('[name="inStock"]', main)?.checked); state.newOnly = Boolean($('[name="newOnly"]', main)?.checked); state.featuredOnly = Boolean($('[name="featuredOnly"]', main)?.checked);
      applyAndRender();
    }
  });
  main.addEventListener('submit', (e) => {
    const form = e.target.closest('[data-filters-form]'); if (!form) return;
    e.preventDefault();
    state.q = form.elements.q.value.trim().slice(0, 80);
    state.min = form.elements.min.value.trim(); state.max = form.elements.max.value.trim();
    applyAndRender();
  });
}

function syncControls() {
  const main = $('#main');
  const f = main.querySelector('[data-filters-form]'); if (!f) return;
  if (f.elements.q) f.elements.q.value = state.q;
  if (f.elements.min) f.elements.min.value = state.min;
  if (f.elements.max) f.elements.max.value = state.max;
  if (f.elements.inStock) f.elements.inStock.checked = state.inStock;
  if (f.elements.newOnly) f.elements.newOnly.checked = state.newOnly;
  if (f.elements.featuredOnly) f.elements.featuredOnly.checked = state.featuredOnly;
  $$('[data-filter-size]', main).forEach((b) => { const on = b.dataset.filterSize === state.size; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); });
  $$('[data-filter-color]', main).forEach((b) => { const on = b.dataset.filterColor === state.color; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); });
  $$('[data-category-filter]', main).forEach((b) => { const on = b.dataset.categoryFilter === state.category; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); });
  const sel = $('#shopSort'); if (sel) sel.value = state.sort;
}

function clearFilters() {
  state.q = ''; state.department = ''; state.category = 'all'; state.sort = 'featured'; state.newOnly = false; state.featuredOnly = false;
  state.min = ''; state.max = ''; state.size = ''; state.color = ''; state.inStock = false; state.page = 1;
  writeParams();
  // Department is a server-side catalogue query, so clearing it must reload
  // the unfiltered catalogue rather than render only the old department rows.
  load();
}

function renderAll() {
  renderShellState();
  renderResults();
}

async function load() {
  state.loading = true; state.error = null; renderResults();
  try {
    const [res, best] = await Promise.all([Store.api.listProducts({ department: state.department || undefined }), Store.api.getBestSellerIds().catch(() => [])]);
    state.all = (res.items || []).map((r) => normalizeProduct(r));
    state.bestIds = Array.isArray(best) ? best : [];
    if (state.sort === 'best' && !state.bestIds.length) state.sort = 'featured';
    state.loading = false;
  } catch (err) {
    state.loading = false; state.error = err?.message || 'Could not load products.';
  }
  renderAll();
}

async function boot() {
  const { ok, main } = await bootPage('shop');
  if (!ok) return;
  readParams();
  renderShellState();
  if (window.matchMedia('(max-width: 900px)').matches) { const panel = $('#shopFilters'); if (panel) panel.classList.remove('is-open'); }
  await load();
  window.addEventListener('popstate', () => { readParams(); renderAll(); load(); });
}

boot().catch((err) => { console.error(err); const main = $('#main'); if (main) main.innerHTML = '<div class="container section">' + errorBlock(err.message, 'data-retry-shop') + '</div>'; });

/* Admin view: product editor (new / edit) — fields, variants, images, publishing. */
import * as c from '../core.js';
import { sortedImages, sortedVariants } from './products.js';
const { esc, attr, money, toast, SLUG_RE, slugify, HEX_RE } = c;

const MAX_IMAGES = 8;
const MAX_ALT = 160;
const SKU_PRODUCT_RE = /^[A-Z0-9][A-Z0-9_-]{1,49}$/;
const SKU_VARIANT_RE = /^[A-Z0-9][A-Z0-9-]{1,39}$/;
let keySeq = 0;
function k() { keySeq += 1; return 'k' + Date.now().toString(36) + keySeq.toString(36); }
function fieldErr(name, msg) {
  return '<p class="adm-field__error" data-err="' + attr(name) + '"' + (msg ? '' : ' hidden') + '>' + esc(msg || '') + '</p>';
}

export async function renderProductEditor(productId, initialDepartment = null) {
  const rid = c.nextRenderId();
  const isNew = !productId || productId === 'new';
  c.setActiveNav(isNew && ['male', 'female', 'kids'].includes(String(initialDepartment || '').toLowerCase()) ? 'departments' : 'products');
  c.setTitle(isNew ? 'New product' : 'Edit product', isNew ? 'Add a product to the catalogue' : 'Edit product details, variants and photos');
  c.state.leaveGuard = null;
  c.loadingView('Loading product editor…');

  let categories = [];
  let product = null;
  try {
    const [cats, list] = await Promise.all([
      c.admin().listCategories(),
      isNew ? Promise.resolve([]) : c.admin().listProducts()
    ]);
    categories = cats || [];
    if (!isNew) product = (list || []).find((p) => p.id === productId) || null;
  } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, () => renderProductEditor(productId, initialDepartment)); return; }
  if (!c.isCurrent(rid)) return;
  if (!isNew && !product) {
    c.setView(c.sectionHead('Product not found', '', '<a class="adm-btn" href="#/products">BACK TO PRODUCTS</a>') +
      c.emptyBlock('This product no longer exists', 'It may have been deleted or duplicated elsewhere.', '<a class="adm-btn adm-btn--primary" href="#/products">ALL PRODUCTS</a>'));
    return;
  }
  if (!categories.length) {
    c.setView(c.sectionHead('New product', '', '<a class="adm-btn" href="#/products">BACK TO PRODUCTS</a>') +
      c.emptyBlock('Create a category first', 'Every product needs a category. Categories also power storefront navigation and filters.', '<a class="adm-btn adm-btn--primary" href="#/categories">MANAGE CATEGORIES</a>'));
    return;
  }

  const model = {
    id: product ? product.id : null,
    slugTouched: Boolean(product),
    variants: product ? sortedVariants(product).filter((v) => v.is_active !== false).map((v) => ({
      key: k(), id: v.id, sku: v.sku || '', size: v.size || '', color: v.color || '', color_hex: (v.color_hex || '#0c0c0d').toLowerCase(),
      price: v.price_override_paise != null ? String(v.price_override_paise / 100) : '', stock: Number(v.stock) || 0, existing: true
    })) : [],
    images: product ? sortedImages(product).map((im) => ({
      key: k(), id: im.id, url: im.url, storage_path: im.storage_path || null, alt_text: im.alt_text || '', color: im.color || '', is_primary: Boolean(im.is_primary)
    })) : []
  };
  const inactiveCount = product ? (product.product_variants || []).filter((v) => v.is_active === false).length : 0;
  let dirty = false;
  let saving = false;

  const p = product || {};
  const selectedDepartment = ['male', 'female', 'kids'].includes(String(p.department || initialDepartment || 'male').toLowerCase()) ? String(p.department || initialDepartment || 'male').toLowerCase() : 'male';
  const heading = isNew ? 'New product' : p.name;
  const val = (v, d) => esc(v == null ? (d == null ? '' : d) : v);

  const html =
    '<form id="peForm" novalidate autocomplete="off">' +
    '<div class="adm-section-head"><div>' +
      '<p class="adm-eyebrow"><a class="adm-link adm-link--muted" href="#/products">← All products</a></p>' +
      '<h1 id="peHeading">' + esc(heading) + '</h1>' +
      '<p>' + (isNew ? 'Fill in the product details, add real photos and at least one size/colour variant. Save as a draft until everything is ready.' : 'Changes are not live until you save' + (p.status === 'published' ? ' — saved changes update the live product immediately.' : '.')) + '</p>' +
    '</div><div class="adm-section-head__actions">' +
      '<span id="peSavedState" class="adm-small adm-muted" role="status"></span>' +
      (product && product.status === 'published' ? '<a class="adm-btn" href="/product.html?slug=' + attr(encodeURIComponent(product.slug)) + '" target="_blank" rel="noopener">VIEW IN STORE</a>' : '') +
      '<button type="submit" class="adm-btn adm-btn--primary" id="peSaveTop">SAVE PRODUCT</button>' +
    '</div></div>' +
    c.mockNotice() +
    '<div class="adm-notice adm-notice--error" id="peFormError" role="alert" hidden></div>' +
    c.notice('info', '<strong>No demo content.</strong> Only use real photographs of the actual product and real, confirmed product details. Products without a photo and an active variant cannot be published.') +
    '<div class="adm-editor-grid"><div class="adm-stack">' +

    /* Basics */
    '<section class="adm-card" aria-labelledby="peBasics"><div class="adm-card__head"><div><h2 id="peBasics">Basics</h2><p>Name, URL, category and the details shown on the product page.</p></div></div>' +
      '<div class="adm-form-grid">' +
        '<div class="adm-field"><label for="peName">Product name</label><input class="adm-input" id="peName" name="name" maxlength="140" value="' + attr(p.name || '') + '" required aria-describedby="peNameErr">' + fieldErr('name') + '</div>' +
        '<div class="adm-field"><label for="peSlug">URL slug</label><input class="adm-input" id="peSlug" name="slug" maxlength="120" value="' + attr(p.slug || '') + '" placeholder="e.g. black-oversized-tee" spellcheck="false" aria-describedby="peSlugErr"><p class="adm-field__hint">/product.html?slug=<span id="peSlugPreview">' + esc(p.slug || '') + '</span></p>' + fieldErr('slug') + '</div>' +
        '<div class="adm-field"><label for="peSku">Product SKU</label><input class="adm-input" id="peSku" name="sku" maxlength="50" value="' + attr(p.sku || '') + '" placeholder="e.g. ASH-TS-001" spellcheck="false" style="text-transform:uppercase">' + fieldErr('sku') + '</div>' +
        '<div class="adm-field"><label for="peDepartment">Department</label><select class="adm-select" id="peDepartment" name="department" required>' +
          '<option value="male"' + (selectedDepartment === 'male' ? ' selected' : '') + '>Male</option>' +
          '<option value="female"' + (selectedDepartment === 'female' ? ' selected' : '') + '>Female</option>' +
          '<option value="kids"' + (selectedDepartment === 'kids' ? ' selected' : '') + '>Kids</option>' +
        '</select><p class="adm-field__hint">This product appears only in the selected department on the live storefront.</p>' + fieldErr('department') + '</div>' +
      '<div class="adm-field"><label for="peCategory">Category</label><select class="adm-select" id="peCategory" name="category_id" required>' +
          '<option value="">Choose a category…</option>' +
          categories.map((cat) => '<option value="' + attr(cat.id) + '"' + (p.category_id === cat.id ? ' selected' : '') + '>' + esc(cat.name) + (cat.is_active === false ? ' (inactive)' : '') + '</option>').join('') +
        '</select>' + fieldErr('category_id') + '</div>' +
        '<div class="adm-field adm-field--full"><label for="peShort">Short description</label><textarea class="adm-textarea" id="peShort" name="short_description" maxlength="300" rows="2" placeholder="One or two lines shown on product cards and at the top of the product page.">' + val(p.short_description) + '</textarea><p class="adm-field__hint">Up to 300 characters. Leave blank rather than inventing claims.</p>' + fieldErr('short_description') + '</div>' +
        '<div class="adm-field adm-field--full"><label for="peDesc">Description shown below product</label><textarea class="adm-textarea" id="peDesc" name="description" maxlength="5000" rows="6" placeholder="Write the product description customers should see below the product details.">' + val(p.description) + '</textarea><p class="adm-field__hint">This text appears directly below the product, without any click or expand action. Line breaks are preserved. Up to 5,000 characters.</p>' + fieldErr('description') + '</div>' +
        '<div class="adm-field"><label for="peFabric">Fabric</label><input class="adm-input" id="peFabric" name="fabric" maxlength="200" value="' + attr(p.fabric || '') + '" placeholder="e.g. 240 GSM combed cotton"></div>' +
        '<div class="adm-field"><label for="peFit">Fit</label><input class="adm-input" id="peFit" name="fit" maxlength="200" value="' + attr(p.fit || '') + '" placeholder="e.g. Oversized fit"></div>' +
        '<div class="adm-field"><label for="peCare">Care instructions</label><input class="adm-input" id="peCare" name="care" maxlength="400" value="' + attr(p.care || '') + '" placeholder="e.g. Machine wash cold, do not bleach"></div>' +
        '<div class="adm-field"><label for="peWeight">Weight (grams)</label><input class="adm-input" id="peWeight" name="weight_grams" type="number" min="1" max="100000" step="1" value="' + attr(p.weight_grams == null ? '' : p.weight_grams) + '" placeholder="Optional — used for shipping"></div>' +
        '<div class="adm-field adm-field--full"><label for="peTags">Search tags</label><input class="adm-input" id="peTags" name="tags" maxlength="400" value="' + attr(Array.isArray(p.tags) ? p.tags.join(', ') : '') + '" placeholder="Comma separated, e.g. oversized, cotton, casual"><p class="adm-field__hint">Helps customers find the product in search. Up to 20 tags.</p></div>' +
      '</div></section>' +

    /* Pricing */
    '<section class="adm-card" aria-labelledby="pePricing"><div class="adm-card__head"><div><h2 id="pePricing">Pricing</h2><p>Amounts in Indian rupees (₹). Customers always pay the price stored on the server.</p></div></div>' +
      '<div class="adm-form-grid adm-form-grid--3">' +
        '<div class="adm-field"><label for="pePrice">Selling price (₹)</label><input class="adm-input" id="pePrice" name="price" inputmode="decimal" value="' + attr(p.price_paise != null ? String(p.price_paise / 100) : '') + '" placeholder="e.g. 1299" required>' + fieldErr('price') + '</div>' +
        '<div class="adm-field"><label for="peMrp">Regular price / MRP (₹)</label><input class="adm-input" id="peMrp" name="mrp" inputmode="decimal" value="' + attr(p.mrp_paise != null ? String(p.mrp_paise / 100) : '') + '" placeholder="e.g. 1999">' + fieldErr('mrp') + '</div>' +
        '<div class="adm-field"><span class="adm-label">Merchandising</span><label class="adm-check"><input type="checkbox" id="peFeatured" name="is_featured"' + (p.is_featured ? ' checked' : '') + '><span>Feature on homepage<small class="adm-muted" style="display:block">Shows in “Featured pieces”.</small></span></label><label class="adm-check"><input type="checkbox" id="peNew" name="is_new"' + (p.is_new ? ' checked' : '') + '><span>Mark as new arrival<small class="adm-muted" style="display:block">Shows in “New arrivals”.</small></span></label></div>' +
      '</div></section>' +

    /* Variants */
    '<section class="adm-card" aria-labelledby="peVariantsHead"><div class="adm-card__head"><div><h2 id="peVariantsHead">Sizes, colours &amp; SKUs</h2><p>Each row is one purchasable variant with its own SKU and stock. Size and colour combinations must be unique.</p></div><button type="button" class="adm-btn adm-btn--sm" id="peAddVariant">+ ADD VARIANT</button></div>' +
      '<div id="peVariants"></div>' +
      '<p class="adm-field__error" data-err="variants" hidden></p>' +
      '<p class="adm-field__hint" style="margin-top:8px">Stock for existing variants is adjusted from <a class="adm-link" href="#/inventory">Inventory</a> so every change is recorded in the stock ledger. New variants can be given opening stock here.' + (inactiveCount ? ' ' + inactiveCount + ' removed variant' + (inactiveCount === 1 ? '' : 's') + ' kept for order history.' : '') + '</p>' +
    '</section>' +

    /* Images */
    '<section class="adm-card" aria-labelledby="peImagesHead"><div class="adm-card__head"><div><h2 id="peImagesHead">Photos</h2><p>Upload real photographs of the actual product (JPG, PNG or WebP, max 5 MB each, up to ' + MAX_IMAGES + '). Add descriptive alt text for every photo.</p></div><span class="adm-small adm-muted" id="peImageCount"></span></div>' +
      '<div id="peImages"></div>' +
      '<p class="adm-field__error" data-err="images" hidden></p>' +
      '<label class="sr-only" for="peFile">Upload product photos</label>' +
      '<div class="adm-upload-box" id="peUploadBox"><input type="file" id="peFile" accept="image/jpeg,image/png,image/webp"><span id="peUploadHint">Choose a photo to upload. It is stored in the store’s media library and attached to this product when you save. Stock photos, AI-generated product images and images from other brands are not allowed.</span></div>' +
      '<datalist id="peColorList"></datalist>' +
    '</section>' +

    '</div><div class="adm-stack">' +

    /* Publishing */
    '<section class="adm-card" aria-labelledby="pePubHead"><div class="adm-card__head"><div><h2 id="pePubHead">Publishing</h2><p>Drafts and archived products are hidden from the storefront, search and sitemap.</p></div></div>' +
      '<div class="adm-field"><label for="peStatus">Status</label><select class="adm-select" id="peStatus" name="status">' +
        '<option value="draft"' + ((p.status || 'draft') === 'draft' ? ' selected' : '') + '>Draft — hidden, still editing</option>' +
        '<option value="published"' + (p.status === 'published' ? ' selected' : '') + '>Published — visible in the store</option>' +
        '<option value="archived"' + (p.status === 'archived' ? ' selected' : '') + '>Archived — hidden and retired</option>' +
      '</select><p class="adm-field__hint" id="pePubHint"></p></div>' +
      '<div id="peChecklist" class="adm-stat-strip" style="flex-direction:column;gap:6px;align-items:flex-start"></div>' +
      '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary adm-btn--block" id="peSaveBottom">SAVE PRODUCT</button></div>' +
      '<p class="adm-field__hint" style="margin-top:8px">Ctrl / Cmd + S also saves.</p>' +
    '</section>' +

    (product ? '<section class="adm-card"><div class="adm-card__head"><div><h2>Danger zone</h2><p>Deleting is permanent. Products that appear in any order can only be archived.</p></div></div>' +
      '<button type="button" class="adm-btn" id="peArchiveBtn">ARCHIVE PRODUCT</button> <button type="button" class="adm-btn adm-btn--ghost" id="peDeleteBtn" style="color:var(--danger)">DELETE PRODUCT</button></section>' : '') +

    '</div></div></form>';

  const v = c.setView(html);
  const form = v.querySelector('#peForm');
  const errorBox = v.querySelector('#peFormError');
  const variantsHost = v.querySelector('#peVariants');
  const imagesHost = v.querySelector('#peImages');
  const colorList = v.querySelector('#peColorList');
  const checklist = v.querySelector('#peChecklist');
  const pubHint = v.querySelector('#pePubHint');
  const savedState = v.querySelector('#peSavedState');

  function setDirty(on) {
    dirty = Boolean(on);
    savedState.textContent = dirty ? 'Unsaved changes' : '';
  }
  function showFormError(msg) {
    errorBox.textContent = msg || '';
    errorBox.hidden = !msg;
    if (msg) errorBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  /* ------------------------------- variants ------------------------------- */
  function syncVariants() {
    variantsHost.querySelectorAll('tr[data-vkey]').forEach((tr) => {
      const item = model.variants.find((x) => x.key === tr.getAttribute('data-vkey'));
      if (!item) return;
      const get = (f) => { const el = tr.querySelector('[data-v="' + f + '"]'); return el ? el.value : ''; };
      item.size = get('size').trim();
      item.color = get('color').trim();
      const hex = get('hex').trim().toLowerCase();
      item.color_hex = hex;
      item.sku = get('sku').trim().toUpperCase();
      item.price = get('price').trim();
      if (!item.existing) item.stock = get('stock');
    });
  }
  function refreshColorList() {
    const colors = Array.from(new Set(model.variants.map((x) => x.color).filter(Boolean)));
    colorList.innerHTML = colors.map((name) => '<option value="' + attr(name) + '"></option>').join('');
  }
  function paintVariants() {
    if (!model.variants.length) {
      variantsHost.innerHTML = '<p class="adm-small adm-muted" style="margin:0 0 4px">No variants yet. Add at least one size/colour combination before publishing.</p>';
      refreshColorList();
      return;
    }
    variantsHost.innerHTML = '<div class="adm-table-wrap" style="border:0"><table class="adm-table adm-variants"><thead><tr>' +
      '<th scope="col">Size</th><th scope="col">Colour name</th><th scope="col">Colour</th><th scope="col">Variant SKU</th><th scope="col">Override ₹</th><th scope="col">Stock</th><th scope="col"><span class="sr-only">Remove</span></th>' +
      '</tr></thead><tbody>' + model.variants.map((item) => '<tr data-vkey="' + attr(item.key) + '">' +
        '<td><input class="adm-input" data-v="size" maxlength="20" value="' + attr(item.size) + '" aria-label="Size" placeholder="M"></td>' +
        '<td><input class="adm-input" data-v="color" maxlength="40" value="' + attr(item.color) + '" aria-label="Colour name" placeholder="Black"></td>' +
        '<td><div class="adm-color-cell"><input type="color" data-v="picker" value="' + attr(HEX_RE.test(item.color_hex) ? item.color_hex : '#0c0c0d') + '" aria-label="Pick colour"><input class="adm-input" data-v="hex" maxlength="7" value="' + attr(item.color_hex) + '" aria-label="Colour hex" spellcheck="false"></div></td>' +
        '<td><input class="adm-input" data-v="sku" maxlength="40" value="' + attr(item.sku) + '" aria-label="Variant SKU" placeholder="ASH-TS-001-BLK-M" spellcheck="false" style="text-transform:uppercase;min-width:130px"></td>' +
        '<td><input class="adm-input" data-v="price" inputmode="decimal" value="' + attr(item.price) + '" aria-label="Price override in rupees" placeholder="' + attr(String((p.price_paise || 0) / 100 || '')) + '" style="min-width:78px"></td>' +
        '<td class="stock-cell">' + (item.existing
          ? '<span title="Adjust stock in Inventory">' + esc(String(item.stock)) + ' <span class="adm-small adm-muted">· via Inventory</span></span>'
          : '<input class="adm-input" data-v="stock" type="number" min="0" max="100000" step="1" value="' + attr(String(item.stock || 0)) + '" aria-label="Opening stock" style="min-width:70px">') + '</td>' +
        '<td><button type="button" class="adm-icon-btn" data-v-remove aria-label="Remove variant ' + attr((item.size || '') + ' ' + (item.color || '')) + '" title="Remove variant">&times;</button></td>' +
      '</tr>').join('') + '</tbody></table></div>';
    refreshColorList();
  }
  variantsHost.addEventListener('input', (e) => {
    const target = e.target;
    if (target.matches('[data-v="picker"]')) {
      const tr = target.closest('tr[data-vkey]');
      const hexInput = tr && tr.querySelector('[data-v="hex"]');
      if (hexInput) hexInput.value = target.value;
    } else if (target.matches('[data-v="hex"]')) {
      const tr = target.closest('tr[data-vkey]');
      const val2 = target.value.trim().toLowerCase();
      if (HEX_RE.test(val2)) { const picker = tr && tr.querySelector('[data-v="picker"]'); if (picker) picker.value = val2; }
    }
    setDirty(true);
    updateChecklist();
  });
  variantsHost.addEventListener('change', () => { setDirty(true); });
  v.querySelector('#peAddVariant').addEventListener('click', () => {
    syncVariants();
    model.variants.push({ key: k(), id: null, sku: '', size: '', color: '', color_hex: '#0c0c0d', price: '', stock: 0, existing: false });
    paintVariants();
    setDirty(true);
    const lastInput = variantsHost.querySelector('tbody tr:last-child [data-v="size"]');
    if (lastInput) lastInput.focus();
  });
  variantsHost.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-v-remove]');
    if (!btn) return;
    const tr = btn.closest('tr[data-vkey]');
    const key = tr && tr.getAttribute('data-vkey');
    syncVariants();
    model.variants = model.variants.filter((x) => x.key !== key);
    paintVariants();
    setDirty(true);
  });

  /* -------------------------------- images -------------------------------- */
  function syncImages() {
    imagesHost.querySelectorAll('.adm-image-card[data-ikey]').forEach((card) => {
      const item = model.images.find((x) => x.key === card.getAttribute('data-ikey'));
      if (!item) return;
      const alt = card.querySelector('[data-i="alt"]');
      const col = card.querySelector('[data-i="color"]');
      if (alt) item.alt_text = alt.value;
      if (col) item.color = col.value.trim();
    });
  }
  function paintImages() {
    v.querySelector('#peImageCount').textContent = model.images.length + ' / ' + MAX_IMAGES + ' photo' + (model.images.length === 1 ? '' : 's');
    if (!model.images.length) {
      imagesHost.innerHTML = '<p class="adm-small adm-muted" style="margin:0 0 10px">No photos uploaded yet. At least one real product photo is required before publishing.</p>';
      return;
    }
    imagesHost.innerHTML = '<div class="adm-images">' + model.images.map((item, i) => '<div class="adm-image-card' + (item.is_primary ? ' is-primary' : '') + '" data-ikey="' + attr(item.key) + '">' +
      '<div class="adm-image-card__thumb"><img src="' + attr(item.url) + '" alt=""></div>' +
      '<div class="adm-image-card__meta"><span>#' + (i + 1) + (item.is_primary ? ' · Primary' : '') + '</span>' + (item.stored ? c.badge('Uploaded', 'ok') : '') + '</div>' +
      '<label class="sr-only" for="peAlt' + attr(item.key) + '">Alt text for photo ' + (i + 1) + '</label>' +
      '<input class="adm-input" id="peAlt' + attr(item.key) + '" data-i="alt" maxlength="' + MAX_ALT + '" placeholder="Alt text (required)" value="' + attr(item.alt_text) + '">' +
      '<label class="sr-only" for="peCol' + attr(item.key) + '">Colour shown in photo ' + (i + 1) + '</label>' +
      '<input class="adm-input" id="peCol' + attr(item.key) + '" data-i="color" list="peColorList" maxlength="40" placeholder="Colour shown (optional)" value="' + attr(item.color) + '">' +
      '<div class="adm-image-card__actions">' +
        '<button type="button" class="adm-btn adm-btn--xs" data-i-act="left"' + (i === 0 ? ' disabled' : '') + ' aria-label="Move photo ' + (i + 1) + ' earlier">←</button>' +
        '<button type="button" class="adm-btn adm-btn--xs" data-i-act="right"' + (i === model.images.length - 1 ? ' disabled' : '') + ' aria-label="Move photo ' + (i + 1) + ' later">→</button>' +
        '<button type="button" class="adm-btn adm-btn--xs" data-i-act="primary"' + (item.is_primary ? ' disabled' : '') + '>MAKE PRIMARY</button>' +
        '<button type="button" class="adm-btn adm-btn--xs adm-btn--ghost" data-i-act="remove" aria-label="Remove photo ' + (i + 1) + '" style="color:var(--danger)">REMOVE</button>' +
      '</div></div>').join('') + '</div>';
  }
  imagesHost.addEventListener('input', () => { setDirty(true); });
  imagesHost.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-i-act]');
    if (!btn) return;
    const card = btn.closest('[data-ikey]');
    const key = card && card.getAttribute('data-ikey');
    const idx = model.images.findIndex((x) => x.key === key);
    if (idx < 0) return;
    syncImages();
    const act = btn.getAttribute('data-i-act');
    if (act === 'left' && idx > 0) { const t = model.images[idx - 1]; model.images[idx - 1] = model.images[idx]; model.images[idx] = t; }
    else if (act === 'right' && idx < model.images.length - 1) { const t = model.images[idx + 1]; model.images[idx + 1] = model.images[idx]; model.images[idx] = t; }
    else if (act === 'primary') { model.images.forEach((x, j) => { x.is_primary = j === idx; }); }
    else if (act === 'remove') {
      const wasPrimary = model.images[idx].is_primary;
      model.images.splice(idx, 1);
      if (wasPrimary && model.images.length) model.images[0].is_primary = true;
    } else return;
    if (!model.images.some((x) => x.is_primary) && model.images.length) model.images[0].is_primary = true;
    paintImages(); setDirty(true); updateChecklist();
  });

  const fileInput = v.querySelector('#peFile');
  const uploadBox = v.querySelector('#peUploadBox');
  const uploadHint = v.querySelector('#peUploadHint');
  const defaultUploadHint = uploadHint.textContent;
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    syncImages();
    if (model.images.length >= MAX_IMAGES) { c.toast('You can add up to ' + MAX_IMAGES + ' photos per product.', { error: true }); return; }
    uploadBox.classList.add('is-busy');
    uploadHint.textContent = 'Uploading ' + file.name + '…';
    try {
      const res = await c.uploadImageFile(file, 'products');
      const baseName = form.elements.name.value.trim();
      model.images.push({
        key: k(), id: null, url: res.url, storage_path: res.path || null,
        alt_text: (baseName || 'Product') + ' — product photo', color: '', is_primary: model.images.length === 0, stored: true
      });
      paintImages(); setDirty(true); updateChecklist();
      toast('Photo uploaded. Add alt text describing what is shown.');
    } catch (err) {
      toast(c.errMsg(err), { error: true });
    } finally {
      uploadBox.classList.remove('is-busy');
      uploadHint.textContent = defaultUploadHint;
    }
  });

  /* --------------------------- checklist & saving -------------------------- */
  const PUB_HINTS = {
    draft: 'Draft — hidden from the storefront, search and sitemap. Save any time.',
    published: 'Published — visible in the store, search and sitemap. Needs a valid name, category and price, at least one real photo and one active variant.',
    archived: 'Archived — hidden from the storefront. Existing orders keep their product records.'
  };
  function updatePubHint() { pubHint.textContent = PUB_HINTS[form.elements.status.value] || ''; }
  function updateChecklist() {
    syncVariants(); syncImages();
    const name = form.elements.name.value.trim();
    const price = c.parseRupees(form.elements.price.value || '');
    const mrpRaw = form.elements.mrp.value.trim();
    const mrp = mrpRaw === '' ? price : c.parseRupees(mrpRaw);
    const cat = Boolean(form.elements.category_id.value);
    const basicsOk = name.length >= 2 && cat;
    const priceOk = price != null && mrp != null && mrp >= price;
    const photoOk = model.images.length > 0 && model.images.length <= MAX_IMAGES;
    const varOk = model.variants.length > 0;
    const line = (ok, text) => '<span style="color:' + (ok ? 'var(--success)' : 'var(--muted)') + '">' + (ok ? '✓ ' : '○ ') + esc(text) + '</span>';
    checklist.innerHTML =
      line(basicsOk, 'Name and category') +
      line(priceOk, 'Selling price and MRP') +
      line(photoOk, 'Real product photo' + (model.images.length ? ' (' + model.images.length + ')' : '')) +
      line(varOk, 'Active size/colour variant' + (model.variants.length ? ' (' + model.variants.length + ')' : '')) +
      '<span class="adm-small adm-muted" style="margin-top:2px">' + (basicsOk && priceOk && photoOk && varOk ? 'Ready to publish. Save as draft to keep it hidden.' : 'Not ready to publish yet — you can still save it as a draft.') + '</span>';
  }

  function collect() {
    syncVariants(); syncImages();
    const errors = {}; const varErr = []; const imgErr = [];
    const name = form.elements.name.value.trim();
    if (name.length < 2 || name.length > 140) errors.name = 'Product name must be 2–140 characters.';
    let slug = form.elements.slug.value.trim().toLowerCase();
    if (!slug && !model.slugTouched) slug = slugify(name);
    if (!slug) errors.slug = 'Enter a URL slug.';
    else if (!SLUG_RE.test(slug) || slug.length > 120) errors.slug = 'Use lowercase letters, numbers and single hyphens (max 120 characters).';
    const sku = form.elements.sku.value.trim().toUpperCase();
    if (!SKU_PRODUCT_RE.test(sku)) errors.sku = 'Product SKU must be 2–50 characters: A–Z, 0–9, hyphen or underscore.';
    const department = String(form.elements.department.value || '').trim().toLowerCase();
    if (!['male', 'female', 'kids'].includes(department)) errors.department = 'Choose Male, Female or Kids.';
    const category_id = form.elements.category_id.value;
    if (!category_id || !categories.some((cat) => cat.id === category_id)) errors.category_id = 'Choose a category.';
    const price = c.parseRupees(form.elements.price.value);
    if (price == null) errors.price = 'Enter a valid selling price greater than zero (up to 2 decimals).';
    else if (price > 100000000) errors.price = 'Selling price is too large.';
    const mrpRaw = form.elements.mrp.value.trim();
    const mrp = mrpRaw === '' ? price : c.parseRupees(mrpRaw);
    if (price != null && mrpRaw !== '' && mrp == null) errors.mrp = 'Enter a valid regular price (MRP).';
    else if (price != null && mrp != null && mrp < price) errors.mrp = 'Regular price (MRP) must be greater than or equal to the selling price.';
    else if (mrp != null && mrp > 100000000) errors.mrp = 'Regular price is too large.';
    const weightRaw = form.elements.weight_grams.value.trim();
    let weight = null;
    if (weightRaw !== '') {
      if (!/^\d+$/.test(weightRaw) || Number(weightRaw) < 1 || Number(weightRaw) > 100000) errors.weight_grams = 'Weight must be a whole number between 1 and 100000 grams.';
      else weight = Number(weightRaw);
    }
    const tags = form.elements.tags.value.split(',').map((t) => t.trim()).filter(Boolean);
    if (tags.length > 20) errors.tags = 'Use up to 20 tags.';
    const status = ['draft', 'published', 'archived'].includes(form.elements.status.value) ? form.elements.status.value : 'draft';

    const seenPair = new Set(); const seenSku = new Set(); const variants = [];
    model.variants.forEach((item, i) => {
      const label = 'Variant row ' + (i + 1);
      const size = String(item.size || '').trim(); const color = String(item.color || '').trim();
      const vsku = String(item.sku || '').trim().toUpperCase();
      const hex = String(item.color_hex || '').trim().toLowerCase();
      const overrideRaw = String(item.price == null ? '' : item.price).trim();
      let ov = null;
      if (size.length < 1 || size.length > 20) varErr.push(label + ': enter a size (1–20 characters).');
      if (color.length < 1 || color.length > 40) varErr.push(label + ': enter a colour name (1–40 characters).');
      if (!SKU_VARIANT_RE.test(vsku)) varErr.push(label + ': variant SKU must be 2–40 characters (A–Z, 0–9 and hyphen).');
      if (!HEX_RE.test(hex)) varErr.push(label + ': colour hex must look like #0c0c0d.');
      if (overrideRaw !== '') { ov = c.parseRupees(overrideRaw); if (ov == null) varErr.push(label + ': price override must be a valid amount greater than zero, or blank to use the product price.'); }
      const pairKey = (size + '|' + color).toLowerCase();
      if (size || color) { if (seenPair.has(pairKey)) varErr.push(label + ': duplicate size and colour combination.'); seenPair.add(pairKey); }
      if (vsku) { if (seenSku.has(vsku)) varErr.push(label + ': duplicate variant SKU ' + vsku + '.'); seenSku.add(vsku); }
      const out = { sku: vsku, size, color, color_hex: hex, price_override_paise: ov, is_active: true };
      if (item.id) out.id = item.id;
      if (!item.existing) {
        const sRaw = String(item.stock == null ? '' : item.stock).trim();
        if (!/^\d+$/.test(sRaw) || Number(sRaw) > 100000) varErr.push(label + ': opening stock must be a whole number between 0 and 100000.');
        else out.stock = Number(sRaw);
      }
      variants.push(out);
    });

    if (model.images.length > MAX_IMAGES) imgErr.push('Use up to ' + MAX_IMAGES + ' photos per product.');
    const images = model.images.map((im, i) => {
      const alt = String(im.alt_text || '').trim();
      if (!alt) imgErr.push('Photo ' + (i + 1) + ': add alt text describing what the photo shows.');
      else if (alt.length > MAX_ALT) imgErr.push('Photo ' + (i + 1) + ': alt text must be 160 characters or fewer.');
      const out = { url: im.url, storage_path: im.storage_path || null, alt_text: alt, color: im.color ? im.color : null, is_primary: Boolean(im.is_primary) };
      if (im.id) out.id = im.id;
      return out;
    });
    if (images.length && !images.some((im) => im.is_primary)) images[0].is_primary = true;

    if (status === 'published') {
      if (!images.length) imgErr.push('Add at least one real product photo before publishing.');
      if (!variants.length) varErr.push('Add at least one active size/colour variant before publishing.');
    }

    const fieldOrder = ['name', 'slug', 'sku', 'department', 'category_id', 'price', 'mrp', 'weight_grams', 'tags'];
    const firstField = fieldOrder.find((f) => errors[f]) || '';
    const messages = fieldOrder.map((f) => errors[f]).filter(Boolean).concat(varErr, imgErr);
    const payload = {
      product: {
        id: model.id || undefined, department, category_id, name, slug, sku,
        short_description: form.elements.short_description.value.trim(),
        description: form.elements.description.value.trim(),
        price_paise: price, mrp_paise: mrp, fabric: form.elements.fabric.value.trim(), fit: form.elements.fit.value.trim(),
        care: form.elements.care.value.trim(), tags, weight_grams: weight,
        status, is_featured: form.elements.is_featured.checked, is_new: form.elements.is_new.checked
      },
      variants, images
    };
    return { ok: messages.length === 0, payload, errors, varErr, imgErr, firstField, messages };
  }

  function paintErrors(result) {
    ['name', 'slug', 'sku', 'department', 'category_id', 'price', 'mrp', 'weight_grams', 'tags'].forEach((f) => c.markError(form, f, (result.errors && result.errors[f]) || ''));
    const vNode = form.querySelector('[data-err="variants"]');
    if (vNode) { vNode.textContent = result.varErr.join(' '); vNode.hidden = !result.varErr.length; }
    const iNode = form.querySelector('[data-err="images"]');
    if (iNode) { iNode.textContent = result.imgErr.join(' '); iNode.hidden = !result.imgErr.length; }
  }

  const saveTop = v.querySelector('#peSaveTop');
  const saveBottom = v.querySelector('#peSaveBottom');
  function setSaving(on) {
    c.setBusy(saveTop, on, 'SAVING…');
    c.setBusy(saveBottom, on, 'SAVING…');
  }

  async function save() {
    if (saving) return;
    c.clearErrors(form, []);
    showFormError('');
    const result = collect();
    if (!result.ok) {
      paintErrors(result);
      showFormError(result.messages[0] + (result.messages.length > 1 ? ' (+' + (result.messages.length - 1) + ' more — see highlighted fields)' : ''));
      toast(result.messages[0], { error: true });
      if (result.firstField) { const el = form.elements[result.firstField]; if (el && el.focus) el.focus(); }
      else if (result.varErr.length) { const el = form.querySelector('[data-err="variants"]'); if (el) el.scrollIntoView({ block: 'center' }); }
      else if (result.imgErr.length) { const el = form.querySelector('[data-err="images"]'); if (el) el.scrollIntoView({ block: 'center' }); }
      return;
    }
    saving = true; setSaving(true);
    try {
      const res = await c.admin().saveProduct(result.payload);
      if (res && res.ok === false) throw new c.ApiError(res.error || 'Could not save the product.', res.code || 'ERROR');
      dirty = false; c.state.leaveGuard = null;
      toast(res && res.created ? 'Product created' + (result.payload.product.status === 'published' ? ' and published.' : ' as a draft.') : 'Product saved.');
      const savedProductId = typeof res === 'string' ? res : (res && (res.product_id || res.id));
      if (savedProductId && savedProductId !== model.id) {
        location.hash = '#/products/' + savedProductId;
      } else if (model.id) {
        renderProductEditor(model.id);
      }
    } catch (err) {
      const code = c.errCode(err);
      if (code === 'PUBLISH_REQUIREMENTS') {
        const msg = c.errMsg(err);
        const isImage = /image|photo/i.test(msg);
        if (isImage) { const n = form.querySelector('[data-err="images"]'); if (n) { n.textContent = msg; n.hidden = false; } }
        else { const n = form.querySelector('[data-err="variants"]'); if (n) { n.textContent = msg; n.hidden = false; } }
      }
      showFormError(c.errMsg(err));
      toast(c.errMsg(err), { error: true });
    } finally {
      saving = false; setSaving(false);
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  document.addEventListener('keydown', keyHandler);
  function keyHandler(e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key || '').toLowerCase() === 's') { e.preventDefault(); save(); }
  }
  form.addEventListener('input', (e) => {
    const target = e.target;
    if (target === fileInput) return;
    setDirty(true);
    if (target === form.elements.name && !model.slugTouched) {
      form.elements.slug.value = slugify(form.elements.name.value);
      v.querySelector('#peSlugPreview').textContent = form.elements.slug.value;
    }
    if (target === form.elements.slug) {
      model.slugTouched = form.elements.slug.value.trim() !== '';
      v.querySelector('#peSlugPreview').textContent = form.elements.slug.value.trim().toLowerCase();
    }
    if (target === form.elements.status) updatePubHint();
    updateChecklist();
  });
  form.addEventListener('change', (e) => { if (e.target !== fileInput) setDirty(true); });

  const archiveBtn = v.querySelector('#peArchiveBtn');
  if (archiveBtn) archiveBtn.addEventListener('click', async () => {
    const ok = await c.confirmModal({ title: 'Archive product', message: 'Archive "' + (product.name || '') + '"? It will be hidden from the storefront, search and sitemap. Existing orders are not affected and you can republish it later.', confirmLabel: 'ARCHIVE PRODUCT' });
    if (!ok) return;
    form.elements.status.value = 'archived';
    updatePubHint(); updateChecklist();
    save();
  });
  const deleteBtn = v.querySelector('#peDeleteBtn');
  if (deleteBtn) deleteBtn.addEventListener('click', async () => {
    const ok = await c.confirmModal({ title: 'Delete product', message: 'Permanently delete "' + (product.name || '') + '"? This cannot be undone. Products that appear in any order cannot be deleted — archive them instead.', confirmLabel: 'DELETE PRODUCT', danger: true });
    if (!ok) return;
    c.setBusy(deleteBtn, true, 'DELETING…');
    try {
      await c.admin().deleteProduct(model.id);
      dirty = false; c.state.leaveGuard = null; c.state.cleanup = null;
      toast('Product deleted.');
      location.hash = '#/products';
    } catch (err) {
      c.setBusy(deleteBtn, false);
      if (c.errCode(err) === 'PRODUCT_HAS_ORDERS') {
        toast('This product appears in existing orders and cannot be deleted. Archive it instead to hide it from the store.', { error: true });
      } else toast(c.errMsg(err), { error: true });
    }
  });

  c.state.cleanup = () => { document.removeEventListener('keydown', keyHandler); };
  c.state.leaveGuard = () => dirty;
  paintVariants(); paintImages(); updatePubHint(); updateChecklist();
  return v;
}

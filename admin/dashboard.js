import { SupabaseAdminApi } from '../js/supabase-admin.mjs';

const $ = id => document.getElementById(id);
let api = null;
let apiInitError = null;
try {
  api = new SupabaseAdminApi();
} catch (error) {
  apiInitError = error;
}
let categories = [];
let products = [];
let colorDrafts = [];
let variantDrafts = [];
let isNewProduct = false;
let storeSettings = {};

function message(node, text, kind) {
  node.textContent = text || '';
  node.className = 'status' + (kind ? ' ' + kind : '');
}
function slugify(value) {
  return String(value || '').toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '').slice(0, 90);
}
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(label, action, className) {
  const node = el('button', className, label);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
function showDashboard(user) {
  $('loginPanel').hidden = true;
  $('dashboard').hidden = false;
  $('adminEmail').textContent = user.email || 'Authorised admin';
}
function showLogin() {
  $('dashboard').hidden = true;
  $('loginPanel').hidden = false;
}
function totalStock(product) {
  return (product.product_variants || []).filter(v => v.is_active !== false)
    .reduce((total, variant) => total + Math.max(0, Number(variant.stock) || 0), 0);
}
function renderMetrics() {
  const root = $('metrics');
  root.replaceChildren();
  const active = products.filter(p => p.status === 'published').length;
  const drafts = products.filter(p => p.status === 'draft').length;
  const stock = products.reduce((sum, p) => sum + totalStock(p), 0);
  const low = products.reduce((sum, p) => sum +
    (p.product_variants || []).filter(v => v.is_active !== false && Number(v.stock) > 0 && Number(v.stock) <= 5).length, 0);
  [['Products', products.length], ['Published', active], ['Drafts', drafts], ['Stock units', stock], ['Low stock variants', low]].forEach(([label, value]) => {
    const card = el('div', 'metric');
    card.append(el('strong', '', String(value)), el('span', '', label));
    root.append(card);
  });
}
function renderProducts() {
  const body = $('productRows');
  body.replaceChildren();
  if (!products.length) {
    const row = el('tr');
    const cell = el('td', '', 'No products yet. Use “Add product” to create the first real ASH product.');
    cell.colSpan = 6;
    row.append(cell);
    body.append(row);
    return;
  }
  products.forEach(product => {
    const row = el('tr');
    const title = el('td');
    title.append(el('strong', '', product.name || 'Untitled product'));
    const sku = el('td', '', product.sku || '—');
    const statusCell = el('td');
    statusCell.append(el('span', 'pill ' + (product.status || 'draft'), product.status || 'draft'));
    const price = el('td', '', '₹' + (Number(product.price_paise || 0) / 100).toLocaleString('en-IN'));
    const stock = el('td', '', String(totalStock(product)));
    const actions = el('td');
    const actionWrap = el('div', 'table-actions');
    actionWrap.append(button('Edit', () => openEditor(product)));
    if (product.status !== 'archived') {
      actionWrap.append(button('Archive', async () => {
        if (!window.confirm('Archive “' + product.name + '”? It will disappear from the public shop.')) return;
        try {
          await api.deleteProduct(product.id);
          message($('catalogueStatus'), 'Product archived.', 'success');
          await loadDashboard();
        } catch (error) {
          message($('catalogueStatus'), error.message, 'error');
        }
      }));
    }
    actions.append(actionWrap);
    row.append(title, sku, statusCell, price, stock, actions);
    body.append(row);
  });
}
function renderCategoryOptions(selectedId) {
  const select = $('productCategory');
  select.replaceChildren();
  select.append(new Option('Choose category', ''));
  categories.filter(c => c.is_active !== false || c.id === selectedId)
    .forEach(c => select.append(new Option(c.name, c.id)));
  select.value = selectedId || '';
}
function renderCategories() {
  const body = $('categoryRows');
  body.replaceChildren();
  categories.forEach(category => {
    const row = el('tr');
    row.append(el('td', '', category.name), el('td', '', category.slug));
    const imageCell = el('td');
    if (category.image_url) {
      const thumb = el('img', 'category-admin-thumb');
      thumb.src = category.image_url;
      thumb.alt = category.name + ' category';
      imageCell.append(thumb);
    } else {
      imageCell.append(el('span', 'muted', 'No image'));
    }
    const imageInput = document.createElement('input');
    imageInput.type = 'file';
    imageInput.accept = 'image/jpeg,image/png,image/webp';
    imageInput.className = 'category-image-input';
    imageInput.setAttribute('aria-label', 'Upload image for ' + category.name);
    imageInput.addEventListener('change', async () => {
      const file = imageInput.files?.[0];
      if (!file) return;
      try {
        message($('categoryStatus'), 'Uploading ' + category.name + ' image…');
        const url = await api.uploadAsset('categories', category.slug, file);
        await api.saveCategory({ ...category, image_url: url });
        await loadDashboard();
        message($('categoryStatus'), category.name + ' image saved.', 'success');
      } catch (error) {
        message($('categoryStatus'), error.message, 'error');
      }
    });
    imageCell.append(imageInput);
    if (category.image_url) {
      imageCell.append(button('Remove image', async () => {
        if (!window.confirm('Remove the image for ' + category.name + '?')) return;
        try {
          await api.saveCategory({ ...category, image_url: null });
          await loadDashboard();
          message($('categoryStatus'), category.name + ' image removed.', 'success');
        } catch (error) {
          message($('categoryStatus'), error.message, 'error');
        }
      }));
    }
    const status = el('td');
    status.append(el('span', 'pill ' + (category.is_active ? 'published' : 'archived'), category.is_active ? 'active' : 'inactive'));
    const actions = el('td');
    const wrap = el('div', 'table-actions');
    wrap.append(button('Edit', () => editCategory(category)));
    wrap.append(button(category.is_active ? 'Disable' : 'Enable', async () => {
      try {
        await api.saveCategory({ ...category, is_active: !category.is_active });
        await loadDashboard();
        message($('categoryStatus'), 'Category updated.', 'success');
      } catch (error) {
        message($('categoryStatus'), error.message, 'error');
      }
    }));
    actions.append(wrap);
    row.append(imageCell, status, actions);
    body.append(row);
  });
}
function renderHeroImage() {
  const url = storeSettings.homepage?.image_url || '';
  const preview = $('heroImagePreview');
  const empty = $('heroImageEmpty');
  if (!preview || !empty) return;
  preview.hidden = !url;
  empty.hidden = Boolean(url);
  preview.src = url;
}
async function loadDashboard() {
  message($('catalogueStatus'), 'Loading catalogue…');
  const [nextCategories, nextProducts, settingsResult] = await Promise.all([
    api.listCategories(),
    api.listProducts(),
    api.listStoreSettings().then(value => ({ ok: true, value })).catch(error => ({ ok: false, error }))
  ]);
  categories = Array.isArray(nextCategories) ? nextCategories : [];
  products = Array.isArray(nextProducts) ? nextProducts : [];
  storeSettings = settingsResult.ok ? (settingsResult.value || {}) : {};
  renderHeroImage();
  renderMetrics();
  renderProducts();
  renderCategories();
  renderCategoryOptions($('productCategory').value);
  if (!settingsResult.ok) {
    console.warn('ASH homepage image settings are unavailable:', settingsResult.error);
    message($('catalogueStatus'), 'Products loaded. Homepage image manager needs its Supabase migration: 202612200001_homepage_visual_manager.sql', 'error');
    return;
  }
  message($('catalogueStatus'), 'Connected. Changes are saved to Supabase.', 'success');
}
function addPhotoPreview(root, image, onRemove) {
  const card = el('div', 'photo-thumb');
  const img = document.createElement('img');
  img.src = image.preview || image.url;
  img.alt = 'Product photograph';
  const remove = button('×', onRemove);
  remove.setAttribute('aria-label', 'Remove photograph');
  card.append(img, remove);
  root.append(card);
}
function renderColors() {
  const root = $('colorRows');
  root.replaceChildren();
  colorDrafts.forEach((color, index) => {
    const card = el('div', 'color-card');
    const head = el('div', 'color-head');
    const nameLabel = el('label', '', 'Colour name');
    const nameInput = document.createElement('input');
    nameInput.value = color.name;
    nameInput.required = true;
    nameInput.maxLength = 40;
    nameInput.placeholder = 'Black';
    let lastName = color.name;
    nameInput.addEventListener('input', () => {
      const nextName = nameInput.value.trim();
      if (lastName && lastName !== nextName) {
        variantDrafts.forEach(variant => {
          if (variant.color === lastName) variant.color = nextName;
        });
      }
      lastName = nextName;
      color.name = nextName;
      renderVariantColorOptions();
    });
    nameLabel.append(nameInput);
    const hexLabel = el('label', '', 'Swatch');
    const hexInput = document.createElement('input');
    hexInput.type = 'color';
    hexInput.value = /^#[0-9a-f]{6}$/i.test(color.hex || '') ? color.hex : '#333333';
    hexInput.addEventListener('input', () => { color.hex = hexInput.value; });
    hexLabel.append(hexInput);
    head.append(nameLabel, hexLabel, button('Remove colour', () => {
      if (variantDrafts.some(v => v.color === color.name) &&
          !window.confirm('This colour is used by variants. Remove it and those variants?')) return;
      variantDrafts = variantDrafts.filter(v => v.color !== color.name);
      colorDrafts.splice(index, 1);
      renderColors();
      renderVariants();
    }));
    card.append(head);
    const uploadLabel = el('label', '', 'Add photographs');
    const upload = document.createElement('input');
    upload.type = 'file';
    upload.accept = 'image/jpeg,image/png,image/webp';
    upload.multiple = true;
    upload.addEventListener('change', () => {
      Array.from(upload.files || []).forEach(file => {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
          message($('editorStatus'), 'Use JPG, PNG or WebP images up to 5 MB each.', 'error');
          return;
        }
        color.images.push({ file, preview: URL.createObjectURL(file), url: '' });
      });
      renderColors();
    });
    uploadLabel.append(upload);
    card.append(uploadLabel);
    const photos = el('div', 'photo-grid');
    color.images.forEach((image, imageIndex) => {
      addPhotoPreview(photos, image, () => {
        if (image.preview) URL.revokeObjectURL(image.preview);
        color.images.splice(imageIndex, 1);
        renderColors();
      });
    });
    card.append(photos);
    root.append(card);
  });
}
function renderVariantColorOptions() {
  document.querySelectorAll('[data-variant-color]').forEach(select => {
    const selected = select.value;
    select.replaceChildren();
    colorDrafts.forEach(color => select.append(new Option(color.name || 'Unnamed colour', color.name)));
    select.value = selected;
  });
}
function renderVariants() {
  const root = $('variantRows');
  root.replaceChildren();
  variantDrafts.forEach((variant, index) => {
    const row = el('div', 'variant-row');
    const fields = [
      ['SKU', 'sku', 'text'],
      ['Size', 'size', 'text'],
      ['Colour', 'color', 'select'],
      ['Stock', 'stock', 'number']
    ];
    fields.forEach(([label, key, type]) => {
      const wrap = el('label', '', label);
      let input;
      if (type === 'select') {
        input = document.createElement('select');
        input.dataset.variantColor = 'true';
        colorDrafts.forEach(color => input.append(new Option(color.name || 'Unnamed colour', color.name)));
      } else {
        input = document.createElement('input');
        input.type = type;
        if (type === 'number') { input.min = '0'; input.step = '1'; }
      }
      input.value = variant[key] == null ? '' : String(variant[key]);
      input.required = true;
      input.addEventListener('input', () => { variant[key] = key === 'stock' ? Number(input.value) : input.value.trim(); });
      input.addEventListener('change', () => { variant[key] = key === 'stock' ? Number(input.value) : input.value.trim(); });
      wrap.append(input);
      row.append(wrap);
    });
    row.append(button('Remove', () => {
      variantDrafts.splice(index, 1);
      renderVariants();
    }));
    root.append(row);
  });
}
function clearEditor() {
  $('productForm').reset();
  $('productId').value = '';
  colorDrafts.forEach(color => color.images.forEach(image => {
    if (image.preview) URL.revokeObjectURL(image.preview);
  }));
  colorDrafts = [];
  variantDrafts = [];
  renderColors();
  renderVariants();
  renderCategoryOptions();
}
function openEditor(product) {
  clearEditor();
  isNewProduct = !product;
  $('editorHeading').textContent = product ? 'Edit product' : 'Add product';
  $('productId').value = product?.id || '';
  $('productName').value = product?.name || '';
  $('productSlug').value = product?.slug || '';
  $('productSku').value = product?.sku || '';
  $('productPrice').value = product ? Number(product.price_paise || 0) / 100 : '';
  $('productMrp').value = product ? Number(product.mrp_paise || product.price_paise || 0) / 100 : '';
  $('productShort').value = product?.short_description || '';
  $('productDescription').value = product?.description || '';
  $('productFabric').value = product?.fabric || '';
  $('productFit').value = product?.fit || '';
  $('productCare').value = product?.care || '';
  $('productTags').value = Array.isArray(product?.tags) ? product.tags.join(', ') : '';
  $('productFeatured').checked = Boolean(product?.is_featured);
  $('productNew').checked = Boolean(product?.is_new);
  $('productStatus').value = product?.status || 'draft';
  renderCategoryOptions(product?.category_id || '');

  if (product) {
    const rows = product.product_variants || [];
    const images = product.product_images || [];
    const colorNames = [...new Set(rows.map(v => v.color).filter(Boolean))];
    colorDrafts = colorNames.map(name => ({
      name,
      hex: rows.find(v => v.color === name)?.color_hex || '#333333',
      images: images.filter(i => !i.color || i.color === name).map(i => ({ url: i.url, file: null }))
    }));
    variantDrafts = rows.map(v => ({
      sku: v.sku || '', size: v.size || '', color: v.color || '',
      stock: Number(v.stock) || 0
    }));
  } else {
    colorDrafts = [];
    variantDrafts = [];
  }
  renderColors();
  renderVariants();
  $('productEditor').hidden = false;
  $('productEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function validateProduct() {
  const name = $('productName').value.trim();
  const slug = $('productSlug').value.trim();
  const sku = $('productSku').value.trim();
  const categoryId = $('productCategory').value;
  const price = Number($('productPrice').value);
  const mrp = Number($('productMrp').value);
  const status = $('productStatus').value;
  if (!name || !slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !sku || !categoryId) {
    throw new Error('Enter a product name, valid URL slug, unique product SKU and category.');
  }
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(mrp) || mrp < price) {
    throw new Error('Selling price must be positive and cannot be higher than MRP.');
  }
  if (products.some(p => p.slug === slug && p.id !== $('productId').value)) {
    throw new Error('This product URL slug is already in use.');
  }
  if (status === 'published' && (!colorDrafts.length ||
      colorDrafts.some(c => !c.name.trim() || !c.images.length))) {
    throw new Error('Every published colour needs at least one real photograph.');
  }
  if (!variantDrafts.length && status === 'published') throw new Error('A published product needs at least one size variant.');
  const skus = variantDrafts.map(v => v.sku.trim());
  const combinations = variantDrafts.map(v => JSON.stringify([v.size.trim(), v.color.trim()]));
  if (variantDrafts.some(v => !v.sku.trim() || !v.size.trim() || !v.color.trim() ||
      !Number.isInteger(Number(v.stock)) || Number(v.stock) < 0 ||
      !colorDrafts.some(c => c.name.trim() === v.color.trim())) ||
      new Set(skus).size !== skus.length || new Set(combinations).size !== combinations.length) {
    throw new Error('Check variant SKUs, sizes, colours and non-negative whole-number stock.');
  }
  if (colorDrafts.some(c => colorDrafts.filter(other => other.name.trim().toLowerCase() === c.name.trim().toLowerCase()).length > 1)) {
    throw new Error('Colour names must be unique within a product.');
  }
}
async function saveProduct(event) {
  event.preventDefault();
  const saveButton = $('saveProduct');
  saveButton.disabled = true;
  message($('editorStatus'), 'Validating product…');
  try {
    validateProduct();
    const id = $('productId').value || crypto.randomUUID();
    const imageRows = [];
    for (const color of colorDrafts) {
      for (const image of color.images) {
        let url = image.url;
        if (image.file) {
          message($('editorStatus'), 'Uploading ' + image.file.name + '…');
          url = await api.uploadImage(id, color.name, image.file);
        }
        if (url) {
          const position = imageRows.filter(row => row.color === color.name).length;
          imageRows.push({ url, color: color.name, sort_order: position, is_primary: imageRows.length === 0 });
        }
      }
    }
    const payload = {
      id,
      slug: $('productSlug').value.trim(),
      name: $('productName').value.trim(),
      sku: $('productSku').value.trim(),
      category_id: $('productCategory').value,
      short_description: $('productShort').value.trim(),
      description: $('productDescription').value.trim(),
      price_paise: Math.round(Number($('productPrice').value) * 100),
      mrp_paise: Math.round(Number($('productMrp').value) * 100),
      fabric: $('productFabric').value.trim(),
      fit: $('productFit').value.trim(),
      care: $('productCare').value.trim(),
      tags: $('productTags').value.split(',').map(v => v.trim()).filter(Boolean),
      status: $('productStatus').value,
      is_featured: $('productFeatured').checked,
      is_new: $('productNew').checked
    };
    const variants = variantDrafts.map((variant, index) => ({
      sku: variant.sku.trim(),
      size: variant.size.trim(),
      color: variant.color.trim(),
      color_hex: colorDrafts.find(c => c.name.trim() === variant.color.trim())?.hex || '#333333',
      stock: Number(variant.stock),
      is_active: true,
      sort_order: index
    }));
    message($('editorStatus'), 'Saving product and variants…');
    await api.saveProduct(payload, variants, imageRows);
    await loadDashboard();
    $('productEditor').hidden = true;
    message($('catalogueStatus'), 'Product saved. Storefront will show it when status is Published.', 'success');
  } catch (error) {
    message($('editorStatus'), error.message || 'Could not save this product.', 'error');
  } finally {
    saveButton.disabled = false;
  }
}
function editCategory(category) {
  $('categoryId').value = category.id;
  $('categoryName').value = category.name;
  $('categorySlug').value = category.slug;
  $('categorySort').value = Number(category.sort_order) || 0;
  $('categoryName').focus();
}
function clearCategoryForm() {
  $('categoryForm').reset();
  $('categoryId').value = '';
  $('categorySort').value = '0';
}
async function init() {
  if (!api) {
    showLogin();
    message($('loginStatus'), apiInitError?.message || 'Supabase configuration is missing.', 'error');
    return;
  }
  try {
    if (api.session?.access_token) {
      const user = await api.verifyAdmin();
      showDashboard(user);
      await loadDashboard();
    }
  } catch (error) {
    await api.signOut();
    showLogin();
    message($('loginStatus'), error.message, 'error');
  }
}
$('loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!api) {
    message($('loginStatus'), apiInitError?.message || 'Supabase configuration is missing.', 'error');
    return;
  }
  const submit = $('loginForm').querySelector('button[type=submit]');
  submit.disabled = true;
  message($('loginStatus'), 'Signing in…');
  try {
    const user = await api.signIn($('loginEmail').value, $('loginPassword').value);
    $('loginPassword').value = '';
    showDashboard(user);
    await loadDashboard();
  } catch (error) {
    message($('loginStatus'), error.message, 'error');
  } finally { submit.disabled = false; }
});
$('signOut').addEventListener('click', async () => {
  await api.signOut();
  showLogin();
});
$('newProduct').addEventListener('click', () => openEditor(null));
$('cancelEditor').addEventListener('click', () => { $('productEditor').hidden = true; });
$('cancelProduct').addEventListener('click', () => { $('productEditor').hidden = true; });
$('productName').addEventListener('input', () => {
  if (isNewProduct || !$('productSlug').value) $('productSlug').value = slugify($('productName').value);
});
$('addColor').addEventListener('click', () => {
  colorDrafts.push({ name: '', hex: '#333333', images: [] });
  renderColors();
  renderVariants();
});
$('addVariant').addEventListener('click', () => {
  const firstColor = colorDrafts[0]?.name || '';
  variantDrafts.push({ sku: '', size: '', color: firstColor, stock: 0 });
  renderVariants();
});
$('productForm').addEventListener('submit', saveProduct);

$('heroImageForm').addEventListener('submit', async event => {
  event.preventDefault();
  const file = $('heroImageFile').files?.[0];
  if (!file) {
    message($('heroImageStatus'), 'Choose a hero image first.', 'error');
    return;
  }
  try {
    message($('heroImageStatus'), 'Uploading homepage image…');
    const url = await api.uploadAsset('homepage', 'hero', file);
    await api.saveStoreSetting('homepage', { image_url: url });
    storeSettings.homepage = { image_url: url };
    $('heroImageFile').value = '';
    renderHeroImage();
    message($('heroImageStatus'), 'Homepage hero image saved. Refresh the storefront to preview it.', 'success');
  } catch (error) {
    message($('heroImageStatus'), error.message, 'error');
  }
});
$('removeHeroImage').addEventListener('click', async () => {
  if (!window.confirm('Remove the homepage hero image and restore the ASH artwork?')) return;
  try {
    await api.saveStoreSetting('homepage', { image_url: '' });
    storeSettings.homepage = { image_url: '' };
    renderHeroImage();
    message($('heroImageStatus'), 'Hero image removed. The default artwork will show again.', 'success');
  } catch (error) {
    message($('heroImageStatus'), error.message, 'error');
  }
});
$('categoryName').addEventListener('input', () => {
  if (!$('categoryId').value || !$('categorySlug').value) $('categorySlug').value = slugify($('categoryName').value);
});
$('categoryForm').addEventListener('submit', async event => {
  event.preventDefault();
  try {
    const name = $('categoryName').value.trim();
    const slug = $('categorySlug').value.trim();
    if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('Enter a category name and valid URL slug.');
    if (categories.some(c => c.slug === slug && c.id !== $('categoryId').value)) throw new Error('This category slug already exists.');
    const current = categories.find(c => c.id === $('categoryId').value);
    await api.saveCategory({
      id: $('categoryId').value || null,
      name,
      slug,
      sort_order: Number($('categorySort').value) || 0,
      is_active: current ? current.is_active : true,
      image_url: current?.image_url || null
    });
    clearCategoryForm();
    await loadDashboard();
    message($('categoryStatus'), 'Category saved.', 'success');
  } catch (error) {
    message($('categoryStatus'), error.message, 'error');
  }
});
$('cancelCategory').addEventListener('click', clearCategoryForm);
init();

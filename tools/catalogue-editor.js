/* Local catalogue authoring. Requires a browser with directory picker support. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const form = $('editor');
  let root, catalogue, current = -1, colors = [], variants = [];
  const status = (message) => { $('status').textContent = message; };
  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(text, action) {
    const node = element('button', text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }
  function field(label, value, update, type) {
    const wrapper = element('label', label);
    const input = element('input');
    input.type = type || 'text';
    input.value = value == null ? '' : value;
    input.addEventListener('input', () => update(input.value));
    wrapper.append(input);
    return wrapper;
  }
  async function fileHandle(path, create) {
    const parts = path.split('/');
    let dir = root;
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create });
    return dir.getFileHandle(parts[parts.length - 1], { create });
  }
  async function writeFile(path, content) {
    const handle = await fileHandle(path, true);
    const stream = await handle.createWritable();
    await stream.write(content);
    await stream.close();
  }
  async function saveCatalogue() {
    await writeFile('data/catalogue.json', JSON.stringify(catalogue, null, 2) + '\n');
    document.dispatchEvent(new CustomEvent('ash:catalogue-updated', { detail: catalogue }));
  }
  function productList() {
    const select = $('products');
    select.replaceChildren();
    select.append(new Option('New product', '-1'));
    catalogue.products.forEach((p, i) => select.append(new Option(p.name + ' · ' + p.status, String(i))));
    select.value = String(current);
    const categories = form.elements.category;
    categories.replaceChildren();
    catalogue.categories.forEach((c) => categories.append(new Option(c.label, c.id)));
  }
  function loadProduct(index) {
    current = index;
    const p = catalogue.products[index] || {};
    productList();
    for (const key of ['name','id','description','short','category','mrp','price','fabric','fit','care','status']) {
      form.elements[key].value = p[key] || (key === 'status' ? 'draft' : key === 'category' ? (catalogue.categories[0] || {}).id || '' : '');
    }
    form.elements.keywords.value = (p.keywords || []).join(', ');
    form.elements.featured.checked = !!p.featured;
    form.elements.newArrival.checked = !!p.newArrival;
    colors = (p.colors || []).map((c) => ({ name: c.name, hex: c.hex, images: c.images.map((path) => ({ path })) }));
    variants = (p.variants || []).map((v) => Object.assign({}, v));
    renderColors();
    renderVariants();
    $('archive').disabled = index < 0;
    $('duplicate').disabled = index < 0;
  }
  function renderColors() {
    const container = $('colors');
    container.replaceChildren();
    colors.forEach((color, index) => {
      const group = element('fieldset');
      group.append(element('legend', 'Colour ' + (index + 1)));
      group.append(field('Colour name', color.name, (v) => { color.name = v; }));
      group.append(field('Colour swatch', color.hex || '#333333', (v) => { color.hex = v; }, 'color'));
      const upload = element('input');
      upload.type = 'file';
      upload.accept = 'image/jpeg,image/png,image/webp';
      upload.multiple = true;
      const label = element('label', 'Upload photographs');
      label.append(upload);
      group.append(label);
      upload.addEventListener('change', () => {
        for (const file of upload.files) {
          if (!['image/jpeg','image/png','image/webp'].includes(file.type)) continue;
          const ext = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp' }[file.type];
          color.images.push({ path: 'assets/catalogue/' + crypto.randomUUID() + '.' + ext, file });
        }
        renderColors();
      });
      const photos = element('div');
      photos.className = 'photos';
      color.images.forEach((image, i) => {
        const card = element('div');
        card.className = 'photo';
        const img = element('img');
        img.alt = 'Photograph ' + (i + 1);
        img.src = image.file ? URL.createObjectURL(image.file) : '../' + image.path;
        card.append(img, element('p', i === 0 ? 'Primary' : 'Image ' + (i + 1)));
        card.append(button('First', () => {
          color.images.splice(i, 1);
          color.images.unshift(image);
          renderColors();
        }), button('Remove', () => { color.images.splice(i, 1); renderColors(); }));
        photos.append(card);
      });
      group.append(photos, button('Remove colour', () => { colors.splice(index, 1); renderColors(); }));
      container.append(group);
    });
  }
  function renderVariants() {
    const container = $('variants');
    container.replaceChildren();
    variants.forEach((v, index) => {
      const row = element('div');
      row.className = 'row';
      row.append(field('SKU', v.sku, (s) => { v.sku = s; }),
        field('Size', v.size, (s) => { v.size = s; }),
        field('Colour name', v.color, (s) => { v.color = s; }),
        field('Stock', v.stock, (s) => { v.stock = Number(s); }, 'number'),
        button('Remove', () => { variants.splice(index, 1); renderVariants(); }));
      container.append(row);
    });
  }
  function renderCategories() {
    const container = $('categories');
    container.replaceChildren();
    catalogue.categories.forEach((category, index) => {
      const row = element('div');
      row.className = 'row';
      row.append(field('ID', category.id, (v) => { category.id = v; }),
        field('Label', category.label, (v) => { category.label = v; }),
        button('Move up', () => {
          if (index) {
            catalogue.categories.splice(index, 1);
            catalogue.categories.splice(index - 1, 0, category);
            renderCategories();
          }
        }),
        button('Remove', () => {
          if (catalogue.products.some((p) => p.category === category.id)) {
            status('Move products to another category before removing this category.');
            return;
          }
          catalogue.categories.splice(index, 1);
          renderCategories();
        }));
      container.append(row);
    });
  }
  $('open').addEventListener('click', async () => {
    try {
      if (!window.showDirectoryPicker) throw new Error('Use a browser supporting the directory picker on localhost.');
      root = await window.showDirectoryPicker({ mode: 'readwrite' });
      const handle = await fileHandle('data/catalogue.json', false);
      catalogue = JSON.parse(await (await handle.getFile()).text());
      document.dispatchEvent(new CustomEvent('ash:catalogue-updated', { detail: catalogue }));
      $('workspace').hidden = false;
      loadProduct(-1);
      renderCategories();
      status('Repository opened.');
    } catch (error) { status(error.message); }
  });
  $('products').addEventListener('change', (event) => loadProduct(Number(event.target.value)));
  $('new').onclick = () => loadProduct(-1);
  $('duplicate').onclick = () => {
    const p = catalogue.products[current];
    if (!p) return;
    loadProduct(current);
    current = -1;
    $('products').value = '-1';
    form.elements.id.value = '';
    form.elements.name.value = p.name + ' copy';
    form.elements.status.value = 'draft';
    variants.forEach((v) => { v.sku = ''; });
    status('Enter a new slug and unique variant SKUs before saving.');
  };
  $('archive').onclick = async () => {
    if (!catalogue.products[current]) return;
    catalogue.products[current].status = 'archived';
    try { await saveCatalogue(); loadProduct(current); status('Product archived.'); }
    catch (error) { status(error.message); }
  };
  $('addColor').onclick = () => { colors.push({ name: '', hex: '#333333', images: [] }); renderColors(); };
  $('addVariant').onclick = () => { variants.push({ sku: '', size: '', color: '', stock: 0 }); renderVariants(); };
  $('addCategory').onclick = () => { catalogue.categories.push({ id: '', label: '' }); renderCategories(); };
  $('saveCategories').onclick = async () => {
    const ids = catalogue.categories.map((c) => c.id);
    if (ids.some((id) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) || new Set(ids).size !== ids.length ||
        catalogue.categories.some((c) => !c.label.trim()) ||
        catalogue.products.some((p) => !ids.includes(p.category))) {
      status('Use unique category IDs and labels, and keep categories referenced by products.');
      return;
    }
    try { await saveCatalogue(); productList(); status('Categories saved.'); }
    catch (error) { status(error.message); }
  };
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const p = Object.assign({}, values, {
      price: Number(values.price), mrp: Number(values.mrp),
      featured: form.elements.featured.checked, newArrival: form.elements.newArrival.checked,
      keywords: values.keywords.split(',').map((s) => s.trim()).filter(Boolean),
      colors: colors.map((c) => ({ name: c.name.trim(), hex: c.hex, images: c.images.map((i) => i.path) })),
      variants: variants.map((v) => Object.assign({}, v, { sku: v.sku.trim(), size: v.size.trim(), color: v.color.trim() }))
    });
    if (catalogue.products.some((other, i) => i !== current && other.id === p.id) || p.price > p.mrp) {
      status('Use a unique slug and a selling price no greater than the regular price.'); return;
    }
    const skus = p.variants.map((v) => v.sku);
    const otherSkus = catalogue.products.filter((_, i) => i !== current).flatMap((other) => (other.variants || []).map((v) => v.sku));
    const combinations = p.variants.map((v) => JSON.stringify([v.size, v.color]));
    if (skus.some((sku) => !sku || otherSkus.includes(sku)) || new Set(skus).size !== skus.length ||
        new Set(combinations).size !== combinations.length ||
        p.variants.some((v) => !v.size || !p.colors.some((c) => c.name === v.color) || !Number.isInteger(v.stock) || v.stock < 0) ||
        p.colors.some((c) => !c.name) || new Set(p.colors.map((c) => c.name)).size !== p.colors.length) {
      status('Check colour names, unique SKUs, variant combinations and stock quantities.'); return;
    }
    if (p.status === 'published' && (!p.colors.length || p.colors.some((c) => !c.images.length) ||
        !p.variants.length)) {
      status('Published products need photographs for each colour and at least one variant.'); return;
    }
    try {
      for (const c of colors) for (const image of c.images) {
        if (image.file) { await writeFile(image.path, image.file); delete image.file; }
      }
      if (current < 0) { catalogue.products.push(p); current = catalogue.products.length - 1; }
      else catalogue.products[current] = p;
      await saveCatalogue();
      loadProduct(current);
      status('Product and photographs saved to the repository.');
    } catch (error) { status(error.message); }
  });
})();

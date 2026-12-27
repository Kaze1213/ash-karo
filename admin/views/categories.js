/* Admin view: categories (used by storefront navigation, filters and homepage). */
import * as c from '../core.js';
const { esc, attr, toast, SLUG_RE, slugify } = c;

export async function renderCategories() {
  const rid = c.nextRenderId();
  c.setTitle('Categories', 'Homepage category tiles and shop navigation. The first 6 active categories by sort order appear on the homepage. Edit each tile name, image, description and order here.');
  c.setActiveNav('categories');
  c.loadingView('Loading categories…');
  let categories = [];
  let products = [];
  try {
    [categories, products] = await Promise.all([c.admin().listCategories(), c.admin().listProducts()]);
  } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, renderCategories); return; }
  if (!c.isCurrent(rid)) return;

  const countFor = (id) => products.filter((p) => p.category_id === id).length;

  function categoryModal(existing) {
    const cat = existing || { slug: '', name: '', description: '', image_url: null, sort_order: (categories.reduce((m, x) => Math.max(m, Number(x.sort_order) || 0), 0) + 1), is_active: true, show_in_nav: true };
    let slugTouched = Boolean(existing);
    let image = cat.image_url || null;
    let uploading = false;
    let saving = false;
    const title = existing ? 'Edit category' : 'New category';
    c.openModal({
      title,
      content: '<form id="catForm" novalidate autocomplete="off">' +
        '<div class="adm-form-grid">' +
          '<div class="adm-field"><label for="catName">Name</label><input class="adm-input" id="catName" name="name" maxlength="60" value="' + attr(cat.name) + '" placeholder="e.g. T-Shirts" required><p class="adm-field__error" data-err="name" hidden></p></div>' +
          '<div class="adm-field"><label for="catSlug">Slug</label><input class="adm-input" id="catSlug" name="slug" maxlength="60" value="' + attr(cat.slug) + '" placeholder="e.g. tshirts" spellcheck="false"><p class="adm-field__hint">Used in URLs: shop.html?category=<span id="catSlugPreview">' + esc(cat.slug) + '</span></p><p class="adm-field__error" data-err="slug" hidden></p></div>' +
          '<div class="adm-field adm-field--full"><label for="catDesc">Short description</label><textarea class="adm-textarea" id="catDesc" name="description" maxlength="200" rows="2" placeholder="Shown on the homepage category card (optional).">' + esc(cat.description || '') + '</textarea><p class="adm-field__error" data-err="description" hidden></p></div>' +
          '<div class="adm-field"><label for="catOrder">Sort order</label><input class="adm-input" id="catOrder" name="sort_order" type="number" step="1" min="0" max="9999" value="' + attr(String(cat.sort_order)) + '"><p class="adm-field__hint">Lower numbers appear first.</p><p class="adm-field__error" data-err="sort_order" hidden></p></div>' +
          '<div class="adm-field"><span class="adm-label">Visibility</span><label class="adm-check"><input type="checkbox" id="catActive" name="is_active"' + (cat.is_active !== false ? ' checked' : '') + '><span>Active<small class="adm-muted" style="display:block">Inactive categories are hidden from the storefront.</small></span></label><label class="adm-check"><input type="checkbox" id="catNav" name="show_in_nav"' + (cat.show_in_nav !== false ? ' checked' : '') + '><span>Show in navigation<small class="adm-muted" style="display:block">Adds a link to the header menu (max 6 shown).</small></span></label></div>' +
          '<div class="adm-field adm-field--full"><span class="adm-label">Homepage card image (optional)</span>' +
            '<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">' +
              '<div id="catImgPreview" style="width:72px;height:90px;border:1px solid var(--line);background:var(--soft);display:grid;place-items:center;overflow:hidden;flex:0 0 auto">' + (image ? '<img src="' + attr(image) + '" alt="" style="width:100%;height:100%;object-fit:cover">' : '<span class="adm-small adm-muted">None</span>') + '</div>' +
              '<div style="flex:1;min-width:200px"><label class="sr-only" for="catImgFile">Upload category image</label><input type="file" id="catImgFile" accept="image/jpeg,image/png,image/webp">' +
                '<p class="adm-field__hint" id="catImgHint">This photo appears on the homepage category card. JPG, PNG or WebP, max 5 MB. Upload the image, then click SAVE CHANGES. Without a photo, the card shows its numbered artwork.</p>' +
                (image ? '<button type="button" class="adm-btn adm-btn--xs" id="catImgRemove" style="margin-top:6px">REMOVE IMAGE</button>' : '') + '</div>' +
            '</div><p class="adm-field__error" data-err="image_url" hidden></p></div>' +
        '</div>' +
        '<p class="adm-field__error" data-err="form" hidden style="margin-top:8px"></p>' +
        '<div class="adm-modal__foot"><button type="button" class="adm-btn" data-modal-cancel>Cancel</button><button type="submit" class="adm-btn adm-btn--primary" id="catSave">' + (existing ? 'SAVE CHANGES' : 'CREATE CATEGORY') + '</button></div>' +
      '</form>',
      onReady(body, close) {
        const form = body.querySelector('#catForm');
        const saveBtn = body.querySelector('#catSave');
        const nameEl = form.elements.name; const slugEl = form.elements.slug;
        const fileEl = body.querySelector('#catImgFile');
        const preview = body.querySelector('#catImgPreview');
        const hint = body.querySelector('#catImgHint');
        const defaultHint = hint.textContent;
        function paintPreview() {
          preview.innerHTML = image ? '<img src="' + attr(image) + '" alt="" style="width:100%;height:100%;object-fit:cover">' : '<span class="adm-small adm-muted">None</span>';
          let rm = body.querySelector('#catImgRemove');
          if (image && !rm) {
            rm = document.createElement('button'); rm.type = 'button'; rm.id = 'catImgRemove'; rm.className = 'adm-btn adm-btn--xs'; rm.style.marginTop = '6px'; rm.textContent = 'REMOVE IMAGE';
            hint.insertAdjacentElement('afterend', rm);
          } else if (!image && rm) rm.remove();
        }
        body.addEventListener('click', (e) => {
          if (e.target.closest('#catImgRemove')) { image = null; paintPreview(); }
          if (e.target.closest('[data-modal-cancel]')) close();
        });
        nameEl.addEventListener('input', () => {
          if (!slugTouched) { slugEl.value = slugify(nameEl.value); body.querySelector('#catSlugPreview').textContent = slugEl.value; }
        });
        slugEl.addEventListener('input', () => { slugTouched = slugEl.value.trim() !== ''; body.querySelector('#catSlugPreview').textContent = slugEl.value.trim().toLowerCase(); });
        fileEl.addEventListener('change', async () => {
          const file = fileEl.files && fileEl.files[0]; fileEl.value = '';
          if (!file || uploading) return;
          uploading = true; fileEl.disabled = true; hint.textContent = 'Uploading ' + file.name + '…';
          try {
            const res = await c.uploadImageFile(file, 'site');
            image = res.url; c.markError(form, 'image_url', ''); paintPreview(); toast('Category image uploaded.');
          } catch (err) { c.markError(form, 'image_url', c.errMsg(err)); toast(c.errMsg(err), { error: true }); }
          finally { uploading = false; fileEl.disabled = false; hint.textContent = defaultHint; }
        });
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (saving) return;
          ['name', 'slug', 'description', 'sort_order', 'image_url', 'form'].forEach((f) => c.markError(form, f, ''));
          const name = nameEl.value.trim(); const slug = slugEl.value.trim().toLowerCase();
          const errors = {};
          if (name.length < 1 || name.length > 60) errors.name = 'Category name must be 1–60 characters.';
          if (!slug || slug.length > 60 || !SLUG_RE.test(slug)) errors.slug = 'Slug must be lowercase letters, numbers and single hyphens (max 60 characters).';
          const desc = form.elements.description.value.trim();
          if (desc.length > 200) errors.description = 'Description must be 200 characters or fewer.';
          const orderRaw = form.elements.sort_order.value.trim();
          const order = orderRaw === '' ? 0 : Number(orderRaw);
          if (!Number.isInteger(order) || order < 0 || order > 9999) errors.sort_order = 'Sort order must be a whole number between 0 and 9999.';
          if (Object.keys(errors).length) {
            Object.entries(errors).forEach(([f, m]) => c.markError(form, f, m));
            const first = form.elements[Object.keys(errors)[0]]; if (first && first.focus) first.focus();
            return;
          }
          if (uploading) { c.markError(form, 'form', 'Wait for the homepage image upload to finish before saving.'); return; }
          saving = true; c.setBusy(saveBtn, true, 'SAVING…');
          try {
            await c.admin().saveCategory({
              id: existing ? existing.id : undefined, name, slug, description: desc || null, image_url: image || null,
              sort_order: order, is_active: form.elements.is_active.checked, show_in_nav: form.elements.show_in_nav.checked
            });
            toast(existing ? 'Category updated.' : 'Category created.');
            close();
            renderCategories();
          } catch (err) {
            c.setBusy(saveBtn, false); saving = false;
            const code = c.errCode(err);
            if (code === 'SLUG_TAKEN') c.markError(form, 'slug', c.errMsg(err));
            else c.markError(form, 'form', c.errMsg(err));
            toast(c.errMsg(err), { error: true });
          }
        });
        nameEl.focus();
      }
    });
  }

  async function removeCategory(cat, btn) {
    if (countFor(cat.id) > 0) {
      c.toast('This category still has ' + countFor(cat.id) + ' product(s). Move them to another category before deleting.', { error: true });
      return;
    }
    const ok = await c.confirmModal({ title: 'Delete category', danger: true, confirmLabel: 'DELETE CATEGORY', message: 'Delete the category "' + cat.name + '"? This cannot be undone. Categories with products cannot be deleted.' });
    if (!ok) return;
    c.setBusy(btn, true, '…');
    try {
      await c.admin().deleteCategory(cat.id);
      categories = categories.filter((x) => x.id !== cat.id);
      toast('Category deleted.'); paint();
    } catch (err) {
      c.setBusy(btn, false);
      c.toast(c.errCode(err) === 'CATEGORY_IN_USE' ? 'This category still has products. Move them to another category before deleting.' : c.errMsg(err), { error: true });
    }
  }

  async function toggleActive(cat, btn) {
    c.setBusy(btn, true, '…');
    try {
      await c.admin().saveCategory({ id: cat.id, slug: cat.slug, name: cat.name, description: cat.description || null, image_url: cat.image_url || null, sort_order: cat.sort_order || 0, is_active: !(cat.is_active !== false), show_in_nav: cat.show_in_nav !== false });
      toast(cat.is_active !== false ? 'Category hidden from the storefront.' : 'Category is now active.');
      renderCategories();
    } catch (err) { c.setBusy(btn, false); c.toastErr(err); }
  }

  const html = c.sectionHead('Categories', 'Homepage images: edit a category and upload its Homepage card image. The first 3 active categories by sort order appear under “Explore our collection”. Deleting is blocked while products still use a category.',
      '<button type="button" class="adm-btn adm-btn--primary" id="catNew">ADD CATEGORY</button>') +
    c.mockNotice() +
    '<div class="adm-card"><div id="catTable"></div></div>';
  const v = c.setView(html);
  const host = v.querySelector('#catTable');
  v.querySelector('#catNew').addEventListener('click', () => categoryModal(null));

  function paint() {
    if (!categories.length) {
      host.innerHTML = c.emptyBlock('No categories yet', 'Add categories such as T-Shirts, Shirts, Jeans or Cargo so products can be organised and shown in navigation.', '<button type="button" class="adm-btn adm-btn--primary" data-new-empty>ADD CATEGORY</button>');
      const b = host.querySelector('[data-new-empty]'); if (b) b.addEventListener('click', () => categoryModal(null));
      return;
    }
    const sorted = categories.slice().sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.name).localeCompare(String(b.name)));
    host.innerHTML = '<div class="adm-table-wrap" style="border:0"><table class="adm-table"><thead><tr>' +
      '<th scope="col">Order</th><th scope="col">Category</th><th scope="col">Slug</th><th scope="col" class="num">Products</th><th scope="col">Visibility</th><th scope="col">Navigation</th><th scope="col" class="actions">Actions</th>' +
      '</tr></thead><tbody>' + sorted.map((cat) => '<tr data-id="' + attr(cat.id) + '">' +
        '<td>' + (Number(cat.sort_order) || 0) + '</td>' +
        '<td><div style="display:flex;gap:10px;align-items:center">' + (cat.image_url ? '<img class="adm-thumb" src="' + attr(cat.image_url) + '" alt="">' : '<span class="adm-thumb" aria-hidden="true"></span>') +
          '<div><strong>' + esc(cat.name) + '</strong>' + (cat.description ? '<span class="sub">' + esc(c.textPreview(cat.description, 70)) + '</span>' : '') + '</div></div></td>' +
        '<td><code>' + esc(cat.slug) + '</code></td>' +
        '<td class="num"><a class="adm-link" href="#/products" data-filter-cat="' + attr(cat.id) + '">' + countFor(cat.id) + '</a></td>' +
        '<td>' + (cat.is_active !== false ? c.badge('Active', 'active') : c.badge('Inactive', 'inactive')) + '</td>' +
        '<td>' + (cat.show_in_nav !== false ? 'Shown' : '<span class="adm-muted">Hidden</span>') + '</td>' +
        '<td class="actions"><button type="button" class="adm-btn adm-btn--sm" data-act="edit">EDIT</button>' +
          '<button type="button" class="adm-btn adm-btn--sm" data-act="toggle">' + (cat.is_active !== false ? 'HIDE' : 'ACTIVATE') + '</button>' +
          '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-act="delete" style="color:var(--danger)">DELETE</button></td>' +
      '</tr>').join('') + '</tbody></table></div>';
  }
  host.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const tr = btn.closest('tr[data-id]');
    const cat = tr && categories.find((x) => x.id === tr.getAttribute('data-id'));
    if (!cat) return;
    const act = btn.getAttribute('data-act');
    if (act === 'edit') categoryModal(cat);
    else if (act === 'delete') removeCategory(cat, btn);
    else if (act === 'toggle') toggleActive(cat, btn);
  });
  paint();
}

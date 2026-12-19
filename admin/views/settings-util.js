/* Shared helpers for admin content/settings views: settings cache, single-image
   upload field with preview, and small validation helpers. */
import * as c from '../core.js';
const { esc, attr } = c;

let cache = null;
export function invalidateSettings() { cache = null; }
export async function loadSettings(force) {
  if (!force && cache) return cache;
  const rows = await c.admin().getSettings();
  const list = Array.isArray(rows) ? rows : [];
  const map = {}; const meta = {};
  list.forEach((r) => { if (!r || !r.key) return; map[r.key] = r.value; meta[r.key] = { is_public: r.is_public !== false, description: r.description || null, updated_at: r.updated_at || null }; });
  cache = { map, meta, rows: list };
  return cache;
}
export function getSetting(key, fallback) {
  if (!cache || cache.map[key] === undefined || cache.map[key] === null) return fallback;
  return cache.map[key];
}
export async function saveSetting(key, value, opts = {}) {
  if (!cache) await loadSettings();
  const m = (cache.meta && cache.meta[key]) || {};
  const isPublic = opts.is_public != null ? opts.is_public : (m.is_public != null ? m.is_public : true);
  const description = opts.description != null ? opts.description : (m.description || null);
  const res = await c.admin().saveSetting(key, value, isPublic, description);
  if (res && res.ok === false) throw new c.ApiError(res.error || 'Could not save the setting.', res.code || 'ERROR');
  if (cache) { cache.map[key] = value; cache.meta[key] = { is_public: isPublic, description, updated_at: new Date().toISOString() }; }
  return res;
}

export function validLink(href, { allowEmpty = false } = {}) {
  const s = String(href || '').trim();
  if (!s) return allowEmpty;
  if (/\s/.test(s)) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return /^https?:\/\//i.test(s) || /^mailto:/i.test(s) || /^tel:/i.test(s);
  return !s.startsWith('//');
}

/** A reusable optional single-image upload field with preview, alt text and remove. */
export function imageFieldHtml(prefix, imageUrl, altText, opts = {}) {
  const label = opts.label || 'Image (optional)';
  const hint = opts.hint || 'JPG, PNG or WebP, max 5 MB. Use a real brand asset or your own photograph — never stock or AI imagery presented as your product or store. Leave empty to use the typographic artwork.';
  return '<div class="adm-field adm-field--full"><span class="adm-label">' + esc(label) + '</span>' +
    '<div style="display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap">' +
      '<div data-img-preview="' + attr(prefix) + '" style="width:104px;height:130px;border:1px solid var(--line);background:var(--soft);display:grid;place-items:center;overflow:hidden;flex:0 0 auto">' +
        (imageUrl ? '<img src="' + attr(imageUrl) + '" alt="" style="width:100%;height:100%;object-fit:cover">' : '<span class="adm-small adm-muted">No image</span>') + '</div>' +
      '<div style="flex:1;min-width:220px"><label class="sr-only" for="' + attr(prefix) + 'File">Upload image</label>' +
        '<input type="file" id="' + attr(prefix) + 'File" accept="image/jpeg,image/png,image/webp">' +
        '<p class="adm-field__hint" data-img-hint="' + attr(prefix) + '">' + esc(hint) + '</p>' +
        '<button type="button" class="adm-btn adm-btn--xs" data-img-remove="' + attr(prefix) + '" style="margin-top:6px"' + (imageUrl ? '' : ' hidden') + '>REMOVE IMAGE</button></div>' +
    '</div>' +
    '<div class="adm-field" style="margin-top:8px;margin-bottom:0"><label for="' + attr(prefix) + 'Alt">Image alt text</label>' +
      '<input class="adm-input" id="' + attr(prefix) + 'Alt" data-img-alt="' + attr(prefix) + '" maxlength="160" value="' + attr(altText || '') + '" placeholder="Describe what the image shows for screen readers">' +
      '<p class="adm-field__hint">Required when an image is set. Up to 160 characters. Describe the content, not “image of…”.</p>' +
      '<p class="adm-field__error" data-img-err="' + attr(prefix) + '" hidden></p></div>' +
  '</div>';
}
export function wireImageField(root, prefix, initial, opts = {}) {
  let url = initial || null;
  let uploading = false;
  const folder = opts.folder === 'products' ? 'products' : 'site';
  const preview = root.querySelector('[data-img-preview="' + prefix + '"]');
  const fileEl = root.querySelector('#' + prefix + 'File');
  const hint = root.querySelector('[data-img-hint="' + prefix + '"]');
  const removeBtn = root.querySelector('[data-img-remove="' + prefix + '"]');
  const errEl = root.querySelector('[data-img-err="' + prefix + '"]');
  const defaultHint = hint ? hint.textContent : '';
  function paint() {
    if (preview) preview.innerHTML = url ? '<img src="' + attr(url) + '" alt="" style="width:100%;height:100%;object-fit:cover">' : '<span class="adm-small adm-muted">No image</span>';
    if (removeBtn) removeBtn.hidden = !url;
  }
  if (removeBtn) removeBtn.addEventListener('click', () => { if (uploading) return; url = null; if (errEl) { errEl.textContent = ''; errEl.hidden = true; } paint(); if (opts.onChange) opts.onChange(); });
  if (fileEl) fileEl.addEventListener('change', async () => {
    const file = fileEl.files && fileEl.files[0];
    fileEl.value = '';
    if (!file || uploading) return;
    uploading = true; fileEl.disabled = true; if (hint) hint.textContent = 'Uploading ' + file.name + '…';
    try {
      const res = await c.uploadImageFile(file, folder);
      url = res.url;
      paint();
      if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
      c.toast('Image uploaded.');
      if (opts.onChange) opts.onChange();
    } catch (err) {
      if (errEl) { errEl.textContent = c.errMsg(err); errEl.hidden = false; }
      c.toast(c.errMsg(err), { error: true });
    } finally {
      uploading = false; fileEl.disabled = false; if (hint) hint.textContent = defaultHint;
    }
  });
  return {
    getUrl: () => url,
    isUploading: () => uploading,
    getAlt: () => { const el = root.querySelector('[data-img-alt="' + prefix + '"]'); return el ? el.value.trim() : ''; },
    showAltError: (msg) => { if (errEl) { errEl.textContent = msg || ''; errEl.hidden = !msg; } if (msg) { const el = root.querySelector('[data-img-alt="' + prefix + '"]'); if (el) el.focus(); } }
  };
}

/** Render the small "published / draft" notice used by policy and content forms. */
export function draftNotice(isPublished, what) {
  return isPublished
    ? c.notice('ok', '<strong>Published.</strong> ' + esc(what) + ' is visible on the storefront.')
    : c.notice('warn', '<strong>Not published yet.</strong> The storefront shows an honest “not published yet” message for ' + esc(what) + ' until you publish it. Only publish text the business has confirmed.');
}

/** Order an array with up/down buttons. items: [{..}], returns new array. */
export function moveItem(arr, idx, dir) {
  const to = idx + dir;
  if (to < 0 || to >= arr.length) return arr;
  const copy = arr.slice();
  const t = copy[idx]; copy[idx] = copy[to]; copy[to] = t;
  return copy;
}

export function listRowButtons(idx, len) {
  return '<button type="button" class="adm-icon-btn" data-list-up aria-label="Move item ' + (idx + 1) + ' up"' + (idx === 0 ? ' disabled' : '') + ' title="Move up">↑</button>' +
    '<button type="button" class="adm-icon-btn" data-list-down aria-label="Move item ' + (idx + 1) + ' down"' + (idx === len - 1 ? ' disabled' : '') + ' title="Move down">↓</button>' +
    '<button type="button" class="adm-icon-btn" data-list-remove aria-label="Remove item ' + (idx + 1) + '" title="Remove" style="color:var(--danger)">&times;</button>';
}

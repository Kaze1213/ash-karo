/* Admin views: trust & content pages — policies, about, FAQ, size guides, contact. */
import * as c from '../core.js';
import { loadSettings, getSetting, saveSetting, imageFieldHtml, wireImageField, moveItem, listRowButtons, draftNotice } from './settings-util.js';
const { esc, attr, toast, formatDateTime, formatDate, renderMarkdown, debounce } = c;

const TABS = [
  ['policies', 'Policies'], ['about', 'About page'], ['faq', 'FAQ'],
  ['size-guides', 'Size guides'], ['contact', 'Contact page']
];
const POLICY_KEYS = [
  ['privacy', 'Privacy Policy', 'privacy.html'],
  ['terms', 'Terms & Conditions', 'terms.html'],
  ['shipping', 'Shipping Policy', 'shipping-policy.html'],
  ['returns', 'Returns & Refunds', 'returns-policy.html'],
  ['cancellation', 'Cancellation Policy', 'cancellation-policy.html']
];
const POLICY_DEFAULT_TITLE = Object.fromEntries(POLICY_KEYS.map(([k, t]) => [k, t]));
const MAX_BODY = 30000;

export async function renderPages(tab, sub) {
  const rid = c.nextRenderId();
  const active = TABS.some((t) => t[0] === tab) ? tab : 'policies';
  c.setTitle('Pages & policies', 'Policies, About, FAQ, size guides and contact content');
  c.setActiveNav('pages');
  c.loadingView('Loading page content…');
  try { await loadSettings(true); } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, () => renderPages(tab, sub)); return; }
  if (!c.isCurrent(rid)) return;
  const tabsHtml = '<nav class="adm-tabs" aria-label="Page content">' + TABS.map(([key, label]) => '<a href="#/pages/' + key + '"' + (key === active ? ' class="is-active" aria-current="page"' : '') + '>' + esc(label) + '</a>').join('') + '</nav>';
  const v = c.setView(c.sectionHead('Pages & policies', 'Storefront trust pages are driven by these settings. Unpublished pages show an honest “not published yet” message — nothing is invented on the storefront.',
      '<a class="adm-btn" href="/index.html" target="_blank" rel="noopener">VIEW STORE</a>') + c.mockNotice() + tabsHtml + '<div id="pgTab"></div>');
  const host = v.querySelector('#pgTab');
  if (active === 'policies') policiesTab(host, sub);
  else if (active === 'about') aboutTab(host);
  else if (active === 'faq') faqTab(host);
  else if (active === 'size-guides') sizeGuidesTab(host);
  else contactTab(host);
}

/* --------------------------------- policies -------------------------------- */
function policiesTab(host, which) {
  const raw = getSetting('content.policies', {}) || {};
  const docs = {};
  POLICY_KEYS.forEach(([key, title]) => {
    const d = raw[key] && typeof raw[key] === 'object' ? raw[key] : {};
    docs[key] = {
      title: String(d.title || title), body: String(d.body || ''), published: d.published === true,
      updated_at: d.updated_at || null
    };
  });
  const key = POLICY_KEYS.some(([k]) => k === which) ? which : 'privacy';
  const meta = POLICY_KEYS.find(([k]) => k === key);
  const doc = docs[key];

  const navHtml = '<nav class="adm-card adm-policy-nav" aria-label="Policies"><p class="adm-subhead" style="padding:6px 10px 4px">Policy pages</p>' +
    POLICY_KEYS.map(([k, title]) => '<a href="#/pages/policies/' + k + '"' + (k === key ? ' class="is-active" aria-current="page"' : '') + '><span>' + esc(title) + '</span>' +
      (k === key ? '' : (docs[k].published && docs[k].body.trim() ? c.badge('Live', 'ok') : c.badge('Draft', 'draft'))) + '</a>').join('') + '</nav>';

  host.innerHTML = '<div class="adm-pages-grid">' + navHtml +
    '<section class="adm-card" aria-labelledby="polHead">' +
      '<div class="adm-card__head"><div><h2 id="polHead" style="font-size:15px">' + esc(doc.title || meta[1]) + '</h2>' +
        '<p>' + (doc.published && doc.body.trim() ? 'Published on the storefront at /' + esc(meta[2]) : 'Not published yet — the storefront shows an honest “not published yet” notice.') +
        (doc.updated_at ? ' · Last updated ' + esc(formatDateTime(doc.updated_at)) : '') + '</p></div>' +
        (doc.published && doc.body.trim() ? '<a class="adm-btn adm-btn--sm" href="/' + attr(meta[2]) + '" target="_blank" rel="noopener">VIEW LIVE PAGE</a>' : '') +
      '</div>' +
      c.notice('', '<strong>Only publish confirmed policy text.</strong> This page is a legal/business commitment. Have the store owner confirm the wording — business/legal name, support contact, shipping timelines, return window and refund process — before ticking Published. Generic templates that do not match how the store really operates must not be published.') +
      '<form id="polForm" novalidate autocomplete="off">' +
        '<div class="adm-field"><label for="polTitle">Page title</label><input class="adm-input" id="polTitle" name="title" maxlength="100" value="' + attr(doc.title) + '"><p class="adm-field__error" data-err="title" hidden></p></div>' +
        '<div class="adm-field"><label for="polBody">Policy text <span class="adm-muted">(Markdown: ## headings, - lists, **bold**, [links](https://…))</span></label>' +
          '<textarea class="adm-textarea" id="polBody" name="body" rows="16" style="min-height:320px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px" placeholder="Write the confirmed policy text here. Use ## for section headings and - for bullet lists.">' + esc(doc.body) + '</textarea>' +
          '<p class="adm-field__hint" id="polCount"></p><p class="adm-field__error" data-err="body" hidden></p></div>' +
        '<div class="adm-field"><span class="adm-label">Storefront preview</span><div class="adm-policy-preview prose" id="polPreview"></div></div>' +
        '<hr class="adm-divider">' +
        '<div class="adm-field"><label class="adm-check"><input type="checkbox" id="polPublished" name="published"' + (doc.published ? ' checked' : '') + '><span>Published — show this policy on the storefront<small class="adm-muted" style="display:block">Requires confirmed text. Untick to show the honest “not published yet” notice instead.</small></span></label><p class="adm-field__error" data-err="published" hidden></p></div>' +
        '<p class="adm-field__error" data-err="form" hidden style="margin-top:6px"></p>' +
        '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="polSave">SAVE POLICY</button><span class="adm-small adm-muted">Saving records today as “Last updated”.</span></div>' +
      '</form></section></div>';

  const form = host.querySelector('#polForm');
  const titleEl = form.elements.title; const bodyEl = form.elements.body; const pubEl = form.elements.published;
  const preview = host.querySelector('#polPreview'); const count = host.querySelector('#polCount');
  function paintPreview() {
    const text = bodyEl.value.trim();
    count.textContent = bodyEl.value.length + ' / ' + MAX_BODY + ' characters' + (text ? '' : ' · empty');
    preview.innerHTML = text ? renderMarkdown(bodyEl.value) : '<p class="adm-muted">Nothing to preview yet — the policy text is empty.</p>';
  }
  bodyEl.addEventListener('input', paintPreview);
  paintPreview();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    ['title', 'body', 'published', 'form'].forEach((f) => c.markError(form, f, ''));
    const title = titleEl.value.trim(); const body = bodyEl.value.trim(); const published = pubEl.checked;
    let bad = false;
    if (title.length < 2 || title.length > 100) { c.markError(form, 'title', 'Title must be 2–100 characters.'); bad = true; }
    if (bodyEl.value.length > MAX_BODY) { c.markError(form, 'body', 'Policy text is too long (max ' + MAX_BODY + ' characters).'); bad = true; }
    if (published && !body) { c.markError(form, 'published', 'Write and confirm the policy text before publishing. Leave unticked to keep it as an unpublished draft.'); bad = true; }
    if (bad) { c.markError(form, 'form', 'Fix the highlighted fields before saving.'); return; }
    const btn = host.querySelector('#polSave'); c.setBusy(btn, true, 'SAVING…');
    try {
      const next = {};
      POLICY_KEYS.forEach(([k]) => { next[k] = { ...docs[k] }; });
      next[key] = { title, body, published, updated_at: body ? new Date().toISOString() : null };
      await saveSetting('content.policies', next, { is_public: true });
      toast(published ? 'Policy saved and published.' : 'Policy saved as draft (not visible on the storefront).');
      policiesTab(host, key);
    } catch (err) {
      c.setBusy(btn, false);
      c.markError(form, 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true });
    }
  });
}

/* ---------------------------------- about ---------------------------------- */
function aboutTab(host) {
  const a = getSetting('content.about', {}) || {};
  const s = {
    heading: String(a.heading || a.title || ''),
    body: String(a.body || ''),
    published: a.published === true,
    image_url: a.image_url || null,
    image_alt: String(a.image_alt || ''),
    values: (Array.isArray(a.values) ? a.values : []).map((v) => ({ title: v && v.title ? String(v.title) : '', text: v && v.text ? String(v.text) : '' }))
  };
  const MAX_VALUES = 4;
  let imgRef = null;
  let previewTimer = 0;

  function capture() {
    const form = host.querySelector('#aboutForm');
    if (!form) return;
    s.heading = form.elements.heading.value;
    s.body = form.elements.body.value;
    s.published = form.elements.published.checked;
    if (imgRef) { s.image_url = imgRef.getUrl(); s.image_alt = imgRef.getAlt(); }
    form.querySelectorAll('#aboutValues .adm-list-row[data-idx]').forEach((row) => {
      const it = s.values[Number(row.getAttribute('data-idx'))];
      if (!it) return;
      row.querySelectorAll('[data-f]').forEach((inp) => { it[inp.getAttribute('data-f')] = inp.value; });
    });
  }
  function paintPreview() {
    const pre = host.querySelector('#aboutPreview'); const bodyEl = host.querySelector('#aboutBody');
    if (!pre || !bodyEl) return;
    const text = bodyEl.value.trim();
    pre.innerHTML = text ? renderMarkdown(bodyEl.value) : '<p class="adm-muted">No story text yet. The storefront shows a short honest fallback (“Our full brand story has not been published yet…”).</p>';
  }
  function paint(focusSel) {
    host.innerHTML = '<div class="adm-pages-grid"><div class="adm-card" aria-label="About page status" style="padding:16px">' +
        '<p class="adm-subhead">About page</p>' + draftNotice(s.published && s.body.trim(), 'the About page') +
        '<p class="adm-small adm-muted" style="margin:8px 0 0">The page heading and story are edited on the right. The profile tagline used under the heading comes from <a class="adm-link" href="#/settings/store">Settings → Store profile</a>.</p>' +
        (s.body.trim() ? '<hr class="adm-divider"><p class="adm-subhead">Live preview</p><div class="adm-policy-preview prose" id="aboutPreview"></div>' : '<hr class="adm-divider"><p class="adm-subhead">Live preview</p><div class="adm-policy-preview prose" id="aboutPreview"></div>') +
      '</div>' +
      '<section class="adm-card"><div class="adm-card__head"><div><h2 style="font-size:15px">About page content</h2><p>Shown on about.html. Use Markdown for the story body. Keep every claim factual.</p></div>' +
        (s.published && s.body.trim() ? '<a class="adm-btn adm-btn--sm" href="/about.html" target="_blank" rel="noopener">VIEW LIVE PAGE</a>' : '') + '</div>' +
      '<form id="aboutForm" novalidate autocomplete="off"><div class="adm-form-grid">' +
        '<div class="adm-field adm-field--full"><label for="aboutHeading">Heading</label><input class="adm-input" id="aboutHeading" name="heading" maxlength="80" value="' + attr(s.heading) + '" placeholder="Our story"><p class="adm-field__hint">Leave blank to use “Our story”.</p><p class="adm-field__error" data-err="heading" hidden></p></div>' +
        '<div class="adm-field adm-field--full"><label for="aboutBody">Brand story <span class="adm-muted">(Markdown)</span></label><textarea class="adm-textarea" id="aboutBody" name="body" rows="10" style="min-height:220px">' + esc(s.body) + '</textarea><p class="adm-field__hint">Do not invent founding year, customer counts, certifications or guarantees.</p><p class="adm-field__error" data-err="body" hidden></p></div>' +
        imageFieldHtml('aboutImg', s.image_url, s.image_alt, { label: 'About image (optional)', hint: 'Real brand/editorial photo (JPG, PNG, WebP, max 5 MB). Leave empty for the ASH typographic artwork.' }) +
      '</div>' +
      '<hr class="adm-divider">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><div><p class="adm-subhead" style="margin-bottom:2px">Value points</p><p class="adm-small adm-muted" style="margin:0">Optional short values shown under the story (up to ' + MAX_VALUES + ').</p></div>' +
        '<button type="button" class="adm-btn adm-btn--sm" id="aboutAddValue"' + (s.values.length >= MAX_VALUES ? ' disabled' : '') + '>+ ADD VALUE</button></div>' +
      '<div class="adm-list-editor" id="aboutValues" style="margin-top:10px">' +
        (s.values.length ? s.values.map((v, i) => '<div class="adm-list-row" data-idx="' + i + '"><div class="adm-list-row__fields">' +
          '<div class="adm-field"><label for="avT' + i + '">Title</label><input class="adm-input" id="avT' + i + '" data-f="title" maxlength="40" value="' + attr(v.title) + '" placeholder="e.g. Considered fabrics"></div>' +
          '<div class="adm-field"><label for="avX' + i + '">Text</label><input class="adm-input" id="avX' + i + '" data-f="text" maxlength="160" value="' + attr(v.text) + '" placeholder="Short supporting line"></div>' +
        '</div><div class="adm-reorder" style="flex-direction:row;align-items:center">' + listRowButtons(i, s.values.length) + '</div></div>').join('')
          : '<p class="adm-small adm-muted" style="margin:0">No value points added.</p>') +
      '</div>' +
      '<hr class="adm-divider">' +
      '<div class="adm-field"><label class="adm-check"><input type="checkbox" id="aboutPublished" name="published"' + (s.published ? ' checked' : '') + '><span>Published — show the story on the About page<small class="adm-muted" style="display:block">Unticked shows the honest fallback message on about.html.</small></span></label><p class="adm-field__error" data-err="published" hidden></p></div>' +
      '<p class="adm-field__error" data-err="form" hidden style="margin-top:6px"></p>' +
      '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="aboutSave">SAVE ABOUT PAGE</button></div>' +
      '</form></section></div>';
    imgRef = wireImageField(host.querySelector('#aboutForm'), 'aboutImg', s.image_url, { onChange() { s.image_url = imgRef.getUrl(); } });
    paintPreview();
    if (focusSel) { const el = host.querySelector(focusSel); if (el) el.focus(); }
  }

  host.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'aboutBody') { clearTimeout(previewTimer); previewTimer = setTimeout(paintPreview, 160); }
  });
  host.addEventListener('click', (e) => {
    if (!e.target.closest('#aboutForm')) return;
    if (e.target.closest('#aboutAddValue')) {
      capture();
      if (s.values.length >= MAX_VALUES) return;
      s.values.push({ title: '', text: '' });
      paint('#aboutValues .adm-list-row:last-child [data-f="title"]');
      return;
    }
    const row = e.target.closest('#aboutValues .adm-list-row[data-idx]');
    if (!row) return;
    const idx = Number(row.getAttribute('data-idx'));
    if (e.target.closest('[data-list-up]')) { capture(); s.values = moveItem(s.values, idx, -1); paint('#aboutValues .adm-list-row[data-idx="' + Math.max(0, idx - 1) + '"] [data-f="title"]'); }
    else if (e.target.closest('[data-list-down]')) { capture(); s.values = moveItem(s.values, idx, 1); paint('#aboutValues .adm-list-row[data-idx="' + Math.min(s.values.length - 1, idx + 1) + '"] [data-f="title"]'); }
    else if (e.target.closest('[data-list-remove]')) { capture(); s.values.splice(idx, 1); paint('#aboutAddValue'); }
  });
  host.addEventListener('submit', async (e) => {
    const form = e.target.closest('#aboutForm');
    if (!form) return;
    e.preventDefault();
    capture();
    ['heading', 'body', 'published', 'form'].forEach((f) => c.markError(form, f, ''));
    imgRef.showAltError('');
    const heading = s.heading.trim(); const body = s.body.trim(); const published = s.published;
    const image_url = s.image_url; const image_alt = s.image_alt.trim();
    let bad = false;
    if (heading.length > 80) { c.markError(form, 'heading', 'Heading must be 80 characters or fewer.'); bad = true; }
    if (body.length > 12000) { c.markError(form, 'body', 'Story text is too long (max 12000 characters).'); bad = true; }
    if (image_url && !image_alt) { imgRef.showAltError('Add alt text describing the image.'); bad = true; }
    if (image_alt.length > 160) { imgRef.showAltError('Alt text must be 160 characters or fewer.'); bad = true; }
    if (published && !body) { c.markError(form, 'published', 'Write the brand story before publishing.'); bad = true; }
    const values = s.values.map((v) => ({ title: v.title.trim(), text: v.text.trim() }));
    for (let i = 0; i < values.length; i++) {
      if (!values[i].title || !values[i].text) { c.markError(form, 'form', 'Value point ' + (i + 1) + ' needs both a title and text (or remove it).'); bad = true; }
      else if (values[i].title.length > 40 || values[i].text.length > 160) { c.markError(form, 'form', 'Value point ' + (i + 1) + ' is too long.'); bad = true; }
    }
    if (bad) { if (!form.querySelector('[data-err="form"]').textContent) c.markError(form, 'form', 'Fix the highlighted fields before saving.'); return; }
    const btn = host.querySelector('#aboutSave'); c.setBusy(btn, true, 'SAVING…');
    try {
      await saveSetting('content.about', {
        title: heading || 'About Ashcollection', heading: heading || '', body: s.body.trim(), published,
        image_url: image_url || null, image_alt: image_url ? image_alt : '', values,
        updated_at: new Date().toISOString()
      }, { is_public: true });
      s.heading = heading; s.body = s.body; s.image_alt = image_alt;
      toast(published && body ? 'About page saved and published.' : 'About page saved as draft (shows the honest fallback on the storefront).');
      paint();
    } catch (err) {
      c.setBusy(btn, false);
      c.markError(form, 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true });
    }
  });
  paint();
}

/* ------------------------------------ FAQ ---------------------------------- */
function faqTab(host) {
  const raw = getSetting('content.faq', { items: [], published: false });
  const rawItems = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.items) ? raw.items : []);
  const s = {
    topPublished: raw && !Array.isArray(raw) ? raw.published !== false : rawItems.length > 0,
    items: rawItems.map((it) => ({
      q: String(it && (it.q || it.question) || ''), a: String(it && (it.a || it.answer) || ''),
      category: String(it && it.category || 'General'), published: !(it && it.published === false)
    }))
  };
  const MAX_ITEMS = 40;

  function capture() {
    const list = host.querySelector('#faqList');
    if (!list) return;
    list.querySelectorAll('.adm-list-row[data-idx]').forEach((row) => {
      const it = s.items[Number(row.getAttribute('data-idx'))];
      if (!it) return;
      row.querySelectorAll('[data-f]').forEach((inp) => { it[inp.getAttribute('data-f')] = inp.type === 'checkbox' ? inp.checked : inp.value; });
    });
  }
  function paint(focusSel) {
    const liveCount = s.items.filter((i) => i.published && i.q.trim() && i.a.trim()).length;
    host.innerHTML = '<div class="adm-card" style="margin-bottom:16px">' + draftNotice(s.topPublished && liveCount > 0, 'the FAQ page') +
      '<p class="adm-small adm-muted" style="margin:8px 0 0">' + (liveCount ? liveCount + ' published question' + (liveCount === 1 ? '' : 's') + ' will appear on faq.html.' : 'No published questions yet — faq.html shows “FAQs are being prepared.”') + '</p></div>' +
      '<section class="adm-card"><div class="adm-card__head"><div><h2 style="font-size:15px">Frequently asked questions</h2><p>Answers render Markdown. Only publish what the store can stand behind — accurate shipping, payment, return and sizing answers. Never invent policies or timelines.</p></div>' +
        '<div class="adm-link-row">' + (s.topPublished && liveCount ? '<a class="adm-btn adm-btn--sm" href="/faq.html" target="_blank" rel="noopener">VIEW LIVE PAGE</a>' : '') +
        '<button type="button" class="adm-btn adm-btn--sm adm-btn--primary" id="faqAdd"' + (s.items.length >= MAX_ITEMS ? ' disabled' : '') + '>+ ADD QUESTION</button></div></div>' +
      '<p class="adm-field__error" data-err="form" hidden style="margin-bottom:8px"></p>' +
      (s.items.length
        ? '<div class="adm-list-editor" id="faqList">' + s.items.map((it, i) => '<div class="adm-list-row" data-idx="' + i + '" style="grid-template-columns:minmax(0,1fr)"><div>' +
            '<div class="adm-list-row__fields" style="margin-bottom:8px">' +
              '<div class="adm-field" style="grid-column:span 2"><label for="faqQ' + i + '">Question ' + (i + 1) + '</label><input class="adm-input" id="faqQ' + i + '" data-f="q" maxlength="160" value="' + attr(it.q) + '" placeholder="e.g. How do I choose the right size?"></div>' +
              '<div class="adm-field"><label for="faqC' + i + '">Group / category</label><input class="adm-input" id="faqC' + i + '" data-f="category" maxlength="40" value="' + attr(it.category) + '" placeholder="General, Orders, Shipping, Returns, Sizing…"></div>' +
              '<div class="adm-field" style="justify-content:flex-end"><label class="adm-check" style="min-height:38px;align-items:center"><input type="checkbox" data-f="published"' + (it.published ? ' checked' : '') + '><span>Published</span></label></div>' +
            '</div>' +
            '<div class="adm-field" style="margin-bottom:0"><label for="faqA' + i + '">Answer <span class="adm-muted">(Markdown)</span></label><textarea class="adm-textarea" id="faqA' + i + '" data-f="a" rows="3" maxlength="3000" placeholder="Write a clear, factual answer.">' + esc(it.a) + '</textarea></div>' +
          '</div><div class="adm-reorder" style="align-items:center">' + listRowButtons(i, s.items.length) + '</div></div>').join('') + '</div>'
        : c.emptyBlock('No questions yet', 'Add a question and answer, then tick Published. The FAQ page stays honest (“being prepared”) until at least one question is published.')) +
      '<div class="adm-form-actions"><button type="button" class="adm-btn adm-btn--primary" id="faqSave">SAVE FAQ</button></div></section>';
    if (focusSel) { const el = host.querySelector(focusSel); if (el) el.focus(); }
  }
  if (!host.dataset.faqBound) {
    host.dataset.faqBound = '1';
    host.addEventListener('click', (e) => {
      if (e.target.closest('#faqAdd')) {
        capture();
        if (s.items.length >= MAX_ITEMS) return;
        s.items.push({ q: '', a: '', category: 'General', published: true });
        paint('.adm-list-row[data-idx="' + (s.items.length - 1) + '"] [data-f="q"]');
        return;
      }
      if (e.target.closest('#faqSave')) { saveFaq(); return; }
      const row = e.target.closest('#faqList .adm-list-row[data-idx]');
      if (!row) return;
      const idx = Number(row.getAttribute('data-idx'));
      if (e.target.closest('[data-list-up]')) { capture(); s.items = moveItem(s.items, idx, -1); paint('.adm-list-row[data-idx="' + Math.max(0, idx - 1) + '"] [data-f="q"]'); }
      else if (e.target.closest('[data-list-down]')) { capture(); s.items = moveItem(s.items, idx, 1); paint('.adm-list-row[data-idx="' + Math.min(s.items.length - 1, idx + 1) + '"] [data-f="q"]'); }
      else if (e.target.closest('[data-list-remove]')) { capture(); s.items.splice(idx, 1); paint('#faqAdd'); }
    });
  }
  async function saveFaq() {
    capture();
    const errEl = host.querySelector('[data-err="form"]'); if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
    const out = []; const errs = [];
    s.items.forEach((it, i) => {
      const q = it.q.trim(); const a = it.a.trim(); const category = (it.category || '').trim() || 'General'; const published = Boolean(it.published);
      const n = i + 1;
      if (q.length < 1 || q.length > 160) errs.push('Question ' + n + ': enter a question (1–160 characters).');
      if (a.length < 1 || a.length > 3000) errs.push('Question ' + n + ': enter an answer (1–3000 characters).');
      if (category.length > 40) errs.push('Question ' + n + ': group name must be 40 characters or fewer.');
      out.push({ q, a, category, published });
    });
    if (errs.length) {
      if (errEl) { errEl.textContent = errs[0] + (errs.length > 1 ? ' (+' + (errs.length - 1) + ' more)' : ''); errEl.hidden = false; errEl.scrollIntoView({ block: 'center' }); }
      toast(errs[0], { error: true }); return;
    }
    const btn = host.querySelector('#faqSave'); c.setBusy(btn, true, 'SAVING…');
    const published = out.some((it) => it.published);
    try {
      await saveSetting('content.faq', { items: out, published }, { is_public: true });
      s.items = out.map((it) => ({ ...it })); s.topPublished = published;
      toast(published ? 'FAQ saved and published.' : 'FAQ saved as draft (not visible on the storefront).');
      paint();
    } catch (err) { c.setBusy(btn, false); if (errEl) { errEl.textContent = c.errMsg(err); errEl.hidden = false; } toast(c.errMsg(err), { error: true }); }
  }
  paint();
}

/* -------------------------------- size guides ------------------------------ */
async function sizeGuidesTab(host) {
  host.innerHTML = c.loadingBlockInline('Loading categories and size guides…');
  let categories = [];
  try { categories = await c.admin().listCategories(); } catch (err) { host.innerHTML = '<div class="adm-error" role="alert"><strong>Could not load size guides.</strong><p>' + esc(c.errMsg(err)) + '</p></div>'; return; }
  const rawGuides = getSetting('content.size_guides', []);
  const guides = (Array.isArray(rawGuides) ? rawGuides : []).filter((g) => g && g.category_slug).map((g) => ({
    category_slug: String(g.category_slug), note: String(g.note || ''),
    columns: Array.isArray(g.columns) ? g.columns.map(String) : [],
    rows: Array.isArray(g.rows) ? g.rows.map((r) => (Array.isArray(r) ? r.map((x) => String(x == null ? '' : x)) : [])) : []
  }));
  const cats = (Array.isArray(categories) ? categories : []).slice().sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));
  if (!cats.length) {
    host.innerHTML = c.emptyBlock('Add categories first', 'Size guides are attached to product categories. Create a category (T-Shirts, Shirts, Jeans, Cargo…) before adding measurement charts.', '<a class="adm-btn adm-btn--primary" href="#/categories">GO TO CATEGORIES</a>');
    return;
  }
  let selected = cats[0].slug;
  let addChoice = '';
  const findGuide = (slug) => guides.find((g) => g.category_slug === slug);

  function guideIsLive(g) {
    if (!g) return false;
    return g.columns.length > 0 && g.rows.length > 0 && g.rows.every((r) => r.length === g.columns.length && r.every((cell) => String(cell).trim() !== ''));
  }
  function paint() {
    const g = findGuide(selected);
    const cat = cats.find((x) => x.slug === selected) || { name: selected };
    const missing = cats.filter((x) => !findGuide(x.slug));
    host.innerHTML = '<div class="adm-pages-grid">' +
      '<div class="adm-card" style="padding:12px"><p class="adm-subhead" style="padding:0 4px 6px">Charts by category</p>' +
        cats.map((catItem) => {
          const gg = findGuide(catItem.slug); const live = guideIsLive(gg);
          return '<a href="#" data-pick="' + attr(catItem.slug) + '" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 10px;border-bottom:1px solid #f0efec;font-size:12.5px;font-weight:700' + (catItem.slug === selected ? ';background:var(--ink);color:#fff' : '') + '">' +
            '<span>' + esc(catItem.name) + '</span>' + (gg ? (live ? '<span class="adm-badge adm-badge--ok">Ready</span>' : '<span class="adm-badge adm-badge--draft">Incomplete</span>') : '<span class="adm-badge">None</span>') + '</a>';
        }).join('') +
        guides.filter((gg) => !cats.some((x) => x.slug === gg.category_slug)).map((gg) => '<a href="#" data-pick="' + attr(gg.category_slug) + '" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 10px;border-bottom:1px solid #f0efec;font-size:12.5px;font-weight:700' + (gg.category_slug === selected ? ';background:var(--ink);color:#fff' : '') + '"><span>' + esc(gg.category_slug) + '</span><span class="adm-badge adm-badge--draft">Unknown category</span></a>').join('') +
      '</div>' +
      '<section class="adm-card"><div class="adm-card__head"><div><h2 style="font-size:15px">' + esc(cat.name) + ' size guide</h2><p>Shown in the storefront “Size guide” modal for products in this category. Only enter real measurements confirmed by the business or the garment supplier — never invent sizes.</p></div>' +
        (g ? '<button type="button" class="adm-btn adm-btn--sm adm-btn--ghost" id="sgDelete" style="color:var(--danger)">REMOVE GUIDE</button>' : '') + '</div>' +
        (g ? guideEditorHtml(g) : c.emptyBlock('No size guide for ' + cat.name, 'Until a chart is saved, the storefront modal honestly says “A size chart has not been published yet.”', '<button type="button" class="adm-btn adm-btn--primary" id="sgCreate">CREATE SIZE GUIDE</button>')) +
        (missing.length && g ? '<hr class="adm-divider"><div class="adm-link-row"><label class="adm-small adm-muted" for="sgAddCat" style="font-weight:700">Also create a guide for</label><select class="adm-select adm-select--sm" id="sgAddCat"><option value="">Choose category…</option>' + missing.map((x) => '<option value="' + attr(x.slug) + '">' + esc(x.name) + '</option>').join('') + '</select><button type="button" class="adm-btn adm-btn--sm" id="sgAddOther">ADD</button></div>' : '') +
        '<hr class="adm-divider"><div class="adm-form-actions" style="margin-top:0"><button type="button" class="adm-btn adm-btn--primary" id="sgSave">SAVE ALL SIZE GUIDES</button><span class="adm-small adm-muted">Applies to every category chart.</span></div>' +
      '</section></div>';
  }
  function guideEditorHtml(g) {
    return '<div id="sgEditor" data-slug="' + attr(g.category_slug) + '">' +
      '<div class="adm-field"><label for="sgNote">Note above the table</label><input class="adm-input" id="sgNote" maxlength="200" value="' + attr(g.note) + '" placeholder="Measurements are in centimetres unless stated otherwise."><p class="adm-field__hint">Leave blank to use the default note “Measurements are in centimetres unless stated otherwise.”</p></div>' +
      '<div class="adm-sheet-wrap"><table class="adm-sheet"><thead><tr><th class="adm-sheet__idx">#</th>' +
        g.columns.map((col, ci) => '<th><div class="adm-sheet__colhead"><input class="adm-input" data-col="' + ci + '" maxlength="30" value="' + attr(col) + '" aria-label="Column ' + (ci + 1) + ' heading" placeholder="Heading"><button type="button" class="adm-icon-btn" data-col-remove="' + ci + '" aria-label="Remove column ' + (ci + 1) + '" title="Remove column"' + (g.columns.length <= 1 ? ' disabled' : '') + '>&times;</button></div></th>').join('') +
        '<th class="adm-sheet__x"></th></tr></thead><tbody>' +
        g.rows.map((row, ri) => '<tr><td class="adm-sheet__idx">' + (ri + 1) + '</td>' + g.columns.map((_, ci) => '<td><input class="adm-input" data-cell="' + ri + ':' + ci + '" maxlength="30" value="' + attr(row[ci] == null ? '' : row[ci]) + '" aria-label="Row ' + (ri + 1) + ', ' + esc(g.columns[ci] || 'column ' + (ci + 1)) + '"></td>').join('') +
          '<td class="adm-sheet__x"><button type="button" class="adm-icon-btn" data-row-remove="' + ri + '" aria-label="Remove row ' + (ri + 1) + '" title="Remove row" style="color:var(--danger)">&times;</button></td></tr>').join('') +
        '</tbody></table></div>' +
      '<div class="adm-link-row" style="margin-top:10px"><button type="button" class="adm-btn adm-btn--sm" id="sgAddRow">+ ADD ROW</button><button type="button" class="adm-btn adm-btn--sm" id="sgAddCol">+ ADD COLUMN</button>' +
        '<span class="adm-small adm-muted">First column is the row label (e.g. Size). Up to 12 columns and 60 rows.</span></div>' +
      '<p class="adm-field__error" data-err="sgForm" hidden style="margin-top:8px"></p></div>';
  }
  function capture() {
    const ed = host.querySelector('#sgEditor'); if (!ed) return;
    const g = findGuide(ed.getAttribute('data-slug')); if (!g) return;
    const noteEl = ed.querySelector('#sgNote'); if (noteEl) g.note = noteEl.value;
    ed.querySelectorAll('[data-col]').forEach((inp) => { g.columns[Number(inp.getAttribute('data-col'))] = inp.value; });
    ed.querySelectorAll('[data-cell]').forEach((inp) => {
      const [ri, ci] = inp.getAttribute('data-cell').split(':').map(Number);
      if (g.rows[ri]) g.rows[ri][ci] = inp.value;
    });
  }
  function setGuideError(msg) {
    const el = host.querySelector('[data-err="sgForm"]');
    if (el) { el.textContent = msg || ''; el.hidden = !msg; if (msg) el.scrollIntoView({ block: 'center' }); }
  }

  host.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      e.preventDefault(); capture(); setGuideError('');
      selected = pick.getAttribute('data-pick'); paint(); return;
    }
    if (e.target.closest('#sgCreate')) {
      guides.push({ category_slug: selected, note: '', columns: ['Size'], rows: [['']] });
      paint(); return;
    }
    if (e.target.closest('#sgAddOther')) {
      capture();
      const sel = host.querySelector('#sgAddCat'); const slug = sel ? sel.value : '';
      if (!slug) { toast('Choose a category first.', { error: true }); return; }
      selected = slug;
      guides.push({ category_slug: slug, note: '', columns: ['Size'], rows: [['']] });
      paint(); return;
    }
    if (e.target.closest('#sgDelete')) {
      capture();
      const g = findGuide(selected); if (!g) return;
      guides.splice(guides.indexOf(g), 1);
      toast('Size guide removed (save to apply).'); paint(); return;
    }
    const ed = host.querySelector('#sgEditor'); if (!ed) return;
    const g = findGuide(selected); if (!g) return;
    if (e.target.closest('#sgAddRow')) {
      capture(); if (g.rows.length >= 60) { setGuideError('A chart can have up to 60 rows.'); return; }
      g.rows.push(g.columns.map(() => '')); paint(); setGuideError('');
      const inputs = host.querySelectorAll('#sgEditor tbody tr:last-child [data-cell]'); if (inputs[0]) inputs[0].focus();
      return;
    }
    if (e.target.closest('#sgAddCol')) {
      capture(); if (g.columns.length >= 12) { setGuideError('A chart can have up to 12 columns.'); return; }
      g.columns.push(''); g.rows.forEach((r) => { while (r.length < g.columns.length) r.push(''); }); paint(); setGuideError('');
      const heads = host.querySelectorAll('#sgEditor [data-col]'); if (heads[heads.length - 1]) heads[heads.length - 1].focus();
      return;
    }
    const colRm = e.target.closest('[data-col-remove]');
    if (colRm) {
      capture(); if (g.columns.length <= 1) return;
      const ci = Number(colRm.getAttribute('data-col-remove'));
      g.columns.splice(ci, 1); g.rows.forEach((r) => r.splice(ci, 1)); paint(); setGuideError(''); return;
    }
    const rowRm = e.target.closest('[data-row-remove]');
    if (rowRm) { capture(); g.rows.splice(Number(rowRm.getAttribute('data-row-remove')), 1); paint(); setGuideError(''); return; }
    if (e.target.closest('#sgSave')) saveAll();
  });
  host.addEventListener('change', (e) => {
    if (e.target.id === 'sgAddCat') addChoice = e.target.value;
  });

  function saveAll() {
    capture(); setGuideError('');
    const clean = []; const errs = [];
    guides.forEach((g) => {
      const label = (cats.find((x) => x.slug === g.category_slug) || { name: g.category_slug }).name;
      const columns = g.columns.map((x) => x.trim()); const rows = g.rows.map((r) => g.columns.map((_, i) => String(r[i] == null ? '' : r[i]).trim()));
      if (g.note.trim().length > 200) { errs.push(label + ': note must be 200 characters or fewer.'); return; }
      if (!columns.length || columns.some((x) => !x)) { errs.push(label + ': every column needs a heading (or remove empty columns).'); return; }
      if (!rows.length) { errs.push(label + ': add at least one row of measurements.'); return; }
      const badRow = rows.findIndex((r) => r.some((cell) => !cell));
      if (badRow !== -1) { errs.push(label + ': row ' + (badRow + 1) + ' has an empty cell. Fill it in or remove the row.'); return; }
      if (rows.some((r) => r.some((cell) => cell.length > 30))) { errs.push(label + ': each value must be 30 characters or fewer.'); return; }
      clean.push({ category_slug: g.category_slug, note: g.note.trim(), columns, rows });
    });
    if (errs.length) {
      setGuideError(errs[0] + (errs.length > 1 ? ' (+' + (errs.length - 1) + ' more)' : ''));
      toast(errs[0], { error: true }); return;
    }
    const btn = host.querySelector('#sgSave'); c.setBusy(btn, true, 'SAVING…');
    saveSetting('content.size_guides', clean, { is_public: true }).then(() => {
      guides.length = 0; clean.forEach((g) => guides.push({ ...g, columns: g.columns.slice(), rows: g.rows.map((r) => r.slice()) }));
      toast(clean.length ? 'Size guides saved.' : 'All size guides removed — the storefront shows “not published yet”.');
      paint();
    }).catch((err) => {
      c.setBusy(btn, false); setGuideError(c.errMsg(err)); toast(c.errMsg(err), { error: true });
    });
  }
  paint();
}

/* --------------------------------- contact --------------------------------- */
function contactTab(host) {
  const c0 = getSetting('content.contact', {}) || {};
  const p = getSetting('store.profile', {}) || {};
  const s = {
    intro: String(c0.intro || ''), email: String(c0.email || ''), phone: String(c0.phone || ''),
    hours: String(c0.hours || ''), address: String(c0.address || ''), note: String(c0.note || '')
  };
  const eff = {
    email: s.email.trim() || p.support_email || '', phone: s.phone.trim() || p.support_phone || '',
    hours: s.hours.trim() || p.support_hours || '', address: s.address.trim() || p.business_address || ''
  };
  host.innerHTML = '<div class="adm-pages-grid">' +
    '<div class="adm-card" style="padding:16px"><p class="adm-subhead">Contact page status</p>' + draftNotice(Boolean(eff.email || eff.phone || eff.address), 'customer-care contact details (contact.html shows a “not published yet” notice until contact details exist)') +
      '<hr class="adm-divider"><dl class="adm-kv">' +
        '<div><dt>Email</dt><dd>' + (eff.email ? esc(eff.email) : '<span class="adm-muted">Not set</span>') + '</dd></div>' +
        '<div><dt>Phone</dt><dd>' + (eff.phone ? esc(eff.phone) : '<span class="adm-muted">Not set</span>') + '</dd></div>' +
        '<div><dt>Hours</dt><dd>' + (eff.hours ? esc(eff.hours) : '<span class="adm-muted">Not set</span>') + '</dd></div>' +
        '<div><dt>Address</dt><dd>' + (eff.address ? esc(eff.address) : '<span class="adm-muted">Not set</span>') + '</dd></div>' +
      '</dl><p class="adm-small adm-muted" style="margin-top:10px">Empty fields here fall back to <a class="adm-link" href="#/settings/store">Settings → Store profile</a> support details.</p>' +
      (eff.email || eff.phone ? '<p style="margin-top:10px"><a class="adm-btn adm-btn--sm" href="/contact.html" target="_blank" rel="noopener">VIEW CONTACT PAGE</a></p>' : '') +
    '</div>' +
    '<section class="adm-card"><div class="adm-card__head"><div><h2 style="font-size:15px">Contact page overrides</h2><p>Optional page-specific contact text. All details must be real and monitored — never a placeholder email or phone number.</p></div></div>' +
    '<form id="ctForm" novalidate autocomplete="off"><div class="adm-form-grid">' +
      '<div class="adm-field adm-field--full"><label for="ctIntro">Intro line <span class="adm-muted">(optional)</span></label><textarea class="adm-textarea" id="ctIntro" name="intro" rows="2" maxlength="400">' + esc(s.intro) + '</textarea><p class="adm-field__error" data-err="intro" hidden></p></div>' +
      '<div class="adm-field"><label for="ctEmail">Support email <span class="adm-muted">(optional override)</span></label><input class="adm-input" id="ctEmail" name="email" type="email" maxlength="254" value="' + attr(s.email) + '" placeholder="Leave blank to use Store profile"><p class="adm-field__error" data-err="email" hidden></p></div>' +
      '<div class="adm-field"><label for="ctPhone">Support phone / WhatsApp <span class="adm-muted">(optional override)</span></label><input class="adm-input" id="ctPhone" name="phone" maxlength="40" value="' + attr(s.phone) + '" placeholder="Leave blank to use Store profile"><p class="adm-field__error" data-err="phone" hidden></p></div>' +
      '<div class="adm-field"><label for="ctHours">Support hours</label><input class="adm-input" id="ctHours" name="hours" maxlength="120" value="' + attr(s.hours) + '" placeholder="e.g. Mon–Sat, 10 am – 6 pm IST"><p class="adm-field__error" data-err="hours" hidden></p></div>' +
      '<div class="adm-field"><label for="ctAddress">Business address</label><textarea class="adm-textarea" id="ctAddress" name="address" rows="3" maxlength="400" placeholder="Real registered / operating address">' + esc(s.address) + '</textarea><p class="adm-field__error" data-err="address" hidden></p></div>' +
      '<div class="adm-field adm-field--full"><label for="ctNote">Before you write <span class="adm-muted">(Markdown, optional)</span></label><textarea class="adm-textarea" id="ctNote" name="note" rows="4" maxlength="2000" placeholder="e.g. Include your order number so we can help faster.">' + esc(s.note) + '</textarea><p class="adm-field__error" data-err="note" hidden></p></div>' +
    '</div><p class="adm-field__error" data-err="form" hidden style="margin-top:6px"></p>' +
    '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="ctSave">SAVE CONTACT PAGE</button></div></form></section></div>';

  const form = host.querySelector('#ctForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    ['intro', 'email', 'phone', 'hours', 'address', 'note', 'form'].forEach((f) => c.markError(form, f, ''));
    const g = (n) => form.elements[n].value.trim();
    const intro = g('intro'), email = g('email'), phone = g('phone'), hours = g('hours'), address = g('address'), note = g('note');
    const errs = {};
    if (intro.length > 400) errs.intro = 'Intro must be 400 characters or fewer.';
    if (email && !c.isEmail(email)) errs.email = 'Enter a valid support email address.';
    if (phone && (phone.length < 5 || phone.length > 40)) errs.phone = 'Enter a valid support phone number (5–40 characters).';
    if (hours.length > 120) errs.hours = 'Support hours must be 120 characters or fewer.';
    if (address.length > 400) errs.address = 'Address must be 400 characters or fewer.';
    if (note.length > 2000) errs.note = 'Note must be 2000 characters or fewer.';
    Object.entries(errs).forEach(([f, m]) => c.markError(form, f, m));
    if (Object.keys(errs).length) { c.markError(form, 'form', 'Fix the highlighted fields before saving.'); return; }
    const hasAny = Boolean(intro || email || phone || hours || address || note);
    const btn = host.querySelector('#ctSave'); c.setBusy(btn, true, 'SAVING…');
    try {
      await saveSetting('content.contact', { intro, email: email || null, phone: phone || null, hours: hours || null, address: address || null, note, published: hasAny }, { is_public: true });
      toast('Contact page saved.');
      contactTab(host);
    } catch (err) {
      c.setBusy(btn, false); c.markError(form, 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true });
    }
  });
}

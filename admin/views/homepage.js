/* Admin views: homepage content — hero, announcements, section order, story, trust strip, newsletter. */
import * as c from '../core.js';
import { loadSettings, getSetting, saveSetting, validLink, imageFieldHtml, wireImageField, moveItem, listRowButtons } from './settings-util.js';
const { esc, attr, toast } = c;

const TABS = [
  ['hero', 'Hero'], ['announcements', 'Announcements'], ['audiences', 'Audience cards'],
  ['category-cards', 'Category cards'], ['sections', 'Sections'],
  ['story', 'Our Story'], ['trust', 'Trust strip'], ['newsletter', 'Newsletter']
];

export async function renderHomepage(tab) {
  const rid = c.nextRenderId();
  const active = TABS.some((t) => t[0] === tab) ? tab : 'hero';
  c.setTitle('Homepage', 'Hero, announcements, sections, story, trust strip and newsletter');
  c.setActiveNav('homepage');
  c.loadingView('Loading homepage settings…');
  try { await loadSettings(true); } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, () => renderHomepage(tab)); return; }
  if (!c.isCurrent(rid)) return;
  const tabsHtml = '<nav class="adm-tabs" aria-label="Homepage content">' + TABS.map(([key, label]) => '<a href="#/homepage/' + key + '"' + (key === active ? ' class="is-active" aria-current="page"' : '') + '>' + esc(label) + '</a>').join('') + '</nav>';
  const v = c.setView(c.sectionHead('Homepage', 'Manage the homepage content. Male, Female and Kids cards are managed in Audience cards. Category names, photos, descriptions and order are managed in Categories; this page controls their homepage headings and labels. The Our Story photo is managed in the Our Story tab.',
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><a class="adm-btn" href="#/categories">MANAGE CATEGORY IMAGES</a><a class="adm-btn" href="/index.html" target="_blank" rel="noopener">VIEW HOMEPAGE</a></div>') + c.mockNotice() + tabsHtml + '<div id="hpTab"></div>');
  const host = v.querySelector('#hpTab');
  const painter = { hero: heroTab, announcements: annTab, audiences: audiencesTab, 'category-cards': categoryCardsTab, sections: sectionsTab, story: storyTab, trust: trustTab, newsletter: newsletterTab }[active];
  painter(host);
}

function maxLen(value, max) { return String(value == null ? '' : value).trim().length <= max; }

/* ---------------------------------- hero ---------------------------------- */
function normalizeHeroEditorCopy(value) {
  const next = { ...(value && typeof value === 'object' ? value : {}) };
  const legacy = {
    kicker: 'PREMIUM LOOK. AFFORDABLE PRICES.',
    title_line1: 'STYLE THAT',
    title_line2: 'DEFINES YOU',
    subtitle: 'Everyday essentials. Modern fits. Honest prices.'
  };
  const reference = { kicker: '', title_line1: 'FIND YOUR', title_line2: 'STYLE', subtitle: 'NEW SEASON DROP / 24' };
  Object.keys(legacy).forEach((field) => {
    if (next[field] === legacy[field]) next[field] = reference[field];
  });
  const normalizeLabel = (field, oldLabel, newLabel) => {
    if (!next[field] || typeof next[field] !== 'object') return;
    const cta = { ...next[field] };
    if (cta.label === oldLabel) cta.label = newLabel;
    next[field] = cta;
  };
  normalizeLabel('primary_cta', 'SHOP NOW', 'SHOP COLLECTION');
  normalizeLabel('secondary_cta', 'NEW ARRIVALS', 'DISCOVER NOW');
  return next;
}

function heroTab(host) {
  const h = normalizeHeroEditorCopy(getSetting('home.hero', {}) || {});
  const cta1 = h.primary_cta || {}; const cta2 = h.secondary_cta || {};
  const cta1Hidden = cta1.hidden === true; const cta2Hidden = cta2.hidden === true;
  const field = (id, name, label, value, max, hint, cls) => '<div class="adm-field' + (cls ? ' ' + cls : '') + '"><label for="' + id + '">' + esc(label) + '</label>' +
    '<input class="adm-input" id="' + id + '" name="' + name + '" maxlength="' + max + '" value="' + attr(value || '') + '">' + (hint ? '<p class="adm-field__hint">' + esc(hint) + '</p>' : '') +
    '<p class="adm-field__error" data-err="' + name + '" hidden></p></div>';
  host.innerHTML = '<form id="heroForm" class="adm-card" novalidate autocomplete="off">' +
    '<div class="adm-card__head"><div><h2>Hero</h2><p>The first thing visitors see. Headline words are auto-capitalised by the design; keep them short and bold.</p></div></div>' +
    '<div class="adm-form-grid">' +
      field('heroKicker', 'kicker', 'Eyebrow / kicker', h.kicker, 80, 'Optional short line above the headline.') +
      field('heroTag', 'tag', 'Image tag', h.tag, 60, 'Optional small pill over the hero image area. Leave empty to hide.') +
      field('heroTitle1', 'title_line1', 'Headline line 1', h.title_line1, 40, 'Up to 40 characters. Stored and shown in capitals.') +
      field('heroTitle2', 'title_line2', 'Headline line 2', h.title_line2, 40, 'A full stop is added by the design.') +
      field('heroSubtitle', 'subtitle', 'Subheading', h.subtitle, 120, 'Short supporting line under the headline.', 'adm-field--full') +
      '<div class="adm-field adm-field--full"><label for="heroText">Intro paragraph</label><textarea class="adm-textarea" id="heroText" name="text" maxlength="400" rows="3">' + esc(h.text || '') + '</textarea><p class="adm-field__error" data-err="text" hidden></p></div>' +
      field('heroCta1Label', 'cta1_label', 'Primary button label', cta1Hidden ? '' : (cta1.label || 'SHOP COLLECTION'), 30, 'Leave empty to use SHOP COLLECTION. Use the checkbox below to hide it.') +
      field('heroCta1Href', 'cta1_href', 'Primary button link', cta1Hidden ? '' : (cta1.href || 'shop.html'), 300, 'Leave empty to use the default shop.html destination.') +
      '<div class="adm-field adm-field--full"><label class="adm-check" for="heroCta1Hidden"><input type="checkbox" id="heroCta1Hidden" name="cta1_hidden"' + (cta1Hidden ? ' checked' : '') + '><span>Hide primary button</span></label></div>' +
      field('heroCta2Label', 'cta2_label', 'Secondary button label', cta2Hidden ? '' : (cta2.label || 'DISCOVER NOW'), 30, 'Leave empty to use DISCOVER NOW. Use the checkbox below to hide it.') +
      field('heroCta2Href', 'cta2_href', 'Secondary button link', cta2Hidden ? '' : (cta2.href || 'shop.html?sort=newest'), 300, 'Leave empty to use the default new-arrivals destination.') +
      '<div class="adm-field adm-field--full"><label class="adm-check" for="heroCta2Hidden"><input type="checkbox" id="heroCta2Hidden" name="cta2_hidden"' + (cta2Hidden ? ' checked' : '') + '><span>Hide secondary button</span></label></div>' +
      imageFieldHtml('heroImg', h.image_url || null, h.image_alt || '', { label: 'Hero image (optional)', hint: 'Portrait or landscape editorial photo (JPG, PNG, WebP, max 5 MB). Leave empty to keep the default editorial hero image.' }) +
    '</div>' +
    '<p class="adm-field__error" data-err="form" hidden style="margin-top:8px"></p>' +
    '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="heroSave">SAVE HERO</button></div></form>';

  const form = host.querySelector('#heroForm');
  const img = wireImageField(form, 'heroImg', h.image_url || null);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    ['kicker', 'tag', 'title_line1', 'title_line2', 'subtitle', 'text', 'cta1_label', 'cta1_href', 'cta2_label', 'cta2_href', 'form'].forEach((f) => c.markError(form, f, ''));
    const g = (n) => form.elements[n].value.trim();
    const errs = {};
    const kicker = g('kicker'), tag = g('tag'), title1 = g('title_line1'), title2 = g('title_line2'), subtitle = g('subtitle'), text = g('text');
    const c1l = g('cta1_label'), c1h = g('cta1_href'), c2l = g('cta2_label'), c2h = g('cta2_href');
    const c1Hidden = form.querySelector('#heroCta1Hidden').checked;
    const c2Hidden = form.querySelector('#heroCta2Hidden').checked;
    if (!maxLen(kicker, 80)) errs.kicker = 'Keep the kicker to 80 characters or fewer.';
    if (!maxLen(tag, 60)) errs.tag = 'Keep the tag to 60 characters or fewer.';
    if (title1.length < 1 || title1.length > 40) errs.title_line1 = 'Headline line 1 is required (1–40 characters).';
    if (title2.length < 1 || title2.length > 40) errs.title_line2 = 'Headline line 2 is required (1–40 characters).';
    if (!maxLen(subtitle, 120)) errs.subtitle = 'Keep the subheading to 120 characters or fewer.';
    if (!maxLen(text, 400)) errs.text = 'Keep the intro paragraph to 400 characters or fewer.';
    if (!c1Hidden && c1h && !validLink(c1h)) errs.cta1_href = 'Enter a storefront path (e.g. shop.html) or a valid https:// link.';
    if (!c2Hidden && c2h && !validLink(c2h)) errs.cta2_href = 'Enter a storefront path (e.g. shop.html) or a valid https:// link.';
    const image_url = img.getUrl(); const image_alt = img.getAlt();
    img.showAltError('');
    if (image_url && !image_alt) { img.showAltError('Add alt text describing the hero image.'); errs.form = 'Add alt text for the hero image.'; }
    if (image_alt.length > 160) { img.showAltError('Alt text must be 160 characters or fewer.'); errs.form = 'Alt text is too long.'; }
    Object.entries(errs).forEach(([f, m]) => { if (f !== 'form') c.markError(form, f, m); });
    if (Object.keys(errs).length) { c.markError(form, 'form', errs.form || 'Fix the highlighted fields before saving.'); return; }
    const btn = host.querySelector('#heroSave'); c.setBusy(btn, true, 'SAVING…');
    try {
      await saveSetting('home.hero', {
        kicker, title_line1: title1, title_line2: title2, subtitle, text,
        image_url: image_url || null, image_alt: image_url ? image_alt : '', tag,
        primary_cta: { label: c1Hidden ? '' : (c1l || 'SHOP COLLECTION'), href: c1Hidden ? '' : (c1h || 'shop.html'), hidden: c1Hidden },
        secondary_cta: { label: c2Hidden ? '' : (c2l || 'DISCOVER NOW'), href: c2Hidden ? '' : (c2h || 'shop.html?sort=newest'), hidden: c2Hidden }
      }, { is_public: true });
      toast('Hero saved.');
    } catch (err) { c.markError(form, 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true }); }
    finally { c.setBusy(btn, false); }
  });
}



/* ----------------------------- audience cards ---------------------------- */
const DEFAULT_AUDIENCE_CARDS = {
  male: { title: 'MALE', subtitle: 'Explore collection', badge: 'NEW', image_url: null, image_alt: '' },
  female: { title: 'FEMALE', subtitle: 'Explore collection', badge: 'TRENDING', image_url: null, image_alt: '' },
  kids: { title: 'KIDS', subtitle: 'Explore collection', badge: '', image_url: null, image_alt: '' }
};

function audiencesTab(host) {
  const saved = getSetting('home.audiences', {}) || {};
  const cards = {};
  const fields = {};
  Object.keys(DEFAULT_AUDIENCE_CARDS).forEach((key) => {
    cards[key] = { ...DEFAULT_AUDIENCE_CARDS[key], ...((saved && saved[key]) || {}) };
  });
  const labels = { male: 'Male', female: 'Female', kids: 'Kids' };
  const prefixes = { male: 'audienceMale', female: 'audienceFemale', kids: 'audienceKids' };

  function cardHtml(key) {
    const item = cards[key];
    const prefix = prefixes[key];
    return '<section class="adm-card" style="margin-bottom:14px"><div class="adm-card__head"><div><h2>' + labels[key] + ' card</h2><p>Controls the image and text shown in the three audience cards on the homepage.</p></div></div>' +
      '<div class="adm-form-grid">' +
      '<div class="adm-field"><label for="' + prefix + 'Title">Black heading / title</label><input class="adm-input" id="' + prefix + 'Title" name="' + key + '_title" maxlength="24" value="' + attr(item.title || '') + '" required><p class="adm-field__error" data-err="' + key + '_title" hidden></p></div>' +
      '<div class="adm-field"><label for="' + prefix + 'Subtitle">Subtitle</label><input class="adm-input" id="' + prefix + 'Subtitle" name="' + key + '_subtitle" maxlength="60" value="' + attr(item.subtitle || '') + '"><p class="adm-field__error" data-err="' + key + '_subtitle" hidden></p></div>' +
      '<div class="adm-field"><label for="' + prefix + 'Badge">Small badge <span class="adm-muted">(optional)</span></label><input class="adm-input" id="' + prefix + 'Badge" name="' + key + '_badge" maxlength="18" value="' + attr(item.badge || '') + '" placeholder="e.g. NEW"><p class="adm-field__error" data-err="' + key + '_badge" hidden></p></div>' +
      imageFieldHtml(prefix, item.image_url || null, item.image_alt || '', { label: labels[key] + ' card image', hint: 'Square portrait or cropped fashion image. JPG, PNG or WebP, max 5 MB. Add descriptive alt text, then save all audience cards.' }) +
      '</div></section>';
  }

  host.innerHTML = '<form id="audienceCardsForm" novalidate autocomplete="off">' +
    '<div class="adm-card" style="margin-bottom:14px"><div class="adm-card__head"><div><h2>Male / Female / Kids cards</h2><p>All three cards stay side by side on mobile. Their links remain connected to the matching Male, Female and Kids catalogues. Add only genuine offers or labels to the badge field.</p></div></div></div>' +
    cardHtml('male') + cardHtml('female') + cardHtml('kids') +
    '<p class="adm-field__error" data-err="form" hidden></p>' +
    '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="audienceCardsSave">SAVE AUDIENCE CARDS</button></div></form>';

  const form = host.querySelector('#audienceCardsForm');
  Object.keys(cards).forEach((key) => {
    const item = cards[key];
    fields[key] = wireImageField(form, prefixes[key], item.image_url || null);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    ['form'].forEach((name) => c.markError(form, name, ''));
    const output = {};
    const errors = [];
    Object.keys(cards).forEach((key) => {
      const title = form.elements[key + '_title'].value.trim();
      const subtitle = form.elements[key + '_subtitle'].value.trim();
      const badge = form.elements[key + '_badge'].value.trim();
      const image = fields[key];
      c.markError(form, key + '_title', '');
      c.markError(form, key + '_subtitle', '');
      c.markError(form, key + '_badge', '');
      if (!title || title.length > 24) {
        const message = 'Enter a title between 1 and 24 characters.';
        c.markError(form, key + '_title', message); errors.push(labels[key] + ': ' + message);
      }
      if (subtitle.length > 60) {
        const message = 'Keep the subtitle to 60 characters or fewer.';
        c.markError(form, key + '_subtitle', message); errors.push(labels[key] + ': ' + message);
      }
      if (badge.length > 18) {
        const message = 'Keep the badge to 18 characters or fewer.';
        c.markError(form, key + '_badge', message); errors.push(labels[key] + ': ' + message);
      }
      if (image.isUploading()) errors.push(labels[key] + ': wait for the image upload to finish.');
      const imageUrl = image.getUrl();
      const imageAlt = image.getAlt();
      image.showAltError('');
      if (imageUrl && !imageAlt) {
        image.showAltError('Add alt text for this image.');
        errors.push(labels[key] + ': add image alt text.');
      }
      if (imageAlt.length > 160) {
        image.showAltError('Alt text must be 160 characters or fewer.');
        errors.push(labels[key] + ': image alt text is too long.');
      }
      output[key] = {
        title, subtitle, badge,
        image_url: imageUrl || null,
        image_alt: imageUrl ? imageAlt : ''
      };
    });
    if (errors.length) {
      c.markError(form, 'form', errors[0]);
      return;
    }
    const button = host.querySelector('#audienceCardsSave');
    c.setBusy(button, true, 'SAVING…');
    try {
      await saveSetting('home.audiences', output, { is_public: true });
      toast('Audience cards saved.');
    } catch (err) {
      c.markError(form, 'form', c.errMsg(err));
      toast(c.errMsg(err), { error: true });
    } finally {
      c.setBusy(button, false);
    }
  });
}

/* -------------------------- category card labels -------------------------- */
function categoryCardsTab(host) {
  const value = getSetting('home.category_display', {}) || {};
  const defaults = {
    eyebrow: '01 / CATEGORY SELECT',
    title: 'EXPLORE OUR COLLECTION',
    action_label: 'SHOP ALL PIECES',
    card_badge: 'Explore',
    trending_title: 'TRENDING NOW',
    trending_subtitle: 'POPULAR SEARCHES',
    show_trending: true
  };
  const settings = { ...defaults, ...value };
  host.innerHTML = '<form id="categoryDisplayForm" class="adm-card" novalidate autocomplete="off">' +
    '<div class="adm-card__head"><div><h2>Category section display</h2><p>Change the heading, link label and the small Explore badge shared by the category tiles.</p></div></div>' +
    '<div class="adm-form-grid">' +
    '<div class="adm-field"><label for="categoryEyebrow">Small heading above title</label><input class="adm-input" id="categoryEyebrow" name="eyebrow" maxlength="50" value="' + attr(settings.eyebrow) + '"></div>' +
    '<div class="adm-field"><label for="categoryTitle">Main black heading</label><input class="adm-input" id="categoryTitle" name="title" maxlength="60" value="' + attr(settings.title) + '" required></div>' +
    '<div class="adm-field"><label for="categoryAction">Top link label</label><input class="adm-input" id="categoryAction" name="action_label" maxlength="30" value="' + attr(settings.action_label) + '"></div>' +
    '<div class="adm-field"><label for="categoryBadge">Card badge</label><input class="adm-input" id="categoryBadge" name="card_badge" maxlength="18" value="' + attr(settings.card_badge) + '"></div>' +
    '<div class="adm-field"><label for="trendingTitle">Trending strip heading</label><input class="adm-input" id="trendingTitle" name="trending_title" maxlength="40" value="' + attr(settings.trending_title) + '"></div>' +
    '<div class="adm-field"><label for="trendingSubtitle">Trending strip subtitle</label><input class="adm-input" id="trendingSubtitle" name="trending_subtitle" maxlength="50" value="' + attr(settings.trending_subtitle) + '"></div>' +
    '<div class="adm-field adm-field--full"><label class="adm-check" for="showTrending"><input type="checkbox" id="showTrending" name="show_trending"' + (settings.show_trending !== false ? ' checked' : '') + '><span>Show trending category shortcuts below the category cards</span></label></div>' +
    '</div><p class="adm-field__error" data-err="form" hidden></p>' +
    '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="categoryDisplaySave">SAVE CATEGORY DISPLAY</button></div></form>' +
    '<div class="adm-card" style="margin-top:14px"><div class="adm-card__head"><div><h2>Category content and images</h2><p>Open Categories in the dashboard to edit each card’s name, URL slug, subtitle/description, image upload, active status, navigation visibility and sort order. The first six active categories in sort order appear on the homepage.</p></div><a class="adm-btn" href="#/categories">OPEN CATEGORIES</a></div></div>';

  const form = host.querySelector('#categoryDisplayForm');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    c.markError(form, 'form', '');
    const output = {
      eyebrow: form.elements.eyebrow.value.trim(),
      title: form.elements.title.value.trim(),
      action_label: form.elements.action_label.value.trim(),
      card_badge: form.elements.card_badge.value.trim(),
      trending_title: form.elements.trending_title.value.trim(),
      trending_subtitle: form.elements.trending_subtitle.value.trim(),
      show_trending: form.elements.show_trending.checked
    };
    if (!output.title || output.title.length > 60 || output.eyebrow.length > 50 || output.action_label.length > 30 ||
        output.card_badge.length > 18 || output.trending_title.length > 40 || output.trending_subtitle.length > 50) {
      c.markError(form, 'form', 'Check the field lengths. The main heading is required; other labels are optional.');
      return;
    }
    const button = host.querySelector('#categoryDisplaySave');
    c.setBusy(button, true, 'SAVING…');
    try {
      await saveSetting('home.category_display', output, { is_public: true });
      toast('Category section display saved.');
    } catch (err) {
      c.markError(form, 'form', c.errMsg(err));
      toast(c.errMsg(err), { error: true });
    } finally {
      c.setBusy(button, false);
    }
  });
}

/* ------------------------------ announcements ----------------------------- */
function annTab(host) {
  let items = (Array.isArray(getSetting('home.announcements', [])) ? getSetting('home.announcements', []) : []).map((a) => ({ text: a && a.text ? a.text : '', link_label: a && a.link_label ? a.link_label : '', link_href: a && a.link_href ? a.link_href : '' }));
  const MAX = 6;

  function sync() {
    host.querySelectorAll('.adm-list-row[data-idx]').forEach((row) => {
      const it = items[Number(row.getAttribute('data-idx'))];
      if (!it) return;
      row.querySelectorAll('[data-f]').forEach((inp) => { it[inp.getAttribute('data-f')] = inp.value; });
    });
  }
  function paint(focusSel) {
    host.innerHTML = '<form id="annForm" class="adm-card" novalidate autocomplete="off">' +
      '<div class="adm-card__head"><div><h2>Announcements</h2><p>On the homepage, announcements rotate in a slim bar directly below the main header and above the hero. Visitors can use the arrows to browse; the bar rotates automatically. On other pages, the first announcement remains in the top bar. Keep them factual — no unconfirmed offers, discounts or shipping promises.</p></div>' +
      '<button type="button" class="adm-btn adm-btn--sm" id="annAdd"' + (items.length >= MAX ? ' disabled' : '') + '>+ ADD ANNOUNCEMENT</button></div>' +
      (items.length
        ? '<div class="adm-list-editor">' + items.map((a, i) => '<div class="adm-list-row" data-idx="' + i + '"><div class="adm-list-row__fields">' +
            '<div class="adm-field"><label for="annText' + i + '">Text</label><input class="adm-input" id="annText' + i + '" data-f="text" maxlength="160" value="' + attr(a.text) + '" placeholder="e.g. NEW SEASON DROP — SHOP THE LATEST EDIT."></div>' +
            '<div class="adm-field"><label for="annLabel' + i + '">Link label (optional)</label><input class="adm-input" id="annLabel' + i + '" data-f="link_label" maxlength="30" value="' + attr(a.link_label) + '" placeholder="e.g. SHOP NOW"></div>' +
            '<div class="adm-field"><label for="annHref' + i + '">Link URL (optional)</label><input class="adm-input" id="annHref' + i + '" data-f="link_href" maxlength="300" value="' + attr(a.link_href) + '" placeholder="shop.html or https://…"></div>' +
          '</div><div class="adm-reorder" style="flex-direction:row;align-items:center">' + listRowButtons(i, items.length) + '</div></div>').join('') + '</div>'
        : c.emptyBlock('No announcements', 'Add an announcement to show the rotating bar above the homepage hero and the top bar on inner pages. The homepage stays clean when none are set.')) +
      '<p class="adm-field__error" data-err="form" hidden style="margin-top:8px"></p>' +
      '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="annSave">SAVE ANNOUNCEMENTS</button></div></form>';
    if (focusSel) { const el = host.querySelector(focusSel); if (el) el.focus(); }
  }

  host.addEventListener('click', (e) => {
    if (e.target.closest('#annAdd')) {
      sync();
      if (items.length >= MAX) { toast('Up to ' + MAX + ' announcements are supported.', { error: true }); return; }
      items.push({ text: '', link_label: '', link_href: '' });
      paint('.adm-list-row:last-child [data-f="text"]');
      return;
    }
    const row = e.target.closest('.adm-list-row[data-idx]');
    if (!row) return;
    const idx = Number(row.getAttribute('data-idx'));
    if (e.target.closest('[data-list-up]')) { sync(); items = moveItem(items, idx, -1); paint('.adm-list-row[data-idx="' + Math.max(0, idx - 1) + '"] [data-f="text"]'); }
    else if (e.target.closest('[data-list-down]')) { sync(); items = moveItem(items, idx, 1); paint('.adm-list-row[data-idx="' + Math.min(items.length - 1, idx + 1) + '"] [data-f="text"]'); }
    else if (e.target.closest('[data-list-remove]')) { sync(); items.splice(idx, 1); paint('#annAdd'); }
  });
  host.addEventListener('submit', async (e) => {
    e.preventDefault();
    sync();
    c.markError(host.querySelector('#annForm'), 'form', '');
    const out = []; const errs = [];
    items.forEach((a, i) => {
      const n = i + 1; const text = a.text.trim(); const label = a.link_label.trim(); const href = a.link_href.trim();
      if (!text || text.length > 160) errs.push('Announcement ' + n + ': text is required (up to 160 characters).');
      if (label && !href) errs.push('Announcement ' + n + ': add a link URL or clear the link label.');
      if (!label && href) errs.push('Announcement ' + n + ': add a link label or clear the link URL.');
      if (label && href && !validLink(href)) errs.push('Announcement ' + n + ': link URL must be a storefront path or https:// link.');
      if (label.length > 30) errs.push('Announcement ' + n + ': link label must be 30 characters or fewer.');
      out.push({ text, link_label: label || '', link_href: label ? href : '' });
    });
    if (errs.length) { c.markError(host.querySelector('#annForm'), 'form', errs[0]); toast(errs[0], { error: true }); return; }
    const btn = host.querySelector('#annSave'); c.setBusy(btn, true, 'SAVING…');
    try { await saveSetting('home.announcements', out, { is_public: true }); items = out.map((a) => ({ ...a })); paint(); toast('Announcements saved.'); }
    catch (err) { c.setBusy(btn, false); c.markError(host.querySelector('#annForm'), 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true }); }
  });
  paint();
}

/* --------------------------------- sections -------------------------------- */
function sectionsTab(host) {
  const ALL = ['audiences', 'categories', 'featured', 'new', 'story', 'trust', 'newsletter'];
  const LABELS = { audiences: 'Male / Female / Kids cards', categories: 'Shop by category', featured: 'Featured pieces', new: 'New arrivals', story: 'Our story', trust: 'Trust strip', newsletter: 'Newsletter' };
  const NOTES = {
    audiences: 'Three compact audience cards. Images and copy are managed in the Audience cards tab.',
    categories: 'Up to 6 category tiles. Names, photos, descriptions and order come from Categories; heading and badge labels are in Category cards.',
    featured: 'Products marked “Feature on homepage”. Nothing is shown until at least one is published with that flag.',
    new: 'Products marked “Mark as new arrival”.',
    story: 'Brand story block with image, copy and values — edit its text in the Story tab.',
    trust: 'Row of service highlights — edit its items in the Trust strip tab.',
    newsletter: 'Email signup form — edit its copy in the Newsletter tab.'
  };
  const cfg = getSetting('home.sections', {}) || {};
  let order = Array.isArray(cfg.order) ? cfg.order.filter((k, i, a) => ALL.includes(k) && a.indexOf(k) === i) : ALL.slice();
  if (!order.includes('audiences')) { const categoryIndex = order.indexOf('categories'); order.splice(categoryIndex >= 0 ? categoryIndex : 0, 0, 'audiences'); }
  ALL.forEach((k) => { if (!order.includes(k)) order.push(k); });
  const enabled = {};
  ALL.forEach((k) => { enabled[k] = !(cfg.enabled && cfg.enabled[k] === false); });

  function sync() {
    host.querySelectorAll('[data-en]').forEach((cb) => { enabled[cb.getAttribute('data-en')] = cb.checked; });
  }
  function paint() {
    host.innerHTML = '<form id="secForm" class="adm-card" novalidate>' +
      '<div class="adm-card__head"><div><h2>Sections &amp; order</h2><p>Drag-free reordering with the arrow buttons. Untick a section to hide it from the homepage without deleting its content.</p></div></div>' +
      '<ol class="adm-reorder">' + order.map((k, i) => '<li data-key="' + attr(k) + '">' +
        '<span class="adm-muted" style="font-variant-numeric:tabular-nums">' + String(i + 1).padStart(2, '0') + '</span>' +
        '<span class="adm-reorder__name">' + esc(LABELS[k]) + '<span class="adm-small adm-muted" style="display:block;font-weight:500">' + esc(NOTES[k]) + '</span></span>' +
        '<label class="adm-check"><input type="checkbox" data-en="' + attr(k) + '"' + (enabled[k] ? ' checked' : '') + '><span>Visible</span></label>' +
        '<button type="button" class="adm-icon-btn" data-sec-up="' + attr(k) + '" aria-label="Move ' + attr(LABELS[k]) + ' up"' + (i === 0 ? ' disabled' : '') + ' title="Move up">↑</button>' +
        '<button type="button" class="adm-icon-btn" data-sec-down="' + attr(k) + '" aria-label="Move ' + attr(LABELS[k]) + ' down"' + (i === order.length - 1 ? ' disabled' : '') + ' title="Move down">↓</button>' +
      '</li>').join('') + '</ol>' +
      '<p class="adm-field__error" data-err="form" hidden style="margin-top:8px"></p>' +
      '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="secSave">SAVE HOMEPAGE LAYOUT</button><span class="adm-small adm-muted">Changes appear on the homepage immediately after saving.</span></div></form>';
  }
  host.addEventListener('click', (e) => {
    const up = e.target.closest('[data-sec-up]'); const down = e.target.closest('[data-sec-down]');
    if (!up && !down) return;
    sync();
    const key = (up || down).getAttribute(up ? 'data-sec-up' : 'data-sec-down');
    const idx = order.indexOf(key);
    order = moveItem(order, idx, up ? -1 : 1);
    paint();
  });
  host.addEventListener('submit', async (e) => {
    e.preventDefault();
    sync();
    const form = host.querySelector('#secForm');
    const btn = host.querySelector('#secSave');
    c.setBusy(btn, true, 'SAVING…');
    try {
      const enabledOut = {}; ALL.forEach((k) => { enabledOut[k] = Boolean(enabled[k]); });
      await saveSetting('home.sections', { order: order.slice(), enabled: enabledOut }, { is_public: true });
      toast('Homepage layout saved.');
    } catch (err) { c.markError(form, 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true }); }
    finally { c.setBusy(btn, false); }
  });
  paint();
}

/* ---------------------------------- story --------------------------------- */
function storyTab(host) {
  const s = getSetting('home.story', {}) || {};
  let values = (Array.isArray(s.values) ? s.values : []).map((v) => ({ title: v && v.title ? v.title : '', text: v && v.text ? v.text : '' }));
  let imgRef = null;
  const MAX_VALUES = 4;

  function paint(focusSel) {
    host.innerHTML = '<form id="storyForm" class="adm-card" novalidate autocomplete="off">' +
      '<div class="adm-card__head"><div><h2>Story section</h2><p>Upload the photo shown beside the Our Story label on the homepage. After upload, press SAVE STORY to publish it. The large headline has been removed from the storefront.</p></div></div>' +
      '<div class="adm-form-grid">' +
        '<div class="adm-field"><label for="storyEyebrow">Eyebrow</label><input class="adm-input" id="storyEyebrow" name="eyebrow" maxlength="60" value="' + attr(s.eyebrow || '') + '" placeholder="Our story"><p class="adm-field__error" data-err="eyebrow" hidden></p></div>' +
        '<div class="adm-field adm-field--full"><label for="storyLead">Lead line</label><textarea class="adm-textarea" id="storyLead" name="lead" maxlength="300" rows="2">' + esc(s.lead || '') + '</textarea><p class="adm-field__error" data-err="lead" hidden></p></div>' +
        '<div class="adm-field adm-field--full"><label for="storyBody">Body copy</label><textarea class="adm-textarea" id="storyBody" name="body" maxlength="1500" rows="4">' + esc(s.body || '') + '</textarea><p class="adm-field__error" data-err="body" hidden></p></div>' +
        '<div class="adm-field"><label for="storyCtaLabel">Button label <span class="adm-muted">(optional)</span></label><input class="adm-input" id="storyCtaLabel" name="cta_label" maxlength="30" value="' + attr(s.cta_label || '') + '" placeholder="e.g. Explore the collection"><p class="adm-field__error" data-err="cta_label" hidden></p></div>' +
        '<div class="adm-field"><label for="storyCtaHref">Button link</label><input class="adm-input" id="storyCtaHref" name="cta_href" maxlength="300" value="' + attr(s.cta_href || '') + '" placeholder="shop.html"><p class="adm-field__error" data-err="cta_href" hidden></p></div>' +
        imageFieldHtml('storyImg', s.image_url || null, s.image_alt || '', { label: 'Our Story image (optional)', hint: 'This image appears in the homepage Our Story section and is reused on the About page when no About-specific image is set. JPG, PNG or WebP, max 5 MB. Add alt text, then press SAVE STORY to publish the image.' }) +
      '</div>' +
      '<hr class="adm-hr">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><div><p class="adm-subhead" style="margin-bottom:2px">Value points</p><p class="adm-small adm-muted" style="margin:0">Up to ' + MAX_VALUES + ' short points shown under the story (e.g. “Relaxed fits”, “Small-batch drops”).</p></div>' +
        '<button type="button" class="adm-btn adm-btn--sm" id="storyAddValue"' + (values.length >= MAX_VALUES ? ' disabled' : '') + '>+ ADD POINT</button></div>' +
      '<div class="adm-list-editor" id="storyValues" style="margin-top:10px">' +
        (values.length ? values.map((v, i) => '<div class="adm-list-row" data-idx="' + i + '"><div class="adm-list-row__fields">' +
          '<div class="adm-field"><label for="storyVt' + i + '">Title</label><input class="adm-input" id="storyVt' + i + '" data-f="title" maxlength="40" value="' + attr(v.title) + '" placeholder="e.g. Relaxed fits"></div>' +
          '<div class="adm-field"><label for="storyVx' + i + '">Text</label><input class="adm-input" id="storyVx' + i + '" data-f="text" maxlength="160" value="' + attr(v.text) + '" placeholder="Short supporting line"></div>' +
        '</div><div class="adm-reorder" style="flex-direction:row;align-items:center">' + listRowButtons(i, values.length) + '</div></div>').join('')
          : '<p class="adm-small adm-muted" style="margin:0">No value points added.</p>') +
      '</div>' +
      '<p class="adm-field__error" data-err="form" hidden style="margin-top:8px"></p>' +
      '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="storySave">SAVE STORY</button></div></form>';
    imgRef = wireImageField(host.querySelector('#storyForm'), 'storyImg', s.image_url || null);
    if (focusSel) { const el = host.querySelector(focusSel); if (el) el.focus(); }
  }
  function syncValues() {
    host.querySelectorAll('#storyValues .adm-list-row[data-idx]').forEach((row) => {
      const it = values[Number(row.getAttribute('data-idx'))];
      if (!it) return;
      row.querySelectorAll('[data-f]').forEach((inp) => { it[inp.getAttribute('data-f')] = inp.value; });
    });
  }
  if (!host.dataset.storyBound) {
    host.dataset.storyBound = '1';
    host.addEventListener('click', (e) => {
      if (!e.target.closest('#storyForm')) return;
      if (e.target.closest('#storyAddValue')) {
        syncValues();
        if (values.length >= MAX_VALUES) return;
        values.push({ title: '', text: '' });
        paint('#storyValues .adm-list-row:last-child [data-f="title"]');
        return;
      }
      const row = e.target.closest('#storyValues .adm-list-row[data-idx]');
      if (!row) return;
      const idx = Number(row.getAttribute('data-idx'));
      if (e.target.closest('[data-list-up]')) { syncValues(); values = moveItem(values, idx, -1); paint('#storyValues .adm-list-row[data-idx="' + Math.max(0, idx - 1) + '"] [data-f="title"]'); }
      else if (e.target.closest('[data-list-down]')) { syncValues(); values = moveItem(values, idx, 1); paint('#storyValues .adm-list-row[data-idx="' + Math.min(values.length - 1, idx + 1) + '"] [data-f="title"]'); }
      else if (e.target.closest('[data-list-remove]')) { syncValues(); values.splice(idx, 1); paint('#storyAddValue'); }
    });
    host.addEventListener('submit', async (e) => {
      const form = e.target.closest('#storyForm');
      if (!form) return;
      e.preventDefault();
      ['eyebrow', 'lead', 'body', 'cta_label', 'cta_href', 'form'].forEach((f) => c.markError(form, f, ''));
      const g = (n) => form.elements[n].value.trim();
      const eyebrow = g('eyebrow'), lead = g('lead'), body = g('body'), ctaLabel = g('cta_label'), ctaHref = g('cta_href');
      const errs = {};
      if (!maxLen(eyebrow, 60)) errs.eyebrow = 'Keep the eyebrow to 60 characters or fewer.';
      if (!maxLen(lead, 300)) errs.lead = 'Keep the lead line to 300 characters or fewer.';
      if (!maxLen(body, 1500)) errs.body = 'Keep the body copy to 1500 characters or fewer.';
      if (ctaLabel && !ctaHref) errs.cta_href = 'Add a link for the button or clear its label.';
      if (!ctaLabel && ctaHref) errs.cta_label = 'Add a label for the button or clear its link.';
      if (ctaLabel && !validLink(ctaHref)) errs.cta_href = 'Enter a storefront path (e.g. shop.html) or a valid https:// link.';
      Object.entries(errs).forEach(([f, m]) => c.markError(form, f, m));
      if (Object.keys(errs).length) { c.markError(form, 'form', 'Fix the highlighted fields before saving.'); return; }
      if (imgRef.isUploading()) { c.markError(form, 'form', 'Wait for the Our Story image upload to finish before saving.'); return; }
       const image_url = imgRef.getUrl(); const image_alt = imgRef.getAlt();
      imgRef.showAltError('');
      if (image_url && !image_alt) { imgRef.showAltError('Add alt text describing the story image.'); c.markError(form, 'form', 'Add alt text for the story image.'); return; }
      if (image_alt.length > 160) { imgRef.showAltError('Alt text must be 160 characters or fewer.'); c.markError(form, 'form', 'Alt text is too long.'); return; }
      syncValues();
      const valuesOut = values.map((v) => ({ title: v.title.trim(), text: v.text.trim() }));
      for (let i = 0; i < valuesOut.length; i++) {
        if (!valuesOut[i].title || !valuesOut[i].text) { c.markError(form, 'form', 'Value point ' + (i + 1) + ' needs both a title and text (or remove it).'); return; }
        if (valuesOut[i].title.length > 40 || valuesOut[i].text.length > 160) { c.markError(form, 'form', 'Value point ' + (i + 1) + ' is too long.'); return; }
      }
      const btn = host.querySelector('#storySave'); c.setBusy(btn, true, 'SAVING…');
      try {
        await saveSetting('home.story', {
          eyebrow, lead, body, image_url: image_url || null, image_alt: image_url ? image_alt : '',
          values: valuesOut, cta_label: ctaLabel, cta_href: ctaLabel ? ctaHref : ''
        }, { is_public: true });
        toast('Story section saved.');
      } catch (err) { c.markError(form, 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true }); }
      finally { c.setBusy(btn, false); }
    });
  }
  paint();
}

/* ---------------------------------- trust --------------------------------- */
function trustTab(host) {
  let items = (Array.isArray(getSetting('home.trust', [])) ? getSetting('home.trust', []) : []).map((t) => ({ title: t && t.title ? t.title : '', text: t && t.text ? t.text : '' }));
  const MAX = 4;
  const ICON_HINT = ['Shield icon', 'Refresh icon', 'Star icon', 'Truck icon'];

  function sync() {
    host.querySelectorAll('.adm-list-row[data-idx]').forEach((row) => {
      const it = items[Number(row.getAttribute('data-idx'))];
      if (!it) return;
      row.querySelectorAll('[data-f]').forEach((inp) => { it[inp.getAttribute('data-f')] = inp.value; });
    });
  }
  function paint(focusSel) {
    host.innerHTML = '<form id="trustForm" class="adm-card" novalidate autocomplete="off">' +
      '<div class="adm-card__head"><div><h2>Trust strip</h2><p>Up to ' + MAX + ' short highlights shown on the homepage. The icon is chosen automatically by position: ' + ICON_HINT.join(', ') + '. Only state what the store genuinely offers — do not promise free shipping, returns or warranties unless the policy pages say so.</p></div>' +
        '<button type="button" class="adm-btn adm-btn--sm" id="trustAdd"' + (items.length >= MAX ? ' disabled' : '') + '>+ ADD HIGHLIGHT</button></div>' +
      (items.length ? '<div class="adm-list-editor">' + items.map((it, i) => '<div class="adm-list-row" data-idx="' + i + '"><div class="adm-list-row__fields">' +
        '<div class="adm-field"><label for="trustT' + i + '">Title</label><input class="adm-input" id="trustT' + i + '" data-f="title" maxlength="40" value="' + attr(it.title) + '" placeholder="e.g. Thoughtful fabrics"></div>' +
        '<div class="adm-field"><label for="trustX' + i + '">Supporting line</label><input class="adm-input" id="trustX' + i + '" data-f="text" maxlength="120" value="' + attr(it.text) + '" placeholder="Short factual line"></div>' +
        '</div><div class="adm-reorder" style="flex-direction:row;align-items:center">' + listRowButtons(i, items.length) + '</div></div>').join('') + '</div>'
        : c.emptyBlock('No trust highlights', 'Add up to four short, factual highlights such as “Secure payments” or “Easy size exchanges” (only if your published policy confirms it).')) +
      '<p class="adm-field__error" data-err="form" hidden style="margin-top:8px"></p>' +
      '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="trustSave">SAVE TRUST STRIP</button></div></form>';
    if (focusSel) { const el = host.querySelector(focusSel); if (el) el.focus(); }
  }
  if (!host.dataset.trustBound) {
    host.dataset.trustBound = '1';
    host.addEventListener('click', (e) => {
      if (!e.target.closest('#trustForm')) return;
      if (e.target.closest('#trustAdd')) { sync(); if (items.length >= MAX) return; items.push({ title: '', text: '' }); paint('.adm-list-row:last-child [data-f="title"]'); return; }
      const row = e.target.closest('.adm-list-row[data-idx]');
      if (!row) return;
      const idx = Number(row.getAttribute('data-idx'));
      if (e.target.closest('[data-list-up]')) { sync(); items = moveItem(items, idx, -1); paint('.adm-list-row[data-idx="' + Math.max(0, idx - 1) + '"] [data-f="title"]'); }
      else if (e.target.closest('[data-list-down]')) { sync(); items = moveItem(items, idx, 1); paint('.adm-list-row[data-idx="' + Math.min(items.length - 1, idx + 1) + '"] [data-f="title"]'); }
      else if (e.target.closest('[data-list-remove]')) { sync(); items.splice(idx, 1); paint('#trustAdd'); }
    });
    host.addEventListener('submit', async (e) => {
      const form = e.target.closest('#trustForm');
      if (!form) return;
      e.preventDefault();
      c.markError(form, 'form', '');
      sync();
      const errs = [];
      const out = items.map((it) => ({ title: it.title.trim(), text: it.text.trim() }));
      out.forEach((it, i) => {
        if (!it.title || !it.text) errs.push('Highlight ' + (i + 1) + ': add both a title and a supporting line (or remove it).');
        if (it.title.length > 40 || it.text.length > 120) errs.push('Highlight ' + (i + 1) + ': keep the title under 40 and the line under 120 characters.');
      });
      if (errs.length) { c.markError(form, 'form', errs[0]); toast(errs[0], { error: true }); return; }
      const btn = host.querySelector('#trustSave'); c.setBusy(btn, true, 'SAVING…');
      try { await saveSetting('home.trust', out, { is_public: true }); items = out.map((x) => ({ ...x })); paint(); toast('Trust strip saved.'); }
      catch (err) { c.markError(form, 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true }); }
      finally { c.setBusy(btn, false); }
    });
  }
  paint();
}

/* -------------------------------- newsletter ------------------------------- */
function newsletterTab(host) {
  const n = getSetting('home.newsletter', {}) || {};
  host.innerHTML = '<form id="nlForm" class="adm-card" novalidate autocomplete="off">' +
    '<div class="adm-card__head"><div><h2>Newsletter section</h2><p>The email signup block reads its copy from here. Subscribers are stored in the backend when they submit the form; sending campaigns needs an email provider configured separately.</p></div></div>' +
    '<div class="adm-form-grid">' +
      '<div class="adm-field"><label for="nlEyebrow">Eyebrow</label><input class="adm-input" id="nlEyebrow" name="eyebrow" maxlength="60" value="' + attr(n.eyebrow || '') + '" placeholder="Ashcollection insider"><p class="adm-field__error" data-err="eyebrow" hidden></p></div>' +
      '<div class="adm-field"><label for="nlTitle">Title</label><input class="adm-input" id="nlTitle" name="title" maxlength="50" value="' + attr(n.title || '') + '" placeholder="STAY IN STYLE"><p class="adm-field__hint">Shown in capitals with an accent full stop.</p><p class="adm-field__error" data-err="title" hidden></p></div>' +
      '<div class="adm-field adm-field--full"><label for="nlCopy">Supporting copy</label><textarea class="adm-textarea" id="nlCopy" name="copy" maxlength="300" rows="2">' + esc(n.copy || '') + '</textarea><p class="adm-field__hint">Only promise what you will actually send (e.g. new drops). Never promise discounts unless confirmed.</p><p class="adm-field__error" data-err="copy" hidden></p></div>' +
      '<div class="adm-field"><label for="nlButton">Button label</label><input class="adm-input" id="nlButton" name="button" maxlength="24" value="' + attr(n.button || '') + '" placeholder="JOIN THE LIST"><p class="adm-field__error" data-err="button" hidden></p></div>' +
    '</div>' +
    '<p class="adm-field__error" data-err="form" hidden style="margin-top:8px"></p>' +
    '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="nlSave">SAVE NEWSLETTER</button></div></form>';
  const form = host.querySelector('#nlForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    ['eyebrow', 'title', 'copy', 'button', 'form'].forEach((f) => c.markError(form, f, ''));
    const eyebrow = form.elements.eyebrow.value.trim(), title = form.elements.title.value.trim(), copy = form.elements.copy.value.trim(), button = form.elements.button.value.trim();
    const errs = {};
    if (!maxLen(eyebrow, 60)) errs.eyebrow = 'Keep the eyebrow to 60 characters or fewer.';
    if (title.length < 1 || title.length > 50) errs.title = 'Newsletter title is required (1–50 characters).';
    if (!maxLen(copy, 300)) errs.copy = 'Keep the supporting copy to 300 characters or fewer.';
    if (button.length < 1 || button.length > 24) errs.button = 'Button label is required (1–24 characters).';
    Object.entries(errs).forEach(([f, m]) => c.markError(form, f, m));
    if (Object.keys(errs).length) { c.markError(form, 'form', 'Fix the highlighted fields before saving.'); return; }
    const btn = host.querySelector('#nlSave'); c.setBusy(btn, true, 'SAVING…');
    try { await saveSetting('home.newsletter', { eyebrow, title, copy, button }, { is_public: true }); toast('Newsletter section saved.'); }
    catch (err) { c.markError(form, 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true }); }
    finally { c.setBusy(btn, false); }
  });
}

import { Store } from '../store.js';
import { initShell } from '../shell.js';
import {
  $, $$, esc, attr, ICONS, picture, normalizeProduct, productCard, skeletonCards,
  emptyState, errorBlock, renderMarkdown
} from '../util.js';

const TRUST_ICONS = [ICONS.shield, ICONS.refresh, ICONS.star, ICONS.truck];

const HERO_IMAGE = '/assets/home-hero.jpg';
const HERO_IMAGE_ALT = 'Model wearing a black oversized T-shirt and light cargo trousers against a concrete wall';

const LEGACY_DEFAULT_HERO_COPY = {
  kicker: 'PREMIUM LOOK. AFFORDABLE PRICES.',
  title_line1: 'STYLE THAT',
  title_line2: 'DEFINES YOU',
  subtitle: 'Everyday essentials. Modern fits. Honest prices.',
  primary_cta: 'SHOP NOW',
  secondary_cta: 'NEW ARRIVALS'
};

const DEFAULT_HERO = {
  kicker: '',
  title_line1: 'FIND YOUR',
  title_line2: 'STYLE',
  subtitle: 'NEW SEASON DROP / 24',
  primary_cta: { label: 'SHOP COLLECTION', href: 'shop.html' },
  secondary_cta: { label: 'DISCOVER NOW', href: 'shop.html?sort=newest' }
};

function normalizeLegacyHeroCopy(value) {
  const next = { ...value };
  ['kicker', 'title_line1', 'title_line2', 'subtitle'].forEach((field) => {
    if (next[field] === LEGACY_DEFAULT_HERO_COPY[field]) next[field] = DEFAULT_HERO[field];
  });
  ['primary_cta', 'secondary_cta'].forEach((field) => {
    if (!next[field] || typeof next[field] !== 'object' || Array.isArray(next[field])) return;
    const cta = { ...next[field] };
    if (cta.label === LEGACY_DEFAULT_HERO_COPY[field]) cta.label = DEFAULT_HERO[field].label;
    next[field] = cta;
  });
  return next;
}

function normalizeHeroSettings(value) {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const saved = normalizeLegacyHeroCopy(raw);
  const normalizeCta = (value, fallback) => {
    const cta = value && typeof value === 'object' ? value : {};
    if (cta.hidden === true) return { label: '', href: '', hidden: true };
    return {
      label: String(cta.label || '').trim() || fallback.label,
      href: String(cta.href || '').trim() || fallback.href,
      hidden: false
    };
  };
  return {
    ...DEFAULT_HERO,
    ...saved,
    primary_cta: normalizeCta(saved.primary_cta, DEFAULT_HERO.primary_cta),
    secondary_cta: normalizeCta(saved.secondary_cta, DEFAULT_HERO.secondary_cta)
  };
}

function heroHtml(h) {
  const imgUrl = h.image_url || HERO_IMAGE;
  const imgAlt = h.image_url ? (h.image_alt || '') : HERO_IMAGE_ALT;
  const art = picture(imgUrl, { alt: imgAlt, eager: true, fetchPriority: 'high' });
  const kicker = h.kicker ? '<p class="hero__kicker">' + esc(h.kicker) + '</p>' : '';
  const sub = h.subtitle ? '<p class="hero__sub">' + esc(h.subtitle) + '</p>' : '';
  const text = h.text ? '<p class="hero__text">' + esc(h.text) + '</p>' : '';
  const tag = h.tag ? '<span class="hero__tag"><span class="dot"></span>' + esc(h.tag) + '</span>' : '';
  const indicator = '<div class="ash-hero__indicator" aria-label="Hero slide indicator">' +
    '<span class="ash-hero__count">01 / 04</span>' +
    '<div class="ash-hero__dots" aria-hidden="true">' +
      '<span class="ash-hero__dot is-active"></span><span class="ash-hero__dot"></span>' +
      '<span class="ash-hero__dot"></span><span class="ash-hero__dot"></span>' +
    '</div><div class="ash-hero__progress" aria-hidden="true"><i></i></div></div>';
  return '<section class="hero ash-hero" aria-labelledby="heroTitle">' +
    '<div class="hero__art">' + art + tag + '</div>' +
    '<div class="hero__inner"><div class="hero__copy">' + kicker +
    '<h1 class="hero__title" id="heroTitle"><span class="hero__line">' + esc(h.title_line1 || 'FIND YOUR') + '</span> <span class="hero__line">' + esc(h.title_line2 || 'STYLE') + '<span class="hero__dot">.</span></span></h1>' +
    sub + text +
    '<div class="hero__actions">' +
    (h.primary_cta?.label ? '<a class="btn btn--white btn--lg" href="' + attr(h.primary_cta.href || 'shop.html') + '">' + esc(h.primary_cta.label) + ' ' + ICONS.arrow + '</a>' : '') +
    (h.secondary_cta?.label ? '<a class="btn btn--ghost-light btn--lg" href="' + attr(h.secondary_cta.href || 'shop.html?sort=newest') + '">' + esc(h.secondary_cta.label) + '</a>' : '') +
    '</div></div></div>' + indicator + '</section>';
}

function categoryInitials(name) {
  return String(name || 'ASH').trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase() || 'ASH';
}

const DEFAULT_AUDIENCES = {
  male: { initial: 'M', title: 'MALE', subtitle: 'Explore collection', badge: 'NEW', href: 'shop.html?department=male', image_url: null, image_alt: '' },
  female: { initial: 'F', title: 'FEMALE', subtitle: 'Explore collection', badge: 'TRENDING', href: 'shop.html?department=female', image_url: null, image_alt: '' },
  kids: { initial: 'K', title: 'KIDS', subtitle: 'Explore collection', badge: '', href: 'shop.html?department=kids', image_url: null, image_alt: '' }
};

const DEFAULT_CATEGORY_DISPLAY = {
  eyebrow: '01 / CATEGORY SELECT',
  title: 'EXPLORE OUR COLLECTION',
  action_label: 'SHOP ALL PIECES',
  card_badge: 'Explore',
  trending_title: 'TRENDING NOW',
  trending_subtitle: 'POPULAR SEARCHES',
  show_trending: true
};

function quickBrowseHtml() {
  const saved = Store.setting('home.audiences', {}) || {};
  const audiences = Object.keys(DEFAULT_AUDIENCES).map((key) => ({
    ...DEFAULT_AUDIENCES[key],
    ...((saved && saved[key]) || {}),
    href: DEFAULT_AUDIENCES[key].href,
    initial: DEFAULT_AUDIENCES[key].initial
  }));
  return '<section class="ash-audience" aria-label="Shop by audience"><div class="container ash-audience__track">' +
    audiences.map((item) => {
      const media = item.image_url
        ? picture(item.image_url, { alt: item.image_alt || item.title || 'ASH collection', eager: false })
        : '<span class="ash-audience-card__initials" aria-hidden="true">' + item.initial + '</span>';
      return '<a class="ash-audience-card" href="' + attr(item.href) + '">' +
        '<span class="ash-audience-card__avatar">' + media + '</span>' +
        '<span class="ash-audience-card__copy"><strong>' + esc(item.title || '') + '</strong>' +
        (item.subtitle ? '<small>' + esc(item.subtitle) + '</small>' : '') + '</span>' +
        (item.badge ? '<span class="ash-audience-card__badge">' + esc(item.badge) + '</span>' : '') +
        '</a>';
    }).join('') + '</div></section>';
}

const CATEGORY_SUBTITLES = {
  shirts: 'Classic & Casual',
  shirt: 'Classic & Casual',
  jeans: 'Denim & Cargo',
  pants: 'Denim & Cargo',
  tshirts: 'Oversized & Graphic',
  't-shirts': 'Oversized & Graphic',
  oversized: 'Relaxed Streetwear',
  cargo: 'Utility & Streetwear',
  bottomwear: 'Everyday Bottoms',
  jacket: 'Winter & Streetwear',
  hoodie: 'Fleece & Streetwear',
  accessories: 'Finishing Touches'
};

function categorySubtitle(category) {
  const description = String(category.description || '').trim();
  if (description && !/^explore(?: the)? collection$/i.test(description)) return description;
  const key = String(category.slug || '').trim().toLowerCase();
  return CATEGORY_SUBTITLES[key] || 'Everyday essentials';
}

function categoriesHtml() {
  const display = { ...DEFAULT_CATEGORY_DISPLAY, ...(Store.setting('home.category_display', {}) || {}) };
  const cats = Store.categories.slice(0, 6);
  if (!cats.length) return '<section class="section categories ash-categories" id="categories"><div class="container"><p class="catalogue-empty">Categories will appear here once the store is configured.</p></div></section>';
  return '<section class="section categories ash-categories" id="categories" aria-labelledby="categoriesHeading"><div class="container">' +
    '<div class="ash-section-head"><div><p class="ash-section-kicker">' + esc(display.eyebrow) + '</p><h2 class="ash-section-title" id="categoriesHeading">' + esc(display.title) + '</h2></div>' +
    (display.action_label ? '<a class="ash-text-link" href="shop.html">' + esc(display.action_label) + ' ' + ICONS.arrow + '</a>' : '') + '</div>' +
    '<div class="ash-category-grid">' + cats.map((c) => {
      const media = c.image_url
        ? picture(c.image_url, { alt: c.name + ' collection', eager: false })
        : '<span class="ash-category-placeholder" aria-hidden="true">' + esc(categoryInitials(c.name)) + '</span>';
      const subtitle = categorySubtitle(c);
      return '<a class="ash-category-card" href="shop.html?category=' + encodeURIComponent(c.slug) + '">' +
        '<span class="ash-category-card__media">' + media + '</span>' +
        (display.card_badge ? '<span class="ash-category-card__badge">' + esc(display.card_badge) + '</span>' : '') +
        '<span class="ash-category-card__footer"><span><strong>' + esc(c.name) + '</strong><small>' + esc(subtitle) + '</small></span>' +
        '<span class="ash-category-card__arrow" aria-hidden="true">›</span></span></a>';
    }).join('') + '</div></div></section>';
}

function trendingHtml() {
  const display = { ...DEFAULT_CATEGORY_DISPLAY, ...(Store.setting('home.category_display', {}) || {}) };
  const cats = Store.categories.slice(0, 4);
  if (display.show_trending === false || !cats.length) return '';
  return '<section class="ash-trending" aria-label="Popular category shortcuts"><div class="container ash-trending__inner">' +
    '<div class="ash-trending__label"><strong>' + esc(display.trending_title) + '</strong><small>' + esc(display.trending_subtitle) + '</small></div>' +
    '<div class="ash-trending__chips">' + cats.map((c) => '<a href="shop.html?category=' + encodeURIComponent(c.slug) + '">#' + esc(String(c.name || '').replace(/\s+/g, '')) + '</a>').join('') +
    '</div></div></section>';
}

function productSectionHtml({ id, eyebrow, title, linkHref, linkLabel, footnote }) {
  return '<section class="section ash-product-section' + (id === 'new-arrivals' ? ' new-arrivals' : '') + '" aria-labelledby="' + id + 'Heading" data-home-section="' + id + '"><div class="container">' +
    '<div class="section-head"><div class="section-head__copy"><p class="eyebrow">' + esc(eyebrow) + '</p><h2 class="section-title" id="' + id + 'Heading">' + esc(title) + '<span class="accent">.</span></h2></div>' +
    '<a class="section-link" href="' + attr(linkHref) + '">' + esc(linkLabel) + ' ' + ICONS.arrow + '</a></div>' +
    '<div class="product-grid product-grid--balanced" data-grid="' + id + '">' + skeletonCards(4) + '</div>' +
    (footnote ? '<p class="home-footnote">' + esc(footnote) + '</p>' : '') +
    '</div></section>';
}

function storyHtml(s) {
  const media = s.image_url
    ? picture(s.image_url, { alt: s.image_alt || 'Ashcollection editorial', eager: false })
    : '<div class="editorial-art editorial-art--story" aria-hidden="true"><span>ASH<i>.</i></span></div>';
  return '<section class="story ash-story" id="story" aria-label="Our story"><div class="container story__grid">' +
    '<div class="story__media">' + media + '<p class="story__tag"><span></span>The Ashcollection edit</p></div>' +
    '<div class="story__copy"><p class="eyebrow">' + esc(s.eyebrow || 'Our story') + '</p>' +
    (s.lead ? '<p class="story__lead">' + esc(s.lead) + '</p>' : '') +
    (s.body ? '<p class="story__body">' + esc(s.body) + '</p>' : '') +
    (Array.isArray(s.values) && s.values.length ? '<dl class="story__values">' + s.values.map((v) => '<div class="story__value"><dt>' + esc(v.title || '') + '</dt><dd>' + esc(v.text || '') + '</dd></div>').join('') + '</dl>' : '') +
    (s.cta_label ? '<div class="story__actions"><a class="btn btn--dark" href="' + attr(s.cta_href || 'shop.html') + '">' + esc(s.cta_label) + ' ' + ICONS.arrow + '</a></div>' : '') +
    '</div></div></section>';
}

function trustHtml() {
  const items = Store.setting('home.trust', []);
  if (!Array.isArray(items) || !items.length) return '';
  const labels = items.map((it) => [it && it.title, it && it.text].filter(Boolean).map((v) => String(v).trim()).filter(Boolean).join(' ')).filter(Boolean);
  if (!labels.length) return '';
  return '<section class="trust-section ash-trust" aria-label="Store promises"><div class="container">' +
    '<div class="ash-trust__line">' + labels.map((label, i) => (i ? '<span class="ash-trust__separator" aria-hidden="true">•</span>' : '') + '<span>' + esc(label) + '</span>').join('') +
    '</div></div></section>';
}

function newsletterHtml() {
  const n = Store.setting('home.newsletter', {});
  return '<section class="newsletter home-newsletter" aria-labelledby="newsletterTitle"><div class="container"><div class="newsletter__inner">' +
    '<div><p class="eyebrow newsletter__eyebrow"><span class="dot"></span>' + esc(n.eyebrow || 'Ashcollection insider') + '</p>' +
    '<h2 class="newsletter__title" id="newsletterTitle">' + esc(n.title || 'STAY IN STYLE') + '<span class="accent">.</span></h2>' +
    '<p class="newsletter__copy">' + esc(n.copy || '') + '</p></div>' +
    '<form data-newsletter-form novalidate><div class="newsletter__input-row"><label class="sr-only" for="homeNewsletterEmail">Email address</label>' +
    '<input id="homeNewsletterEmail" name="email" type="email" placeholder="Your email address" autocomplete="email" required aria-describedby="homeNewsletterError">' +
    '<button class="newsletter__submit" type="submit">' + esc(n.button || 'JOIN THE LIST') + '</button></div>' +
    '<p class="newsletter__error" id="homeNewsletterError" data-newsletter-error role="alert" hidden></p>' +
    '<p class="newsletter__success" data-newsletter-success role="status" hidden></p>' +
    '<p class="newsletter__privacy">For how we handle your email address, see our <a href="privacy.html">Privacy Policy</a>. To be removed from the list, contact us using the details on our <a href="contact.html">Contact page</a>.</p></form>' +
    '</div></div></section>';
}

function renderGrid(el, products, emptyText, link) {
  if (!products.length) {
    el.innerHTML = '<div class="catalogue-empty"><p>' + esc(emptyText) + '</p><a class="text-link" href="' + attr(link) + '">Browse the collection ' + ICONS.arrow + '</a></div>';
    return;
  }
  el.innerHTML = products.map(productCard).join('');
  Store.markWishlistButtons(el);
}

function applyHomepageBrand() {
  const brand = $('.site-header .brand');
  if (!brand || brand.dataset.homeBrandReady === 'true') return;
  brand.dataset.homeBrandReady = 'true';
  brand.classList.add('brand--home');
  brand.innerHTML = '<span class="brand__wordmark">ASH</span><span class="brand__descriptor">COLLECTION &amp; JEANS</span>';
}

async function boot() {
  await Store.init();
  await initShell('home');
  applyHomepageBrand();
  const main = $('#main');
  if (!Store.api) {
    main.innerHTML = '<div class="container section">' + errorBlock(Store.initError || 'The store is not connected to its backend yet.', 'data-retry') + '</div>';
    document.body.removeAttribute('data-home-hero-pending');
    $('[data-retry]')?.addEventListener('click', () => location.reload());
    return;
  }
  const hero = normalizeHeroSettings(Store.setting('home.hero', null));
  const sectionsCfg = Store.setting('home.sections', {});
  const defaultOrder = ['audiences', 'categories', 'featured', 'new', 'story', 'trust', 'newsletter'];
  const order = Array.isArray(sectionsCfg.order)
    ? sectionsCfg.order.filter((key, index, all) => defaultOrder.includes(key) && all.indexOf(key) === index)
    : defaultOrder.slice();
  if (!order.includes('audiences')) {
    const categoryIndex = order.indexOf('categories');
    order.splice(categoryIndex >= 0 ? categoryIndex : 0, 0, 'audiences');
  }
  defaultOrder.forEach((key) => { if (!order.includes(key)) order.push(key); });
  const enabled = sectionsCfg.enabled || {};
  const parts = [];
  for (const key of order) {
    if (enabled[key] === false) continue;
    if (key === 'audiences') parts.push(quickBrowseHtml());
    else if (key === 'categories') parts.push(categoriesHtml());
    else if (key === 'featured') parts.push(productSectionHtml({ id: 'featured', eyebrow: '02 / The collection', title: 'FEATURED PIECES', linkHref: 'shop.html?featured=1', linkLabel: 'SHOP FEATURED PIECES' }));
    else if (key === 'new') parts.push(productSectionHtml({ id: 'new-arrivals', eyebrow: '03 / Just landed', title: 'NEW ARRIVALS', linkHref: 'shop.html?sort=newest&new=1', linkLabel: 'SHOP ALL NEW' }));
    else if (key === 'story') parts.push(storyHtml(Store.setting('home.story', {})));
    else if (key === 'trust') parts.push(trustHtml());
    else if (key === 'newsletter') parts.push(newsletterHtml());
  }
  main.innerHTML = heroHtml(hero) + parts.join('') + trendingHtml();
  document.body.removeAttribute('data-home-hero-pending');

  // Load explicitly featured/new items first. If published Dashboard products have
  // not yet been flagged, fall back to the live published catalogue so the homepage
  // never looks empty merely because those optional flags were not selected.
  const [featured, fresh] = await Promise.allSettled([
    enabled.featured === false ? Promise.resolve({ items: [] }) : Store.api.listProducts({ featured: true }),
    enabled.new === false ? Promise.resolve({ items: [] }) : Store.api.listProducts({ isNew: true })
  ]);
  let publishedFallback = [];
  const featuredRows = featured.status === 'fulfilled' ? featured.value.items : [];
  const freshRows = fresh.status === 'fulfilled' ? fresh.value.items : [];
  if ((!featuredRows.length || !freshRows.length) && (enabled.featured !== false || enabled.new !== false)) {
    try {
      const allPublished = await Store.api.listProducts({});
      publishedFallback = Array.isArray(allPublished.items) ? allPublished.items : [];
    } catch (err) {
      console.warn('Homepage published-product fallback failed', err);
    }
  }
  const featuredGrid = $('[data-grid="featured"]'); const newGrid = $('[data-grid="new-arrivals"]');
  let shownFeatured = featuredRows.slice(0, 4);
  let shownNew = freshRows.slice(0, 4);
  let featuredFallbackUsed = false;
  let newFallbackUsed = false;
  if (!shownFeatured.length && enabled.featured !== false && publishedFallback.length) {
    const newIds = new Set(shownNew.map((p) => p.id));
    shownFeatured = publishedFallback.filter((p) => !newIds.has(p.id)).slice(0, 4);
    featuredFallbackUsed = shownFeatured.length > 0;
  }
  if (!shownNew.length && enabled.new !== false && publishedFallback.length) {
    const featuredIds = new Set(shownFeatured.map((p) => p.id));
    shownNew = publishedFallback.filter((p) => !featuredIds.has(p.id)).slice(0, 4);
    newFallbackUsed = shownNew.length > 0;
  }
  function setFallbackHeading(grid, eyebrow, title, href, label) {
    const section = grid?.closest('[data-home-section]');
    if (!section) return;
    const kicker = section.querySelector('.eyebrow');
    const heading = section.querySelector('.section-title');
    const link = section.querySelector('.section-link');
    if (kicker) kicker.textContent = eyebrow;
    if (heading) heading.textContent = title;
    if (link) { link.setAttribute('href', href); link.textContent = label; }
  }
  if (featuredGrid) {
    if (shownFeatured.length) {
      if (featuredFallbackUsed) setFallbackHeading(featuredGrid, '02 / Available now', 'THE COLLECTION', 'shop.html', 'SHOP ALL PIECES');
      renderGrid(featuredGrid, shownFeatured.map((r) => normalizeProduct(r)), 'Published products will appear here.', 'shop.html');
    } else if (featured.status === 'fulfilled') {
      renderGrid(featuredGrid, [], 'Featured pieces will appear here once published.', 'shop.html');
    } else {
      featuredGrid.innerHTML = errorBlock(featured.reason?.message || 'Could not load featured pieces.', 'data-retry-grid="featured"');
    }
  }
  if (newGrid) {
    if (shownNew.length) {
      if (newFallbackUsed) setFallbackHeading(newGrid, '03 / More to explore', 'MORE TO EXPLORE', 'shop.html', 'SHOP ALL PIECES');
      renderGrid(newGrid, shownNew.map((r) => normalizeProduct(r)), 'Published products will appear here.', 'shop.html?sort=newest');
    } else if (fresh.status === 'fulfilled') {
      renderGrid(newGrid, [], 'New arrivals will appear here once published.', 'shop.html?sort=newest');
    } else {
      newGrid.innerHTML = errorBlock(fresh.reason?.message || 'Could not load new arrivals.', 'data-retry-grid="new"');
    }
  }
  Store.markWishlistButtons(main);
  main.addEventListener('click', async (e) => {
    const retry = e.target.closest('[data-retry-grid]');
    if (!retry) return;
    const which = retry.dataset.retryGrid; const grid = $('[data-grid="' + which + '"]');
    grid.innerHTML = skeletonCards(4);
    try {
      const res = await Store.api.listProducts(which === 'featured' ? { featured: true } : { isNew: true });
      renderGrid(grid, res.items.map((r) => normalizeProduct(r)).slice(0, 4), 'Nothing published here yet.', 'shop.html');
    } catch (err) { grid.innerHTML = errorBlock(err.message, 'data-retry-grid="' + which + '"'); }
  });
}

boot().catch((err) => {
  console.error(err);
  const main = $('#main');
  if (main) main.innerHTML = '<div class="container section">' + errorBlock(err.message, 'data-retry') + '</div>';
  document.body.removeAttribute('data-home-hero-pending');
});

import { Store } from '../store.js';
import { initShell } from '../shell.js';
import {
  $, $$, esc, attr, ICONS, picture, normalizeProduct, productCard, skeletonCards,
  emptyState, errorBlock, renderMarkdown
} from '../util.js';

const TRUST_ICONS = [ICONS.shield, ICONS.refresh, ICONS.star, ICONS.truck];

function heroHtml(h) {
  const art = h.image_url
    ? '<picture><img src="' + attr(h.image_url) + '" alt="' + attr(h.image_alt || '') + '" loading="eager" decoding="async" fetchpriority="high"></picture>'
    : '<div class="editorial-art" aria-hidden="true"><span>ASH<i>.</i></span></div>';
  return '<section class="hero" aria-labelledby="heroTitle"><div class="hero__inner">' +
    '<div class="hero__copy"><p class="hero__kicker">' + esc(h.kicker || '') + '</p>' +
    '<h1 class="hero__title" id="heroTitle"><span class="hero__line">' + esc(h.title_line1 || 'STYLE THAT') + '</span><span class="hero__line">' + esc(h.title_line2 || 'DEFINES YOU') + '<span class="accent">.</span></span></h1>' +
    (h.subtitle ? '<p class="hero__sub">' + esc(h.subtitle) + '</p>' : '') +
    (h.text ? '<p class="hero__text">' + esc(h.text) + '</p>' : '') +
    '<div class="hero__actions">' +
    (h.primary_cta?.label ? '<a class="btn btn--dark btn--lg" href="' + attr(h.primary_cta.href || 'shop.html') + '">' + esc(h.primary_cta.label) + ' ' + ICONS.arrow + '</a>' : '') +
    (h.secondary_cta?.label ? '<a class="btn btn--light btn--lg" href="' + attr(h.secondary_cta.href || 'shop.html?sort=newest') + '">' + esc(h.secondary_cta.label) + '</a>' : '') +
    '</div></div>' +
    '<div class="hero__art">' + art + (h.tag ? '<span class="hero__tag"><span class="dot"></span>' + esc(h.tag) + '</span>' : '') + '</div>' +
    '</div></section>';
}

function categoriesHtml() {
  const cats = Store.categories.slice(0, 6);
  if (!cats.length) return '<section class="section categories" id="categories"><div class="container"><p class="catalogue-empty">Categories will appear here once the store is configured.</p></div></section>';
  return '<section class="section categories" id="categories" aria-labelledby="categoriesHeading"><div class="container">' +
    '<div class="section-head"><div class="section-head__copy"><p class="eyebrow">01 / Shop by category</p><h2 class="section-title" id="categoriesHeading">FIND YOUR LANE<span class="accent">.</span></h2></div>' +
    '<a class="section-link" href="shop.html">SHOP ALL PIECES ' + ICONS.arrow + '</a></div>' +
    '<div class="category-grid">' + cats.map((c, i) => {
      const media = c.image_url ? picture(c.image_url, { alt: c.name + ' collection', eager: false }) : '<span class="category-art" aria-hidden="true">' + esc(c.name.toUpperCase()) + '</span>';
      return '<a class="category-card" href="shop.html?category=' + encodeURIComponent(c.slug) + '">' + media +
        '<span class="category-card__top"><span>' + String(i + 1).padStart(2, '0') + ' / Collection</span><span>Explore</span></span>' +
        '<div class="category-card__bottom"><div><h3>' + esc(c.name) + '</h3><p>' + esc(c.description || '') + '</p></div><span class="category-card__arrow">' + ICONS.arrow + '</span></div></a>';
    }).join('') + '</div></div></section>';
}

function productSectionHtml({ id, eyebrow, title, linkHref, linkLabel, footnote }) {
  return '<section class="section' + (id === 'new-arrivals' ? ' new-arrivals' : '') + '" aria-labelledby="' + id + 'Heading" data-home-section="' + id + '"><div class="container">' +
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
  return '<section class="story" id="story" aria-labelledby="storyHeading"><div class="container story__grid">' +
    '<div class="story__media">' + media + '<p class="story__tag"><span></span>The Ashcollection edit</p></div>' +
    '<div class="story__copy"><p class="eyebrow">' + esc(s.eyebrow || 'Our story') + '</p>' +
    '<h2 class="story__title" id="storyHeading">' + esc(s.title || 'MODERN ESSENTIALS, HONESTLY PRICED') + '<span class="accent">.</span></h2>' +
    (s.lead ? '<p class="story__lead">' + esc(s.lead) + '</p>' : '') +
    (s.body ? '<p class="story__body">' + esc(s.body) + '</p>' : '') +
    (Array.isArray(s.values) && s.values.length ? '<dl class="story__values">' + s.values.map((v) => '<div class="story__value"><dt>' + esc(v.title || '') + '</dt><dd>' + esc(v.text || '') + '</dd></div>').join('') + '</dl>' : '') +
    (s.cta_label ? '<div class="story__actions"><a class="btn btn--dark" href="' + attr(s.cta_href || 'shop.html') + '">' + esc(s.cta_label) + ' ' + ICONS.arrow + '</a></div>' : '') +
    '</div></div></section>';
}

function trustHtml() {
  const items = Store.setting('home.trust', []);
  if (!Array.isArray(items) || !items.length) return '';
  return '<section class="trust-section" aria-label="Why shop with us"><div class="container"><div class="trust-strip trust-strip--rich">' +
    items.map((it, i) => '<div class="trust-strip__item"><span class="trust-strip__icon">' + (TRUST_ICONS[i % TRUST_ICONS.length]) + '</span><div><strong>' + esc(it.title || '') + '</strong><span>' + esc(it.text || '') + '</span></div></div>').join('') +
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

async function boot() {
  await Store.init();
  await initShell('home');
  const main = $('#main');
  if (!Store.api) {
    main.innerHTML = '<div class="container section">' + errorBlock(Store.initError || 'The store is not connected to its backend yet.', 'data-retry') + '</div>';
    $('[data-retry]')?.addEventListener('click', () => location.reload());
    return;
  }
  const hero = Store.setting('home.hero', {});
  const sectionsCfg = Store.setting('home.sections', {});
  const order = Array.isArray(sectionsCfg.order) ? sectionsCfg.order : ['categories', 'featured', 'new', 'story', 'trust', 'newsletter'];
  const enabled = sectionsCfg.enabled || {};
  const parts = [];
  for (const key of order) {
    if (enabled[key] === false) continue;
    if (key === 'categories') parts.push(categoriesHtml());
    else if (key === 'featured') parts.push(productSectionHtml({ id: 'featured', eyebrow: '02 / The collection', title: 'FEATURED PIECES', linkHref: 'shop.html?featured=1', linkLabel: 'SHOP FEATURED PIECES' }));
    else if (key === 'new') parts.push(productSectionHtml({ id: 'new-arrivals', eyebrow: '03 / Just landed', title: 'NEW ARRIVALS', linkHref: 'shop.html?sort=newest&new=1', linkLabel: 'SHOP ALL NEW' }));
    else if (key === 'story') parts.push(storyHtml(Store.setting('home.story', {})));
    else if (key === 'trust') parts.push(trustHtml());
    else if (key === 'newsletter') parts.push(newsletterHtml());
  }
  main.innerHTML = heroHtml(hero) + parts.join('');

  // Load real catalogue data for the product sections.
  const [featured, fresh] = await Promise.allSettled([
    enabled.featured === false ? Promise.resolve({ items: [] }) : Store.api.listProducts({ featured: true }),
    enabled.new === false ? Promise.resolve({ items: [] }) : Store.api.listProducts({ isNew: true })
  ]);
  const featuredGrid = $('[data-grid="featured"]'); const newGrid = $('[data-grid="new-arrivals"]');
  if (featuredGrid) {
    if (featured.status === 'fulfilled') renderGrid(featuredGrid, featured.value.items.map((r) => normalizeProduct(r)).slice(0, 4), 'Featured pieces will appear here once published.', 'shop.html');
    else featuredGrid.innerHTML = errorBlock(featured.reason?.message || 'Could not load featured pieces.', 'data-retry-grid="featured"');
  }
  if (newGrid) {
    if (fresh.status === 'fulfilled') renderGrid(newGrid, fresh.value.items.map((r) => normalizeProduct(r)).slice(0, 4), 'New arrivals will appear here once published.', 'shop.html?sort=newest');
    else newGrid.innerHTML = errorBlock(fresh.reason?.message || 'Could not load new arrivals.', 'data-retry-grid="new"');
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

boot().catch((err) => { console.error(err); const main = $('#main'); if (main) main.innerHTML = '<div class="container section">' + errorBlock(err.message, 'data-retry') + '</div>'; });

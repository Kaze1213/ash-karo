/* Load the published catalogue before starting the existing storefront. */
(async function () {
  'use strict';
  const page = document.body.dataset.page;
  const categories = {};
  let products = [];
  try {
    const response = await fetch('data/catalogue.json');
    if (!response.ok) throw new Error('Catalogue unavailable');
    const catalogue = await response.json();
    try {
      const liveResponse = await fetch('/api/catalogue');
      if (liveResponse.ok) {
        const live = await liveResponse.json();
        if (live.source === 'supabase' && Array.isArray(live.products) && Array.isArray(live.categories)) {
          catalogue.products = live.products;
          catalogue.categories = live.categories;
          window.ASH_LIVE_CATALOGUE = true;
        }
      }
    } catch (error) { /* Local catalogue remains available when the connection is unavailable. */ }
    if (window.ASH_PREVIEW && !window.ASH_LIVE_CATALOGUE) {
      try {
        const preview = await window.ASH_PREVIEW.read();
        window.ASH_PREVIEW_ENABLED = preview.enabled;
        if (preview.enabled) catalogue.products = preview.products;
        if (preview.enabled && page === 'home' && preview.hero) {
          const hero = preview.hero;
          const set = (selector, value) => { const el = document.querySelector(selector); if (el && value) el.textContent = value; };
          set('.hero__kicker', hero.kicker);
          const lines = document.querySelectorAll('.hero__line');
          if (lines[0]) lines[0].textContent = hero.line1;
          if (lines[1]) lines[1].textContent = hero.line2;
          set('.hero__text', hero.caption);
          const img = document.querySelector('.hero__art img');
          if (img && hero.image) img.src = hero.image;
        }
      } catch (error) { /* Published catalogue remains available without local storage. */ }
    }
    for (const category of catalogue.categories || []) {
      categories[category.id] = { label: category.label };
    }
    products = (catalogue.products || []).filter(function (p) {
      return p.status === 'published' && p.id && p.name && categories[p.category] &&
        Number.isFinite(p.price) && p.price > 0 && Array.isArray(p.variants) &&
        (p.variants.length > 0 || window.ASH_LIVE_CATALOGUE) && Array.isArray(p.colors) &&
        p.colors.length && p.colors.every(function (c) { return Array.isArray(c.images) && c.images.length; });
    }).map(function (p, index) {
      return Object.assign({}, p, {
        mrp: p.mrp || p.price,
        sizes: Array.from(new Set(p.variants.map(function (v) { return v.size; }))),
        colors: p.colors.filter(function (c) { return p.variants.some(function (v) { return v.color === c.name; }); }),
        short: p.short || p.description || '', keywords: p.keywords || [],
        featuredRank: p.featured ? index : 100000 + index,
        newRank: p.newArrival ? index : 100000 + index,
        bestRank: 100000 + index, badge: p.newArrival ? 'NEW' : '',
        rating: 0, reviews: 0, fabric: p.fabric || 'Not specified',
        fit: p.fit || 'Not specified', care: p.care || 'Not specified'
      });
    });
  } catch (error) {
    const notice = document.createElement('p');
    notice.className = 'catalogue-notice';
    notice.setAttribute('role', 'status');
    notice.textContent = 'The catalogue could not be loaded. Please refresh to try again.';
    document.body.prepend(notice);
  }
  window.ASH_DATA = {
    categories: categories, products: products,
    homeNewArrivals: products.filter(function (p) { return p.newArrival; }).map(function (p) { return p.id; })
  };
  const scripts = ['js/app.js'];
  if (['home', 'shop', 'product'].includes(page)) scripts.push('js/store.js');
  if (page === 'cart') scripts.push('js/cart.js');
  scripts.push('js/ui.js', 'js/storefront-shell.js');
  for (const src of scripts) {
    await new Promise(function (resolve, reject) {
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = reject;
      document.body.appendChild(script);
    }).catch(function () {
      document.documentElement.classList.remove('is-booting');
    });
  }
})();

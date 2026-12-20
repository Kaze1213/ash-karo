/* Load live published products from Supabase before starting the existing storefront. */
(async function () {
  'use strict';
  const page = document.body.dataset.page;
  const categories = {};
  let products = [];

  try {
    const { loadCatalogue } = await import('./catalogue-source.mjs');
    const catalogue = await loadCatalogue();

    for (const category of catalogue.categories || []) {
      categories[category.id] = {
        label: category.label,
        description: category.description || '',
        image: category.image || ''
      };
    }

    window.ASH_SETTINGS = catalogue.settings || {};
    products = (catalogue.products || []).filter(function (product) {
      return product.status === 'published' && product.id && product.name &&
        categories[product.category] && Number.isFinite(product.price) && product.price > 0 &&
        Array.isArray(product.variants) && product.variants.length > 0 &&
        Array.isArray(product.colors) && product.colors.length &&
        product.colors.every(function (color) {
          return Array.isArray(color.images) && color.images.length > 0;
        });
    }).map(function (product, index) {
      return Object.assign({}, product, {
        mrp: product.mrp || product.price,
        sizes: Array.from(new Set(product.variants.map(function (variant) { return variant.size; }))),
        colors: product.colors.filter(function (color) {
          return product.variants.some(function (variant) { return variant.color === color.name; });
        }),
        short: product.short || product.description || '',
        keywords: product.keywords || [],
        featuredRank: product.featured ? index : 100000 + index,
        newRank: product.newArrival ? index : 100000 + index,
        bestRank: 100000 + index,
        badge: product.newArrival ? 'NEW' : '',
        rating: 0,
        reviews: 0,
        fabric: product.fabric || 'Not specified',
        fit: product.fit || 'Not specified',
        care: product.care || 'Not specified'
      });
    });
  } catch (error) {
    console.error('ASH catalogue could not be loaded:', error);
    const notice = document.createElement('p');
    notice.className = 'catalogue-notice';
    notice.setAttribute('role', 'status');
    notice.textContent = 'The collection is temporarily unavailable. Please refresh in a moment.';
    document.body.prepend(notice);
  }

  if (page === 'home') {
    const heroUrl = window.ASH_SETTINGS?.homepage?.image_url;
    const heroArt = document.querySelector('.hero__art .editorial-art');
    if (heroUrl && heroArt) {
      const heroImage = document.createElement('img');
      heroImage.src = heroUrl;
      heroImage.alt = 'ASH Collection campaign';
      heroImage.loading = 'eager';
      heroImage.decoding = 'async';
      heroArt.replaceWith(heroImage);
    }
    const categoryLinks = {
      tshirts: 'tshirts',
      shirts: 'shirts',
      bottomwear: 'bottomwear'
    };
    Object.entries(categoryLinks).forEach(function ([slug, categoryId]) {
      const category = categories[categoryId] || Object.values(categories).find(function (item) {
        return String(item.label || '').toLowerCase().replace(/[^a-z0-9]/g, '') === categoryId;
      });
      const card = document.querySelector('.category-card[href*="category=' + slug + '"]');
      const placeholder = card?.querySelector('.category-art');
      if (category?.image && placeholder) {
        const picture = document.createElement('picture');
        const image = document.createElement('img');
        image.src = category.image;
        image.alt = category.label + ' collection';
        image.loading = 'lazy';
        image.decoding = 'async';
        picture.append(image);
        placeholder.replaceWith(picture);
      }
    });
  }

  window.ASH_DATA = {
    categories: categories,
    products: products,
    homeNewArrivals: products.filter(function (product) {
      return product.newArrival;
    }).map(function (product) { return product.id; })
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
    }).catch(function (error) {
      console.error('ASH page script failed:', src, error);
      document.documentElement.classList.remove('is-booting');
    });
  }
})();

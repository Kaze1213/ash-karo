/* Ashcollection — home, shop and product detail pages. */
(function () {
  'use strict';

  const A = window.ASH;
  if (!A) return;
  const $ = A.$;
  const $$ = A.$$;

  function initHome() {
    const categoryGrid = $('.category-grid');
    if (categoryGrid) {
      const entries = Object.entries(A.categories);
      categoryGrid.innerHTML = entries.map(function (entry, index) {
        const id = entry[0], category = entry[1];
        return '<a class="category-card" href="shop.html?category=' + encodeURIComponent(id) + '">' +
          '<span class="category-art" aria-hidden="true">' + A.escapeHtml(category.label.toUpperCase()) + '</span>' +
          '<span class="category-card__top"><span>Collection</span><span>Explore</span></span>' +
          '<div class="category-card__bottom"><div><h3>' + A.escapeHtml(category.label) + '</h3>' +
          (category.description ? '<p>' + A.escapeHtml(category.description) + '</p>' : '') +
          '</div><span class="category-card__arrow">' + A.icons.arrow + '</span></div></a>';
      }).join('');
      if (!entries.length) categoryGrid.innerHTML = '<p class="catalogue-empty">Categories are currently unavailable.</p>';
    }
    const newGrid = $('[data-home-new]');
    if (newGrid) {
      const picks = (A.homeNewArrivals || []).map(A.getProduct).filter(Boolean).slice(0, 4);
      A.renderProductGrid(newGrid, picks);
    }

    const bestGrid = $('[data-home-best]');
    if (bestGrid) {
      const best = A.products.filter(function (p) { return p.featured; }).slice(0, 4);
      A.renderProductGrid(bestGrid, best);
    }
    [newGrid, bestGrid].filter(Boolean).forEach(function (grid) {
      if (!grid.children.length) {
        grid.innerHTML = '<p class="catalogue-empty">The collection is being prepared. Check back for published pieces.</p>';
      }
    });
  }

  function initShop() {
    const grid = $('#shopGrid');
    if (!grid) return;
    const countNode = $('#shopCount');
    const clearButton = $('#shopClear');
    const emptyState = $('#shopEmpty');
    const sortSelect = $('#sortSelect');
    const priceSelect = $('#priceFilter');
    const categoryGroup = $('.shop-filters');
    if (categoryGroup) {
      categoryGroup.replaceChildren();
      [['all', 'All pieces']].concat(Object.entries(A.categories).map(function (entry) {
        return [entry[0], entry[1].label];
      })).forEach(function (entry) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'filter-chip';
        button.dataset.categoryFilter = entry[0];
        button.textContent = entry[1];
        categoryGroup.append(button);
      });
    }
    const categoryButtons = $$('[data-category-filter]');
    const params = new URLSearchParams(window.location.search);
    const validCategories = ['all'].concat(Object.keys(A.categories));
    const validPrices = ['all', 'under-500', '500-699', '700-plus'];
    const validSorts = ['featured', 'newest', 'price-asc', 'price-desc'];
    const state = {
      category: validCategories.indexOf(params.get('category')) > -1 ? params.get('category') : 'all',
      price: validPrices.indexOf(params.get('price')) > -1 ? params.get('price') : 'all',
      sort: validSorts.indexOf(params.get('sort')) > -1 ? params.get('sort') : 'featured',
      q: (params.get('q') || '').trim(),
      size: params.get('size') || '',
      color: params.get('color') || ''
    };

    const filterBar = document.createElement('div');
    filterBar.className = 'catalogue-filters container';
    const sizeSelect = document.createElement('select');
    const colorSelect = document.createElement('select');
    function addFilter(label, select, values, selected) {
      const wrapper = document.createElement('label');
      wrapper.append(document.createTextNode(label + ' '), select);
      select.append(new Option('All', ''));
      values.forEach(function (value) { select.append(new Option(value, value)); });
      select.value = values.includes(selected) ? selected : '';
      filterBar.append(wrapper);
    }
    addFilter('Size', sizeSelect, Array.from(new Set(A.products.flatMap(function (p) { return p.sizes; }))).sort(), state.size);
    addFilter('Colour', colorSelect, Array.from(new Set(A.products.flatMap(function (p) { return p.colors.map(function (c) { return c.name; }); }))).sort(), state.color);
    grid.parentElement.insertBefore(filterBar, grid);
    sizeSelect.onchange = function () { state.size = sizeSelect.value; render(); };
    colorSelect.onchange = function () { state.color = colorSelect.value; render(); };

    if (sortSelect) sortSelect.value = state.sort;
    if (priceSelect) priceSelect.value = state.price;

    function searchable(product) {
      return [
        product.name,
        (product.variants || []).map(function (v) { return v.sku; }).join(' '),
        A.categoryLabel(product.category),
        product.short,
        product.keywords.join(' '),
        product.colors.map(function (color) { return color.name; }).join(' ')
      ].join(' ').toLowerCase();
    }

    function filteredProducts() {
      const terms = state.q.toLowerCase().split(/\s+/).filter(Boolean);
      const list = A.products.filter(function (product) {
        if (state.category !== 'all' && product.category !== state.category) return false;
        if (state.size || state.color) {
          if (!product.variants.some(function (v) {
            return v.stock > 0 && (!state.size || v.size === state.size) && (!state.color || v.color === state.color);
          })) return false;
        }
        if (state.price === 'under-500' && product.price >= 500) return false;
        if (state.price === '500-699' && (product.price < 500 || product.price > 699)) return false;
        if (state.price === '700-plus' && product.price < 700) return false;
        if (terms.length) {
          const haystack = searchable(product);
          if (!terms.every(function (term) { return haystack.indexOf(term) > -1; })) return false;
        }
        return true;
      });
      return list.sort(function (a, b) {
        if (state.sort === 'newest') return a.newRank - b.newRank;
        if (state.sort === 'best') return a.bestRank - b.bestRank;
        if (state.sort === 'price-asc') return a.price - b.price || a.featuredRank - b.featuredRank;
        if (state.sort === 'price-desc') return b.price - a.price || a.featuredRank - b.featuredRank;
        return a.featuredRank - b.featuredRank;
      });
    }

    function isDefault() {
      return state.category === 'all' && state.price === 'all' && state.sort === 'featured' && !state.q && !state.size && !state.color;
    }

    function updateUrl() {
      const next = new URLSearchParams();
      if (state.category !== 'all') next.set('category', state.category);
      if (state.price !== 'all') next.set('price', state.price);
      if (state.sort !== 'featured') next.set('sort', state.sort);
      if (state.q) next.set('q', state.q);
      if (state.size) next.set('size', state.size);
      if (state.color) next.set('color', state.color);
      const file = (window.location.pathname.split('/').pop() || 'shop.html');
      const query = next.toString();
      try {
        window.history.replaceState(null, '', file + (query ? '?' + query : ''));
      } catch (error) {
        /* Some file:// browsers block history updates — filtering still works. */
      }
    }

    function setCategoryUI() {
      categoryButtons.forEach(function (button) {
        const active = button.getAttribute('data-category-filter') === state.category;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
    }

    function render() {
      const list = filteredProducts();
      grid.innerHTML = '';
      A.renderProductGrid(grid, list);
      grid.hidden = list.length === 0;
      if (emptyState) emptyState.hidden = list.length > 0;
      if (clearButton) clearButton.hidden = isDefault();
      if (countNode) {
        const countText = list.length + (list.length === 1 ? ' product' : ' products');
        countNode.textContent = state.q
          ? countText + ' for \u201C' + state.q + '\u201D'
          : countText;
      }
      setCategoryUI();
      const navKey = state.category !== 'all' ? state.category : (state.sort === 'newest' && !state.q ? 'new' : 'shop');
      A.setActiveNav(navKey);
      updateUrl();
    }

    categoryButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        state.category = button.getAttribute('data-category-filter') || 'all';
        render();
      });
    });
    if (sortSelect) {
      sortSelect.addEventListener('change', function () {
        state.sort = validSorts.indexOf(sortSelect.value) > -1 ? sortSelect.value : 'featured';
        render();
      });
    }
    if (priceSelect) {
      priceSelect.addEventListener('change', function () {
        state.price = validPrices.indexOf(priceSelect.value) > -1 ? priceSelect.value : 'all';
        render();
      });
    }
    if (clearButton) {
      clearButton.addEventListener('click', function () {
        state.category = 'all';
        state.price = 'all';
        state.sort = 'featured';
        state.q = '';
        state.size = ''; state.color = ''; sizeSelect.value = ''; colorSelect.value = '';
        if (sortSelect) sortSelect.value = 'featured';
        if (priceSelect) priceSelect.value = 'all';
        render();
      });
    }
    const resetButton = $('[data-shop-reset]');
    if (resetButton) {
      resetButton.addEventListener('click', function () {
        state.category = 'all';
        state.price = 'all';
        state.sort = 'featured';
        state.q = '';
        state.size = ''; state.color = ''; sizeSelect.value = ''; colorSelect.value = '';
        if (sortSelect) sortSelect.value = 'featured';
        if (priceSelect) priceSelect.value = 'all';
        render();
      });
    }
    render();
  }

  function galleryImageClass(src) {
    return /-flat\./.test(src) ? ' is-contain' : '';
  }

  function initProduct() {
    const view = $('#productView');
    const missing = $('#productNotFound');
    const relatedSection = $('[data-related-section]');
    if (!view) return;
    const params = new URLSearchParams(window.location.search);
    const product = A.getProduct(params.get('id'));
    if (!product) {
      if (missing) missing.hidden = false;
      if (relatedSection) relatedSection.hidden = true;
      view.hidden = true;
      const crumb = $('[data-breadcrumb-name]');
      if (crumb) crumb.textContent = 'Product not found';
      document.title = 'Product not found \u2014 Ashcollection';
      return;
    }

    const gallery = $('#productGallery');
    const info = $('#productInfo');
    const related = $('[data-related-products]');
    const state = { colorIndex: 0, imageIndex: 0, size: null, qty: 1 };

    document.title = product.name + ' \u2014 Ashcollection';
    const crumb = $('[data-breadcrumb-name]');
    if (crumb) crumb.textContent = product.name;
    const metaDescription = document.querySelector('meta[name="description"]');
    if (metaDescription) metaDescription.setAttribute('content', product.short + ' Shop ' + product.name + ' at Ashcollection for ' + A.money(product.price) + '.');

    function currentColor() {
      return product.colors[state.colorIndex] || product.colors[0];
    }

    function renderGallery() {
      const color = currentColor();
      const images = color.images;
      const safeIndex = Math.min(state.imageIndex, images.length - 1);
      state.imageIndex = safeIndex;
      const src = images[safeIndex];
      gallery.classList.toggle('has-thumbs', images.length > 1);
      gallery.innerHTML = [
        '<div class="gallery-main">',
        '  ' + A.picture(src, { alt: product.name + ' in ' + color.name + ' \u2014 view ' + (safeIndex + 1), sizes: '(min-width: 900px) 50vw, 100vw', eager: true, fetchPriority: 'high', className: 'gallery-main__image' + galleryImageClass(src) }),
        images.length > 1 ? '  <button class="gallery-arrow gallery-arrow--prev" type="button" data-gallery-prev aria-label="Previous image">' + A.icons.arrowLeft + '</button>' : '',
        images.length > 1 ? '  <button class="gallery-arrow gallery-arrow--next" type="button" data-gallery-next aria-label="Next image">' + A.icons.arrowRight + '</button>' : '',
        images.length > 1 ? '  <span class="gallery-counter" aria-live="polite">0' + (safeIndex + 1) + ' / 0' + images.length + '</span>' : '',
        '</div>',
        images.length > 1 ? '<div class="gallery-thumbs">' + images.map(function (image, index) {
          return '<button class="gallery-thumb' + (index === safeIndex ? ' is-active' : '') + '" type="button" data-gallery-thumb="' + index + '" aria-label="View image ' + (index + 1) + ' of ' + images.length + '" aria-current="' + (index === safeIndex) + '">' + A.picture(image, { alt: '', sizes: '70px', className: galleryImageClass(image).trim() }) + '</button>';
        }).join('') + '</div>' : ''
      ].join('');
    }

    function colorButtonsMarkup() {
      if (product.colors.length < 2) return '';
      return product.colors.map(function (color, index) {
        return '<button type="button" class="color-swatch' + (index === state.colorIndex ? ' is-active' : '') + '" data-pdp-color="' + index + '" style="--swatch:' + color.hex + '" aria-label="' + A.escapeHtml(color.name) + '" aria-pressed="' + (index === state.colorIndex) + '"><span></span></button>';
      }).join('');
    }

    function infoMarkup() {
      const color = currentColor();
      return [
        '<div class="pdp-topline"><span class="eyebrow">' + A.escapeHtml(A.categoryLabel(product.category)) + '</span>' + (product.badge ? '<span class="badge ' + (product.badge === 'NEW' ? 'badge--new' : '') + '">' + A.escapeHtml(product.badge) + '</span>' : '') + '</div>',
        '<h1 class="pdp-title">' + A.escapeHtml(product.name) + '</h1>',
        Number(product.rating) > 0 ? '<p class="pdp-rating" aria-label="Rated ' + Number(product.rating).toFixed(1) + ' out of 5 from ' + product.reviews + ' reviews"><span class="pdp-star" aria-hidden="true">\u2605</span> ' + Number(product.rating).toFixed(1) + ' <span>(' + product.reviews + ' reviews)</span></p>' : '',
        '<div class="pdp-price"><strong>' + A.money(product.price) + '</strong>' + (A.discountPct(product) ? '<span class="mrp">' + A.money(product.mrp) + '</span><span class="discount">' + A.discountPct(product) + '% OFF</span>' : '') + '</div>',
        product.variants.some(function (v) { return v.stock > 0; }) ? '' : '<p class="tax-note">Out of stock</p>',
        '<p class="pdp-short">' + A.escapeHtml(product.short) + '</p>',
        '<form class="pdp-form" id="pdpForm" novalidate>',
        '  <div class="option-block">',
        '    <p class="option-label">Colour <span data-pdp-color-name>' + A.escapeHtml(color.name) + '</span></p>',
        product.colors.length > 1 ? '<div class="color-swatches">' + colorButtonsMarkup() + '</div>' : '<div class="single-color"><span class="single-color__chip" style="--swatch:' + color.hex + '"></span><span>' + A.escapeHtml(color.name) + '</span></div>',
        '  </div>',
        '  <div class="option-block size-block" data-size-block>',
        '    <div class="option-head"><p class="option-label">Select size</p><button class="text-link" type="button" data-modal="size-guide">SIZE GUIDE</button></div>',
        '    <div class="size-grid">' + product.sizes.map(function (size) {
          return '<button type="button" class="size-btn" data-pdp-size="' + A.escapeHtml(size) + '" aria-pressed="false"' + (A.availableStock(product, size, color.name) ? '' : ' disabled') + '>' + A.escapeHtml(size) + '</button>';
        }).join('') + '</div>',
        '    <p class="field-error" data-size-error hidden>Select a size to add this piece to your bag.</p>',
        '  </div>',
        '  <div class="purchase-row">',
        '    <div class="qty-control" role="group" aria-label="Quantity">',
        '      <button type="button" class="qty-btn" data-pdp-qty="-1" aria-label="Decrease quantity">' + A.icons.minus + '</button>',
        '      <span class="qty-value" data-qty-value aria-live="polite">1</span>',
        '      <button type="button" class="qty-btn" data-pdp-qty="1" aria-label="Increase quantity">' + A.icons.plus + '</button>',
        '    </div>',
        '    <button class="btn btn--dark" type="submit">ADD TO BAG</button>',
        '  </div>',

        '  <button class="pdp-save" type="button" data-wishlist="' + product.id + '" aria-pressed="' + A.isWishlisted(product.id) + '">' + A.icons.heart + '<span data-wishlist-label>' + (A.isWishlisted(product.id) ? 'SAVED TO WISHLIST' : 'SAVE TO WISHLIST') + '</span></button>',
        '</form>',
        '<div class="pdp-details">',
        '  <h2>THE DETAILS</h2>',
        '  <p>' + A.escapeHtml(product.description) + '</p>',
        '  <div class="pdp-accordions">',
        '    <details open><summary>Fabric &amp; fit</summary><div class="accordion-body"><p><strong>Fabric:</strong> ' + A.escapeHtml(product.fabric) + '</p><p><strong>Fit:</strong> ' + A.escapeHtml(product.fit) + '</p></div></details>',
        '    <details><summary>Care</summary><div class="accordion-body"><p>' + A.escapeHtml(product.care) + '</p></div></details>',
        '    <details><summary>Delivery &amp; returns</summary><div class="accordion-body"><p>Shipping and return information is awaiting confirmation from the store.</p></div></details>',
        '  </div>',
        '</div>'
      ].join('');
    }

    function showSizeError() {
      const block = $('[data-size-block]', info);
      const error = $('[data-size-error]', info);
      if (block) block.classList.add('has-error');
      if (error) error.hidden = false;
      const firstSize = $('[data-pdp-size]', info);
      if (firstSize) firstSize.focus();
      A.showToast('Please select a size to continue.');
    }

    function addSelection(buyNow) {
      if (!state.size) {
        showSizeError();
        return;
      }
      const color = currentColor();
      A.addToCart(product.id, state.size, color.name, state.qty);
      if (buyNow) { A.showToast('Checkout is currently unavailable.'); return; }
      A.showToast(product.name + ' added to your bag.', { href: 'cart.html', label: 'VIEW BAG' });
    }

    renderGallery();
    info.innerHTML = infoMarkup();
    view.hidden = false;
    A.updateWishlistButtons();

    gallery.addEventListener('click', function (event) {
      const thumb = event.target.closest('[data-gallery-thumb]');
      if (thumb) {
        state.imageIndex = parseInt(thumb.getAttribute('data-gallery-thumb'), 10) || 0;
        renderGallery();
        return;
      }
      const images = currentColor().images;
      if (event.target.closest('[data-gallery-prev]')) {
        state.imageIndex = (state.imageIndex - 1 + images.length) % images.length;
        renderGallery();
      }
      if (event.target.closest('[data-gallery-next]')) {
        state.imageIndex = (state.imageIndex + 1) % images.length;
        renderGallery();
      }
    });

    info.addEventListener('click', function (event) {
      const colorButton = event.target.closest('[data-pdp-color]');
      if (colorButton) {
        state.colorIndex = parseInt(colorButton.getAttribute('data-pdp-color'), 10) || 0;
        state.imageIndex = 0;
        state.size = null;
        state.qty = 1;
        info.innerHTML = infoMarkup();
        const selected = $('[data-pdp-color="' + state.colorIndex + '"]', info);
        if (selected) selected.focus();
        const colorLabel = $('[data-pdp-color-name]', info);
        if (colorLabel) colorLabel.textContent = currentColor().name;
        renderGallery();
        return;
      }
      const sizeButton = event.target.closest('[data-pdp-size]');
      if (sizeButton) {
        state.size = sizeButton.getAttribute('data-pdp-size');
        state.qty = 1;
        $$('[data-pdp-size]', info).forEach(function (button) {
          const active = button === sizeButton;
          button.classList.toggle('is-active', active);
          button.setAttribute('aria-pressed', String(active));
        });
        const block = $('[data-size-block]', info);
        const error = $('[data-size-error]', info);
        if (block) block.classList.remove('has-error');
        if (error) error.hidden = true;
        return;
      }
      const qtyButton = event.target.closest('[data-pdp-qty]');
      if (qtyButton) {
        const delta = parseInt(qtyButton.getAttribute('data-pdp-qty'), 10) || 0;
        const stock = state.size ? A.availableStock(product, state.size, currentColor().name) : 1;
        state.qty = A.clamp(state.qty + delta, 1, Math.max(1, Math.min(A.maxQty, stock)));
        const qtyValue = $('[data-qty-value]', info);
        if (qtyValue) qtyValue.textContent = String(state.qty);
        return;
      }
      if (event.target.closest('[data-buy-now]')) {
        addSelection(true);
      }
    });

    info.addEventListener('submit', function (event) {
      if (event.target.id === 'pdpForm') {
        event.preventDefault();
        addSelection(false);
        return;
      }
      if (event.target.id === 'pincodeForm') {
        event.preventDefault();
        const input = $('#pincodeInput', event.target);
        const message = $('#pinMessage', event.target);
        if (!input || !message) return;
        const pin = input.value.replace(/\D/g, '');
        input.value = pin;
        if (!/^[1-9]\d{5}$/.test(pin)) {
          message.textContent = 'Enter a valid 6-digit PIN code.';
          message.className = 'pin-message is-error';
          input.setAttribute('aria-invalid', 'true');
        } else {
          message.textContent = 'Delivery available to ' + pin + ' \u00B7 estimated 3\u20135 business days.';
          message.className = 'pin-message is-success';
          input.removeAttribute('aria-invalid');
        }
      }
    });

    info.addEventListener('input', function (event) {
      if (event.target.id === 'pincodeInput') {
        const message = $('#pinMessage', info);
        if (message) {
          message.textContent = '';
          message.className = 'pin-message';
        }
        event.target.removeAttribute('aria-invalid');
      }
    });

    if (related) {
      const others = A.products.filter(function (item) { return item.id !== product.id; });
      const same = others.filter(function (item) { return item.category === product.category; }).sort(function (a, b) { return a.featuredRank - b.featuredRank; });
      const rest = others.filter(function (item) { return item.category !== product.category; }).sort(function (a, b) { return a.featuredRank - b.featuredRank; });
      A.renderProductGrid(related, same.concat(rest).slice(0, 4));
    }
  }

  A.initHome = initHome;
  A.initShop = initShop;
  A.initProduct = initProduct;

  A.ready(function () {
    const page = document.body.getAttribute('data-page');
    if (page === 'home') initHome();
    if (page === 'shop') initShop();
    if (page === 'product') initProduct();
    A.endBoot();
  });
})();

/* Ashcollection — overlays: modal, quick add, search and the mobile menu. */
(function () {
  'use strict';

  const A = window.ASH;
  if (!A) return;
  const $ = A.$;
  const $$ = A.$$;

  let modalEl = null;
  let modalPanel = null;
  let modalContent = null;
  let modalTitle = null;
  let modalEyebrow = null;
  let modalTrigger = null;
  let searchEl = null;
  let searchInput = null;
  let searchResults = null;
  let searchSummary = null;
  let searchViewAll = null;
  let searchTimer = null;
  let searchReturnFocus = null;
  let menuEl = null;
  let menuReturnFocus = null;

  function getFocusable(container) {
    return $$('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])', container)
      .filter(function (node) { return node.getClientRects().length > 0; });
  }

  function trapFocus(container, event) {
    if (!container) return;
    const focusable = getFocusable(container);
    if (!focusable.length) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey) {
      if (document.activeElement === first || !container.contains(document.activeElement)) {
        event.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !container.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    }
  }

  function updateOverlayLock() {
    const locked = Boolean(
      (modalEl && !modalEl.hidden) ||
      (searchEl && !searchEl.hidden) ||
      (menuEl && !menuEl.hidden)
    );
    document.body.classList.toggle('overlay-open', locked);
  }

  function ensureModal() {
    if (modalEl) return modalEl;
    modalEl = document.createElement('div');
    modalEl.id = 'ashModal';
    modalEl.className = 'modal';
    modalEl.hidden = true;
    modalEl.innerHTML = [
      '<div class="modal__backdrop" data-close-modal></div>',
      '<div class="modal__panel" role="dialog" aria-modal="true" aria-labelledby="ashModalTitle" tabindex="-1">',
      '  <button class="icon-btn modal__close" type="button" data-close-modal aria-label="Close dialog">' + A.icons.close + '</button>',
      '  <p class="eyebrow modal__eyebrow" data-modal-eyebrow hidden></p>',
      '  <h2 class="modal__title" id="ashModalTitle" data-modal-title></h2>',
      '  <div class="modal__content" data-modal-content></div>',
      '</div>'
    ].join('');
    document.body.appendChild(modalEl);
    modalPanel = $('.modal__panel', modalEl);
    modalContent = $('[data-modal-content]', modalEl);
    modalTitle = $('[data-modal-title]', modalEl);
    modalEyebrow = $('[data-modal-eyebrow]', modalEl);
    return modalEl;
  }

  function openModal(options) {
    const settings = options || {};
    ensureModal();
    const alreadyOpen = !modalEl.hidden;
    if (!alreadyOpen) modalTrigger = settings.trigger || document.activeElement;
    modalTitle.textContent = settings.title || '';
    modalEyebrow.textContent = settings.eyebrow || '';
    modalEyebrow.hidden = !settings.eyebrow;
    modalContent.innerHTML = settings.content || '';
    modalEl.hidden = false;
    updateOverlayLock();
    window.requestAnimationFrame(function () {
      modalPanel.focus({ preventScroll: true });
    });
    return modalContent;
  }

  function closeModal(restoreFocus) {
    if (!modalEl || modalEl.hidden) return;
    modalEl.hidden = true;
    modalContent.innerHTML = '';
    modalPanel.scrollTop = 0;
    updateOverlayLock();
    if (restoreFocus !== false && modalTrigger && document.contains(modalTrigger) && modalTrigger.getClientRects().length) {
      modalTrigger.focus({ preventScroll: true });
    }
    modalTrigger = null;
  }

  function isModalOpen() {
    return Boolean(modalEl && !modalEl.hidden);
  }

  function quickAddMarkup(product) {
    const multipleColors = product.colors.length > 1;
    const color = product.colors[0];
    const discount = A.discountPct(product);
    const colorMarkup = multipleColors
      ? '<div class="option-block"><p class="option-label">Colour <span data-quick-color-name>' + A.escapeHtml(color.name) + '</span></p><div class="color-swatches">' +
        product.colors.map(function (option, index) {
          return '<button type="button" class="color-swatch' + (index === 0 ? ' is-active' : '') + '" data-quick-color="' + A.escapeHtml(option.name) + '" style="--swatch:' + option.hex + '" aria-label="' + A.escapeHtml(option.name) + '" aria-pressed="' + (index === 0) + '"><span></span></button>';
        }).join('') + '</div></div>'
      : '<p class="quick-add__color">Colour: <strong>' + A.escapeHtml(color.name) + '</strong></p>';
    return [
      '<div class="quick-add">',
      '  <a class="quick-add__media" href="product.html?id=' + encodeURIComponent(product.id) + '" aria-label="View ' + A.escapeHtml(product.name) + '" data-quick-media>' + A.picture(color.images[0], { alt: product.name + ' in ' + color.name, sizes: '(min-width: 641px) 260px, 90vw' }) + '</a>',
      '  <div class="quick-add__body">',
      '    <p class="eyebrow">' + A.escapeHtml(A.categoryLabel(product.category)) + '</p>',
      '    <h3 class="quick-add__name">' + A.escapeHtml(product.name) + '</h3>',
      '    <div class="quick-add__price"><strong>' + A.money(product.price) + '</strong><span class="mrp">' + A.money(product.mrp) + '</span><span class="discount">' + discount + '% off</span></div>',
      colorMarkup,
      '    <div class="option-block">',
      '      <p class="option-label">Select size</p>',
      '      <div class="size-grid size-grid--compact">',
      product.sizes.map(function (size) {
        return '<button type="button" class="size-btn" data-quick-size="' + A.escapeHtml(size) + '" aria-pressed="false"' + (A.availableStock(product, size, color.name) ? '' : ' disabled') + '>' + A.escapeHtml(size) + '</button>';
      }).join(''),
      '      </div>',
      '      <p class="field-error" data-quick-error hidden>Please select a size to continue.</p>',
      '    </div>',
      '    <button type="button" class="btn btn--dark btn--block" data-quick-submit>ADD TO BAG \u00B7 ' + A.money(product.price) + '</button>',
      '    <a class="quick-add__link" href="product.html?id=' + encodeURIComponent(product.id) + '">VIEW FULL DETAILS <span aria-hidden="true">\u2192</span></a>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function openQuickAdd(id, trigger) {
    const product = A.getProduct(id);
    if (!product) return null;
    const state = { color: product.colors[0], size: null };
    const content = openModal({
      eyebrow: A.categoryLabel(product.category),
      title: 'Quick Add',
      content: quickAddMarkup(product),
      trigger: trigger
    });
    if (!content) return null;
    const media = $('[data-quick-media]', content);
    const colorName = $('[data-quick-color-name]', content);
    const error = $('[data-quick-error]', content);

    content.addEventListener('click', function (event) {
      const colorButton = event.target.closest('[data-quick-color]');
      if (colorButton) {
        const nextColor = product.colors.find(function (option) { return option.name === colorButton.getAttribute('data-quick-color'); });
        if (nextColor) {
          state.color = nextColor;
          state.size = null;
          $$('[data-quick-size]', content).forEach(function (button) {
            button.disabled = !A.availableStock(product, button.dataset.quickSize, nextColor.name);
            button.classList.remove('is-active');
            button.setAttribute('aria-pressed', 'false');
          });
          if (media) media.innerHTML = A.picture(nextColor.images[0], { alt: product.name + ' in ' + nextColor.name, sizes: '(min-width: 641px) 260px, 90vw' });
          if (colorName) colorName.textContent = nextColor.name;
          $$('[data-quick-color]', content).forEach(function (button) {
            const active = button === colorButton;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', String(active));
          });
        }
        return;
      }
      const sizeButton = event.target.closest('[data-quick-size]');
      if (sizeButton) {
        state.size = sizeButton.getAttribute('data-quick-size');
        $$('[data-quick-size]', content).forEach(function (button) {
          const active = button === sizeButton;
          button.classList.toggle('is-active', active);
          button.setAttribute('aria-pressed', String(active));
        });
        error.hidden = true;
        return;
      }
      if (event.target.closest('[data-quick-submit]')) {
        if (!state.size) {
          error.hidden = false;
          const firstSize = $('[data-quick-size]', content);
          if (firstSize) firstSize.focus();
          A.showToast('Select a size to continue.');
          return;
        }
        A.addToCart(product.id, state.size, state.color.name, 1);
        closeModal();
        A.showToast(product.name + ' added to your bag.', { href: 'cart.html', label: 'VIEW BAG' });
      }
    });
    return content;
  }

  function ensureSearch() {
    if (searchEl) return searchEl;
    searchEl = document.createElement('div');
    searchEl.id = 'ashSearch';
    searchEl.className = 'search-overlay';
    searchEl.hidden = true;
    searchEl.setAttribute('role', 'dialog');
    searchEl.setAttribute('aria-modal', 'true');
    searchEl.setAttribute('aria-labelledby', 'ashSearchHeading');
    searchEl.innerHTML = [
      '<div class="search-top">',
      '  <div class="search-top__inner">',
      '    <a class="brand search-brand" href="index.html" aria-label="Ashcollection home">' + A.brandSvg + '</a>',
      '    <form class="search-form" id="ashSearchForm" role="search">',
      '      <span class="search-form__icon">' + A.icons.search + '</span>',
      '      <label class="sr-only" for="ashSearchInput">Search Ashcollection</label>',
      '      <input id="ashSearchInput" type="search" name="q" placeholder="Search tees, shirts, cargos..." autocomplete="off" spellcheck="false">',
      '      <button class="search-submit" type="submit">SEARCH</button>',
      '    </form>',
      '    <button class="icon-btn search-close" type="button" data-close-search aria-label="Close search">' + A.icons.close + '</button>',
      '  </div>',
      '</div>',
      '<div class="search-body">',
      '  <div class="search-body__inner">',
      '    <div class="search-intro">',
      '      <p class="eyebrow">SEARCH ASHCOLLECTION</p>',
      '      <h2 id="ashSearchHeading">FIND YOUR NEXT FAVOURITE<span class="accent">.</span></h2>',
      '    </div>',
      '    <div class="search-trending">',
      '      <span class="eyebrow">TRENDING</span>',
      '      <div class="search-chips">',
      ['Graphic tee', 'White tee', 'Cargo pants', 'Shirts'].map(function (term) {
        return '<button type="button" class="chip" data-search-suggestion="' + term + '">' + term + '</button>';
      }).join(''),
      '      </div>',
      '    </div>',
      '    <p class="search-summary" id="ashSearchSummary" aria-live="polite"></p>',
      '    <div class="search-results" id="ashSearchResults"></div>',
      '    <a class="search-viewall" id="ashSearchViewAll" href="shop.html" hidden>VIEW ALL RESULTS ' + A.icons.arrow + '</a>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(searchEl);
    searchInput = $('#ashSearchInput', searchEl);
    searchResults = $('#ashSearchResults', searchEl);
    searchSummary = $('#ashSearchSummary', searchEl);
    searchViewAll = $('#ashSearchViewAll', searchEl);

    $('#ashSearchForm', searchEl).addEventListener('submit', function (event) {
      event.preventDefault();
      const query = searchInput.value.trim();
      if (!query) {
        searchInput.focus();
        return;
      }
      window.location.href = 'shop.html?q=' + encodeURIComponent(query);
    });

    searchInput.addEventListener('input', function () {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(function () { renderSearch(searchInput.value.trim()); }, 120);
    });

    searchEl.addEventListener('click', function (event) {
      const suggestion = event.target.closest('[data-search-suggestion]');
      if (suggestion) {
        searchInput.value = suggestion.getAttribute('data-search-suggestion');
        renderSearch(searchInput.value);
        searchInput.focus();
      }
    });
    return searchEl;
  }

  function findProducts(query) {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    return A.products.filter(function (product) {
      const haystack = [
        product.name,
          (product.variants || []).map(function (variant) { return variant.sku; }).join(' '),
        A.categoryLabel(product.category),
        product.short,
        product.keywords.join(' '),
        product.colors.map(function (color) { return color.name; }).join(' ')
      ].join(' ').toLowerCase();
      return terms.every(function (term) { return haystack.indexOf(term) > -1; });
    }).sort(function (a, b) { return a.featuredRank - b.featuredRank; });
  }

  function searchResultCard(product) {
    const color = product.colors[0];
    return [
      '<a class="search-result" href="product.html?id=' + encodeURIComponent(product.id) + '">',
      '  <span class="search-result__media">' + A.picture(color.images[0], { alt: '', sizes: '72px' }) + '</span>',
      '  <span class="search-result__body">',
      '    <span class="search-result__cat">' + A.escapeHtml(A.categoryLabel(product.category)) + '</span>',
      '    <span class="search-result__name">' + A.escapeHtml(product.name) + '</span>',
      '    <span class="search-result__price">' + A.money(product.price) + '</span>',
      '  </span>',
      '  <span class="search-result__arrow" aria-hidden="true">\u2192</span>',
      '</a>'
    ].join('');
  }

  function renderSearch(query) {
    if (!searchResults) return;
    const term = query || '';
    if (!term) {
      const popular = A.products.slice().sort(function (a, b) { return a.featuredRank - b.featuredRank; }).slice(0, 4);
      searchSummary.textContent = 'EXPLORE THE COLLECTION';
      searchResults.innerHTML = popular.map(searchResultCard).join('');
      searchViewAll.hidden = true;
      return;
    }
    const matches = findProducts(term);
    searchSummary.textContent = matches.length
      ? matches.length + (matches.length === 1 ? ' RESULT' : ' RESULTS') + ' FOR \u201C' + term.toUpperCase() + '\u201D'
      : 'NO RESULTS FOR \u201C' + term.toUpperCase() + '\u201D';
    searchResults.innerHTML = matches.length
      ? matches.slice(0, 6).map(searchResultCard).join('')
      : '<div class="search-empty"><p>Nothing matched that search.</p><p class="search-empty__hint">Try \u201Ctee\u201D, \u201Ccargo\u201D or \u201Cshirt\u201D.</p></div>';
    searchViewAll.hidden = matches.length === 0;
    searchViewAll.href = 'shop.html?q=' + encodeURIComponent(term);
    searchViewAll.innerHTML = 'VIEW ALL ' + matches.length + (matches.length === 1 ? ' RESULT' : ' RESULTS') + ' ' + A.icons.arrow;
  }

  function openSearch(trigger) {
    ensureSearch();
    if (menuEl && !menuEl.hidden) closeMobileMenu(false);
    searchReturnFocus = trigger || document.activeElement;
    searchEl.hidden = false;
    $$('[data-open-search]').forEach(function (button) { button.setAttribute('aria-expanded', 'true'); });
    searchInput.value = '';
    renderSearch('');
    updateOverlayLock();
    searchInput.focus({ preventScroll: true });
    window.requestAnimationFrame(function () {
      if (document.activeElement !== searchInput) searchInput.focus({ preventScroll: true });
    });
  }

  function closeSearch(restoreFocus) {
    if (!searchEl || searchEl.hidden) return;
    searchEl.hidden = true;
    $$('[data-open-search]').forEach(function (button) { button.setAttribute('aria-expanded', 'false'); });
    updateOverlayLock();
    if (restoreFocus !== false && searchReturnFocus && document.contains(searchReturnFocus) && searchReturnFocus.getClientRects().length) {
      searchReturnFocus.focus({ preventScroll: true });
    }
    searchReturnFocus = null;
  }

  function isSearchOpen() {
    return Boolean(searchEl && !searchEl.hidden);
  }

  function buildMobileMenu() {
    if (menuEl) return menuEl;
    const sourceLinks = $$('.main-nav a');
    const links = sourceLinks.map(function (link) {
      return '<a href="' + link.getAttribute('href') + '" data-nav="' + (link.getAttribute('data-nav') || '') + '">' +
        '<span>' + link.textContent.trim() + '</span><span aria-hidden="true">\u2192</span></a>';
    }).join('');
    menuEl = document.createElement('div');
    menuEl.id = 'ashMobileMenu';
    menuEl.className = 'mobile-menu';
    menuEl.hidden = true;
    menuEl.setAttribute('role', 'dialog');
    menuEl.setAttribute('aria-modal', 'true');
    menuEl.setAttribute('aria-labelledby', 'ashMobileMenuTitle');
    menuEl.innerHTML = [
      '<div class="mobile-menu__head">',
      '  <a class="brand" href="index.html" aria-label="Ashcollection home">' + A.brandSvg + '</a>',
      '  <button class="icon-btn" type="button" data-close-menu aria-label="Close menu">' + A.icons.close + '</button>',
      '</div>',
      '<div class="mobile-menu__scroll">',
      '  <p class="eyebrow" id="ashMobileMenuTitle">MENU</p>',
      '  <nav class="mobile-menu__nav" aria-label="Mobile navigation">' + links + '</nav>',
      '  <div class="mobile-menu__foot">',
      '    <button class="mobile-menu__action" type="button" data-open-search aria-expanded="false" aria-haspopup="dialog">' + A.icons.search + '<span>Search</span></button>',
      '    <button class="mobile-menu__action" type="button" data-modal="account">' + A.icons.user + '<span data-account-label="menu">Sign in</span></button>',
      '    <button class="mobile-menu__action" type="button" data-modal="contact"><span>Contact</span></button>',
      '    <button class="mobile-menu__action" type="button" data-open-wishlist aria-haspopup="dialog">' + A.icons.heart + '<span>Wishlist</span><span class="mobile-menu__count" data-menu-wishlist-count>0</span></button>',
      '    <a class="mobile-menu__action" href="cart.html" data-cart-link>' + A.icons.bag + '<span>Bag</span><span class="mobile-menu__count" data-menu-cart-count>0</span></a>',
      '  </div>',
      '  <p class="mobile-menu__note">India delivery · 3-day return request window</p>',
      '</div>'
    ].join('');
    document.body.appendChild(menuEl);
    A.updateHeaderCounts();
    syncNavActive();
    return menuEl;
  }

  function openMobileMenu(trigger) {
    buildMobileMenu();
    menuReturnFocus = trigger || document.activeElement;
    menuEl.hidden = false;
    $$('[data-menu-toggle]').forEach(function (button) { button.setAttribute('aria-expanded', 'true'); });
    updateOverlayLock();
    window.requestAnimationFrame(function () {
      const closeButton = $('[data-close-menu]', menuEl);
      if (closeButton) closeButton.focus({ preventScroll: true });
    });
  }

  function closeMobileMenu(restoreFocus) {
    if (!menuEl || menuEl.hidden) return;
    menuEl.hidden = true;
    $$('[data-menu-toggle]').forEach(function (button) { button.setAttribute('aria-expanded', 'false'); });
    updateOverlayLock();
    if (restoreFocus !== false && menuReturnFocus && document.contains(menuReturnFocus) && menuReturnFocus.getClientRects().length) {
      menuReturnFocus.focus({ preventScroll: true });
    }
    menuReturnFocus = null;
  }

  function isMobileMenuOpen() {
    return Boolean(menuEl && !menuEl.hidden);
  }

  function computeActiveNav() {
    const page = document.body.getAttribute('data-page');
    const params = new URLSearchParams(window.location.search);
    if (page === 'home') return 'home';
    if (page === 'shop') {
      const category = params.get('category');
      if (category === 'tshirts' || category === 'shirts' || category === 'bottomwear') return category;
      if (params.get('sort') === 'newest') return 'new';
      return 'shop';
    }
    if (page === 'product') return 'shop';
    return '';
  }

  const setActiveNav = A.setActiveNav;

  function syncNavActive() {
    setActiveNav(computeActiveNav());
  }

  function initMobileMenu() {
    buildMobileMenu();
    syncNavActive();
  }

  A.ensureModal = ensureModal;
  A.openModal = openModal;
  A.closeModal = closeModal;
  A.isModalOpen = isModalOpen;
  A.openQuickAdd = openQuickAdd;
  A.openSearch = openSearch;
  A.closeSearch = closeSearch;
  A.isSearchOpen = isSearchOpen;
  A.openMobileMenu = openMobileMenu;
  A.closeMobileMenu = closeMobileMenu;
  A.isMobileMenuOpen = isMobileMenuOpen;
  A.initMobileMenu = initMobileMenu;
  A.syncNavActive = syncNavActive;
  A.setActiveNav = setActiveNav;
  A.updateOverlayLock = updateOverlayLock;
  A.trapFocus = trapFocus;
  A.getFocusable = getFocusable;
  A.getModalPanel = function () { return modalPanel; };
  A.getSearchElement = function () { return searchEl; };
  A.getMobileMenuElement = function () { return menuEl; };
})();

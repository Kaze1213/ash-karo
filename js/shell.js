/* Ashcollection — page shell: offer slider, account and wishlist panels, global actions and newsletter. */
(function () {
  'use strict';

  const A = window.ASH;
  if (!A) return;
  const $ = A.$;
  const $$ = A.$$;
  const EMAIL = 'hello@ashcollection.in';

  function savedProductsMarkup() {
    const saved = A.getWishlist().map(A.getProduct).filter(Boolean);
    if (!saved.length) {
      return '<p class="modal-muted">Nothing saved yet. Tap the heart on any piece to keep it here.</p>';
    }
    return '<div class="account-saved">' + saved.map(function (product) {
      const color = product.colors[0];
      return [
        '<a class="account-saved__item" href="product.html?id=' + encodeURIComponent(product.id) + '">',
        '  <span class="account-saved__media">' + A.picture(color.images[0], { alt: '', sizes: '58px' }) + '</span>',
        '  <span class="account-saved__body"><strong>' + A.escapeHtml(product.name) + '</strong><span>' + A.categoryLabel(product.category) + ' \u00B7 ' + A.money(product.price) + '</span></span>',
        '  <span class="account-saved__arrow" aria-hidden="true">\u2192</span>',
        '</a>'
      ].join('');
    }).join('') + '</div>';
  }

  function openAccountModal(trigger) {
    const savedCount = A.getWishlist().length;
    const newsletterHref = $('#newsletter') ? '#newsletter' : 'index.html#newsletter';
    A.openModal({
      eyebrow: 'YOUR ASHCOLLECTION',
      title: 'INSIDER ACCOUNT',
      trigger: trigger,
      content: [
        '<p class="modal-lead">Your saved pieces and newsletter preferences, kept privately on this device.</p>',
        '<div class="account-head"><span class="eyebrow">SAVED PIECES</span><span class="account-count">' + savedCount + '</span></div>',
        savedProductsMarkup(),
        '<div class="modal-actions">',
        savedCount ? '  <button class="btn btn--dark" type="button" data-open-wishlist>OPEN WISHLIST</button>' : '',
        '  <a class="btn ' + (savedCount ? 'btn--light' : 'btn--dark') + '" href="shop.html">SHOP THE COLLECTION</a>',
        '  <a class="btn btn--light" href="' + newsletterHref + '">JOIN THE LIST</a>',
        '</div>',
        '<p class="modal-note">This is a demo storefront. Sign-in, order history and saved addresses are not connected. Saved pieces stay in this browser.</p>'
      ].join('')
    });
  }

  function wishlistTitle() {
    const count = A.getWishlist().length;
    return count ? 'YOUR WISHLIST (' + count + ')' : 'YOUR WISHLIST.';
  }

  function wishlistModalContent() {
    const saved = A.getWishlist().map(A.getProduct).filter(Boolean);
    const newsletterHref = $('#newsletter') ? '#newsletter' : 'index.html#newsletter';
    const list = saved.length
      ? '<div class="account-saved">' + saved.map(function (product) {
        const color = product.colors[0];
        return [
          '<div class="wishlist-item">',
          '  <a class="wishlist-item__link" href="product.html?id=' + encodeURIComponent(product.id) + '">',
          '    <span class="wishlist-item__media">' + A.picture(color.images[0], { alt: '', sizes: '58px' }) + '</span>',
          '    <span class="wishlist-item__body"><strong>' + A.escapeHtml(product.name) + '</strong><span>' + A.categoryLabel(product.category) + ' \u00B7 ' + A.money(product.price) + '</span></span>',
          '  </a>',
          '  <button class="wishlist-item__remove" type="button" data-wishlist-remove="' + product.id + '" aria-label="Remove ' + A.escapeHtml(product.name) + ' from wishlist">' + A.icons.close + '</button>',
          '</div>'
        ].join('');
      }).join('') + '</div>'
      : '<p class="modal-muted">Your wishlist is empty. Tap the heart on any piece to keep it here for later.</p>';
    return [
      list,
      '<div class="modal-actions">',
      '  <a class="btn btn--dark" href="shop.html">SHOP THE COLLECTION</a>',
      '  <a class="btn btn--light" href="' + newsletterHref + '">JOIN THE LIST</a>',
      '</div>',
      '<p class="modal-note">Saved pieces stay in this browser on this device.</p>'
    ].join('');
  }

  function openWishlistModal(trigger) {
    A.openModal({
      eyebrow: 'SAVED PIECES',
      title: wishlistTitle(),
      content: wishlistModalContent(),
      trigger: trigger
    });
  }

  function refreshWishlistModal() {
    if (!A.isModalOpen()) return;
    const content = $('[data-modal-content]');
    const title = $('[data-modal-title]');
    if (!content || !title) return;
    title.textContent = wishlistTitle();
    content.innerHTML = wishlistModalContent();
    const nextTarget = $('[data-wishlist-remove]', content) || $('[data-open-wishlist]', content) || $('a,button', content);
    if (nextTarget) nextTarget.focus({ preventScroll: true });
    else if (A.getModalPanel()) A.getModalPanel().focus({ preventScroll: true });
  }

  const sizeGuide = [
    '<div class="modal-copy">',
    '<p>Our tops are cut relaxed and our bottoms sit at a comfortable mid-rise. If you are between sizes, take the smaller size for a cleaner fit or the larger size for a roomier, boxier look.</p>',
    '<div class="table-wrap"><table class="size-table"><caption>Tops (inches)</caption><thead><tr><th>Size</th><th>Chest</th><th>Length</th><th>Shoulder</th></tr></thead><tbody>',
    '<tr><td>S</td><td>38</td><td>26.5</td><td>17</td></tr>',
    '<tr><td>M</td><td>40</td><td>27</td><td>17.5</td></tr>',
    '<tr><td>L</td><td>42</td><td>27.5</td><td>18</td></tr>',
    '<tr><td>XL</td><td>44</td><td>28</td><td>18.5</td></tr>',
    '<tr><td>XXL</td><td>46</td><td>28.5</td><td>19</td></tr>',
    '</tbody></table></div>',
    '<div class="table-wrap"><table class="size-table"><caption>Bottoms (inches)</caption><thead><tr><th>Size</th><th>Waist</th><th>Hip</th><th>Inseam</th></tr></thead><tbody>',
    '<tr><td>S</td><td>28\u201329</td><td>36\u201337</td><td>30</td></tr>',
    '<tr><td>M</td><td>30\u201331</td><td>38\u201339</td><td>30.5</td></tr>',
    '<tr><td>L</td><td>32\u201333</td><td>40\u201341</td><td>31</td></tr>',
    '<tr><td>XL</td><td>34\u201335</td><td>42\u201343</td><td>31.5</td></tr>',
    '<tr><td>XXL</td><td>36\u201337</td><td>44\u201345</td><td>32</td></tr>',
    '</tbody></table></div>',
    '<p class="modal-note">Measurements are approximate. Still unsure? Write to <a href="mailto:' + EMAIL + '">' + EMAIL + '</a>.</p>',
    '</div>'
  ].join('');

  const accountInfo = {
    'size-guide': {
      eyebrow: 'SIZE & FIT',
      title: 'FIND YOUR FIT.',
      content: sizeGuide
    },
    'shipping-returns': {
      eyebrow: 'THE FINE PRINT',
      title: 'SHIPPING & RETURNS.',
      content: [
        '<div class="modal-copy">',
        '<h3>Shipping</h3>',
        '<p>Free shipping on orders above \u20B9999. Orders below that are charged a flat \u20B979. Orders are dispatched in 1\u20132 business days and usually arrive in 3\u20135 business days across India.</p>',
        '<h3>Returns</h3>',
        '<p>Changed your mind? Unworn pieces with tags intact can be returned within 7 days of delivery. Start a return by writing to <a href="mailto:' + EMAIL + '">' + EMAIL + '</a>.</p>',
        '<h3>Demo store</h3>',
        '<p>This storefront is a design preview. No real payment is collected and no order will be shipped.</p>',
        '<div class="modal-actions"><button class="btn btn--dark" type="button" data-close-modal>GOT IT</button></div>',
        '</div>'
      ].join('')
    },
    'track-order': {
      eyebrow: 'ORDER STATUS',
      title: 'TRACK YOUR ORDER.',
      content: [
        '<div class="modal-copy">',
        '<p>Order tracking is not connected in this demo storefront. Every checkout on Ashcollection is a demonstration, so there is no parcel on its way.</p>',
        '<p class="modal-note">You can still explore the catalogue, save pieces and try the complete demo checkout flow.</p>',
        '<div class="modal-actions"><a class="btn btn--dark" href="shop.html">CONTINUE SHOPPING</a><button class="btn btn--light" type="button" data-close-modal>CLOSE</button></div>',
        '</div>'
      ].join('')
    },
    contact: {
      eyebrow: 'HERE TO HELP',
      title: 'TALK TO ASHCOLLECTION.',
      content: [
        '<div class="modal-copy">',
        '<p>Questions about fit, fabric or an order? Write to us and we will get back within one business day.</p>',
        '<p class="contact-email"><a href="mailto:' + EMAIL + '">' + EMAIL + '</a></p>',
        '<p class="modal-note">Customer care hours: Monday\u2013Saturday, 10am\u20136pm IST.</p>',
        '<div class="modal-actions"><a class="btn btn--dark" href="mailto:' + EMAIL + '">EMAIL US</a><button class="btn btn--light" type="button" data-close-modal>CLOSE</button></div>',
        '</div>'
      ].join('')
    },
    faqs: {
      eyebrow: 'GOOD TO KNOW',
      title: 'FAQS.',
      content: [
        '<div class="modal-copy faq-list">',
        '<details open><summary>How do Ashcollection pieces fit?</summary><p>Most tees are relaxed or oversized by design. Shirts are cut with room to layer. Check the size guide for exact measurements.</p></details>',
        '<details><summary>How much is shipping?</summary><p>Shipping is free on orders above \u20B9999. Below that, a flat \u20B979 applies.</p></details>',
        '<details><summary>Can I return an item?</summary><p>Yes. Unworn pieces with tags can be returned within 7 days. See Shipping &amp; Returns for details.</p></details>',
        '<details><summary>Is this a real store?</summary><p>This is a frontend design preview. Checkout is a demonstration only and no payment is taken.</p></details>',
        '</div>'
      ].join('')
    },
    privacy: {
      eyebrow: 'LEGAL',
      title: 'PRIVACY POLICY.',
      content: [
        '<div class="modal-copy">',
        '<p>This demo site keeps your bag, saved pieces and newsletter email in your own browser storage. Nothing is sent to a server.</p>',
        '<p>We do not use analytics, advertising trackers or third-party cookies. Clearing your browser data removes everything this demo has stored.</p>',
        '<p class="modal-note">This is sample copy for a frontend demonstration.</p>',
        '<div class="modal-actions"><button class="btn btn--dark" type="button" data-close-modal>CLOSE</button></div>',
        '</div>'
      ].join('')
    },
    terms: {
      eyebrow: 'LEGAL',
      title: 'TERMS OF USE.',
      content: [
        '<div class="modal-copy">',
        '<p>Ashcollection is a concept storefront built for demonstration purposes. Product names, prices, photography and brand copy are sample content.</p>',
        '<p>Placing a demo order does not create a real purchase, charge a payment method or schedule a delivery. No warranty or commercial commitment is made.</p>',
        '<div class="modal-actions"><button class="btn btn--dark" type="button" data-close-modal>CLOSE</button></div>',
        '</div>'
      ].join('')
    }
  };

  function openInfoModal(name, trigger) {
    let info = accountInfo[name];
    if (!info) return;
    if (name === 'track-order') {
      const lastOrder = A.readSession(A.keys.lastOrder, null);
      if (lastOrder && lastOrder.id) {
        info = {
          eyebrow: info.eyebrow,
          title: info.title,
          content: info.content.replace('<div class="modal-copy">', '<div class="modal-copy"><p>Your latest demo order is <strong>' + A.escapeHtml(lastOrder.id) + '</strong>. It was placed on ' + new Date(lastOrder.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) + '.</p>')
        };
      }
    }
    A.openModal({ eyebrow: info.eyebrow, title: info.title, content: info.content, trigger: trigger });
  }

  function initNewsletter() {
    $$('[data-newsletter-form]').forEach(function (form) {
      const input = $('input[type="email"]', form);
      const error = $('[data-newsletter-error]', form) || $('[data-newsletter-error]');
      const success = $('[data-newsletter-success]') || $('[data-newsletter-success]', form.parentElement);
      if (!input) return;
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        const email = input.value.trim();
        const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
        if (!valid) {
          if (error) {
            error.textContent = 'Enter a valid email address to join the list.';
            error.hidden = false;
          }
          input.setAttribute('aria-invalid', 'true');
          input.focus();
          return;
        }
        input.removeAttribute('aria-invalid');
        if (error) error.hidden = true;
        A.writeLocal(A.keys.newsletter, { email: email, joinedAt: new Date().toISOString() });
        form.hidden = true;
        if (success) {
          success.hidden = false;
          success.setAttribute('tabindex', '-1');
          success.focus({ preventScroll: true });
        }
        A.showToast('You are on the Ashcollection list.');
      });
      input.addEventListener('input', function () {
        input.removeAttribute('aria-invalid');
        if (error) error.hidden = true;
      });
    });
  }

  function initHeader() {
    const header = $('.site-header');
    if (!header) return;
    const onScroll = function () {
      header.classList.toggle('is-scrolled', window.scrollY > 6);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  /* Homepage offer slider — dependency-free, pauses for hover, focus and hidden tabs. */
  function initOfferSlider() {
    const slider = $('[data-offer-slider]');
    if (!slider) return;
    const track = $('[data-offer-track]', slider);
    const slides = $$('.offer-slide', slider);
    if (!track || slides.length < 2) return;
    const dots = $$('[data-offer-dot]', slider);
    const toggle = $('[data-offer-toggle]', slider);
    const live = $('[data-offer-live]', slider);
    const INTERVAL = 4500;
    let index = 0;
    let timer = null;
    let userPaused = Boolean(A.reducedMotion);
    let hovering = false;
    let focused = false;
    let tabHidden = document.hidden;
    let pointerStart = null;

    if (A.reducedMotion) slider.classList.add('is-reduced');

    function stopTimer() {
      if (timer) {
        window.clearInterval(timer);
        timer = null;
      }
    }

    function shouldRun() {
      return !userPaused && !hovering && !focused && !tabHidden && !A.reducedMotion;
    }

    function schedule() {
      stopTimer();
      if (shouldRun()) {
        timer = window.setInterval(function () { go(index + 1, false); }, INTERVAL);
      }
    }

    function go(nextIndex, fromUser) {
      index = (nextIndex + slides.length) % slides.length;
      track.style.transform = 'translate3d(' + (-index * 100) + '%, 0, 0)';
      slides.forEach(function (slide, i) {
        const active = i === index;
        slide.setAttribute('aria-hidden', String(!active));
        if (active) slide.removeAttribute('inert');
        else slide.setAttribute('inert', '');
        $$('a, button', slide).forEach(function (node) {
          if (active) node.removeAttribute('tabindex');
          else node.setAttribute('tabindex', '-1');
        });
      });
      dots.forEach(function (dot, i) {
        dot.setAttribute('aria-current', i === index ? 'true' : 'false');
      });
      if (fromUser && live) {
        live.textContent = 'Offer ' + (index + 1) + ' of ' + slides.length + ': ' + slides[index].textContent.trim();
      }
    }

    function syncToggle() {
      slider.classList.toggle('is-paused', userPaused);
      if (toggle) {
        toggle.setAttribute('aria-label', userPaused ? 'Play offer slideshow' : 'Pause offer slideshow');
        toggle.setAttribute('aria-pressed', String(userPaused));
      }
    }

    slider.addEventListener('click', function (event) {
      if (event.target.closest('[data-offer-prev]')) {
        go(index - 1, true);
        schedule();
        return;
      }
      if (event.target.closest('[data-offer-next]')) {
        go(index + 1, true);
        schedule();
        return;
      }
      const dot = event.target.closest('[data-offer-dot]');
      if (dot) {
        const next = parseInt(dot.getAttribute('data-offer-dot'), 10) || 0;
        go(next, true);
        schedule();
        return;
      }
      if (event.target.closest('[data-offer-toggle]')) {
        userPaused = !userPaused;
        syncToggle();
        schedule();
      }
    });

    slider.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        go(index - 1, true);
        schedule();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        go(index + 1, true);
        schedule();
      }
    });

    slider.addEventListener('mouseenter', function () {
      hovering = true;
      schedule();
    });
    slider.addEventListener('mouseleave', function () {
      hovering = false;
      schedule();
    });
    slider.addEventListener('focusin', function () {
      focused = true;
      schedule();
    });
    slider.addEventListener('focusout', function (event) {
      if (!slider.contains(event.relatedTarget)) {
        focused = false;
        schedule();
      }
    });

    const viewport = $('.offer-slider__viewport', slider) || slider;
    viewport.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse') return;
      pointerStart = { x: event.clientX, y: event.clientY };
    });
    viewport.addEventListener('pointerup', function (event) {
      if (!pointerStart) return;
      const dx = event.clientX - pointerStart.x;
      const dy = event.clientY - pointerStart.y;
      pointerStart = null;
      if (Math.abs(dx) < 42 || Math.abs(dx) < Math.abs(dy)) return;
      go(dx < 0 ? index + 1 : index - 1, true);
      schedule();
    });
    viewport.addEventListener('pointercancel', function () { pointerStart = null; });

    document.addEventListener('visibilitychange', function () {
      tabHidden = document.hidden;
      schedule();
    });

    syncToggle();
    go(0, false);
    schedule();
  }

  function initShell() {
    A.updateHeaderCounts();
    A.updateWishlistButtons();
    A.initMobileMenu();
    A.syncNavActive();
    initHeader();
    initNewsletter();
    initOfferSlider();
    $$('[data-year]').forEach(function (node) { node.textContent = String(new Date().getFullYear()); });
    $$('[data-menu-toggle]').forEach(function (button) {
      if (!button.hasAttribute('aria-expanded')) button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-controls', 'ashMobileMenu');
    });
    $$('[data-open-search]').forEach(function (button) {
      if (!button.hasAttribute('aria-expanded')) button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-haspopup', 'dialog');
    });
  }

  document.addEventListener('click', function (event) {
    if (event.target.closest('[data-close-modal]')) {
      event.preventDefault();
      A.closeModal();
      return;
    }
    if (event.target.closest('[data-close-search]')) {
      event.preventDefault();
      A.closeSearch();
      return;
    }
    if (event.target.closest('[data-close-menu]')) {
      event.preventDefault();
      A.closeMobileMenu();
      return;
    }

    const menuToggle = event.target.closest('[data-menu-toggle]');
    if (menuToggle) {
      event.preventDefault();
      if (A.isMobileMenuOpen()) A.closeMobileMenu();
      else A.openMobileMenu(menuToggle);
      return;
    }

    const searchTrigger = event.target.closest('[data-open-search]');
    if (searchTrigger) {
      event.preventDefault();
      const headerSearch = $('.site-header [data-open-search]');
      const inMenu = Boolean(searchTrigger.closest('#ashMobileMenu'));
      if (A.isMobileMenuOpen()) A.closeMobileMenu(false);
      A.openSearch(inMenu ? headerSearch : searchTrigger);
      return;
    }

    const wishlistRemove = event.target.closest('[data-wishlist-remove]');
    if (wishlistRemove) {
      event.preventDefault();
      A.toggleWishlist(wishlistRemove.getAttribute('data-wishlist-remove'));
      refreshWishlistModal();
      return;
    }

    const wishlistOpen = event.target.closest('[data-open-wishlist]');
    if (wishlistOpen) {
      event.preventDefault();
      const inMenu = Boolean(wishlistOpen.closest('#ashMobileMenu'));
      const headerWishlist = $('.site-header [data-open-wishlist]');
      if (A.isMobileMenuOpen()) A.closeMobileMenu(false);
      if (A.isModalOpen()) {
        const content = $('[data-modal-eyebrow]');
        const title = $('[data-modal-title]');
        const body = $('[data-modal-content]');
        if (content) {
          content.textContent = 'SAVED PIECES';
          content.hidden = false;
        }
        if (title) title.textContent = wishlistTitle();
        if (body) body.innerHTML = wishlistModalContent();
        const focusTarget = $('[data-wishlist-remove]', body) || $('a,button', body);
        if (focusTarget) focusTarget.focus({ preventScroll: true });
      } else {
        openWishlistModal(inMenu ? (headerWishlist || $('.site-header [data-menu-toggle]')) : wishlistOpen);
      }
      return;
    }

    const modalTrigger = event.target.closest('[data-modal]');
    if (modalTrigger) {
      event.preventDefault();
      const name = modalTrigger.getAttribute('data-modal');
      const inMenu = Boolean(modalTrigger.closest('#ashMobileMenu'));
      const headerAccount = $('.site-header [data-modal="account"]');
      if (A.isMobileMenuOpen()) A.closeMobileMenu(false);
      const restore = inMenu ? (headerAccount || $('.site-header [data-menu-toggle]')) : modalTrigger;
      if (name === 'account') openAccountModal(restore);
      else openInfoModal(name, restore);
      return;
    }

    const wishlistTrigger = event.target.closest('[data-wishlist]');
    if (wishlistTrigger) {
      event.preventDefault();
      A.toggleWishlist(wishlistTrigger.getAttribute('data-wishlist'));
      return;
    }

    const quickAddTrigger = event.target.closest('[data-quick-add]');
    if (quickAddTrigger) {
      event.preventDefault();
      A.openQuickAdd(quickAddTrigger.getAttribute('data-quick-add'), quickAddTrigger);
      return;
    }

    const backToTop = event.target.closest('[data-back-to-top]');
    if (backToTop) {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: A.reducedMotion ? 'auto' : 'smooth' });
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      if (A.isModalOpen()) {
        event.preventDefault();
        A.closeModal();
      } else if (A.isSearchOpen()) {
        event.preventDefault();
        A.closeSearch();
      } else if (A.isMobileMenuOpen()) {
        event.preventDefault();
        A.closeMobileMenu();
      }
      return;
    }
    if (event.key === 'Tab') {
      if (A.isModalOpen()) A.trapFocus(A.getModalPanel(), event);
      else if (A.isSearchOpen()) A.trapFocus(A.getSearchElement(), event);
      else if (A.isMobileMenuOpen()) A.trapFocus(A.getMobileMenuElement(), event);
      return;
    }
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    const editing = ['INPUT', 'TEXTAREA', 'SELECT'].indexOf(tag) > -1 || (document.activeElement && document.activeElement.isContentEditable);
    if (event.key === '/' && !editing && !A.isModalOpen() && !A.isSearchOpen() && !A.isMobileMenuOpen()) {
      event.preventDefault();
      A.openSearch($('.site-header [data-open-search]'));
    }
  });

  A.initShell = initShell;
  A.openAccountModal = openAccountModal;
  A.openWishlistModal = openWishlistModal;
  A.openInfoModal = openInfoModal;
  A.initOfferSlider = initOfferSlider;

  A.ready(initShell);
})();

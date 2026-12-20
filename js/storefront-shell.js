/* Storefront interactions for the published catalogue. */
(function () {
  'use strict';
  const A = window.ASH;
  const $ = A.$;
  function wishlist(trigger) {
    const products = A.getWishlist().map(A.getProduct).filter(Boolean);
    const content = products.length ? products.map(function (p) {
      return '<div class="wishlist-item"><a class="wishlist-item__link" href="product.html?id=' + encodeURIComponent(p.id) + '">' +
        '<span class="wishlist-item__media">' + A.picture(p.colors[0].images[0]) + '</span>' +
        '<span class="wishlist-item__body"><strong>' + A.escapeHtml(p.name) + '</strong><span>' + A.money(p.price) + '</span></span></a>' +
        '<button type="button" class="wishlist-item__remove" data-remove-saved="' + A.escapeHtml(p.id) + '" aria-label="Remove saved product">' + A.icons.close + '</button></div>';
    }).join('') : '<p>Your wishlist is empty. Save a piece using its heart button.</p>';
    A.openModal({ title: 'Your wishlist', eyebrow: 'Saved pieces', content: content + '<p><a href="shop.html">Shop the collection</a></p>', trigger: trigger });
    const body = $('[data-modal-content]');
    body.onclick = function (event) {
      const remove = event.target.closest('[data-remove-saved]');
      if (remove) { A.toggleWishlist(remove.dataset.removeSaved); wishlist(trigger); }
    };
  }
  function information(name, trigger) {
    const messages = {
      account: ['Account', 'Customer accounts are currently unavailable. You can save pieces in this browser.'],
      'size-guide': ['Size guide', 'Product measurements will appear here when the store provides a size chart.'],
      contact: ['Contact ASH', 'Support contact details have not been configured.'],
      'shipping-returns': ['Shipping & returns', 'Delivery is within India. Return requests must be made within 3 days of delivery. Eligibility and return shipping details will be confirmed before launch.'],
      'track-order': ['Track order', 'Live tracking is not connected. Local preview orders can be tracked on the tracking page.'],
      faqs: ['Frequently asked questions', 'Store information will be available here when configured.'],
      privacy: ['Privacy policy', 'The store has not published its privacy policy.'],
      terms: ['Terms of use', 'The store has not published its terms.']
    };
    const info = messages[name] || ['Store information', 'Information is not yet available.'];
    A.openModal({ title: info[0], content: '<p>' + A.escapeHtml(info[1]) + '</p>' + (name === 'track-order' ? '<p><a href="track.html">Open order tracking</a></p>' : ''), trigger: trigger });
  }
  A.ready(function () {
    A.updateHeaderCounts();
    A.updateWishlistButtons();
    A.initMobileMenu();
    A.syncNavActive();
    document.addEventListener('click', function (event) {
      const target = event.target;
      const menu = target.closest('[data-menu-toggle]');
      const close = target.closest('[data-close-menu]');
      const search = target.closest('[data-open-search]');
      const saved = target.closest('[data-open-wishlist]');
      const modal = target.closest('[data-modal]');
      const heart = target.closest('[data-wishlist]');
      const quick = target.closest('[data-quick-add]');
      if (quick) { A.openQuickAdd(quick.dataset.quickAdd, quick); return; }
      if (menu) { A.isMobileMenuOpen() ? A.closeMobileMenu() : A.openMobileMenu(menu); return; }
      if (close) { A.closeMobileMenu(); return; }
      if (search || saved || modal) {
        event.preventDefault();
        if (A.isMobileMenuOpen()) A.closeMobileMenu(false);
        if (search) A.openSearch(search);
        else if (saved) wishlist(saved);
        else information(modal.dataset.modal, modal);
        return;
      }
      if (target.closest('[data-close-modal]') || target.id === 'ashModal') { A.closeModal(); return; }
      if (target.closest('[data-close-search]')) { A.closeSearch(); return; }
      if (heart) {
        event.preventDefault();
        A.toggleWishlist(heart.dataset.wishlist);
      }
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        if (A.isModalOpen()) A.closeModal();
        else if (A.isSearchOpen()) A.closeSearch();
        else if (A.isMobileMenuOpen()) A.closeMobileMenu();
      }
      if (event.key === 'Tab') {
        if (A.isModalOpen()) A.trapFocus(A.getModalPanel(), event);
        else if (A.isSearchOpen()) A.trapFocus(A.getSearchElement(), event);
        else if (A.isMobileMenuOpen()) A.trapFocus(A.getMobileMenuElement(), event);
      }
    });
    A.endBoot();
  });
})();

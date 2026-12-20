/* Ashcollection — bag page. Frontend only. */
(function () {
  'use strict';

  const A = window.ASH;
  if (!A) return;
  const $ = A.$;

  function cartLineMarkup(item) {
    const product = item.product;
    const lineMrp = item.lineMrp > item.lineTotal
      ? '<span>' + A.money(item.lineMrp) + '</span>'
      : '';
    return [
      '<article class="cart-line" data-cart-line="' + item.index + '">',
      '  <a class="cart-line__media" href="product.html?id=' + encodeURIComponent(product.id) + '" aria-label="View ' + A.escapeHtml(product.name) + '">',
      '    ' + A.picture(item.image, { alt: product.name + ' in ' + item.color, sizes: '98px' }),
      '  </a>',
      '  <div class="cart-line__info">',
      '    <p class="cart-line__cat">' + A.escapeHtml(A.categoryLabel(product.category)) + '</p>',
      '    <h2 class="cart-line__name"><a href="product.html?id=' + encodeURIComponent(product.id) + '">' + A.escapeHtml(product.name) + '</a></h2>',
      '    <p class="cart-line__meta"><span>Colour: ' + A.escapeHtml(item.color) + '</span><span>Size: ' + A.escapeHtml(item.size) + '</span></p>',
      '    <button class="cart-line__remove" type="button" data-cart-remove="' + item.index + '">Remove</button>',
      '  </div>',
      '  <div class="cart-line__side">',
      '    <div class="qty-control cart-line__qty" role="group" aria-label="Quantity for ' + A.escapeHtml(product.name) + '">',
      '      <button class="qty-btn" type="button" data-cart-qty="-1" data-index="' + item.index + '" aria-label="Decrease quantity for ' + A.escapeHtml(product.name) + '"' + (item.qty <= 1 ? ' disabled' : '') + '>' + A.icons.minus + '</button>',
      '      <span class="qty-value" aria-live="polite">' + item.qty + '</span>',
      '      <button class="qty-btn" type="button" data-cart-qty="1" data-index="' + item.index + '" aria-label="Increase quantity for ' + A.escapeHtml(product.name) + '"' + (item.qty >= A.maxQty ? ' disabled' : '') + '>' + A.icons.plus + '</button>',
      '    </div>',
      '    <div class="cart-line__price"><strong>' + A.money(item.lineTotal) + '</strong>' + lineMrp + '</div>',
      '  </div>',
      '</article>'
    ].join('');
  }

  function updateSummary(details) {
    const map = {
      '#summarySubtotal': A.money(details.subtotal),
      '#summaryShipping': details.shipping === 0 ? 'FREE' : A.money(details.shipping),
      '#summaryTotal': A.money(details.total),
      '#summarySavings': A.money(details.savings),
      '#cartCountLabel': String(details.quantity)
    };
    Object.keys(map).forEach(function (selector) {
      const node = $(selector);
      if (node) node.textContent = map[selector];
    });
    const savingsRow = $('#summarySavingsRow');
    if (savingsRow) savingsRow.hidden = details.savings <= 0;
    const totalNode = $('#summaryTotal');
    if (totalNode) totalNode.textContent = A.money(details.total);
    const freeText = $('#freeShippingText');
    const freeBar = $('#freeShippingBar');
    const freeWrap = $('#freeShippingMeter');
    if (freeWrap) freeWrap.hidden = details.items.length === 0;
    if (freeText) {
      if (details.remainingForFreeShipping <= 0) {
        freeText.textContent = 'Your order ships free.';
      } else {
        freeText.textContent = 'You are ' + A.money(details.remainingForFreeShipping) + ' away from free shipping.';
      }
    }
    if (freeBar) {
      const percent = Math.min(100, Math.round((details.subtotal / A.freeShippingAt) * 100));
      freeBar.style.width = percent + '%';
    }
    const countLabel = $('#cartItemWord');
    if (countLabel) countLabel.textContent = details.quantity === 1 ? 'item' : 'items';
  }

  function renderRecommendations() {
    const section = $('#cartRecommend');
    const grid = $('#cartRecommendGrid');
    if (!grid) return;
    const cartIds = A.getCart().map(function (item) { return item.id; });
    const picks = A.products
      .filter(function (product) { return cartIds.indexOf(product.id) === -1; })
      .sort(function (a, b) { return a.featuredRank - b.featuredRank; })
      .slice(0, 4);
    if (!picks.length) {
      if (section) section.hidden = true;
      return;
    }
    if (section) section.hidden = false;
    A.renderProductGrid(grid, picks);
  }

  function render() {
    const itemsRoot = $('#cartItems');
    const layout = $('#cartLayout');
    const empty = $('#cartEmpty');
    if (!itemsRoot || !layout || !empty) return;
    const details = A.getCartDetails();
    updateSummary(details);

    if (!details.items.length) {
      layout.hidden = true;
      empty.hidden = false;
      itemsRoot.innerHTML = '';
      document.title = 'Your bag \u2014 Ashcollection';
      return;
    }

    itemsRoot.innerHTML = details.items.map(cartLineMarkup).join('');
    layout.hidden = false;
    empty.hidden = true;
    document.title = 'Your bag (' + details.quantity + ') \u2014 Ashcollection';
  }

  function initCart() {
    if (window.ASH_PREVIEW_ENABLED) {
      const checkout = $('#previewCheckout');
      const unavailable = $('#checkoutUnavailable');
      if (checkout) checkout.hidden = false;
      if (unavailable) unavailable.textContent = 'Local preview checkout only. No payment will be collected.';
    }
    const itemsRoot = $('#cartItems');
    const layout = $('#cartLayout');
    const empty = $('#cartEmpty');
    if (!itemsRoot || !layout || !empty) return;

    itemsRoot.addEventListener('click', function (event) {
      const qtyButton = event.target.closest('[data-cart-qty]');
      if (qtyButton) {
        const index = parseInt(qtyButton.getAttribute('data-index'), 10);
        const delta = parseInt(qtyButton.getAttribute('data-cart-qty'), 10);
        if (!Number.isNaN(index) && delta) A.updateCartQty(index, delta);
        return;
      }

      const removeButton = event.target.closest('[data-cart-remove]');
      if (removeButton) {
        const index = parseInt(removeButton.getAttribute('data-cart-remove'), 10);
        if (!Number.isNaN(index) && A.removeCartItem(index)) {
          A.showToast('Removed from your bag.');
        }
      }
    });

    document.addEventListener('ash:cart-changed', function () {
      render();
      renderRecommendations();
    });

    render();
    renderRecommendations();
  }

  A.ready(function () {
    const page = document.body.getAttribute('data-page');
    if (page === 'cart') initCart();
    A.endBoot();
  });
})();

/* Ashcollection — demo checkout. No payment, no backend. */
(function () {
  'use strict';

  const A = window.ASH;
  if (!A) return;
  const $ = A.$;
  const $$ = A.$$;

  const fields = [
    {
      name: 'fullName',
      label: 'Full name',
      validate: function (value) {
        return value.trim().length >= 2 ? '' : 'Enter your full name.';
      }
    },
    {
      name: 'mobile',
      label: 'Mobile number',
      validate: function (value) {
        return /^[6-9]\d{9}$/.test(value.replace(/\D/g, '')) ? '' : 'Enter a valid 10-digit Indian mobile number.';
      }
    },
    {
      name: 'address',
      label: 'Address',
      validate: function (value) {
        return value.trim().length >= 8 ? '' : 'Enter your full address, including house and street.';
      }
    },
    {
      name: 'city',
      label: 'City',
      validate: function (value) {
        return value.trim().length >= 2 ? '' : 'Enter your city.';
      }
    },
    {
      name: 'pincode',
      label: 'PIN code',
      validate: function (value) {
        return /^[1-9]\d{5}$/.test(value.replace(/\D/g, '')) ? '' : 'Enter a valid 6-digit PIN code.';
      }
    }
  ];

  function itemMarkup(item) {
    return [
      '<div class="checkout-item">',
      '  <div class="checkout-item__media">',
      '    ' + A.picture(item.image, { alt: '', sizes: '54px' }),
      '    <span class="checkout-item__qty">' + item.qty + '</span>',
      '  </div>',
      '  <div class="checkout-item__info">',
      '    <strong>' + A.escapeHtml(item.product.name) + '</strong>',
      '    <span>' + A.escapeHtml(item.color) + ' / ' + A.escapeHtml(item.size) + '</span>',
      '  </div>',
      '  <span class="checkout-item__price">' + A.money(item.lineTotal) + '</span>',
      '</div>'
    ].join('');
  }

  function fillSummary(prefix, details) {
    const items = $('#' + prefix + 'Items');
    if (items) items.innerHTML = details.items.map(itemMarkup).join('');
    const map = {
      ['#' + prefix + 'Subtotal']: A.money(details.subtotal),
      ['#' + prefix + 'Shipping']: details.shipping === 0 ? 'FREE' : A.money(details.shipping),
      ['#' + prefix + 'Total']: A.money(details.total),
      ['#' + prefix + 'Savings']: A.money(details.savings)
    };
    Object.keys(map).forEach(function (selector) {
      const node = $(selector);
      if (node) node.textContent = map[selector];
    });
    const savingsRow = $('#' + prefix + 'SavingsRow');
    if (savingsRow) savingsRow.hidden = details.savings <= 0;
    const freeText = $('#' + prefix + 'FreeText');
    const freeBar = $('#' + prefix + 'FreeBar');
    if (freeText) {
      freeText.textContent = details.remainingForFreeShipping <= 0
        ? 'This order ships free.'
        : 'Add ' + A.money(details.remainingForFreeShipping) + ' for free shipping.';
    }
    if (freeBar) {
      freeBar.style.width = Math.min(100, Math.round((details.subtotal / A.freeShippingAt) * 100)) + '%';
    }
  }

  function getField(name) {
    return $('[name="' + name + '"]', $('#checkoutForm'));
  }

  function errorNode(name) {
    return $('[data-error-for="' + name + '"]');
  }

  function setFieldError(field, message) {
    const input = getField(field.name);
    const error = errorNode(field.name);
    if (!input || !error) return;
    if (message) {
      error.textContent = message;
      error.hidden = false;
      input.setAttribute('aria-invalid', 'true');
    } else {
      error.textContent = '';
      error.hidden = true;
      input.removeAttribute('aria-invalid');
    }
  }

  function validateField(field, show) {
    const input = getField(field.name);
    if (!input) return true;
    const message = field.validate(input.value);
    if (show) setFieldError(field, message);
    return !message;
  }

  function validateForm() {
    let firstInvalid = null;
    fields.forEach(function (field) {
      const valid = validateField(field, true);
      if (!valid && !firstInvalid) firstInvalid = getField(field.name);
    });
    if (firstInvalid) {
      firstInvalid.focus({ preventScroll: false });
      const firstError = errorNode(firstInvalid.name);
      if (firstError && firstError.id) firstInvalid.setAttribute('aria-describedby', firstError.id);
      A.showToast('Check the highlighted details to continue.');
      return false;
    }
    return true;
  }

  function collectValues() {
    const values = {};
    fields.forEach(function (field) {
      const input = getField(field.name);
      if (input) values[field.name] = input.value.trim();
    });
    return values;
  }

  function saveDraft() {
    A.writeSession(A.keys.checkoutDraft, collectValues());
  }

  function restoreDraft() {
    const draft = A.readSession(A.keys.checkoutDraft, null);
    if (!draft || typeof draft !== 'object') return;
    fields.forEach(function (field) {
      const input = getField(field.name);
      if (input && typeof draft[field.name] === 'string') input.value = draft[field.name];
    });
  }

  function cleanDigits(input, maxLength) {
    input.value = input.value.replace(/\D/g, '').slice(0, maxLength);
  }

  function orderId() {
    const now = new Date();
    const date = String(now.getFullYear()).slice(2)
      + String(now.getMonth() + 1).padStart(2, '0')
      + String(now.getDate()).padStart(2, '0');
    return 'ASH-' + date + '-' + Math.floor(1000 + Math.random() * 9000);
  }

  function dateLabel(date) {
    return new Intl.DateTimeFormat('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short'
    }).format(date);
  }

  function deliveryWindow() {
    const from = new Date();
    const to = new Date();
    from.setDate(from.getDate() + 3);
    to.setDate(to.getDate() + 6);
    return dateLabel(from) + ' \u2013 ' + dateLabel(to);
  }

  function showSuccess(order) {
    const view = $('#checkoutView');
    const empty = $('#checkoutEmpty');
    const success = $('#orderSuccess');
    const pageHead = $('.page-head');
    if (!success) return;
    if (view) view.hidden = true;
    if (empty) empty.hidden = true;
    if (pageHead) pageHead.hidden = true;
    success.hidden = false;

    const set = function (selector, value) {
      const node = $(selector);
      if (node) node.textContent = value;
    };
    set('#successOrderNumber', order.id);
    set('#successThanks', 'Thanks, ' + order.customer.fullName.split(/\s+/)[0] + '.');
    set('#successDelivery', order.delivery);
    set('#successTotal', A.money(order.total));
    set('#successCustomer', order.customer.fullName);

    const items = $('#successItems');
    if (items) {
      items.innerHTML = order.items.map(function (item) {
        return [
          '<div class="checkout-item">',
          '  <div class="checkout-item__media">' + A.picture(item.image, { alt: '', sizes: '54px' }) + '<span class="checkout-item__qty">' + item.qty + '</span></div>',
          '  <div class="checkout-item__info"><strong>' + A.escapeHtml(item.name) + '</strong><span>' + A.escapeHtml(item.color) + ' / ' + A.escapeHtml(item.size) + '</span></div>',
          '  <span class="checkout-item__price">' + A.money(item.price * item.qty) + '</span>',
          '</div>'
        ].join('');
      }).join('');
    }

    set('#successSubtotal', A.money(order.subtotal));
    set('#successShipping', order.shipping === 0 ? 'FREE' : A.money(order.shipping));
    set('#successSavings', A.money(order.savings));
    const savingsRow = $('#successSavingsRow');
    if (savingsRow) savingsRow.hidden = order.savings <= 0;

    document.title = 'Demo order confirmed \u2014 Ashcollection';
    window.scrollTo({ top: 0, behavior: A.reducedMotion ? 'auto' : 'smooth' });
    const heading = $('#successHeading');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      window.setTimeout(function () { heading.focus({ preventScroll: true }); }, 120);
    }
  }

  function checkoutAccountMarkup(user) {
    if (!user) {
      return '<p>Have an Ashcollection account? Sign in to autofill your details.</p><button class="checkout-account__action" type="button" data-modal="account">SIGN IN</button>';
    }
    return '<p>Signed in as <strong>' + A.escapeHtml(user.name) + '</strong> \u00B7 your details autofill from your account.</p><button class="checkout-account__action" type="button" data-modal="account">MANAGE ACCOUNT</button>';
  }

  function initCheckout() {
    const view = $('#checkoutView');
    const form = $('#checkoutForm');
    const empty = $('#checkoutEmpty');
    const accountStrip = $('[data-checkout-account]');
    if (!view || !form) return;

    const details = A.getCartDetails();
    if (!details.items.length) {
      view.hidden = true;
      if (empty) empty.hidden = false;
      return;
    }

    view.hidden = false;
    if (empty) empty.hidden = true;
    fillSummary('checkout', details);
    const totalLabel = $('#placeOrderTotal');
    if (totalLabel) totalLabel.textContent = A.money(details.total);

    function renderCheckoutAccount() {
      if (!accountStrip) return;
      accountStrip.innerHTML = checkoutAccountMarkup(A.getCurrentUser());
      accountStrip.hidden = false;
    }

    function autofillFromAccount() {
      const user = A.getCurrentUser();
      if (!user) return;
      const profile = user.profile || {};
      const values = {
        fullName: user.name || '',
        mobile: user.mobile || profile.mobile || '',
        address: profile.address || '',
        city: profile.city || '',
        pincode: profile.pincode || ''
      };
      fields.forEach(function (field) {
        const input = getField(field.name);
        const value = values[field.name] || '';
        if (!input || !value || input.value.trim()) return;
        input.value = value;
        input.removeAttribute('aria-invalid');
        setFieldError(field, '');
      });
    }

    restoreDraft();
    autofillFromAccount();
    renderCheckoutAccount();
    document.addEventListener('ash:account-changed', function () {
      renderCheckoutAccount();
      autofillFromAccount();
    });

    fields.forEach(function (field) {
      const input = getField(field.name);
      if (!input) return;
      input.addEventListener('input', function () {
        if (field.name === 'mobile') cleanDigits(input, 10);
        if (field.name === 'pincode') cleanDigits(input, 6);
        if (input.getAttribute('aria-invalid') === 'true') {
          const message = field.validate(input.value);
          if (!message) setFieldError(field, '');
        }
        saveDraft();
      });
      input.addEventListener('blur', function () {
        if (input.value.trim()) validateField(field, true);
      });
    });

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (!validateForm()) return;

      const latest = A.getCartDetails();
      if (!latest.items.length) {
        view.hidden = true;
        if (empty) empty.hidden = false;
        return;
      }

      const customer = collectValues();
      const order = {
        id: orderId(),
        createdAt: new Date().toISOString(),
        delivery: deliveryWindow(),
        customer: customer,
        items: latest.items.map(function (item) {
          return {
            id: item.id,
            name: item.product.name,
            color: item.color,
            size: item.size,
            qty: item.qty,
            price: item.product.price,
            image: item.image
          };
        }),
        subtotal: latest.subtotal,
        shipping: latest.shipping,
        savings: latest.savings,
        total: latest.total
      };

      A.writeSession(A.keys.lastOrder, order);
      if (A.getCurrentUser()) {
        A.updateAccountProfile({
          mobile: customer.mobile,
          address: customer.address,
          city: customer.city,
          pincode: customer.pincode
        });
        A.addAccountOrder(order);
      }
      A.removeSession(A.keys.checkoutDraft);
      A.clearCart();
      showSuccess(order);
      A.showToast('Demo order placed \u2014 no payment was taken.');
    });
  }

  A.ready(function () {
    if (document.body.getAttribute('data-page') === 'checkout') initCheckout();
    A.endBoot();
  });
})();

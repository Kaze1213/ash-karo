/* Ashcollection — page shell: offer slider, account and wishlist panels, global actions and newsletter. */
(function () {
  'use strict';

  const A = window.ASH;
  if (!A) return;
  const $ = A.$;
  const $$ = A.$$;
  const EMAIL = 'hello@ashcollection.in';
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  let accountMode = 'signin';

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

  function firstName(user) {
    return (user && user.name ? user.name.trim().split(/\s+/)[0] : '') || 'there';
  }

  function formatDate(value) {
    const date = new Date(value);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function accountDashboardMarkup(user) {
    const savedCount = A.getWishlist().length;
    const orders = A.getAccountOrders();
    const memberSince = formatDate(user.createdAt);
    const initial = (user.name.trim().charAt(0) || 'A').toUpperCase();
    const meta = [];
    if (memberSince) meta.push('Member since ' + memberSince);
    if (user.mobile) meta.push(user.mobile);
    const ordersMarkup = orders.length ? [
      '<div class="account-head account-head--spaced"><span class="eyebrow">RECENT DEMO ORDERS</span><span class="account-count">' + orders.length + '</span></div>',
      '<div class="account-orders">',
      orders.slice(0, 3).map(function (order) {
        const count = (order.items || []).reduce(function (total, item) { return total + (Number(item.qty) || 0); }, 0);
        const date = formatDate(order.createdAt);
        return [
          '<div class="account-order">',
          '  <div class="account-order__body"><strong>' + A.escapeHtml(order.id || 'Demo order') + '</strong><span>' + (date ? A.escapeHtml(date) + ' \u00B7 ' : '') + count + (count === 1 ? ' item' : ' items') + '</span></div>',
          '  <strong class="account-order__total">' + A.money(order.total) + '</strong>',
          '</div>'
        ].join('');
      }).join(''),
      '</div>'
    ].join('') : '';
    return [
      '<div class="account-profile">',
      '  <span class="account-avatar" aria-hidden="true">' + A.escapeHtml(initial) + '</span>',
      '  <div class="account-profile__body">',
      '    <strong>' + A.escapeHtml(user.name) + '</strong>',
      '    <span>' + A.escapeHtml(user.email) + '</span>',
      meta.length ? '    <span class="account-profile__meta">' + A.escapeHtml(meta.join(' \u00B7 ')) + '</span>' : '',
      '  </div>',
      '</div>',
      '<div class="account-head"><span class="eyebrow">SAVED PIECES</span><span class="account-count">' + savedCount + '</span></div>',
      savedProductsMarkup(),
      ordersMarkup,
      '<div class="modal-actions">',
      savedCount ? '  <button class="btn btn--dark" type="button" data-open-wishlist>OPEN WISHLIST</button>' : '',
      '  <a class="btn ' + (savedCount ? 'btn--light' : 'btn--dark') + '" href="shop.html">SHOP THE COLLECTION</a>',
      '  <button class="btn btn--light" type="button" data-account-signout>SIGN OUT</button>',
      '</div>',
      '<p class="modal-note">Demo account: your details, saved pieces and order history stay only in this browser and are never sent to a server.</p>'
    ].join('');
  }

  function passwordFieldMarkup(options) {
    return [
      '<div class="field">',
      '  <label for="' + options.id + '">' + options.label + '</label>',
      '  <div class="password-field">',
      '    <input id="' + options.id + '" name="password" type="password" autocomplete="' + options.autocomplete + '" placeholder="' + options.placeholder + '" aria-describedby="' + options.errorId + (options.hintId ? ' ' + options.hintId : '') + '" required>',
      '    <button class="password-toggle" type="button" data-password-toggle aria-label="Show password" aria-pressed="false">SHOW</button>',
      '  </div>',
      options.hintId ? '  <p class="field__hint" id="' + options.hintId + '">' + options.hint + '</p>' : '',
      '  <p class="field__error" id="' + options.errorId + '" data-error-for="password" hidden></p>',
      '</div>'
    ].join('');
  }

  function signInFormMarkup() {
    return [
      '<form class="account-form" id="accountSignInForm" novalidate>',
      '  <p class="account-form__error" data-account-form-error role="alert" hidden></p>',
      '  <div class="field">',
      '    <label for="accountSignInEmail">Email address</label>',
      '    <input id="accountSignInEmail" name="email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" aria-describedby="accountSignInEmailError" required>',
      '    <p class="field__error" id="accountSignInEmailError" data-error-for="email" hidden></p>',
      '  </div>',
      passwordFieldMarkup({ id: 'accountSignInPassword', label: 'Password', autocomplete: 'current-password', placeholder: 'Your password', errorId: 'accountSignInPasswordError' }),
      '  <button class="btn btn--dark btn--block account-form__submit" type="submit">SIGN IN</button>',
      '</form>'
    ].join('');
  }

  function signUpFormMarkup() {
    return [
      '<form class="account-form" id="accountSignUpForm" novalidate>',
      '  <p class="account-form__error" data-account-form-error role="alert" hidden></p>',
      '  <div class="account-form__row">',
      '    <div class="field">',
      '      <label for="accountSignUpName">Full name</label>',
      '      <input id="accountSignUpName" name="name" type="text" autocomplete="name" placeholder="Your full name" aria-describedby="accountSignUpNameError" required>',
      '      <p class="field__error" id="accountSignUpNameError" data-error-for="name" hidden></p>',
      '    </div>',
      '    <div class="field">',
      '      <label for="accountSignUpMobile">Mobile number (optional)</label>',
      '      <input id="accountSignUpMobile" name="mobile" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="10" placeholder="10-digit mobile number" aria-describedby="accountSignUpMobileError">',
      '      <p class="field__error" id="accountSignUpMobileError" data-error-for="mobile" hidden></p>',
      '    </div>',
      '  </div>',
      '  <div class="field">',
      '    <label for="accountSignUpEmail">Email address</label>',
      '    <input id="accountSignUpEmail" name="email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" aria-describedby="accountSignUpEmailError" required>',
      '    <p class="field__error" id="accountSignUpEmailError" data-error-for="email" hidden></p>',
      '  </div>',
      passwordFieldMarkup({ id: 'accountSignUpPassword', label: 'Password', autocomplete: 'new-password', placeholder: 'Create a password', errorId: 'accountSignUpPasswordError', hintId: 'accountSignUpPasswordHint', hint: 'At least 8 characters.' }),
      '  <button class="btn btn--dark btn--block account-form__submit" type="submit">CREATE ACCOUNT</button>',
      '</form>'
    ].join('');
  }

  function accountAuthMarkup(mode) {
    const signingUp = mode === 'signup';
    const savedCount = A.getWishlist().length;
    return [
      '<p class="modal-lead">' + (signingUp
        ? 'Create a free demo account to keep your details, saved pieces and order history together in this browser.'
        : 'Welcome back. Sign in to keep your bag, wishlist and demo orders together in this browser.') + '</p>',
      '<div class="account-tabs" role="group" aria-label="Account options">',
      '  <button class="account-tab" type="button" data-account-tab="signin" aria-pressed="' + String(!signingUp) + '">SIGN IN</button>',
      '  <button class="account-tab" type="button" data-account-tab="signup" aria-pressed="' + String(signingUp) + '">CREATE ACCOUNT</button>',
      '</div>',
      signingUp ? signUpFormMarkup() : signInFormMarkup(),
      '<div class="account-saved-block">',
      '  <div class="account-head"><span class="eyebrow">SAVED ON THIS DEVICE</span><span class="account-count">' + savedCount + '</span></div>',
      savedProductsMarkup(),
      '  <div class="modal-actions">',
      savedCount ? '    <button class="btn btn--light" type="button" data-open-wishlist>OPEN WISHLIST</button>' : '',
      '    <a class="btn btn--light" href="shop.html">SHOP THE COLLECTION</a>',
      '  </div>',
      '</div>',
      '<p class="modal-note">Demo account: stored only in this browser and never sent to a server. No real orders or payments are created.</p>'
    ].join('');
  }

  function setModalHeading(title) {
    const eyebrow = $('[data-modal-eyebrow]');
    const heading = $('[data-modal-title]');
    if (eyebrow) {
      eyebrow.textContent = 'YOUR ASHCOLLECTION';
      eyebrow.hidden = false;
    }
    if (heading) heading.textContent = title;
  }

  function setAccountFieldError(form, name, message) {
    const input = $('[name="' + name + '"]', form);
    const error = $('[data-error-for="' + name + '"]', form);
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

  function setAccountFormError(form, message) {
    const box = $('[data-account-form-error]', form);
    if (!box) return;
    box.textContent = message || '';
    box.hidden = !message;
  }

  function setAccountBusy(form, busy) {
    const button = $('button[type="submit"]', form);
    if (!button) return;
    const signingUp = form.id === 'accountSignUpForm';
    button.disabled = busy;
    button.textContent = busy ? (signingUp ? 'CREATING ACCOUNT...' : 'SIGNING IN...') : (signingUp ? 'CREATE ACCOUNT' : 'SIGN IN');
  }

  function wirePasswordToggles(scope) {
    $$('[data-password-toggle]', scope).forEach(function (button) {
      button.addEventListener('click', function () {
        const wrapper = button.closest('.password-field');
        const input = wrapper ? $('input', wrapper) : null;
        if (!input) return;
        const reveal = input.type === 'password';
        input.type = reveal ? 'text' : 'password';
        button.textContent = reveal ? 'HIDE' : 'SHOW';
        button.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
        button.setAttribute('aria-pressed', String(reveal));
        input.focus({ preventScroll: true });
      });
    });
  }

  function wireAccountAuth(body, mode) {
    const form = $('.account-form', body);
    $$('[data-account-tab]', body).forEach(function (tab) {
      tab.addEventListener('click', function () {
        const next = tab.getAttribute('data-account-tab') === 'signup' ? 'signup' : 'signin';
        if (next === mode) return;
        accountMode = next;
        renderAccountModal({ mode: next, focusSelector: next === 'signup' ? '#accountSignUpName' : '#accountSignInEmail' });
      });
    });
    wirePasswordToggles(body);
    if (!form) return;

    form.addEventListener('input', function (event) {
      const target = event.target;
      if (!target || !target.name) return;
      if (target.name === 'mobile') target.value = target.value.replace(/\D/g, '').slice(0, 10);
      if (target.getAttribute('aria-invalid') === 'true') setAccountFieldError(form, target.name, '');
      setAccountFormError(form, '');
    });

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (mode === 'signup') {
        const nameInput = $('[name="name"]', form);
        const mobileInput = $('[name="mobile"]', form);
        const emailInput = $('[name="email"]', form);
        const passwordInput = $('[name="password"]', form);
        let firstInvalid = null;
        const name = nameInput.value.trim().replace(/\s+/g, ' ');
        const mobile = mobileInput.value.replace(/\D/g, '');
        const email = emailInput.value.trim();
        let error = '';
        if (name.length < 2) error = 'Enter your full name.';
        setAccountFieldError(form, 'name', error);
        if (error) firstInvalid = firstInvalid || nameInput;
        error = '';
        if (mobile && !/^[6-9]\d{9}$/.test(mobile)) error = 'Enter a valid 10-digit mobile number, or leave it blank.';
        setAccountFieldError(form, 'mobile', error);
        if (error) firstInvalid = firstInvalid || mobileInput;
        error = '';
        if (!email) error = 'Enter your email address.';
        else if (!EMAIL_PATTERN.test(email)) error = 'Enter a valid email address.';
        setAccountFieldError(form, 'email', error);
        if (error) firstInvalid = firstInvalid || emailInput;
        error = '';
        if (!passwordInput.value) error = 'Create a password.';
        else if (passwordInput.value.length < 8) error = 'Use at least 8 characters for your password.';
        setAccountFieldError(form, 'password', error);
        if (error) firstInvalid = firstInvalid || passwordInput;
        setAccountFormError(form, '');
        if (firstInvalid) {
          firstInvalid.focus();
          return;
        }
        setAccountBusy(form, true);
        A.signUp({ name: name, email: email, mobile: mobile, password: passwordInput.value }).then(function (result) {
          if (!result || !result.ok) {
            setAccountBusy(form, false);
            if (result && result.field && result.error) {
              setAccountFieldError(form, result.field, result.error);
              const field = $('[name="' + result.field + '"]', form);
              if (field) field.focus();
            } else {
              setAccountFormError(form, (result && result.error) || 'Could not create your account. Try again.');
            }
            return;
          }
          A.showToast('Welcome to Ashcollection, ' + firstName(result.user) + '.');
          renderAccountModal();
        });
        return;
      }

      const emailInput = $('[name="email"]', form);
      const passwordInput = $('[name="password"]', form);
      let firstInvalid = null;
      const email = emailInput.value.trim();
      let error = '';
      if (!email) error = 'Enter your email address.';
      else if (!EMAIL_PATTERN.test(email)) error = 'Enter a valid email address.';
      setAccountFieldError(form, 'email', error);
      if (error) firstInvalid = firstInvalid || emailInput;
      error = '';
      if (!passwordInput.value) error = 'Enter your password.';
      setAccountFieldError(form, 'password', error);
      if (error) firstInvalid = firstInvalid || passwordInput;
      setAccountFormError(form, '');
      if (firstInvalid) {
        firstInvalid.focus();
        return;
      }
      setAccountBusy(form, true);
      A.signIn({ email: email, password: passwordInput.value }).then(function (result) {
        if (!result || !result.ok) {
          setAccountBusy(form, false);
          if (result && result.field && result.error) {
            setAccountFieldError(form, result.field, result.error);
            const field = $('[name="' + result.field + '"]', form);
            if (field) field.focus();
          } else {
            setAccountFormError(form, (result && result.error) || 'Could not sign in. Try again.');
          }
          return;
        }
        A.showToast('Welcome back, ' + firstName(result.user) + '.');
        renderAccountModal();
      });
    });
  }

  function renderAccountModal(options) {
    const opts = options || {};
    const user = A.getCurrentUser();
    let title;
    let content;
    let mode = 'signin';
    if (user) {
      title = 'HI, ' + firstName(user).toUpperCase() + '.';
      content = accountDashboardMarkup(user);
      mode = 'dashboard';
    } else {
      mode = opts.mode === 'signup' ? 'signup' : 'signin';
      accountMode = mode;
      title = mode === 'signup' ? 'JOIN ASHCOLLECTION.' : 'WELCOME BACK.';
      content = accountAuthMarkup(mode);
    }
    let body;
    if (opts.initial) {
      body = A.openModal({ eyebrow: 'YOUR ASHCOLLECTION', title: title, content: content, trigger: opts.trigger });
    } else {
      setModalHeading(title);
      body = $('[data-modal-content]');
      if (body) body.innerHTML = content;
      const panel = A.getModalPanel();
      if (panel) {
        panel.scrollTop = 0;
        if (!opts.focusSelector) panel.focus({ preventScroll: true });
      }
    }
    if (!body) return null;
    if (user) {
      $$('[data-account-signout]', body).forEach(function (button) {
        button.addEventListener('click', function () {
          A.signOut();
          accountMode = 'signin';
          A.showToast('Signed out of your account.');
          renderAccountModal({ mode: 'signin', focusSelector: '#accountSignInEmail' });
        });
      });
    } else {
      wireAccountAuth(body, mode);
    }
    if (opts.focusSelector) {
      window.requestAnimationFrame(function () {
        const target = $(opts.focusSelector, body);
        if (target) target.focus({ preventScroll: true });
      });
    }
    return body;
  }

  function openAccountModal(trigger) {
    accountMode = 'signin';
    return renderAccountModal({ initial: true, trigger: trigger, mode: accountMode });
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
    A.updateAccountUI();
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

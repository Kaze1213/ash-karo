/* Auth pages: sign in, create account, forgot password, choose new password
   and email verification. All credentials are handled by the auth provider
   (Supabase Auth in production); this module never stores passwords. */
import { Store } from '../store.js';
import { initShell } from '../shell.js';
import {
  $, $$, esc, attr, ICONS, errorBlock, setFieldError, setFormBusy, passwordToggle, wirePasswordToggles, EMAIL_RE, PHONE_RE
} from '../util.js';
import { bootPage, safeRedirect, pageHead } from './common.js';

function authShell(inner, opts = {}) {
  return pageHead({
    crumbs: [{ label: 'Home', href: 'index.html' }, { label: opts.crumb || 'Account' }],
    eyebrow: opts.eyebrow || 'Your account', title: opts.title || 'Sign in', accent: true,
    aside: opts.aside || ''
  }) + '<section class="auth-section"><div class="container"><div class="auth-card">' + inner + '</div></div></section>';
}

function field({ id, name, label, type = 'text', autocomplete, value = '', placeholder = '', error, hint, required = true, maxlength, inputmode, extra = '' }) {
  const pw = type === 'password';
  return '<div class="field"><label for="' + id + '">' + esc(label) + '</label>' +
    (pw ? '<div class="pw-wrap"><input id="' + id + '" name="' + attr(name) + '" type="password" autocomplete="' + attr(autocomplete || 'current-password') + '"' + (required ? ' required' : '') + (maxlength ? ' maxlength="' + maxlength + '"' : '') + (placeholder ? ' placeholder="' + attr(placeholder) + '"' : '') + ' aria-describedby="' + id + 'Error"' + extra + '>' + passwordToggle() + '</div>'
      : '<input id="' + id + '" name="' + attr(name) + '" type="' + attr(type) + '"' + (autocomplete ? ' autocomplete="' + attr(autocomplete) + '"' : '') + (required ? ' required' : '') + (maxlength ? ' maxlength="' + maxlength + '"' : '') + (inputmode ? ' inputmode="' + attr(inputmode) + '"' : '') + (placeholder ? ' placeholder="' + attr(placeholder) + '"' : '') + ' value="' + attr(value) + '" aria-describedby="' + id + 'Error"' + extra + '>') +
    '<p class="field__error" id="' + id + 'Error" data-error-for="' + attr(name) + '" hidden></p>' + (hint ? '<p class="field__hint">' + hint + '</p>' : '') + '</div>';
}

function noticeHtml(msg, type = 'error', attrs = 'role="alert"') {
  return '<div class="notice notice--' + type + '" ' + attrs + '><p>' + msg + '</p></div>';
}

function loginPage() {
  const next = safeRedirect(new URLSearchParams(location.search).get('next'), 'account.html');
  const nextQ = next !== 'account.html' ? '?next=' + encodeURIComponent('/' + next) : '';
  const notice = new URLSearchParams(location.search).get('registered') ? noticeHtml('Account created. Verify your email if prompted, then sign in below.', 'ok', 'role="status"') : '';
  return authShell(
    notice +
    '<form id="loginForm" class="account-form" novalidate>' +
    '<div id="loginError" hidden></div>' +
    field({ id: 'loginEmail', name: 'email', label: 'Email address', type: 'email', autocomplete: 'email', placeholder: 'you@example.com', maxlength: 254 }) +
    field({ id: 'loginPassword', name: 'password', label: 'Password', type: 'password', autocomplete: 'current-password', placeholder: 'Your password' }) +
    '<div class="auth-row"><a class="text-link" href="forgot-password.html">Forgot password?</a></div>' +
    '<button class="btn btn--dark btn--block" type="submit">Sign in</button>' +
    '</form>' +
    '<p class="auth-alt">New to Ashcollection? <a class="text-link" href="register.html' + nextQ + '">Create an account</a></p>' +
    '<p class="auth-note">' + ICONS.shield + ' You do not need an account to checkout — guest checkout is always available.</p>',
    { crumb: 'Sign in', title: 'Welcome back', eyebrow: 'Sign in', aside: '<p>Sign in to see your orders, saved addresses and synced wishlist.</p>' });
}

function registerPage() {
  const next = safeRedirect(new URLSearchParams(location.search).get('next'), 'account.html');
  const nextQ = next !== 'account.html' ? '?next=' + encodeURIComponent('/' + next) : '';
  return authShell(
    '<div id="registerSuccess" hidden></div>' +
    '<form id="registerForm" class="account-form" novalidate>' +
    '<div id="registerError" hidden></div>' +
    field({ id: 'regName', name: 'full_name', label: 'Full name', type: 'text', autocomplete: 'name', placeholder: 'Your full name', maxlength: 120 }) +
    field({ id: 'regEmail', name: 'email', label: 'Email address', type: 'email', autocomplete: 'email', placeholder: 'you@example.com', maxlength: 254 }) +
    field({ id: 'regPhone', name: 'phone', label: 'Mobile number (optional)', type: 'tel', autocomplete: 'tel-national', placeholder: '10-digit Indian mobile', maxlength: 10, inputmode: 'numeric', required: false }) +
    field({ id: 'regPassword', name: 'password', label: 'Password', type: 'password', autocomplete: 'new-password', placeholder: 'At least 8 characters', hint: 'Use at least 8 characters with a mix of letters and numbers.' }) +
    field({ id: 'regConfirm', name: 'confirm', label: 'Confirm password', type: 'password', autocomplete: 'new-password', placeholder: 'Re-enter your password' }) +
    '<button class="btn btn--dark btn--block" type="submit">Create account</button>' +
    '</form>' +
    '<p class="auth-alt">Already have an account? <a class="text-link" href="login.html' + nextQ + '">Sign in</a></p>' +
    '<p class="auth-note">' + ICONS.shield + ' Prefer not to create an account? <a class="text-link" href="checkout.html">Guest checkout</a> is always available.</p>',
    { crumb: 'Create account', title: 'Create account', eyebrow: 'Join Ashcollection', aside: '<p>An account keeps your wishlist, addresses and order history together. It is optional for checkout.</p>' });
}

function forgotPage() {
  return authShell(
    '<form id="forgotForm" class="account-form" novalidate>' +
    '<div id="forgotResult" hidden></div>' +
    '<p class="auth-lead">Enter the email address linked to your account and we will send you a link to choose a new password.</p>' +
    field({ id: 'forgotEmail', name: 'email', label: 'Email address', type: 'email', autocomplete: 'email', placeholder: 'you@example.com', maxlength: 254 }) +
    '<button class="btn btn--dark btn--block" type="submit">Send reset link</button>' +
    '</form>' +
    '<p class="auth-alt"><a class="text-link" href="login.html">Back to sign in</a></p>',
    { crumb: 'Reset password', title: 'Forgot password', eyebrow: 'Account help' });
}

function resetPage() {
  return authShell(
    '<div id="resetResult" hidden></div>' +
    '<form id="resetForm" class="account-form" novalidate>' +
    '<p class="auth-lead">Choose a new password for your account. You will be signed in with your new password next time.</p>' +
    field({ id: 'newPassword', name: 'password', label: 'New password', type: 'password', autocomplete: 'new-password', placeholder: 'At least 8 characters', hint: 'Use at least 8 characters with a mix of letters and numbers.' }) +
    field({ id: 'newConfirm', name: 'confirm', label: 'Confirm new password', type: 'password', autocomplete: 'new-password', placeholder: 'Re-enter new password' }) +
    '<button class="btn btn--dark btn--block" type="submit">Save new password</button>' +
    '</form>' +
    '<p class="auth-alt"><a class="text-link" href="login.html">Back to sign in</a></p>',
    { crumb: 'New password', title: 'Choose a new password', eyebrow: 'Account recovery' });
}

function verifyPage() {
  const email = (new URLSearchParams(location.search).get('email') || '').slice(0, 254);
  return authShell(
    '<div class="auth-verify">' +
    '<div class="auth-verify__icon">' + ICONS.mail + '</div>' +
    '<h2>Check your inbox</h2>' +
    '<p class="auth-lead">We have sent a verification link to your email address. Open that link on this device to verify your account, then sign in. If you do not see it, check spam or promotions folders.</p>' +
    '<form id="resendForm" class="account-form" novalidate>' +
    '<div id="resendResult" hidden></div>' +
    field({ id: 'verifyEmail', name: 'email', label: 'Email address', type: 'email', autocomplete: 'email', value: email, placeholder: 'you@example.com', maxlength: 254 }) +
    '<button class="btn btn--light btn--block" type="submit">Resend verification email</button>' +
    '</form>' +
    '<p class="auth-alt"><a class="text-link" href="login.html">Back to sign in</a></p></div>',
    { crumb: 'Verify email', title: 'Verify your email', eyebrow: 'One more step' });
}

function showNotice(el, html, type) {
  if (!el) return;
  el.hidden = false;
  el.innerHTML = type === 'error' ? '<div class="notice notice--error" role="alert"><p>' + esc(html) + '</p></div>' : '<div class="notice notice--ok" role="status"><p>' + html + '</p></div>';
}
function hideNotice(el) { if (el) { el.hidden = true; el.innerHTML = ''; } }

function validPassword(pw) {
  return typeof pw === 'string' && pw.length >= 8 && /[A-Za-z]/.test(pw) && /[0-9]/.test(pw);
}

function wireLogin() {
  const form = $('#loginForm'); const errBox = $('#loginError');
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); hideNotice(errBox);
    const email = form.elements.email.value.trim().toLowerCase(); const password = form.elements.password.value;
    setFieldError(form, 'email', ''); setFieldError(form, 'password', '');
    let bad = false;
    if (!EMAIL_RE.test(email)) { setFieldError(form, 'email', 'Enter a valid email address.'); bad = true; }
    if (!password) { setFieldError(form, 'password', 'Enter your password.'); bad = true; }
    if (bad) { (form.querySelector('[aria-invalid="true"]') || form.elements.email).focus(); return; }
    setFormBusy(form, true, 'Signing in…');
    try {
      await Store.api.signIn(email, password);
      await Store.refreshUser();
      const next = safeRedirect(new URLSearchParams(location.search).get('next'), 'account.html');
      location.href = next;
    } catch (err) {
      showNotice(errBox, err?.message || 'Could not sign you in. Please try again.', 'error');
      setFormBusy(form, false);
    }
  });
}

function wireRegister() {
  const form = $('#registerForm'); const errBox = $('#registerError'); const okBox = $('#registerSuccess');
  const phoneEl = form.elements.phone;
  phoneEl.addEventListener('input', () => { const c = phoneEl.value.replace(/\D/g, ''); if (c !== phoneEl.value) phoneEl.value = c; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); hideNotice(errBox);
    const fullName = form.elements.full_name.value.trim(); const email = form.elements.email.value.trim().toLowerCase();
    const phone = form.elements.phone.value.replace(/\D/g, ''); const password = form.elements.password.value; const confirm = form.elements.confirm.value;
    ['full_name', 'email', 'phone', 'password', 'confirm'].forEach((n) => setFieldError(form, n, ''));
    let bad = false;
    if (fullName.length < 2 || fullName.length > 120) { setFieldError(form, 'full_name', 'Enter your full name.'); bad = true; }
    if (!EMAIL_RE.test(email)) { setFieldError(form, 'email', 'Enter a valid email address.'); bad = true; }
    if (phone && !PHONE_RE.test(phone)) { setFieldError(form, 'phone', 'Enter a valid 10-digit Indian mobile number, or leave it blank.'); bad = true; }
    if (!validPassword(password)) { setFieldError(form, 'password', 'Use at least 8 characters with letters and numbers.'); bad = true; }
    if (confirm !== password) { setFieldError(form, 'confirm', 'Passwords do not match.'); bad = true; }
    if (bad) { (form.querySelector('[aria-invalid="true"]') || form.elements.full_name).focus(); return; }
    setFormBusy(form, true, 'Creating account…');
    try {
      const res = await Store.api.signUp({ email, password, fullName, phone: phone || undefined });
      if (res && res.needsVerification) {
        okBox.hidden = false;
        okBox.innerHTML = '<div class="notice notice--ok" role="status"><p><strong>Almost there.</strong> We have sent a verification link to <strong>' + esc(email) + '</strong>. Verify your email, then <a class="text-link" href="login.html">sign in</a>.</p></div>';
        form.hidden = true;
        // If the backend immediately created a session (email confirmation disabled), go straight in.
        return;
      }
      await Store.refreshUser();
      const next = safeRedirect(new URLSearchParams(location.search).get('next'), 'account.html');
      location.href = next;
    } catch (err) {
      showNotice(errBox, err?.message || 'Could not create your account. Please try again.', 'error');
      setFormBusy(form, false);
    }
  });
}

function wireForgot() {
  const form = $('#forgotForm'); const resBox = $('#forgotResult');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.elements.email.value.trim().toLowerCase();
    setFieldError(form, 'email', '');
    if (!EMAIL_RE.test(email)) { setFieldError(form, 'email', 'Enter a valid email address.'); form.elements.email.focus(); return; }
    setFormBusy(form, true, 'Sending…');
    try {
      await Store.api.requestPasswordReset(email);
    } catch (err) { /* keep the response generic to avoid revealing which emails have accounts */ }
    setFormBusy(form, false);
    resBox.hidden = false;
    resBox.innerHTML = '<div class="notice notice--ok" role="status"><p>If an account exists for <strong>' + esc(email) + '</strong>, a password reset link is on its way. Check your inbox and spam folder.</p></div>';
    form.reset();
  });
}

function wireReset() {
  const form = $('#resetForm'); const resBox = $('#resetResult');
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); hideNotice(resBox);
    const password = form.elements.password.value; const confirm = form.elements.confirm.value;
    setFieldError(form, 'password', ''); setFieldError(form, 'confirm', '');
    if (!validPassword(password)) { setFieldError(form, 'password', 'Use at least 8 characters with letters and numbers.'); form.elements.password.focus(); return; }
    if (confirm !== password) { setFieldError(form, 'confirm', 'Passwords do not match.'); form.elements.confirm.focus(); return; }
    setFormBusy(form, true, 'Saving…');
    try {
      await Store.api.updatePassword(password);
      form.hidden = true;
      resBox.hidden = false;
      resBox.innerHTML = '<div class="notice notice--ok" role="status"><p><strong>Password updated.</strong> You can now sign in with your new password.</p><p><a class="btn btn--dark" href="login.html">Go to sign in</a></p></div>';
    } catch (err) {
      showNotice(resBox, /sign in|session|expired/i.test(err?.message || '') ? 'This reset link has expired or is invalid. Please request a new one from the forgot password page.' : (err?.message || 'Could not update your password. Please try again.'), 'error');
      setFormBusy(form, false);
    }
  });
}

function wireVerify() {
  const form = $('#resendForm'); const resBox = $('#resendResult');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.elements.email.value.trim().toLowerCase();
    setFieldError(form, 'email', '');
    if (!EMAIL_RE.test(email)) { setFieldError(form, 'email', 'Enter a valid email address.'); form.elements.email.focus(); return; }
    setFormBusy(form, true, 'Sending…');
    try { await Store.api.resendVerification(email); } catch (err) { /* generic response */ }
    setFormBusy(form, false);
    resBox.hidden = false;
    resBox.innerHTML = '<div class="notice notice--ok" role="status"><p>If an unverified account exists for <strong>' + esc(email) + '</strong>, a new verification email has been sent.</p></div>';
  });
}

async function boot() {
  const { ok } = await bootPage('');
  if (!ok) return;
  const page = document.body.dataset.page;
  const main = $('#main');
  if (page === 'login' || page === 'register') {
    // Already signed in? Go where they were headed.
    if (Store.user) { location.replace(safeRedirect(new URLSearchParams(location.search).get('next'), 'account.html')); return; }
  }
  if (page === 'login') { main.innerHTML = loginPage(); wirePasswordToggles(main); wireLogin(); }
  else if (page === 'register') { main.innerHTML = registerPage(); wirePasswordToggles(main); wireRegister(); }
  else if (page === 'forgot-password') { main.innerHTML = forgotPage(); wirePasswordToggles(main); wireForgot(); }
  else if (page === 'reset-password') { main.innerHTML = resetPage(); wirePasswordToggles(main); wireReset(); }
  else if (page === 'verify-email') { main.innerHTML = verifyPage(); wirePasswordToggles(main); wireVerify(); }
  else main.innerHTML = '<div class="container section">' + errorBlock('Unknown account page.') + '</div>';
}

boot().catch((err) => { console.error(err); const main = $('#main'); if (main) main.innerHTML = '<div class="container section">' + errorBlock(err.message) + '</div>'; });

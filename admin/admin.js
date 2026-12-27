/* Ashcollection admin dashboard entry: login, shell, hash router, session guard. */
import * as c from './core.js';
import { renderOverview, renderReports, renderActivity } from './views/dashboard.js';
import { renderProducts } from './views/products.js';
import { renderDepartments } from './views/departments.js';
import { renderProductEditor } from './views/product-editor.js';
import { renderCategories } from './views/categories.js';
import { renderOrders } from './views/orders.js';
import { renderOrderDetail } from './views/order-detail.js';
import { renderInventory } from './views/inventory.js';
import { renderCustomers } from './views/customers.js';
import { renderCoupons } from './views/coupons.js';
import { renderHomepage } from './views/homepage.js';
import { renderPages } from './views/pages.js';
import { renderSettings } from './views/settings.js';

const Store = c.Store;
const app = () => document.getElementById('adminApp');

let currentHash = null;
let routing = false;

/* --------------------------------- screens -------------------------------- */
function bootErrorScreen(message) {
  const el = app();
  if (!el) return;
  el.innerHTML = '<div class="adm-login"><div class="adm-login__card" role="alert">' +
    '<div class="adm-login__logo">ASH<span>.</span></div>' +
    '<h1>Admin unavailable</h1>' +
    '<p>' + c.esc(message || 'The admin dashboard could not connect to its backend.') + '</p>' +
    '<button type="button" class="adm-btn adm-btn--primary adm-btn--block" id="admRetryBoot">TRY AGAIN</button>' +
    '<p class="adm-login__hint">If this keeps happening, check that the site’s backend configuration (Supabase URL and publishable key) is correct. <a class="adm-link" href="/">Back to store</a></p>' +
    '</div></div>';
  const b = el.querySelector('#admRetryBoot');
  if (b) b.addEventListener('click', () => location.reload());
}

function showLogin(noticeText) {
  c.state.shellReady = false;
  c.state.leaveGuard = null;
  if (typeof c.state.cleanup === 'function') { try { c.state.cleanup(); } catch { /* ignore */ } c.state.cleanup = null; }
  c.closeModal();
  currentHash = null;
  const el = app();
  if (!el) return;
  document.title = 'Admin sign in | Ashcollection';
  const mockHint = c.isMock()
    ? '<p class="adm-login__hint" style="border-top:0;padding-top:0;margin-top:10px"><strong>Test build (mock backend).</strong> This page is not deployed to production. Seed a test admin from the browser console: <code>window.__ashMock.seedAdmin()</code> then sign in with <code>admin@ash.test</code> / <code>Admin#12345</code>.</p>'
    : '';
  el.innerHTML = '<div class="adm-login"><div class="adm-login__card">' +
    '<div class="adm-login__logo">ASH<span>.</span></div>' +
    '<p class="adm-eyebrow" style="font-family:var(--font-display);font-size:10px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin-bottom:4px">Admin dashboard</p>' +
    '<h1>Staff sign in</h1>' +
    '<p>Sign in with an authorised Ashcollection admin account to manage products, orders, inventory and store content.</p>' +
    (noticeText ? c.notice('warn', c.esc(noticeText)) : '') +
    '<form id="admLoginForm" novalidate autocomplete="on">' +
      '<div class="adm-field"><label for="admEmail">Email address</label><input class="adm-input" id="admEmail" name="email" type="email" autocomplete="username" inputmode="email" maxlength="254" required></div>' +
      '<div class="adm-field"><label for="admPassword">Password</label><input class="adm-input" id="admPassword" name="password" type="password" autocomplete="current-password" maxlength="200" required></div>' +
      '<p class="adm-field__error" id="admLoginError" role="alert" hidden style="margin-bottom:10px"></p>' +
      '<button type="submit" class="adm-btn adm-btn--primary adm-btn--block" id="admLoginBtn">SIGN IN</button>' +
    '</form>' +
    '<p class="adm-login__hint">Staff access only — there is no public admin registration. Admin access is granted to specific accounts by the store owner. <a class="adm-link" href="/">← Back to store</a></p>' +
    mockHint +
    '</div></div>';

  const form = el.querySelector('#admLoginForm');
  const errEl = el.querySelector('#admLoginError');
  const btn = el.querySelector('#admLoginBtn');
  function showErr(msg) { errEl.textContent = msg || ''; errEl.hidden = !msg; }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showErr('');
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    if (!email) { showErr('Enter your email address.'); form.elements.email.focus(); return; }
    if (!c.isEmail(email)) { showErr('Enter a valid email address.'); form.elements.email.focus(); return; }
    if (!password) { showErr('Enter your password.'); form.elements.password.focus(); return; }
    c.setBusy(btn, true, 'SIGNING IN…');
    try {
      await Store.api.signIn(email, password);
      await Store.refreshUser();
      if (!Store.user) throw new c.ApiError('Sign in did not complete. Verify your email address and try again.', 'SIGNIN_FAILED');
      if (!Store.isAdmin) {
        await Store.signOut();
        showLogin('This account does not have admin access. Customer accounts should use the storefront account pages.');
        return;
      }
      showShell();
    } catch (err) {
      const code = c.errCode(err);
      let msg = c.errMsg(err);
      if (code === 'INVALID_CREDENTIALS' || code === 'invalid_credentials') msg = 'Incorrect email or password.';
      else if (code === 'EMAIL_NOT_CONFIRMED' || code === 'email_not_confirmed') msg = 'Verify your email address before signing in to the admin dashboard.';
      else if (code === 'TOO_MANY_ATTEMPTS' || code === 'over_request_rate_limit') msg = 'Too many sign-in attempts. Please wait a few minutes and try again.';
      showErr(msg);
      c.setBusy(btn, false);
    }
  });
  window.setTimeout(() => { const f = el.querySelector('#admEmail'); if (f) f.focus(); }, 40);
}

const NAV_MAIN = [
  ['overview', 'Overview'],
  ['products', 'Products'],
  ['departments', 'Departments'],
  ['categories', 'Categories'],
  ['orders', 'Orders', 'orders'],
  ['inventory', 'Inventory', 'inventory'],
  ['customers', 'Customers'],
  ['coupons', 'Coupons'],
  ['reports', 'Reports']
];
const NAV_CONTENT = [
  ['homepage', 'Homepage'],
  ['pages', 'Pages & policies'],
  ['activity', 'Activity log'],
  ['settings', 'Settings']
];

function navHtml() {
  const link = ([key, label, countKey]) => '<a href="#/' + key + '" data-nav="' + key + '"><span>' + c.esc(label) + '</span>' + (countKey ? '<span class="adm-nav__count" data-nav-count="' + countKey + '" hidden></span>' : '') + '</a>';
  return NAV_MAIN.map(link).join('') + '<div style="height:1px;background:rgba(255,255,255,.1);margin:10px 8px"></div>' + NAV_CONTENT.map(link).join('');
}

function showShell() {
  const el = app();
  if (!el) return;
  const who = (Store.user && Store.user.email) || (Store.profile && Store.profile.full_name) || 'Admin';
  el.innerHTML = '<div class="adm-shell" id="admShell">' +
    '<aside class="adm-side" id="admSide" aria-label="Admin navigation">' +
      '<div class="adm-brand"><strong>ASH<span>.</span></strong><small>Admin</small></div>' +
      '<nav class="adm-nav" aria-label="Sections">' + navHtml() + '</nav>' +
      '<div class="adm-side-foot">' +
        '<a href="/" target="_blank" rel="noopener">View store ↗</a>' +
        '<button type="button" id="admSignOut">Sign out</button>' +
        '<span title="' + c.attr(who) + '">' + c.esc(who) + '</span>' +
      '</div>' +
    '</aside>' +
    '<div class="adm-mobile-backdrop" id="admBackdrop" aria-hidden="true"></div>' +
    '<div class="adm-main">' +
      '<header class="adm-top">' +
        '<button type="button" class="adm-icon-btn adm-menu-btn" id="admMenuBtn" aria-label="Open navigation menu" aria-expanded="false" aria-controls="admSide">☰</button>' +
        '<div style="min-width:0"><div class="adm-top__title" id="admTopTitle">Overview</div><div class="adm-top__sub" id="admTopSub"></div></div>' +
        '<div class="adm-user"><span title="' + c.attr(who) + '">' + c.esc(who) + '</span></div>' +
      '</header>' +
      '<main class="adm-view" id="admView" tabindex="-1"></main>' +
    '</div>' +
  '</div>';

  const shell = el.querySelector('#admShell');
  const menuBtn = el.querySelector('#admMenuBtn');
  function setNavOpen(open) {
    shell.classList.toggle('is-nav-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
  }
  menuBtn.addEventListener('click', () => setNavOpen(!shell.classList.contains('is-nav-open')));
  el.querySelector('#admBackdrop').addEventListener('click', () => setNavOpen(false));
  el.querySelector('.adm-nav').addEventListener('click', (e) => { if (e.target.closest('a')) setNavOpen(false); });
  el.querySelector('#admSignOut').addEventListener('click', async () => {
    if (c.state.leaveGuard && c.state.leaveGuard()) {
      const ok = await c.confirmModal({ title: 'Sign out with unsaved changes?', message: 'You have unsaved changes on this page that will be lost if you sign out now.', confirmLabel: 'SIGN OUT', danger: true });
      if (!ok) return;
    }
    try { await Store.signOut(); } catch (err) { console.warn('sign out', err); }
    showLogin('You have been signed out.');
  });

  c.state.shellReady = true;
  if (!location.hash || location.hash === '#') history.replaceState(null, '', '#/overview');
  navigate(location.hash || '#/overview');
}

/* ---------------------------------- router -------------------------------- */
function parseHash(hash) {
  const raw = String(hash || '').replace(/^#\/?/, '');
  const segments = raw.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  return segments.length ? segments : ['overview'];
}

async function navigate(hash) {
  if (!c.state.shellReady) return;
  routing = true;
  try {
    if (typeof c.state.cleanup === 'function') { try { c.state.cleanup(); } catch (err) { console.error(err); } }
    c.state.cleanup = null;
    c.state.leaveGuard = null;
    c.closeModal();
    currentHash = hash;
    const shell = document.getElementById('admShell');
    if (shell) shell.classList.remove('is-nav-open');
    const seg = parseHash(hash);
    const root = seg[0];
    const id = seg[1] || null;
    switch (root) {
      case 'overview': await renderOverview(); break;
      case 'products':
        if (!id) await renderProducts();
        else if (id === 'new') await renderProductEditor(null, seg[2] || null);
        else await renderProductEditor(id);
        break;
      case 'departments': await renderDepartments(id || null); break;
      case 'categories': await renderCategories(); break;
      case 'orders':
        if (id) await renderOrderDetail(id); else await renderOrders();
        break;
      case 'inventory': await renderInventory(); break;
      case 'customers': await renderCustomers(); break;
      case 'coupons': await renderCoupons(); break;
      case 'reports': await renderReports(); break;
      case 'activity': await renderActivity(); break;
      case 'homepage': await renderHomepage(seg[1] || 'hero'); break;
      case 'pages': await renderPages(seg[1] || 'policies', seg[2] || null); break;
      case 'settings': await renderSettings(seg[1] || 'store'); break;
      default: {
        c.setActiveNav('');
        c.setTitle('Page not found', '');
        c.setView(c.emptyBlock('Page not found', 'The admin page you asked for does not exist or the link is out of date.', '<a class="adm-btn adm-btn--primary" href="#/overview">BACK TO OVERVIEW</a>'));
      }
    }
    const view = document.getElementById('admView');
    if (view && document.activeElement !== view) { try { view.focus({ preventScroll: true }); } catch { /* ignore */ } }
    window.scrollTo(0, 0);
  } catch (err) {
    console.error('Admin route failed', err);
    c.showLoadError(err, () => navigate(hash));
  } finally {
    routing = false;
  }
  refreshStats();
}

async function refreshStats() {
  try {
    const s = await c.admin().stats();
    if (s && s.ok !== false) { c.state.stats = s; c.applyStatsNav(s); }
  } catch (err) { /* counters are non-critical */ }
}

async function onHashChange() {
  if (!c.state.shellReady || routing) return;
  const target = location.hash || '#/overview';
  if (target === currentHash) return;
  if (typeof c.state.leaveGuard === 'function' && c.state.leaveGuard()) {
    const ok = await c.confirmModal({
      title: 'Discard unsaved changes?',
      message: 'You have unsaved changes on this page. Leaving now will discard them.',
      confirmLabel: 'DISCARD CHANGES', cancelLabel: 'KEEP EDITING', danger: true
    });
    if (!ok) {
      // Restore the URL of the page that is still on screen without triggering another hashchange.
      try { history.replaceState(null, '', currentHash); } catch { location.hash = currentHash; }
      return;
    }
    c.state.leaveGuard = null;
  }
  navigate(target);
}

window.addEventListener('beforeunload', (e) => {
  if (c.state.shellReady && typeof c.state.leaveGuard === 'function' && c.state.leaveGuard()) {
    e.preventDefault();
    e.returnValue = '';
  }
});

/* ----------------------------------- boot --------------------------------- */
async function boot() {
  try {
    await Store.init();
  } catch (err) {
    console.error('Admin init failed', err);
    bootErrorScreen('The admin dashboard could not connect to its backend.');
    return;
  }
  if (!Store.api) {
    bootErrorScreen(Store.initError || 'The admin dashboard could not connect to its backend.');
    return;
  }
  window.addEventListener('hashchange', onHashChange);
  Store.on('auth', () => {
    if (c.state.shellReady && !Store.user) showLogin('You have been signed out. Sign in again to continue.');
  });
  if (Store.user && Store.isAdmin) {
    showShell();
  } else if (Store.user && !Store.isAdmin) {
    try { await Store.signOut(); } catch { /* ignore */ }
    showLogin('You were signed in with a customer account, which does not have admin access. Sign in with an authorised admin account.');
  } else {
    showLogin('');
  }
}

boot();

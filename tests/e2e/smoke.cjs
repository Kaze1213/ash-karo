/* Smoke check: every generated page and admin route loads without console/page/request errors.
   Runs against the mock/test build only.
     PLAYWRIGHT_PATH=... CHROME_PATH=... ASH_TEST_BASE=http://localhost:4180 node tests/e2e/smoke.cjs */
const os = require('os');
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')); }
catch (err) { console.error('Playwright is required for E2E tests. Set PLAYWRIGHT_PATH to the playwright module.'); throw err; }
const BASE = process.env.ASH_TEST_BASE || 'http://localhost:4180';
const PAGES = ['index.html', 'shop.html', 'product.html?slug=none', 'cart.html', 'checkout.html', 'wishlist.html', 'order-confirmation.html', 'track.html', 'login.html', 'register.html', 'forgot-password.html', 'reset-password.html', 'verify-email.html', 'account.html', 'about.html', 'contact.html', 'faq.html', 'privacy.html', 'terms.html', 'shipping-policy.html', 'returns-policy.html', 'cancellation-policy.html', 'not-a-page.html', 'admin/'];
const ADMIN_ROUTES = ['#/overview', '#/products', '#/products/new', '#/categories', '#/orders', '#/inventory', '#/customers', '#/coupons', '#/reports', '#/activity', '#/homepage', '#/homepage/announcements', '#/homepage/sections', '#/homepage/story', '#/homepage/trust', '#/homepage/newsletter', '#/pages', '#/pages/policies/privacy', '#/pages/policies/terms', '#/pages/about', '#/pages/faq', '#/pages/size-guides', '#/pages/contact', '#/settings', '#/settings/shipping', '#/settings/checkout', '#/settings/ops', '#/nonexistent'];

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  let pageFailures = 0;
  let totalIssues = 0;
  for (const p of PAGES) {
    const page = await ctx.newPage();
    const issues = [];
    page.on('console', (m) => { if (m.type() === 'error') issues.push('console: ' + m.text().slice(0, 300)); });
    page.on('pageerror', (e) => issues.push('pageerror: ' + (e.stack || e.message).slice(0, 500)));
    page.on('requestfailed', (r) => { const f = r.failure(); if (f && !/ERR_ABORTED/.test(f.errorText)) issues.push('reqfail: ' + r.url().slice(0, 150) + ' ' + f.errorText); });
    page.on('response', (r) => { if (r.status() >= 400 && !p.includes('not-a-page')) issues.push('http ' + r.status() + ': ' + r.url().slice(0, 150)); });
    await page.goto(BASE + '/' + p, { waitUntil: 'networkidle' }).catch((e) => issues.push('goto: ' + e.message));
    await page.waitForTimeout(450);
    const title = await page.title();
    const info = await page.evaluate(() => ({ len: (document.body.innerText || '').trim().length, h1: ((document.querySelector('main h1') || {}).textContent || '').trim().slice(0, 50) }));
    // The expected 404 page responds 404 (browser logs that as a console error) — it is the one allowed error.
    const relevant = p.includes('not-a-page') ? issues.filter((x) => !/status of 404|Failed to load resource/.test(x)) : issues;
    const clean = relevant.length === 0 && title.length > 0 && info.len > 40;
    if (!clean) pageFailures++;
    totalIssues += relevant.length;
    console.log(`${clean ? 'PASS' : 'FAIL'} ${p.padEnd(28)} title="${title.slice(0, 38)}" text=${info.len} h1="${info.h1}"${relevant.length ? '\n     ' + relevant.join('\n     ') : ''}`);
    await page.close();
  }

  // Admin routes: seed admin, login via UI, visit every hash route
  const page = await ctx.newPage();
  let issues = [];
  page.on('console', (m) => { if (m.type() === 'error') issues.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => issues.push('pageerror: ' + (e.stack || e.message).slice(0, 500)));
  page.on('response', (r) => { if (r.status() >= 400) issues.push('http ' + r.status() + ': ' + r.url().slice(0, 140)); });
  await page.goto(BASE + '/admin/', { waitUntil: 'networkidle' });
  await page.evaluate(() => { window.__ashMock.seedAdmin(); window.__ashMock.seedCustomer(); window.__ashMock.seedCatalogue(); });
  await page.fill('#admEmail', 'admin@ash.test');
  await page.fill('#admPassword', 'Admin#12345');
  await page.click('#admLoginBtn');
  await page.waitForSelector('#admShell', { timeout: 8000 });
  let adminFailures = 0;
  for (const r of ADMIN_ROUTES) {
    issues = [];
    await page.evaluate((h) => { location.hash = h; }, r);
    await page.waitForTimeout(r === '#/overview' ? 900 : 650);
    const info = await page.evaluate(() => {
      const v = document.querySelector('#admView');
      const err = v ? v.querySelector('.adm-error') : null;
      return { title: (document.querySelector('#admTopTitle') || {}).textContent || '', len: v ? (v.innerText || '').length : -1, err: err ? err.innerText.slice(0, 180) : null };
    });
    const clean = issues.length === 0 && !info.err && info.len > 20;
    if (!clean) adminFailures++;
    console.log(`${clean ? 'PASS' : 'FAIL'} admin ${r.padEnd(28)} title="${info.title.slice(0, 24)}" text=${info.len}${info.err ? ' ERR=' + info.err : ''}${issues.length ? '\n     ' + issues.join('\n     ') : ''}`);
  }
  const total = PAGES.length + ADMIN_ROUTES.length;
  const failed = pageFailures + adminFailures;
  console.log(`\nSMOKE TOTAL ${total} FAILED ${failed} (page issues: ${totalIssues})`);
  await browser.close();
  process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });

/* Customer auth + account flow test (mock build only). */
/* Portable E2E harness. Requires Playwright and Chrome/Chromium on the test machine:
     PLAYWRIGHT_PATH=/path/to/node_modules/playwright CHROME_PATH=/path/to/chrome ASH_TEST_BASE=http://localhost:4180 node tests/e2e/<file>
   Runs ONLY against the --mock test build (window.__ashMock). Never run against production. */
const os = require('os');
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')); }
catch (err) { console.error('Playwright is required for E2E tests. Set PLAYWRIGHT_PATH to the playwright module.'); throw err; }
const BASE = process.env.ASH_TEST_BASE || 'http://localhost:4180';
const SHOTS = process.env.ASH_TEST_SHOTS || path.join(os.tmpdir(), 'ash-e2e-auth-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const ok = (name, cond, extra) => { results.push({ name, pass: Boolean(cond) }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' — ' + String(extra).replace(/\n/g, ' | ').slice(0, 220) : '')); };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 950 } });
  const page = await ctx.newPage();
  const issues = [];
  page.on('console', (m) => { if (m.type() === 'error') issues.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => issues.push('pageerror: ' + (e.stack || e.message).slice(0, 600)));
  page.on('response', (r) => { if (r.status() >= 400) issues.push('http ' + r.status() + ': ' + r.url().slice(0, 130)); });
  const shot = async (n) => page.screenshot({ path: `${SHOTS}/${n}.png` });
  const flush = (label) => { ok(label + ' console clean', issues.length === 0, issues.join(' || ')); issues.length = 0; };
  const email = 'shopper.' + Date.now().toString(36) + '@example.com';
  const pw1 = 'Shopper#123', pw2 = 'NewPass#4567';

  // 1. Setup
  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.clear(); sessionStorage.clear();
    window.__ashMock.seedCatalogue(); window.__ashMock.seedCustomer();
    window.__ashMock.mutate((db) => { db.settings['checkout.online_payments_enabled'] = true; });
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // 2. Register
  await page.goto(BASE + '/register.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('#registerForm');
  await page.fill('#regName', 'Test Shopper');
  await page.fill('#regEmail', email);
  await page.fill('#regPhone', '9876501234');
  await page.fill('#regPassword', pw1);
  await page.fill('#regConfirm', 'Different#123');
  await page.locator('#registerForm button[type="submit"]').click();
  await page.waitForTimeout(200);
  const mismatch = await page.locator('[data-error-for="confirm"]').innerText();
  ok('register rejects mismatched passwords', /do not match/i.test(mismatch), mismatch);
  await page.fill('#regConfirm', pw1);
  await page.locator('#registerForm button[type="submit"]').click();
  await page.waitForSelector('#registerSuccess:not([hidden])', { timeout: 6000 });
  const regOk = await page.locator('#registerSuccess').innerText();
  ok('register shows verification notice', /Almost there/i.test(regOk) && regOk.includes(email), regOk);
  ok('register hides form after signup', await page.locator('#registerForm').isHidden());
  await shot('01-register-verify');
  flush('register');

  // 3. Login before verification blocked
  await page.goto(BASE + '/login.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('#loginForm');
  await page.fill('#loginEmail', email);
  await page.fill('#loginPassword', pw1);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForSelector('#loginError:not([hidden])', { timeout: 6000 });
  const unverified = await page.locator('#loginError').innerText();
  ok('unverified login blocked honestly', /verify your email/i.test(unverified), unverified);
  flush('login-unverified');

  // 4. Confirm + login
  await page.evaluate((e) => window.__ashMock.confirmEmail(e), email);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForURL(/account\.html/, { timeout: 8000 });
  await page.waitForSelector('#profileForm', { timeout: 6000 });
  const hello = await page.locator('#main h1').innerText();
  ok('login redirects to account with greeting', /Hello, Test/i.test(hello), hello);
  const acctLabel = await page.locator('[data-account-label]').first().innerText();
  ok('header shows signed-in first name', acctLabel.trim().toUpperCase() === 'TEST', acctLabel);
  await shot('02-account-profile');
  flush('login');

  // 5. Profile update
  await page.fill('#accName', 'Test Shopper Updated');
  await page.fill('#accPhone', '9123456780');
  await page.locator('#profileForm button[type="submit"]').click();
  await page.waitForSelector('#profileMsg .notice--ok', { timeout: 6000 });
  const profMsg = await page.locator('#profileMsg').innerText();
  ok('profile update saves', /Profile updated/i.test(profMsg), profMsg);
  const dbUser = await page.evaluate((e) => window.__ashMock.raw().users.find((u) => u.email === e), email);
  ok('profile persisted to backend', dbUser.full_name === 'Test Shopper Updated' && dbUser.phone === '9123456780', JSON.stringify({ n: dbUser.full_name, p: dbUser.phone }));
  flush('profile');

  // 6. Addresses
  await page.locator('[data-account-tab="addresses"]').click();
  await page.waitForSelector('[data-add-address]');
  await page.locator('[data-add-address]').first().click();
  await page.waitForSelector('#addressForm');
  await page.fill('#adLabel', 'Home');
  await page.fill('#adName', 'Test Shopper Updated');
  await page.fill('#adPhone', '9123456780');
  await page.fill('#adLine1', 'Flat 12, Lotus Residency, MG Road');
  await page.fill('#adCity', 'Pune');
  await page.selectOption('#adState', 'Maharashtra');
  await page.fill('#adPin', '4110');
  await page.locator('#addressForm button[type="submit"]').click();
  await page.waitForTimeout(250);
  const pinErr = await page.locator('#addressForm [data-error-for="pincode"]').innerText();
  ok('address form validates PIN', /6-digit PIN/i.test(pinErr), pinErr);
  await page.fill('#adPin', '411001');
  await page.locator('#addressForm button[type="submit"]').click();
  await page.waitForSelector('#ashModal', { state: 'hidden', timeout: 6000 });
  await page.waitForSelector('.address-card', { timeout: 6000 });
  const firstCard = await page.locator('.address-card').first().innerText();
  ok('first address saved and marked default', /DEFAULT/.test(firstCard) && /411001/.test(firstCard), firstCard);
  // second address
  await page.locator('[data-add-address]').first().click();
  await page.waitForSelector('#addressForm');
  await page.fill('#adLabel', 'Work');
  await page.fill('#adName', 'Test Shopper Updated');
  await page.fill('#adPhone', '9123456780');
  await page.fill('#adLine1', '3rd Floor, Tech Park, Whitefield');
  await page.fill('#adCity', 'Bengaluru');
  await page.selectOption('#adState', 'Karnataka');
  await page.fill('#adPin', '560066');
  await page.locator('#addressForm button[type="submit"]').click();
  await page.waitForSelector('#ashModal', { state: 'hidden', timeout: 6000 });
  await page.waitForTimeout(300);
  let cards = await page.locator('.address-card').count();
  ok('second address added', cards === 2, 'cards=' + cards);
  await shot('03-account-addresses');
  // default to Work
  const workCard = page.locator('.address-card', { hasText: 'Tech Park' });
  await workCard.locator('[data-default-address]').click();
  await page.waitForTimeout(400);
  const firstCardTxt = await page.locator('.address-card').first().innerText();
  ok('set default moves Work first with DEFAULT badge', /Work/i.test(firstCardTxt) && /DEFAULT/.test(firstCardTxt), firstCardTxt);
  // edit Home
  const homeCard = page.locator('.address-card', { hasText: 'Lotus Residency' });
  await homeCard.locator('[data-edit-address]').click();
  await page.waitForSelector('#addressForm');
  await page.fill('#adLine1', 'Flat 14, Lotus Residency, FC Road');
  await page.locator('#addressForm button[type="submit"]').click();
  await page.waitForSelector('#ashModal', { state: 'hidden', timeout: 6000 });
  await page.waitForTimeout(300);
  ok('address edit persists', /Flat 14/.test(await page.locator('.address-card', { hasText: 'Lotus Residency' }).innerText()));
  // delete Work
  await page.locator('.address-card', { hasText: 'Tech Park' }).locator('[data-delete-address]').click();
  await page.waitForSelector('#ashModal [data-confirm]');
  await page.locator('#ashModal [data-confirm]').click();
  await page.waitForSelector('#ashModal', { state: 'hidden', timeout: 6000 });
  await page.waitForTimeout(300);
  cards = await page.locator('.address-card').count();
  ok('address deleted', cards === 1, 'cards=' + cards);
  flush('addresses');

  // 7-8. Empty orders & wishlist tabs
  await page.locator('[data-account-tab="orders"]').click();
  await page.waitForTimeout(400);
  ok('orders tab empty state', /No orders yet/i.test(await page.locator('#accountPanel').innerText()));
  await page.locator('[data-account-tab="wishlist"]').click();
  await page.waitForTimeout(400);
  ok('wishlist tab empty state', /wishlist is empty/i.test(await page.locator('#accountPanel').innerText()));
  flush('tabs-empty');

  // 9. Sign out
  await page.locator('[data-account-tab="profile"]').click();
  await page.waitForSelector('#profileForm');
  await page.locator('[data-sign-out]').click();
  await page.waitForURL(/index\.html/, { timeout: 8000 });
  await page.waitForTimeout(400);
  const outLabel = await page.locator('[data-account-label]').first().innerText();
  ok('sign out resets header', outLabel.trim().toUpperCase() === 'SIGN IN', outLabel);
  await page.goto(BASE + '/account.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  ok('account page gated when signed out', /Sign in to view your account/i.test(await page.locator('#main').innerText()));
  flush('signout');

  // 10. Guest wishlist then merge on login
  await page.goto(BASE + '/product.html?slug=test-heavyweight-tee', { waitUntil: 'networkidle' });
  await page.waitForSelector('#productInfo h1');
  await page.locator('#productInfo [data-wishlist]').click();
  await page.waitForTimeout(300);
  ok('guest wishlist save works', /saved to wishlist/i.test(await page.locator('#productInfo [data-wishlist-label]').innerText()));
  const guestWl = await page.evaluate(() => JSON.parse(localStorage.getItem('ash.wishlist.v2') || '[]'));
  const tee = await page.evaluate(() => window.__ashMock.raw().products.find((p) => p.slug === 'test-heavyweight-tee'));
  ok('guest wishlist stored locally', guestWl.includes(tee.id), JSON.stringify(guestWl));

  // forgot password (generic notice)
  await page.goto(BASE + '/forgot-password.html', { waitUntil: 'networkidle' });
  await page.fill('#forgotEmail', email);
  await page.locator('#forgotForm button[type="submit"]').click();
  await page.waitForSelector('#forgotResult:not([hidden])', { timeout: 6000 });
  const forgotTxt = await page.locator('#forgotResult').innerText();
  ok('forgot password gives generic response', /If an account exists/i.test(forgotTxt), forgotTxt);
  flush('forgot');

  // login merges guest wishlist
  await page.goto(BASE + '/login.html', { waitUntil: 'networkidle' });
  await page.fill('#loginEmail', email);
  await page.fill('#loginPassword', pw1);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForURL(/account\.html/, { timeout: 8000 });
  await page.waitForSelector('#profileForm');
  const merged = await page.evaluate((e) => { const raw = window.__ashMock.raw(); const u = raw.users.find((x) => x.email === e); return raw.wishlists[u.id] || []; }, email);
  ok('guest wishlist merged into server on login', merged.includes(tee.id), JSON.stringify(merged));
  await page.goto(BASE + '/account.html#wishlist', { waitUntil: 'networkidle' });
  await page.waitForSelector('#accountPanel .product-card', { timeout: 6000 });
  ok('account wishlist tab shows merged product', /Test Heavyweight Tee/i.test(await page.locator('#accountPanel').innerText()));
  await shot('04-account-wishlist');
  flush('login-merge');

  // 11. Cart sync for signed-in customer
  await page.goto(BASE + '/product.html?slug=test-heavyweight-tee', { waitUntil: 'networkidle' });
  await page.waitForSelector('#productInfo h1');
  await page.locator('#productInfo [data-color]').first().click();
  await page.waitForTimeout(150);
  await page.locator('#productInfo [data-size]:not([disabled])').nth(1).click();
  await page.waitForTimeout(150);
  await page.locator('[data-add-to-bag]').click();
  await page.waitForTimeout(800);
  const serverCart = await page.evaluate((e) => { const raw = window.__ashMock.raw(); const u = raw.users.find((x) => x.email === e); return raw.carts[u.id] || []; }, email);
  ok('signed-in bag synced to server', serverCart.length === 1 && serverCart[0].qty === 1, JSON.stringify(serverCart));
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  ok('bag persists across reload', (await page.locator('[data-cart-count]').first().innerText()).trim() === '1');
  flush('cart-sync');

  // 12. Signed-in checkout with saved address chip + mock pay
  await page.goto(BASE + '/checkout.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('#checkoutForm', { timeout: 8000 });
  await page.waitForTimeout(400);
  const coTxt = await page.locator('#checkoutRoot').innerText();
  ok('checkout recognises signed-in user + saved address', /Signed in as/i.test(coTxt) && /Lotus Residency/.test(coTxt), coTxt.slice(0, 120));
  ok('checkout email locked for signed-in user', await page.locator('#coEmail').getAttribute('readonly') !== null);
  // invalid phone validation
  await page.fill('#coName', 'Test Shopper Updated');
  await page.fill('#coPhone', '12345');
  await page.locator('[data-place-order]').click();
  await page.waitForTimeout(200);
  ok('checkout validates mobile', /10-digit Indian mobile/i.test(await page.locator('[data-error-for="phone"]').innerText()));
  await page.fill('#coPhone', '9123456780');
  await page.fill('#coLine1', 'Flat 14, Lotus Residency, FC Road');
  await page.fill('#coCity', 'Pune');
  await page.selectOption('#coState', 'Maharashtra');
  await page.fill('#coPin', '411001');
  await page.locator('[data-place-order]').click();
  await page.waitForSelector('[data-mock-pay]', { timeout: 8000 });
  await page.locator('[data-mock-pay]').click();
  await page.waitForURL(/order-confirmation\.html/, { timeout: 10000 });
  await page.waitForTimeout(700);
  const orderId = new URL(page.url()).searchParams.get('id');
  const confTxt = await page.locator('#main').innerText();
  ok('signed-in order confirmed + paid', /confirmed/i.test(confTxt) && /paid/i.test(confTxt) && Boolean(orderId), orderId);
  const orderRow = await page.evaluate((id) => { const o = window.__ashMock.raw().orders.find((x) => x.id === id); return o ? { user_id: o.user_id, status: o.status, pay: o.payment_status, num: o.order_number } : null; }, orderId);
  const uid = dbUser.id;
  ok('order linked to customer account', orderRow && orderRow.user_id === uid && orderRow.status === 'confirmed' && orderRow.pay === 'paid', JSON.stringify(orderRow));
  await shot('05-order-confirmation');
  flush('checkout');

  // 13. Account orders + cancel
  await page.goto(BASE + '/account.html#orders', { waitUntil: 'networkidle' });
  await page.waitForSelector('.account-order', { timeout: 8000 });
  const ordTxt = await page.locator('.account-order').first().innerText();
  ok('account orders tab lists order', ordTxt.includes(orderRow.num) && /Confirmed/i.test(ordTxt) && /Paid/i.test(ordTxt), ordTxt.slice(0, 140));
  ok('order quantity is exactly 1 (no cart double-merge)', /Qty 1\b/.test(ordTxt), (ordTxt.match(/Qty \d+/) || [''])[0]);
  await page.locator('.account-order [data-toggle-order]').first().click();
  await page.waitForTimeout(200);
  ok('order details expand with timeline', /Progress/i.test(await page.locator('.account-order').first().innerText()));
  await shot('06-account-orders');
  await page.locator('[data-cancel-order]').first().click();
  await page.waitForSelector('#promptInput');
  await page.fill('#promptInput', 'Ordered the wrong size');
  await page.locator('#ashModal button[type="submit"]').click();
  await page.waitForSelector('#ashModal', { state: 'hidden', timeout: 6000 });
  await page.waitForFunction(() => /Cancelled/i.test(document.querySelector('.account-order')?.innerText || ''), null, { timeout: 6000 });
  const cancelTxt = await page.locator('.account-order').first().innerText();
  ok('customer can cancel confirmed order', /Cancelled/i.test(cancelTxt) && /Refund pending/i.test(cancelTxt), cancelTxt.slice(0, 180));
  const afterCancel = await page.evaluate((id) => { const raw = window.__ashMock.raw(); const o = raw.orders.find((x) => x.id === id); const v = o.order_items[0].variant_id; const stock = raw.products.find((p) => p.slug === 'test-heavyweight-tee').product_variants.find((x) => x.id === v).stock; return { status: o.status, pay: o.payment_status, stock, reason: o.cancel_reason }; }, orderId);
  ok('cancel releases reserved stock and marks refund pending', afterCancel.status === 'cancelled' && afterCancel.pay === 'refund_pending' && afterCancel.stock === 12, JSON.stringify(afterCancel));
  ok('no cancel/return buttons remain on cancelled order', await page.locator('.account-order [data-cancel-order], .account-order [data-return-order]').count() === 0);
  flush('orders');

  // 14. Reset password (recovery session = signed in) then re-login with new password
  await page.goto(BASE + '/reset-password.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('#resetForm');
  await page.fill('#newPassword', pw2);
  await page.fill('#newConfirm', pw2);
  await page.locator('#resetForm button[type="submit"]').click();
  await page.waitForSelector('#resetResult:not([hidden])', { timeout: 6000 });
  ok('reset password updates', /Password updated/i.test(await page.locator('#resetResult').innerText()));
  // sign out via store module (session cookie abstraction) -> use account page button
  await page.goto(BASE + '/account.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('#profileForm');
  await page.locator('[data-sign-out]').click();
  await page.waitForURL(/index\.html/, { timeout: 8000 });
  await page.goto(BASE + '/login.html', { waitUntil: 'networkidle' });
  await page.fill('#loginEmail', email);
  await page.fill('#loginPassword', pw1);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForSelector('#loginError:not([hidden])', { timeout: 6000 });
  ok('old password no longer works', /Incorrect email or password/i.test(await page.locator('#loginError').innerText()));
  await page.fill('#loginPassword', pw2);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForURL(/account\.html/, { timeout: 8000 });
  ok('new password signs in', /Hello, Test/i.test(await page.locator('#main h1').innerText()));
  flush('reset');

  // 15. Non-admin cannot use admin APIs
  const guard = await page.evaluate(async () => {
    const mod = await import('/js/prod/store.js');
    const out = {};
    try { await mod.Store.api.admin.stats(); out.stats = 'ALLOWED'; } catch (e) { out.stats = e.code || e.message; }
    try { await mod.Store.api.admin.listOrders(); out.orders = 'ALLOWED'; } catch (e) { out.orders = e.code || e.message; }
    try { await mod.Store.api.admin.saveCoupon({ code: 'HACK', discount_type: 'percent', discount_value: 90 }); out.coupon = 'ALLOWED'; } catch (e) { out.coupon = e.code || e.message; }
    try { await mod.Store.api.admin.adjustInventory('x', 100, 'hack'); out.stock = 'ALLOWED'; } catch (e) { out.stock = e.code || e.message; }
    try { const o = window.__ashMock.raw().orders[0]; await mod.Store.api.admin.updateOrderStatus(o.id, 'refunded'); out.order = 'ALLOWED'; } catch (e) { out.order = e.code || e.message; }
    out.isAdmin = mod.Store.isAdmin;
    return out;
  });
  ok('customer blocked from admin APIs', guard.stats === 'FORBIDDEN' && guard.orders === 'FORBIDDEN' && guard.coupon === 'FORBIDDEN' && guard.stock === 'FORBIDDEN' && guard.order === 'FORBIDDEN' && guard.isAdmin === false, JSON.stringify(guard));

  // 16. Signed-out admin page redirect shows login (tested in admin flow too)
  const failed = results.filter((r) => !r.pass);
  console.log('\nTOTAL', results.length, 'FAILED', failed.length);
  await browser.close();
})();

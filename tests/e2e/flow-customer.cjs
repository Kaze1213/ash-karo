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
const SHOTS = process.env.ASH_TEST_SHOTS || path.join(os.tmpdir(), 'ash-e2e-customer-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const ok = (name, cond, extra) => { results.push({ name, pass: Boolean(cond), extra }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 950 } });
  const page = await ctx.newPage();
  const issues = [];
  page.on('console', (m) => { if (m.type() === 'error') issues.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => issues.push('pageerror: ' + (e.stack || e.message).slice(0, 600)));
  page.on('response', (r) => { if (r.status() >= 400) issues.push('http ' + r.status() + ': ' + r.url().slice(0, 130)); });
  const shot = async (n) => page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: false });

  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.clear();
    window.__ashMock.seedCatalogue();
    window.__ashMock.mutate((db) => { db.settings['checkout.online_payments_enabled'] = true; });
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await shot('01-home');
  const homeText = await page.locator('#main').innerText();
  ok('home shows featured/test product', /Test Heavyweight Tee/i.test(homeText), homeText.slice(0, 80).replace(/\n/g, ' | '));
  ok('home has no demo banner', !/demo checkout|free shipping above/i.test(homeText));
  const homeCards = await page.locator('#main .product-card, #main article').count();
  ok('home product cards rendered', homeCards > 0, 'cards=' + homeCards);

  // Shop
  await page.goto(BASE + '/shop.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await shot('02-shop');
  const shopText = await page.locator('#main').innerText();
  ok('shop lists seeded products', /test heavyweight tee/i.test(shopText) && /test utility cargo/i.test(shopText));
  // category filter via URL
  await page.goto(BASE + '/shop.html?category=tshirts', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  const catText = await page.locator('#main').innerText();
  ok('category filter shows tees only', /Test Heavyweight Tee/i.test(catText) && !/Test Straight Jeans/i.test(catText));
  // search
  await page.goto(BASE + '/shop.html?q=jeans', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  const qText = await page.locator('#main').innerText();
  ok('search q=jeans returns jeans', /Test Straight Jeans/i.test(qText) && !/Test Heavyweight Tee/i.test(qText));
  ok('shop console clean', issues.length === 0, issues.join(' || '));
  issues.length = 0;

  // Product
  await page.goto(BASE + '/product.html?slug=test-heavyweight-tee', { waitUntil: 'networkidle' });
  await page.waitForSelector('#productInfo h1', { timeout: 8000 });
  await page.waitForTimeout(500);
  await shot('03-product');
  const pTitle = await page.locator('#productInfo h1').innerText();
  ok('product page title', pTitle.toLowerCase() === 'test heavyweight tee', pTitle);
  // check JSON-LD product script present
  const ldCount = await page.evaluate(() => document.querySelectorAll('script[data-pdp-ld]').length);
  const ldContent = await page.evaluate(() => Array.from(document.querySelectorAll('script[data-pdp-ld]')).map((s) => s.textContent.slice(0, 60)));
  ok('product JSON-LD injected', ldCount >= 1, ldContent.join(' | '));
  await page.locator('[data-color]').first().click();
  await page.waitForTimeout(150);
  await page.locator('[data-size]:not([disabled])').nth(1).click();
  await page.waitForTimeout(150);
  const stockTxt = await page.locator('[data-pdp-stock]').innerText();
  ok('stock text shows after variant select', /Only \d+ left|In stock/.test(stockTxt), stockTxt);
  await page.locator('#productInfo [data-wishlist]').click();
  await page.waitForTimeout(300);
  const wlLabel = await page.locator('#productInfo [data-wishlist-label]').innerText();
  ok('guest wishlist toggles', /saved to wishlist/i.test(wlLabel), wlLabel);
  await page.locator('[data-add-to-bag]').click();
  await page.waitForTimeout(300);
  const cartCount = await page.evaluate(() => document.querySelector('[data-cart-count]')?.textContent || '');
  ok('header cart count = 1', cartCount.trim() === '1', 'count=' + cartCount);
  // size guide modal
  await page.locator('[data-size-guide]').first().click();
  await page.waitForTimeout(300);
  const modalTxt = await page.evaluate(() => document.querySelector('#ashModal .modal__panel')?.innerText || '');
  ok('size guide modal honest (not published)', /not been published|not available|size chart/i.test(modalTxt), modalTxt.slice(0, 80).replace(/\n/g, ' | '));
  await shot('04-sizeguide');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  ok('product console clean', issues.length === 0, issues.join(' || '));
  issues.length = 0;

  // Cart
  await page.goto(BASE + '/cart.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await shot('05-cart');
  const cartText = await page.locator('#main').innerText();
  ok('cart shows added line', /Test Heavyweight Tee/i.test(cartText));
  ok('cart has checkout link', await page.locator('[data-checkout-link]').count() > 0);
  const cartFilled = await page.locator('#main input').count();

  // Checkout
  await page.locator('[data-checkout-link]').first().click();
  await page.waitForSelector('#checkoutForm', { timeout: 8000 });
  await page.waitForTimeout(500);
  await shot('06-checkout');
  await page.fill('#coName', 'Test Buyer');
  await page.fill('#coPhone', '9876543210');
  await page.fill('#coEmail', 'buyer@example.com');
  await page.fill('#coLine1', '12 Test Street, Flat 4');
  await page.fill('#coCity', 'Pune');
  await page.selectOption('#coState', 'Maharashtra');
  await page.fill('#coPin', '411001');
  await page.waitForTimeout(200);
  // First try invalid PIN to test validation
  await page.fill('#coPin', '4110');
  await page.click('[data-place-order]');
  await page.waitForTimeout(300);
  const pinErr = await page.locator('[data-error-for="pincode"]').innerText().catch(() => '');
  ok('client validation catches bad PIN', /6-digit PIN/i.test(pinErr), pinErr);
  await page.fill('#coPin', '411001');
  await page.waitForTimeout(200);
  await page.click('[data-place-order]');
  await page.waitForSelector('[data-mock-pay]', { timeout: 8000 });
  await page.waitForTimeout(300);
  await shot('07-checkout-mockpay');
  const mockTxt = await page.locator('#checkoutRoot').innerText();
  ok('mock pay panel clearly labelled test build', /mock\/test build|no real payment/i.test(mockTxt));
  await page.click('[data-mock-pay]');
  await page.waitForURL(/order-confirmation\.html/, { timeout: 10000 });
  await page.waitForTimeout(900);
  await shot('08-confirmation');
  const confText = await page.locator('#main').innerText();
  ok('confirmation shows confirmed/paid', /confirmed/i.test(confText) && /paid/i.test(confText), confText.slice(0, 150).replace(/\n/g, ' | '));
  const orderNumber = (confText.match(/ASH-\d{6}-\d{4}/) || [''])[0];
  ok('order number displayed', Boolean(orderNumber), orderNumber);
  ok('checkout+confirmation console clean', issues.length === 0, issues.join(' || '));
  issues.length = 0;

  // Verify cart is now empty & stock decremented in mock DB
  const dbAfter = await page.evaluate(() => { const d = window.__ashMock.raw(); const o = d.orders[0]; return { orders: d.orders.length, status: o.status, pay: o.payment_status, stock: d.products.find((p) => p.slug === 'test-heavyweight-tee').product_variants.filter((v) => v.stock !== 12).map((v) => v.size + ':' + v.stock) }; });
  ok('mock DB has paid confirmed order with decremented stock', dbAfter.orders === 1 && dbAfter.status === 'confirmed' && dbAfter.pay === 'paid' && dbAfter.stock.length === 1, JSON.stringify(dbAfter));

  // Track
  await page.goto(BASE + '/track.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.fill('#trackForm [name="order"], #trackForm input[id*="order" i]', orderNumber);
  const contactSel = '#trackForm [name="contact"]';
  await page.fill(contactSel, 'buyer@example.com');
  await page.locator('#trackForm button[type="submit"]').click();
  await page.waitForTimeout(800);
  await shot('09-track');
  const trackText = await page.locator('#trackResult').innerText();
  ok('track shows order status', /Confirmed/i.test(trackText), trackText.slice(0, 120).replace(/\n/g, ' | '));
  ok('track console clean', issues.length === 0, issues.join(' || '));
  issues.length = 0;

  // Wishlist page (guest)
  await page.goto(BASE + '/wishlist.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const wlText = await page.locator('#main').innerText();
  ok('guest wishlist page lists saved product', /Test Heavyweight Tee/i.test(wlText), wlText.slice(0, 100).replace(/\n/g, ' | '));
  ok('wishlist console clean', issues.length === 0, issues.join(' || '));

  const failed = results.filter((r) => !r.pass);
  console.log('\nTOTAL', results.length, 'FAILED', failed.length);
  await browser.close();
})();

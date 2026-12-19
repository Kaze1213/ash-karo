/* Accessibility audit with axe-core against the mock/test build.
   Set AXE_PATH to an axe-core minified bundle (axe.min.js):
     PLAYWRIGHT_PATH=... CHROME_PATH=... AXE_PATH=... ASH_TEST_BASE=http://localhost:4180 node tests/e2e/a11y.cjs
   Serious/critical violations fail the run; moderate/minor are printed for review. */
const os = require('os');
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')); }
catch (err) { console.error('Playwright is required for E2E tests. Set PLAYWRIGHT_PATH to the playwright module.'); throw err; }
const BASE = process.env.ASH_TEST_BASE || 'http://localhost:4180';
const AXE_PATH = process.env.AXE_PATH;
if (!AXE_PATH || !fs.existsSync(AXE_PATH)) { console.error('AXE_PATH must point to axe.min.js — accessibility audit skipped.'); process.exit(2); }
const AXE = fs.readFileSync(AXE_PATH, 'utf8');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  let exitCode = 0;
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 950 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(9000);
    const results = [];
    const ok = (name, cond, extra) => { results.push({ name, pass: Boolean(cond) }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' - ' + String(extra).replace(/\s+/g, ' ').slice(0, 320) : '')); };
    let seriousCount = 0;
    async function audit(label) {
      await page.addScriptTag({ content: AXE }).catch(() => {});
      const res = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
        return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }));
      });
      const blocking = res.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      const minor = res.filter((v) => !blocking.includes(v));
      ok('a11y ' + label + ': no serious/critical axe violations', blocking.length === 0, blocking.map((v) => `${v.id} (${v.impact}, ${v.nodes}) ${v.targets.join(' ; ')}`).join(' || ') || ('clean' + (minor.length ? ' (minor: ' + minor.map((v) => v.id + ' x' + v.nodes).join(', ') + ')' : '')));
      seriousCount += blocking.reduce((a, v) => a + v.nodes, 0);
    }

    // Seed a realistic mock state, then audit with data.
    await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      localStorage.clear();
      window.__ashMock.seedCatalogue(); window.__ashMock.seedCustomer(); window.__ashMock.seedAdmin();
      window.__ashMock.mutate((db) => { db.settings['checkout.online_payments_enabled'] = true; });
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    await audit('home (catalogue seeded)');

    const seedInfo = await page.evaluate(() => {
      const db = window.__ashMock.raw();
      const prod = (db.products || []).find((p) => p.status === 'published' && p.slug);
      const variant = prod ? (prod.product_variants || []).find((v) => v.is_active !== false && (v.stock || 0) > 0) : null;
      return { slug: prod ? prod.slug : null, variantId: variant ? variant.id : null };
    });
    ok('seeded catalogue has a published product and in-stock variant', Boolean(seedInfo.slug && seedInfo.variantId), JSON.stringify(seedInfo));

    const productUrl = BASE + '/product.html?slug=' + encodeURIComponent(seedInfo.slug || '');
    await page.goto(productUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('#productInfo h1', { timeout: 8000 });
    await page.waitForTimeout(350);
    await audit('product page');

    await page.goto(BASE + '/shop.html', { waitUntil: 'networkidle' });
    await page.waitForSelector('.product-card, .empty-state', { timeout: 8000 });
    await page.waitForTimeout(350);
    await audit('shop listing');

    // Add an in-stock variant through the Store facade so cart/checkout have real content.
    await page.goto(productUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('#productInfo h1', { timeout: 8000 });
    await page.evaluate(async (vid) => {
      const m = await import('/js/prod/store.js');
      m.Store.addToCart(vid, 1);
    }, seedInfo.variantId);
    await page.goto(BASE + '/cart.html', { waitUntil: 'networkidle' });
    await page.waitForSelector('.cart-line', { timeout: 8000 });
    await page.waitForTimeout(400);
    await audit('cart');
    await page.goto(BASE + '/checkout.html', { waitUntil: 'networkidle' });
    await page.waitForSelector('#checkoutForm', { timeout: 8000 });
    await page.waitForTimeout(400);
    await audit('checkout');

    for (const p of ['login.html', 'register.html', 'forgot-password.html', 'track.html', 'about.html', 'contact.html', 'faq.html', 'returns-policy.html', 'privacy.html', 'wishlist.html']) {
      await page.goto(BASE + '/' + p, { waitUntil: 'networkidle' });
      await page.waitForTimeout(400);
      await audit(p);
    }

    // Empty catalogue home state (blank mock DB, page reloads itself).
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle', timeout: 9000 }).catch(() => {}),
      page.evaluate(() => window.__ashMock.reset())
    ]);
    await page.waitForTimeout(700);
    await audit('home (empty catalogue)');

    // Admin login + overview + product editor
    await page.goto(BASE + '/admin/', { waitUntil: 'networkidle' });
    await page.waitForSelector('#admLoginForm', { timeout: 8000 });
    await page.evaluate(() => { window.__ashMock.seedAdmin(); window.__ashMock.seedCatalogue(); });
    await page.fill('#admEmail', 'admin@ash.test');
    await page.fill('#admPassword', 'Admin#12345');
    await page.click('#admLoginBtn');
    await page.waitForSelector('#admShell .adm-kpis', { timeout: 10000 });
    await page.waitForTimeout(500);
    await audit('admin overview');
    await page.goto(BASE + '/admin/#/products/new', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#admView form', { timeout: 8000 });
    await page.waitForTimeout(500);
    await audit('admin product editor');

    const failed = results.filter((r) => !r.pass);
    console.log('\nTOTAL ' + results.length + ' FAILED ' + failed.length + ' (serious/critical nodes: ' + seriousCount + ')');
    exitCode = failed.length ? 1 : 0;
  } catch (err) {
    console.error(err);
    exitCode = 1;
  } finally {
    await browser.close().catch(() => {});
  }
  process.exitCode = exitCode;
})();

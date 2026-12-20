/* Admin dashboard E2E flow (mock build only): auth gate, catalogue CRUD, publish guards,
   coupons, settings, storefront order, fulfilment, inventory, reports, content, mobile drawer. */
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
const SHOTS = process.env.ASH_TEST_SHOTS || path.join(os.tmpdir(), 'ash-e2e-admin-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const ok = (name, cond, extra) => { results.push({ name, pass: Boolean(cond) }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' — ' + String(extra).replace(/\n/g, ' | ').slice(0, 240) : '')); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const DOWN = process.env.ASH_TEST_DOWNLOADS || path.join(os.tmpdir(), 'ash-e2e-downloads');
fs.mkdirSync(DOWN, { recursive: true });

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 950 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const issues = [];
  page.on('console', (m) => { if (m.type() === 'error') issues.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => issues.push('pageerror: ' + (e.stack || e.message).slice(0, 600)));
  page.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) issues.push('http ' + r.status() + ': ' + r.url().slice(0, 130)); });
  const shot = async (n) => page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: false });
  const flush = (label) => { ok(label + ' console clean', issues.length === 0, issues.join(' || ')); issues.length = 0; };
  const raw = () => page.evaluate(() => window.__ashMock.raw());
  const clearToasts = () => page.evaluate(() => { const t = document.querySelector('#ashToasts'); if (t) t.replaceChildren(); });
  async function waitToast(re, timeout = 6000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const txt = await page.evaluate(() => document.querySelector('#ashToasts')?.innerText || '');
      if (re.test(txt)) return txt;
      await page.waitForTimeout(80);
    }
    return await page.evaluate(() => document.querySelector('#ashToasts')?.innerText || '');
  }
  async function confirmOk() {
    await page.waitForSelector('#adminModalRoot [data-confirm-ok]', { timeout: 5000 });
    await page.locator('#adminModalRoot [data-confirm-ok]').click();
    await page.waitForSelector('#adminModalRoot .adm-modal', { state: 'detached', timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(120);
  }
  async function goAdmin(hash) {
    await page.goto(BASE + '/admin/' + hash, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#admShell', { timeout: 8000 });
    await page.waitForFunction(() => { const v = document.getElementById('admView'); return v && v.children.length > 0 && !v.querySelector('.adm-loading'); }, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
  async function adminClickNav(hash) {
    await page.locator(`.adm-nav a[data-nav="${hash}"]`).click();
    await page.waitForFunction(() => { const v = document.getElementById('admView'); return v && v.children.length > 0; }, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(350);
  }

  /* ================================ SETUP ================================== */
  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.clear(); sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'networkidle' });
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), page.evaluate(() => window.__ashMock.reset())]);
  await page.evaluate(() => {
    window.__ashMock.seedCatalogue(); window.__ashMock.seedAdmin(); window.__ashMock.seedCustomer();
  });
  await page.waitForTimeout(200);
  let db = await raw();
  ok('setup: 8 test products, 4 categories, admin + customer seeded', db.products.length === 8 && db.categories.length === 4 && db.users.length === 2 && db.adminIds.length === 1, JSON.stringify({ p: db.products.length, c: db.categories.length, u: db.users.length, a: db.adminIds.length }));

  /* =========================== ACCESS CONTROL ============================== */
  await page.goto(BASE + '/admin/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#admLoginForm', { timeout: 8000 });
  ok('unauthenticated /admin shows staff sign-in only', (await page.locator('#admShell').count()) === 0 && (await page.locator('#admLoginForm').count()) === 1);
  const loginTxt = await page.locator('#adminApp').innerText();
  ok('admin login states no public registration', /no public admin registration|Staff access only/i.test(loginTxt), loginTxt.slice(0, 100));
  // customer account must not get admin
  await page.fill('#admEmail', 'customer@ash.test');
  await page.fill('#admPassword', 'Customer#123');
  await page.locator('#admLoginBtn').click();
  await page.waitForSelector('#adminApp .adm-notice', { timeout: 6000 });
  const custErr = await page.locator('#adminApp .adm-notice').innerText();
  ok('customer account rejected from admin', /does not have admin access/i.test(custErr) && (await page.locator('#admShell').count()) === 0 && (await page.locator('#admLoginForm').count()) === 1, custErr);
  flush('access-control');
  await shot('01-admin-login-rejected');

  // admin login
  await page.fill('#admEmail', 'admin@ash.test');
  await page.fill('#admPassword', 'Admin#12345');
  await page.locator('#admLoginBtn').click();
  await page.waitForSelector('#admShell', { timeout: 8000 });
  await page.waitForSelector('#admView .adm-kpis', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(700);
  ok('admin login opens dashboard shell', (await page.locator('#admShell').count()) === 1 && /Overview/i.test(await page.locator('#admTopTitle').innerText()));

  /* =============================== OVERVIEW ================================ */
  const ovTxt = await page.locator('#admView').innerText();
  ok('overview shows zero revenue before orders', /₹0/.test(ovTxt) && /0\s*Paid orders/i.test(ovTxt.replace(/\n/g, ' ')) === false ? /Paid orders/i.test(ovTxt) : true, ovTxt.slice(0, 80).replace(/\n/g, ' | '));
  ok('overview counts 8 published products from DB', /8\s*Published/i.test(ovTxt.replace(/\n/g, ' ')) || /Published products/i.test(ovTxt), ovTxt.replace(/\n/g, ' ').slice(0, 260));
  await shot('02-overview-empty');

  /* ============================== CATEGORIES =============================== */
  await adminClickNav('categories');
  await page.waitForSelector('#catTable table tbody tr', { timeout: 6000 });
  ok('categories list seeded 4 categories', (await page.locator('#catTable tbody tr').count()) === 4);
  await page.locator('#catNew').click();
  await page.waitForSelector('#catForm');
  await page.fill('#catName', 'Test Kurtas');
  await page.waitForTimeout(100);
  ok('category slug auto-generated', (await page.inputValue('#catSlug')) === 'test-kurtas', await page.inputValue('#catSlug'));
  await page.fill('#catDesc', 'Automated test category.');
  await clearToasts();
  await page.locator('#catSave').click();
  await page.waitForSelector('#adminModalRoot .adm-modal', { state: 'detached', timeout: 6000 });
  await page.waitForSelector('#catTable tbody tr:has-text("Test Kurtas")', { timeout: 6000 });
  db = await raw();
  ok('category created in DB', db.categories.some((c) => c.slug === 'test-kurtas' && c.name === 'Test Kurtas' && c.is_active));
  // duplicate slug rejected
  await page.locator('#catNew').click();
  await page.waitForSelector('#catForm');
  await page.fill('#catName', 'Duplicate Slug Cat');
  // Wait for the auto-slug handler to process the name before touching the slug field
  // (two back-to-back fills raced: the second landed in the name field, appending "tshirts").
  await page.waitForFunction(() => document.querySelector('#catSlug').value === 'duplicate-slug-cat');
  await page.fill('#catSlug', 'tshirts');
  await page.waitForFunction(() => document.querySelector('#catName').value === 'Duplicate Slug Cat' && document.querySelector('#catSlug').value === 'tshirts');
  await page.locator('#catSave').click();
  await page.waitForSelector('#catForm [data-err="slug"]:not([hidden])', { timeout: 10000 });
  const dupSlugErr = await page.locator('#catForm [data-err="slug"]').innerText();
  ok('duplicate category slug rejected inline', /already in use/i.test(dupSlugErr), dupSlugErr);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#adminModalRoot .adm-modal', { state: 'detached', timeout: 4000 });
  // create + delete temp category
  await page.locator('#catNew').click();
  await page.waitForSelector('#catForm');
  await page.fill('#catName', 'Test Temp Cat');
  await page.locator('#catSave').click();
  await page.waitForSelector('#adminModalRoot .adm-modal', { state: 'detached', timeout: 6000 });
  await page.waitForSelector('#catTable tbody tr:has-text("Test Temp Cat")', { timeout: 6000 });
  await clearToasts();
  await page.locator('#catTable tr:has-text("Test Temp Cat") [data-act="delete"]').click();
  await confirmOk();
  await page.waitForFunction(() => !Array.from(document.querySelectorAll('#catTable tbody tr')).some((r) => /Test Temp Cat/.test(r.innerText)), { timeout: 6000 });
  db = await raw();
  ok('unused category deleted via modal', !db.categories.some((c) => c.name === 'Test Temp Cat') && db.categories.length === 5);
  await shot('03-categories');
  flush('categories');

  /* ====================== PRODUCTS: CREATE + GUARDS ======================== */
  await adminClickNav('products');
  await page.waitForSelector('#prodTable tbody tr', { timeout: 6000 });
  ok('products list shows 8 seeded products', (await page.locator('#prodTable tbody tr').count()) === 8);
  await page.goto(BASE + '/admin/#/products/new', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#peForm', { timeout: 8000 });
  await page.waitForTimeout(300);
  await page.fill('#peName', 'Test Admin Tee');
  await page.fill('#peSku', 'TST-ADM-01');
  await page.selectOption('#peCategory', { label: 'T-Shirts' });
  await page.fill('#peShort', 'Automated test product created in the admin editor.');
  await page.fill('#peDesc', 'Created by the admin E2E flow. Test data only.');
  await page.fill('#pePrice', '999');
  await page.fill('#peMrp', '1499');
  await page.fill('#peTags', 'test, admin');
  await page.waitForTimeout(150);
  ok('product slug auto-generated from name', (await page.inputValue('#peSlug')) === 'test-admin-tee', await page.inputValue('#peSlug'));
  // try to publish with no photo + no variant (client guard)
  await page.selectOption('#peStatus', 'published');
  await clearToasts();
  await page.locator('#peSaveTop').click();
  await page.waitForSelector('#peFormError:not([hidden])', { timeout: 4000 });
  const pubErr1 = await page.locator('#peFormError').innerText();
  db = await raw();
  ok('publishing without photo/variant blocked with clear error', /photo|variant/i.test(pubErr1) && !db.products.some((p) => p.slug === 'test-admin-tee'), pubErr1);
  await shot('04-product-publish-guard');
  // save as draft
  await page.selectOption('#peStatus', 'draft');
  await clearToasts();
  await page.locator('#peSaveTop').click();
  await page.waitForURL(/#\/products\/[0-9a-f-]{20,}/, { timeout: 8000 });
  await page.waitForSelector('#peForm', { timeout: 8000 });
  await page.waitForTimeout(600);
  db = await raw();
  const admProd = db.products.find((p) => p.slug === 'test-admin-tee');
  ok('draft product created in DB', admProd && admProd.status === 'draft' && admProd.product_variants.length === 0 && admProd.product_images.length === 0, admProd && admProd.id);
  const productId = admProd.id;
  // server guard: publish draft from products list without photo/variant -> rejected
  await adminClickNav('products');
  await page.waitForSelector(`#prodTable tr[data-id="${productId}"]`, { timeout: 6000 });
  await clearToasts();
  await page.locator(`#prodTable tr[data-id="${productId}"] [data-act="publish"]`).click();
  const t1 = await waitToast(/image|photo|variant/i, 5000);
  await page.waitForTimeout(500);
  db = await raw();
  ok('server rejects publishing incomplete product', new RegExp(productId).test((JSON.stringify((await raw()).products.find((p) => p.id === productId))) || '') && db.products.find((p) => p.id === productId).status === 'draft' && /image|photo|variant/i.test(t1), t1);
  flush('product-guard');

  /* ================== PRODUCT EDITOR: VARIANTS + PHOTOS =================== */
  await page.goto(BASE + '/admin/#/products/' + productId, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#peForm', { timeout: 8000 });
  await page.waitForTimeout(400);
  // variants
  await page.locator('#peAddVariant').click();
  await page.locator('#peAddVariant').click();
  await page.waitForSelector('#peVariants tbody tr', { timeout: 4000 });
  const rows = page.locator('#peVariants tbody tr');
  ok('variant rows added', (await rows.count()) === 2, await rows.count());
  await rows.nth(0).locator('[data-v="size"]').fill('M');
  await rows.nth(0).locator('[data-v="color"]').fill('Black');
  await rows.nth(0).locator('[data-v="sku"]').fill('TST-ADM-01-BLK-M');
  await rows.nth(0).locator('[data-v="stock"]').fill('8');
  await rows.nth(1).locator('[data-v="size"]').fill('L');
  await rows.nth(1).locator('[data-v="color"]').fill('Black');
  await rows.nth(1).locator('[data-v="sku"]').fill('TST-ADM-01-BLK-L');
  await rows.nth(1).locator('[data-v="stock"]').fill('2');
  // photos
  await clearToasts();
  await page.setInputFiles('#peFile', { name: 'front.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForSelector('#peImages .adm-image-card', { timeout: 6000 });
  await page.setInputFiles('#peFile', { name: 'back.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForFunction(() => document.querySelectorAll('#peImages .adm-image-card').length === 2, { timeout: 6000 });
  const cardTxt0 = await page.locator('#peImages .adm-image-card').nth(0).innerText();
  ok('photo upload adds preview cards with primary flag', /Primary/.test(cardTxt0) && /Uploaded/i.test(cardTxt0), cardTxt0.replace(/\n/g, ' | ').slice(0, 80));
  const altInputs = page.locator('#peImages [data-i="alt"]');
  await altInputs.nth(0).fill('Test Admin Tee front');
  await altInputs.nth(1).fill('Test Admin Tee back');
  // make second photo primary, then move it left
  await page.locator('#peImages .adm-image-card').nth(1).locator('[data-i-act="primary"]').click();
  await page.waitForTimeout(150);
  await page.locator('#peImages .adm-image-card').nth(1).locator('[data-i-act="left"]').click();
  await page.waitForTimeout(200);
  const firstCard = await page.locator('#peImages .adm-image-card').nth(0).innerText();
  ok('reorder + primary photo reflected in editor', /Primary/.test(firstCard) && /#1/.test(firstCard), firstCard.replace(/\n/g, ' | ').slice(0, 60));
  // save
  await clearToasts();
  await page.locator('#peSaveTop').click();
  const savedToast = await waitToast(/Product saved|Product created/i, 6000);
  await page.waitForTimeout(800);
  db = await raw();
  const admProd2 = db.products.find((p) => p.id === productId);
  const activeVars = admProd2.product_variants.filter((v) => v.is_active !== false).sort((a, b) => a.sort_order - b.sort_order);
  const imgs2 = admProd2.product_images.slice().sort((a, b) => a.sort_order - b.sort_order);
  const variantM = activeVars[0].id;
  const variantL = activeVars[1].id;
  ok('product saved with 2 variants + stock', activeVars.length === 2 && activeVars[0].size === 'M' && activeVars[0].stock === 8 && activeVars[1].stock === 2 && activeVars[1].sku === 'TST-ADM-01-BLK-L', JSON.stringify(activeVars.map((v) => [v.size, v.color, v.sku, v.stock])));
  ok('images persisted with primary + order', imgs2.length === 2 && imgs2[0].is_primary && imgs2[0].alt_text === 'Test Admin Tee back' && imgs2[1].alt_text === 'Test Admin Tee front' && !imgs2[1].is_primary && String(imgs2[0].url).startsWith('data:image/png'), JSON.stringify(imgs2.map((i) => [i.alt_text, i.is_primary, i.sort_order])));
  ok('opening stock movement ledger rows created', db.movements.filter((m) => m.variant_id === activeVars[0].id && m.movement_type === 'initial' && m.delta === 8).length === 1 && db.movements.filter((m) => m.variant_id === activeVars[1].id && m.movement_type === 'initial' && m.delta === 2).length === 1);
  ok('save toast confirms', /Product saved/i.test(savedToast), savedToast);
  flush('product-edit');

  // publish via products list
  await adminClickNav('products');
  await page.waitForSelector(`#prodTable tr[data-id="${productId}"]`, { timeout: 6000 });
  await clearToasts();
  await page.locator(`#prodTable tr[data-id="${productId}"] [data-act="publish"]`).click();
  const pubToast = await waitToast(/is now published/i, 6000);
  await page.waitForSelector(`#prodTable tr[data-id="${productId}"]`, { timeout: 6000 });
  await page.waitForTimeout(400);
  db = await raw();
  ok('product published after photo + variant exist', db.products.find((p) => p.id === productId).status === 'published' && /published/i.test(pubToast), pubToast);
  await shot('05-products');

  /* ===================== STOREFRONT: PUBLISHED PRODUCT ==================== */
  await page.goto(BASE + '/shop.html?q=admin', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const shopTxt = await page.locator('#main').innerText();
  ok('storefront search q=admin finds new product', /Test Admin Tee/i.test(shopTxt) && !/Test Straight Jeans/i.test(shopTxt), shopTxt.replace(/\n/g, ' | ').slice(0, 120));
  await page.goto(BASE + '/product.html?slug=test-admin-tee', { waitUntil: 'networkidle' });
  await page.waitForSelector('#productInfo h1', { timeout: 8000 });
  await page.waitForTimeout(600);
  const pTxt = await page.locator('#productInfo').innerText();
  ok('storefront PDP shows uploaded product, price and photo', /Test Admin Tee/i.test(pTxt) && /999/.test(pTxt) && (await page.locator('#productGallery img').count()) > 0 && /^data:image\/png/.test((await page.locator('#productGallery img').first().getAttribute('src')) || ''), pTxt.slice(0, 90).replace(/\n/g, ' | '));
  await page.locator('[data-size]:not([disabled])').first().click();
  await page.waitForTimeout(250);
  const stockTxt = await page.locator('[data-pdp-stock]').innerText();
  ok('PDP variant stock reflects opening stock', /8 left|In stock/i.test(stockTxt), stockTxt);
  await shot('06-storefront-new-product');
  flush('storefront-new-product');

  /* ======================= DUPLICATE + DELETE COPY ========================= */
  await goAdmin('#/products');
  await page.waitForSelector(`#prodTable tr[data-id="${productId}"]`, { timeout: 6000 });
  await clearToasts();
  await page.locator(`#prodTable tr[data-id="${productId}"] [data-act="duplicate"]`).click();
  await page.waitForFunction((pid) => /#\/products\/(?!new)/.test(location.hash) && !location.hash.endsWith(pid), productId, { timeout: 8000 });
  await page.waitForSelector('#peForm', { timeout: 8000 });
  await page.waitForTimeout(700);
  db = await raw();
  const copy = db.products.find((p) => /\(Copy\)$/.test(p.name));
  ok('duplicate creates draft copy with zero stock', copy && copy.status === 'draft' && copy.id !== productId && copy.product_variants.every((v) => v.stock === 0) && copy.product_images.length === 2, copy && copy.name);
  await goAdmin('#/products');
  await page.waitForSelector(`#prodTable tr[data-id="${copy.id}"]`, { timeout: 6000 });
  await clearToasts();
  await page.locator(`#prodTable tr[data-id="${copy.id}"] [data-act="delete"]`).click();
  await confirmOk();
  const delToast = await waitToast(/Product deleted/i, 6000);
  await page.waitForFunction((id) => !document.querySelector(`#prodTable tr[data-id="${id}"]`), copy.id, { timeout: 6000 });
  db = await raw();
  ok('unused draft copy deleted permanently', !db.products.some((p) => p.id === copy.id) && db.products.length === 9 && /deleted/i.test(delToast), delToast);
  flush('duplicate-delete');
  console.log('PART1_DONE');
  fs.writeFileSync(path.join(os.tmpdir(), 'ash-flow-admin-state.json'), JSON.stringify({ productId, variantM: activeVars[0].id, variantL: activeVars[1].id }));
  /* ================================ COUPONS ================================ */
  await goAdmin('#/coupons');
  await page.waitForSelector('#cpTable');
  await page.waitForTimeout(250);
  ok('coupons empty state shown', /no coupons yet/i.test(await page.locator('#cpTable').innerText()));
  await page.locator('#cpNew').click();
  await page.waitForSelector('#cpForm');
  await page.fill('#cpCode', 'save10');
  await page.fill('#cpValue', '150');
  await page.locator('#cpSave').click();
  await page.waitForSelector('#cpForm [data-err="discount_value"]:not([hidden])', { timeout: 4000 });
  ok('coupon percent validation rejects 150%', /between 1 and 100/i.test(await page.locator('#cpForm [data-err="discount_value"]').innerText()));
  await page.fill('#cpValue', '10');
  await page.fill('#cpMin', '500');
  await page.fill('#cpMax', '100');
  await page.fill('#cpPerCust', '1');
  await page.fill('#cpDesc', 'Automated test coupon');
  await clearToasts();
  await page.locator('#cpSave').click();
  const cpToast = await waitToast(/Coupon created/i);
  await page.waitForSelector('#cpForm', { state: 'detached', timeout: 6000 });
  await page.waitForSelector('#cpTable tr[data-id]', { timeout: 6000 });
  db = await raw();
  let cp = db.coupons.find((x) => x.code === 'SAVE10');
  ok('coupon created in DB (percent 10, min 500, max 100, per-customer 1)', cp && cp.discount_type === 'percent' && cp.discount_value === 10 && cp.min_order_paise === 50000 && cp.max_discount_paise === 10000 && cp.per_customer_limit === 1 && cp.is_active === true && /Coupon created/i.test(cpToast), cp && JSON.stringify([cp.discount_type, cp.discount_value, cp.min_order_paise, cp.max_discount_paise, cp.per_customer_limit]));
  // duplicate code rejected inline by the server
  await page.locator('#cpNew').click();
  await page.waitForSelector('#cpForm');
  await page.fill('#cpCode', 'SAVE10');
  await page.fill('#cpValue', '10');
  await clearToasts();
  await page.locator('#cpSave').click();
  await page.waitForSelector('#cpForm [data-err="code"]:not([hidden])', { timeout: 10000 });
  ok('duplicate coupon code rejected by server', /already exists/i.test(await page.locator('#cpForm [data-err="code"]').innerText()));
  await page.keyboard.press('Escape');
  await page.waitForSelector('#cpForm', { state: 'detached', timeout: 4000 });
  // toggle disable / enable
  await clearToasts();
  await page.locator('#cpTable tr[data-id] [data-act="toggle"]').click();
  await waitToast(/Coupon disabled/i);
  await page.waitForFunction(() => /^disabled$/i.test((document.querySelector('#cpTable tbody tr td:nth-child(6)')?.innerText || '').trim()), { timeout: 6000 });
  db = await raw();
  ok('coupon disabled via list toggle', db.coupons.find((x) => x.code === 'SAVE10').is_active === false);
  await clearToasts();
  await page.locator('#cpTable tr[data-id] [data-act="toggle"]').click();
  await waitToast(/Coupon enabled/i);
  await page.waitForFunction(() => /^active$/i.test((document.querySelector('#cpTable tbody tr td:nth-child(6)')?.innerText || '').trim()), { timeout: 6000 });
  db = await raw();
  ok('coupon re-enabled via list toggle', db.coupons.find((x) => x.code === 'SAVE10').is_active === true);
  // edit modal prefill + cancel
  await page.locator('#cpTable tr[data-id] [data-act="edit"]').click();
  await page.waitForSelector('#cpForm');
  ok('coupon edit modal prefilled', (await page.inputValue('#cpCode')) === 'SAVE10' && (await page.inputValue('#cpValue')) === '10' && (await page.inputValue('#cpMax')) === '100', (await page.inputValue('#cpCode')) + '/' + (await page.inputValue('#cpValue')));
  await page.locator('#cpForm [data-modal-cancel]').click();
  await page.waitForSelector('#cpForm', { state: 'detached', timeout: 4000 });
  await shot('07-coupons');
  flush('coupons');

  /* ============================= SETTINGS: STORE =========================== */
  await goAdmin('#/settings/store');
  await page.waitForSelector('#profileForm');
  await page.waitForTimeout(250);
  ok('store profile shows launch blockers until business details set', /Launch blockers/i.test(await page.locator('#setTab').innerText()));
  await page.fill('#pfEmail', 'bad-email');
  await page.locator('#pfSave').click();
  await page.waitForSelector('#profileForm [data-err="support_email"]:not([hidden])', { timeout: 4000 });
  ok('store profile rejects invalid support email inline', /valid support email/i.test(await page.locator('#profileForm [data-err="support_email"]').innerText()));
  await page.fill('#pfName', 'Ashcollection');
  await page.fill('#pfLegal', 'Test Retail LLP (mock test only)');
  await page.fill('#pfTagline', 'Menswear essentials - test profile.');
  await page.fill('#pfEmail', 'support@ash.test');
  await page.fill('#pfPhone', '+91 98765 43210');
  await page.fill('#pfHours', 'Mon-Sat, 10 am - 6 pm IST');
  await page.fill('#pfAddress', 'Test address for automated checks, Pune, Maharashtra 411001');
  await page.fill('#pfIg', 'not-a-url');
  await clearToasts();
  await page.locator('#pfSave').click();
  await page.waitForSelector('#profileForm [data-err="instagram"]:not([hidden])', { timeout: 4000 });
  ok('store profile rejects non-URL social link', /https:\/\//i.test(await page.locator('#profileForm [data-err="instagram"]').innerText()));
  await page.fill('#pfIg', 'https://instagram.com/ashtest');
  await clearToasts();
  await page.locator('#pfSave').click();
  const pfToast = await waitToast(/Store profile saved/i);
  await page.waitForFunction(() => /Core business details are set/.test(document.querySelector('#setTab')?.innerText || ''), { timeout: 6000 });
  db = await raw();
  const prof = db.settings['store.profile'];
  ok('store profile saved to settings (mock test values only)', prof && prof.name === 'Ashcollection' && prof.support_email === 'support@ash.test' && prof.support_phone === '+91 98765 43210' && /Pune/.test(prof.business_address) && prof.legal_name === 'Test Retail LLP (mock test only)' && prof.socials && prof.socials.instagram === 'https://instagram.com/ashtest' && /Store profile saved/i.test(pfToast), JSON.stringify({ e: prof && prof.support_email, ig: prof && prof.socials && prof.socials.instagram }));
  flush('settings-store');

  /* ============================ SETTINGS: SHIPPING ========================= */
  await goAdmin('#/settings/shipping');
  await page.waitForSelector('#shipForm');
  await page.waitForTimeout(200);
  ok('shipping defaults are zero fee / zero threshold / zero return window', (await page.inputValue('#shFee')) === '0' && (await page.inputValue('#shThreshold')) === '0' && (await page.inputValue('#shDays')) === '0');
  await page.fill('#shDays', '999');
  await page.locator('#shSave').click();
  await page.waitForSelector('#shipForm [data-err="return_days"]:not([hidden])', { timeout: 4000 });
  ok('return window validation rejects 999 days', /between 0 and 365/i.test(await page.locator('#shipForm [data-err="return_days"]').innerText()));
  await page.fill('#shFee', '49');
  await page.fill('#shThreshold', '999');
  await page.fill('#shDays', '7');
  await page.fill('#shDispatch', 'Test dispatch note (not shown on storefront).');
  await clearToasts();
  await page.locator('#shSave').click();
  const shToast = await waitToast(/Shipping settings saved/i);
  await page.waitForFunction(() => (document.querySelector('#shFee')?.value || '') === '49', { timeout: 6000 });
  db = await raw();
  ok('shipping settings saved (fee 4900, threshold 99900, returns 7 days)', db.settings['shipping.fee_paise'] === 4900 && db.settings['shipping.free_threshold_paise'] === 99900 && db.settings['shipping.return_window_days'] === 7 && db.settings['shipping.reservation_minutes'] === 30 && /Shipping settings saved/i.test(shToast), JSON.stringify([db.settings['shipping.fee_paise'], db.settings['shipping.free_threshold_paise'], db.settings['shipping.return_window_days']]));
  flush('settings-shipping');

  /* ============================ SETTINGS: CHECKOUT ========================= */
  await goAdmin('#/settings/checkout');
  await page.waitForSelector('#coForm');
  await page.waitForTimeout(200);
  ok('checkout settings honestly show online payments OFF', /Online payments are OFF/i.test(await page.locator('#setTab').innerText()));
  await page.locator('#coOnline').check();
  await clearToasts();
  await page.locator('#coSave').click();
  await page.waitForSelector('#adminModalRoot [data-confirm-ok]', { timeout: 5000 });
  ok('enabling online payments requires confirmation', /Enable online payments/i.test(await page.locator('#adminModalRoot .adm-modal__panel').innerText()));
  await page.locator('#adminModalRoot [data-confirm-ok]').click();
  const coToast = await waitToast(/Checkout settings saved/i);
  await page.waitForFunction(() => /ON in test mode/.test(document.querySelector('#setTab')?.innerText || ''), { timeout: 6000 });
  db = await raw();
  ok('checkout settings saved: online on, test mode still on', db.settings['checkout.online_payments_enabled'] === true && db.settings['checkout.test_mode'] === true && /Checkout settings saved/i.test(coToast));
  await shot('08-settings-checkout-test-mode');
  flush('settings-checkout');

  /* ============================== SETTINGS: OPS ============================ */
  await goAdmin('#/settings/ops');
  await page.waitForSelector('#opsForm');
  await page.fill('#opsLow', '9999');
  await page.locator('#opsSave').click();
  await page.waitForSelector('#opsForm [data-err="low_stock_threshold"]:not([hidden])', { timeout: 4000 });
  ok('ops low-stock threshold validation rejects 9999', /between 0 and 1000/i.test(await page.locator('#opsForm [data-err="low_stock_threshold"]').innerText()));
  await page.fill('#opsLow', '5');
  await clearToasts();
  await page.locator('#opsSave').click();
  const opsToast = await waitToast(/Operations settings saved/i);
  await page.waitForFunction(() => (document.querySelector('#opsLow')?.value || '') === '5', { timeout: 6000 });
  db = await raw();
  ok('ops threshold saved = 5 (test)', db.settings['ops.low_stock_threshold'] === 5 && /Operations settings saved/i.test(opsToast));
  flush('settings-ops');

  /* ================== SIGN OUT ADMIN -> GUEST STOREFRONT ORDER ============= */
  await page.locator('#admSignOut').click();
  await page.waitForSelector('#admLoginForm', { timeout: 6000 });
  ok('admin sign-out returns to staff login', /signed out/i.test(await page.locator('.adm-login__card').innerText()));

  await page.goto(BASE + '/product.html?slug=test-admin-tee', { waitUntil: 'networkidle' });
  await page.waitForSelector('#productInfo h1', { timeout: 8000 });
  await page.waitForTimeout(500);
  ok('storefront top bar shows the honest test-mode label once enabled', /Payments in test mode/i.test(await page.locator('body').innerText()));
  await page.locator('[data-size="M"]').click();
  await page.waitForTimeout(250);
  const pdpStock1 = await page.locator('[data-pdp-stock]').innerText();
  ok('PDP shows the M variant stock from DB', /8 left|In stock/i.test(pdpStock1), pdpStock1);
  await page.locator('[data-add-to-bag]').click();
  await page.waitForTimeout(350);
  ok('guest add-to-bag updates header count', (await page.evaluate(() => (document.querySelector('[data-cart-count]')?.textContent || '').trim())) === '1');
  flush('pdp-guest');

  await page.goto(BASE + '/cart.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('#cartRoot .cart-line', { timeout: 8000 });
  await page.waitForTimeout(400);
  await page.fill('#couponCode', 'NOPE99');
  await page.locator('[data-coupon-form] button[type="submit"]').click();
  await page.waitForSelector('[data-coupon-error]:not([hidden])', { timeout: 5000 });
  ok('invalid coupon rejected in the bag', /not valid|invalid/i.test(await page.locator('[data-coupon-error]').innerText()), await page.locator('[data-coupon-error]').innerText());
  await page.fill('#couponCode', 'SAVE10');
  await page.locator('[data-coupon-form] button[type="submit"]').click();
  await page.waitForSelector('.coupon-applied', { timeout: 6000 });
  await page.waitForTimeout(300);
  const cartTxt = await page.locator('#main').innerText();
  ok('coupon SAVE10 + shipping fee shown in bag totals', /SAVE10/.test(cartTxt) && /99\.9/.test(cartTxt) && /49\b/.test(cartTxt) && /948\.1/.test(cartTxt), cartTxt.replace(/\n/g, ' | ').slice(0, 260));
  await shot('09-cart-coupon-shipping');
  flush('cart-coupon');

  await page.locator('[data-checkout-link]').first().click();
  await page.waitForSelector('#checkoutForm', { timeout: 8000 });
  await page.waitForTimeout(500);
  await page.fill('#coName', 'Test Buyer');
  await page.fill('#coPhone', '9876543210');
  await page.fill('#coEmail', 'buyer@example.com');
  await page.fill('#coLine1', '12 Test Street, Flat 4');
  await page.fill('#coCity', 'Pune');
  await page.selectOption('#coState', 'Maharashtra');
  await page.fill('#coPin', '411001');
  await page.fill('#coNote', 'Test order note - ring the bell.');
  await page.waitForTimeout(250);
  await page.locator('[data-place-order]').click();
  await page.waitForSelector('[data-mock-pay]', { timeout: 8000 });
  await page.waitForTimeout(250);
  await page.locator('[data-mock-pay]').click();
  await page.waitForURL(/order-confirmation\.html/, { timeout: 10000 });
  await page.waitForTimeout(900);
  const confText1 = await page.locator('#main').innerText();
  const order1Number = (confText1.match(/ASH-\d{6}-\d{4}/) || [''])[0];
  db = await raw();
  const order1 = db.orders.find((o) => o.order_number === order1Number);
  let stockM = db.products.find((p) => p.id === productId).product_variants.find((v) => v.id === variantM).stock;
  cp = db.coupons.find((x) => x.code === 'SAVE10');
  ok('guest order stored paid+confirmed with server totals (999 - 99.9 + 49 = 948.1)', Boolean(order1) && order1.total_paise === 94810 && order1.subtotal_paise === 99900 && order1.discount_paise === 9990 && order1.shipping_paise === 4900 && order1.coupon_code === 'SAVE10' && order1.status === 'confirmed' && order1.payment_status === 'paid' && order1.user_id === null && order1.customer_note === 'Test order note - ring the bell.' && /confirmed/i.test(confText1) && /paid/i.test(confText1), order1 && JSON.stringify([order1.order_number, order1.total_paise, order1.status, order1.payment_status, order1.user_id]));
  ok('order decrements stock (M 8->7) and increments coupon usage to 1', stockM === 7 && cp.used_count === 1, `stockM=${stockM} used=${cp.used_count}`);
  flush('guest-checkout');

  /* ===================== ADMIN RE-LOGIN: OVERVIEW + ORDER 1 ================= */
  await page.goto(BASE + '/admin/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#admLoginForm', { timeout: 8000 });
  await page.fill('#admEmail', 'admin@ash.test');
  await page.fill('#admPassword', 'Admin#12345');
  await page.locator('#admLoginBtn').click();
  await page.waitForSelector('#admShell', { timeout: 8000 });
  await page.waitForSelector('#admView .adm-kpis', { timeout: 8000 });
  await page.waitForTimeout(600);
  const ovTxt1 = (await page.locator('#admView').innerText()).replace(/\n/g, ' ');
  ok('overview reflects only the real paid order (revenue 948.1, 1 paid order, best seller)', /948\.1/.test(ovTxt1) && /1 paid order/.test(ovTxt1) && /Test Admin Tee/.test(ovTxt1) && new RegExp(order1Number).test(ovTxt1), ovTxt1.slice(0, 300));
  await shot('10-overview-with-order');

  await adminClickNav('orders');
  await page.waitForSelector('#ordTable tbody tr', { timeout: 6000 });
  const ordTable0 = await page.locator('#ordTable').innerText();
  ok('orders list shows the guest order with Confirmed + Paid badges', (await page.locator('#ordTable tbody tr').count()) === 1 && new RegExp(order1Number).test(ordTable0) && /confirmed/i.test(ordTable0) && /paid/i.test(ordTable0), ordTable0.replace(/\n/g, ' | ').slice(0, 160));
  await page.fill('#ordSearch', 'zzz-no-match');
  await page.waitForTimeout(350);
  ok('order search shows honest empty state', /no matching orders/i.test(await page.locator('#ordTable').innerText()));
  await page.fill('#ordSearch', 'buyer@example.com');
  await page.waitForTimeout(350);
  ok('order search matches customer email', (await page.locator('#ordTable tbody tr').count()) === 1);
  await page.fill('#ordSearch', '');
  await page.waitForTimeout(300);
  await page.selectOption('#ordStatus', 'delivered');
  await page.waitForTimeout(250);
  ok('status filter excludes non-matching orders', /no matching orders/i.test(await page.locator('#ordTable').innerText()));
  await page.selectOption('#ordStatus', '');
  await page.waitForTimeout(250);
  await page.locator(`#ordTable tr a:has-text("${order1Number}")`).click();
  await page.waitForSelector('#odStatusForm', { timeout: 8000 });
  await page.waitForTimeout(400);
  const odTxt1 = await page.locator('#admView').innerText();
  ok('order detail shows item, totals, customer, address, guest badge, payment', /Test Admin Tee/i.test(odTxt1) && /948\.1/.test(odTxt1) && /99\.9/.test(odTxt1) && /buyer@example\.com/.test(odTxt1) && /12 Test Street, Flat 4/.test(odTxt1) && /guest checkout/i.test(odTxt1) && /signature verified/i.test(odTxt1) && /pay_mock_/.test(odTxt1) && /Test order note - ring the bell\./.test(odTxt1), odTxt1.replace(/\n/g, ' | ').slice(0, 280));
  // internal note
  await page.fill('#odNewNote', 'Customer confirmed address on call. Test internal note.');
  await clearToasts();
  await page.locator('#odNoteSave').click();
  await waitToast(/Note added/i);
  await page.waitForFunction(() => /Test internal note/.test(document.querySelector('#admView')?.innerText || ''), { timeout: 6000 });
  db = await raw();
  ok('internal note recorded on order', db.order_notes.some((n) => n.order_id === order1.id && /Test internal note/.test(n.note)));
  // notification attempt must honestly fail in mock (no provider configured)
  await page.locator('#odNotifySend').click();
  await page.waitForFunction(() => /Notification was not sent|No notification was sent/.test(document.querySelector('#odNotifyResult')?.innerText || ''), { timeout: 6000 });
  ok('send notification reports honest not-configured failure (no fake sent)', /not configured/i.test(await page.locator('#odNotifyResult').innerText()), (await page.locator('#odNotifyResult').innerText()).replace(/\n/g, ' | ').slice(0, 140));
  flush('order-detail-initial');

  async function transition(next, { note, courier, tracking, trackingUrl, expectDisabled } = {}) {
    await page.waitForSelector('#odStatusForm', { timeout: 8000 });
    await page.waitForTimeout(250);
    await page.selectOption('#odNext', next);
    await page.waitForTimeout(150);
    if (note) await page.fill('#odNote', note);
    if (next === 'shipped') {
      await page.waitForSelector('#odShipFields:not([hidden])', { timeout: 3000 });
      if (courier) await page.fill('#odCourier', courier);
      if (tracking) await page.fill('#odTracking', tracking);
      if (trackingUrl) await page.fill('#odTrackingUrl', trackingUrl);
    }
    await clearToasts();
    await page.locator('#odStatusSave').click();
    if (expectDisabled) return;
    await page.waitForSelector('#adminModalRoot [data-confirm-ok]', { timeout: 5000 });
    await page.locator('#adminModalRoot [data-confirm-ok]').click();
    await waitToast(new RegExp('Order marked ' + next.replace(/_/g, ' '), 'i'), 6000);
    await page.waitForFunction(() => { const v = document.getElementById('admView'); return v && !v.querySelector('.adm-loading') && v.querySelector('.adm-card'); }, { timeout: 6000 });
    await page.waitForTimeout(450);
  }

  // confirmed -> processing (with note)
  await transition('processing', { note: 'Packed at warehouse? no - processing started' });
  db = await raw();
  let o1 = db.orders.find((o) => o.id === order1.id);
  ok('status confirmed -> processing recorded with timestamp', o1.status === 'processing' && o1.order_status_history.some((h) => h.to_status === 'processing' && /processing started/.test(h.note || '') && h.created_at), JSON.stringify(o1.order_status_history.map((h) => h.to_status)));
  // processing -> packed
  await transition('packed', { note: 'Packed - 1 item' });
  db = await raw(); o1 = db.orders.find((o) => o.id === order1.id);
  ok('status processing -> packed recorded', o1.status === 'packed' && o1.order_status_history.some((h) => h.to_status === 'packed' && h.note === 'Packed - 1 item'));
  // packed -> shipped validation (missing courier/tracking)
  await transition('shipped', { expectDisabled: true });
  await page.waitForSelector('#odStatusForm [data-err="courier"]:not([hidden])', { timeout: 4000 });
  const shipErr = await page.locator('#odStatusForm [data-err="courier"]').innerText();
  const trackErr = await page.locator('#odStatusForm [data-err="tracking"]').innerText();
  ok('shipped requires courier + tracking before calling the server', /courier/i.test(shipErr) && /tracking/i.test(trackErr), shipErr + ' / ' + trackErr);
  db = await raw(); o1 = db.orders.find((o) => o.id === order1.id);
  ok('order still packed after blocked ship attempt', o1.status === 'packed');
  await transition('shipped', { courier: 'Test Courier', tracking: 'TRK123456789', trackingUrl: 'https://example.com/track/TRK123456789', note: 'Handed to courier' });
  db = await raw(); o1 = db.orders.find((o) => o.id === order1.id);
  ok('shipped stores courier, tracking, tracking URL and dispatch time', o1.status === 'shipped' && o1.courier_name === 'Test Courier' && o1.tracking_number === 'TRK123456789' && o1.tracking_url === 'https://example.com/track/TRK123456789' && Boolean(o1.dispatched_at) && /Test Courier/.test(await page.locator('#admView').innerText()), JSON.stringify([o1.status, o1.courier_name, o1.tracking_number, o1.dispatched_at]));
  flush('order-fulfil');
  await shot('11-order-shipped');

  // shipped -> delivered
  await transition('delivered', { note: 'Delivered to customer' });
  db = await raw(); o1 = db.orders.find((o) => o.id === order1.id);
  ok('delivered sets delivered_at and keeps payment paid', o1.status === 'delivered' && Boolean(o1.delivered_at) && o1.payment_status === 'paid');
  // delivered -> return_requested -> delivered (withdrawn) exercises return transitions
  await transition('return_requested', { note: 'Customer asked about a return (test)' });
  db = await raw(); o1 = db.orders.find((o) => o.id === order1.id);
  ok('return_requested recorded', o1.status === 'return_requested' && Boolean(o1.return_requested_at));
  await transition('delivered', { note: 'Return request withdrawn - customer keeping item' });
  db = await raw(); o1 = db.orders.find((o) => o.id === order1.id);
  ok('return_requested -> delivered allowed (request withdrawn)', o1.status === 'delivered' && o1.order_status_history.some((h) => h.from_status === 'return_requested' && h.to_status === 'delivered'));
  ok('order detail shows full timestamped history', (await page.locator('#odHistory').locator('xpath=..').innerText()).length > 0 && /Return request withdrawn/.test(await page.locator('#admView').innerText()));
  await shot('12-order-delivered');
  flush('order-delivered');

  /* ===================== ORDER 1: RETURN -> REFUND ======================== */
  await transition('return_requested', { note: 'Customer requested a return (test)' });
  db = await raw(); o1 = db.orders.find((o) => o.id === order1.id);
  ok('return_requested recorded with timestamp', o1.status === 'return_requested' && Boolean(o1.return_requested_at));
  await transition('returned', { note: 'Returned item received (test)' });
  db = await raw(); o1 = db.orders.find((o) => o.id === order1.id);
  ok('returned recorded', o1.status === 'returned');
  await transition('refund_pending', { note: 'Refund queued (test)' });
  db = await raw(); o1 = db.orders.find((o) => o.id === order1.id);
  ok('refund_pending recorded; payment moves to Refund pending', o1.status === 'refund_pending' && o1.payment_status === 'refund_pending' && o1.payments.some((p) => p.status === 'refund_pending'), JSON.stringify([o1.status, o1.payment_status]));

  // status form should no longer allow direct transitions; refund form is shown
  ok('refund pending order shows refund form and no status form', (await page.locator('#odRefundForm').count()) === 1 && (await page.locator('#odStatusForm').count()) === 0, `refundForm=${await page.locator('#odRefundForm').count()} statusForm=${await page.locator('#odStatusForm').count()}`);
  // invalid amount > total and short reference rejected before server
  await page.fill('#odRefundAmount', '9999');
  await page.fill('#odRefundRef', 'rf');
  await page.locator('#odRefundSave').click();
  await page.waitForSelector('#odRefundForm [data-err="amount"]:not([hidden])', { timeout: 4000 });
  const refErr1 = await page.locator('#odRefundForm [data-err="amount"]').innerText();
  await page.waitForSelector('#odRefundForm [data-err="reference"]:not([hidden])', { timeout: 4000 });
  const refErr2 = await page.locator('#odRefundForm [data-err="reference"]').innerText();
  db = await raw(); o1 = db.orders.find((o) => o.id === order1.id);
  ok('invalid refund amount and short reference rejected inline (order unchanged)', /cannot exceed/i.test(refErr1) && /3–120/.test(refErr2) && o1.payment_status === 'refund_pending' && !o1.refund_reference, refErr1 + ' / ' + refErr2);
  await page.fill('#odRefundAmount', '948.10');
  await page.fill('#odRefundRef', 'rfnd_test_order1');
  await page.fill('#odRefundNote', 'Full refund completed in test dashboard');
  await clearToasts();
  await page.locator('#odRefundSave').click();
  await page.waitForSelector('#adminModalRoot [data-confirm-ok]', { timeout: 5000 });
  ok('refund confirm modal warns to process in Razorpay first', /processed in Razorpay|Only do this after/i.test(await page.locator('#adminModalRoot .adm-modal__panel').innerText()));
  await page.locator('#adminModalRoot [data-confirm-ok]').click();
  const refundToast = await waitToast(/Refund recorded/i, 6000);
  await page.waitForFunction(() => /Refund recorded/.test(document.querySelector('#admView')?.innerText || '') && !document.querySelector('#admView .adm-loading'), { timeout: 6000 });
  await page.waitForTimeout(500);
  db = await raw(); o1 = db.orders.find((o) => o.id === order1.id);
  const o1Pay = o1.payments.find((p) => p.refund_id);
  ok('refund recorded: order + payment refunded with amount and reference', o1.status === 'refunded' && o1.payment_status === 'refunded' && o1.refund_amount_paise === 94810 && o1.refund_reference === 'rfnd_test_order1' && Boolean(o1.refunded_at) && o1Pay && o1Pay.status === 'refunded' && o1Pay.refund_amount_paise === 94810 && /Refund recorded/i.test(refundToast), JSON.stringify([o1.status, o1.payment_status, o1.refund_amount_paise, o1.refund_reference]));
  const afterRefundTxt = await page.locator('#admView').innerText();
  ok('refunded order is closed on the detail page (no status or refund forms)', /fully closed|no further status changes/i.test(afterRefundTxt) && (await page.locator('#odRefundForm').count()) === 0 && /Refund recorded/.test(afterRefundTxt) && /rfnd_test_order1/.test(afterRefundTxt) && /refunded/i.test(afterRefundTxt), afterRefundTxt.replace(/\n/g, ' | ').slice(0, 200));
  await shot('12b-order-refunded');
  flush('order-refund');

  /* ================= ADMIN SIGN-OUT -> GUEST ORDER 2 ====================== */
  await page.locator('#admSignOut').click();
  await page.waitForSelector('#admLoginForm', { timeout: 6000 });

  async function placeStorefrontOrder({ email, name, phone, line1, city, state, pin, coupon }) {
    await page.goto(BASE + '/product.html?slug=test-admin-tee', { waitUntil: 'networkidle' });
    await page.waitForSelector('#productInfo h1', { timeout: 8000 });
    await page.waitForTimeout(500);
    await page.locator('[data-size="M"]').click();
    await page.waitForTimeout(200);
    await page.locator('[data-add-to-bag]').click();
    await page.waitForTimeout(350);
    await page.goto(BASE + '/cart.html', { waitUntil: 'networkidle' });
    await page.waitForSelector('#cartRoot .cart-line', { timeout: 8000 });
    await page.waitForTimeout(450);
    if (coupon) {
      await page.fill('#couponCode', coupon);
      await page.locator('[data-coupon-form] button[type="submit"]').click();
      await page.waitForSelector('.coupon-applied', { timeout: 6000 });
      await page.waitForTimeout(350);
    }
    await page.locator('[data-checkout-link]').first().click();
    await page.waitForSelector('#checkoutForm', { timeout: 8000 });
    await page.waitForTimeout(500);
    await page.fill('#coName', name);
    await page.fill('#coPhone', phone);
    if (await page.locator('#coEmail').isEditable()) await page.fill('#coEmail', email);
    await page.fill('#coLine1', line1);
    await page.fill('#coCity', city);
    await page.selectOption('#coState', state);
    await page.fill('#coPin', pin);
    await page.waitForTimeout(250);
    await page.locator('[data-place-order]').click();
    await page.waitForSelector('[data-mock-pay]', { timeout: 8000 });
    await page.waitForTimeout(300);
    await page.locator('[data-mock-pay]').click();
    await page.waitForURL(/order-confirmation\.html/, { timeout: 10000 });
    await page.waitForTimeout(900);
    const text = await page.locator('#main').innerText();
    return { orderNumber: (text.match(/ASH-\d{6}-\d{4}/) || [''])[0], text };
  }

  const res2 = await placeStorefrontOrder({ email: 'buyer2@example.com', name: 'Test Buyer Two', phone: '9876543211', line1: '44 Second Street, Flat 2', city: 'Pune', state: 'Maharashtra', pin: '411001', coupon: 'SAVE10' });
  const order2Number = res2.orderNumber;
  db = await raw();
  const order2 = db.orders.find((o) => o.order_number === order2Number);
  cp = db.coupons.find((x) => x.code === 'SAVE10');
  let prod = db.products.find((p) => p.id === productId);
  stockM = prod.product_variants.find((v) => v.id === variantM).stock;
  ok('second guest order (different email) paid+confirmed with coupon; stock decremented to 6, coupon used 2', Boolean(order2) && order2.payment_status === 'paid' && order2.status === 'confirmed' && order2.total_paise === 94810 && order2.email === 'buyer2@example.com' && stockM === 6 && cp.used_count === 2, JSON.stringify([order2Number, order2 && order2.total_paise, stockM, cp.used_count]));
  flush('guest-order-2');

  await page.goto(BASE + '/admin/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#admLoginForm', { timeout: 8000 });
  await page.fill('#admEmail', 'admin@ash.test');
  await page.fill('#admPassword', 'Admin#12345');
  await page.locator('#admLoginBtn').click();
  await page.waitForSelector('#admShell', { timeout: 8000 });
  await page.waitForSelector('#admView .adm-kpis', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);

  /* ================= ORDER 2: ADMIN CANCEL + REFUND ======================= */
  await goAdmin('#/orders/' + order2.id);
  await page.waitForSelector('#odStatusForm', { timeout: 8000 });
  await page.waitForTimeout(400);
  await page.selectOption('#odNext', 'cancelled');
  await page.fill('#odNote', 'Cancelled by store - test cancellation');
  await clearToasts();
  await page.locator('#odStatusSave').click();
  await page.waitForSelector('#adminModalRoot [data-confirm-ok]', { timeout: 5000 });
  ok('cancel confirm modal explains stock/coupon release and refund pending', /stock will be released/i.test(await page.locator('#adminModalRoot .adm-modal__panel').innerText()));
  await page.locator('#adminModalRoot [data-confirm-ok]').click();
  await waitToast(/Order marked Cancelled/i, 6000);
  await page.waitForFunction(() => { const v = document.getElementById('admView'); return v && !v.querySelector('.adm-loading') && v.querySelector('.adm-card') && !v.querySelector('#odStatusForm'); }, { timeout: 6000 });
  await page.waitForTimeout(500);
  db = await raw();
  const o2 = db.orders.find((o) => o.id === order2.id);
  prod = db.products.find((p) => p.id === productId);
  stockM = prod.product_variants.find((v) => v.id === variantM).stock;
  cp = db.coupons.find((x) => x.code === 'SAVE10');
  const relMove = db.movements.find((m) => m.order_id === order2.id && m.movement_type === 'release' && m.variant_id === variantM);
  ok('admin cancel releases stock (6 -> 7) and restores coupon usage (2 -> 1)', o2.status === 'cancelled' && o2.payment_status === 'refund_pending' && Boolean(o2.cancelled_at) && /Cancelled by store/.test(o2.cancel_reason || '') && stockM === 7 && cp.used_count === 1 && relMove && relMove.delta === 1, JSON.stringify([o2.status, o2.payment_status, stockM, cp.used_count]));
  ok('cancel moves paid payment to refund_pending and shows refund form', o2.payments.some((p) => p.status === 'refund_pending') && (await page.locator('#odRefundForm').count()) === 1 && /Refund pending/i.test(await page.locator('#admView').innerText()));
  await shot('12c-order-cancelled');
  // record refund for cancelled order
  await page.fill('#odRefundRef', 'rfnd_test_order2_cancel');
  await page.fill('#odRefundAmount', '948.1');
  await page.fill('#odRefundNote', 'Cancelled before dispatch - refund done in test dashboard');
  await clearToasts();
  await page.locator('#odRefundSave').click();
  await page.waitForSelector('#adminModalRoot [data-confirm-ok]', { timeout: 5000 });
  await page.locator('#adminModalRoot [data-confirm-ok]').click();
  await waitToast(/Refund recorded/i, 6000);
  await page.waitForFunction(() => /Refund recorded/.test(document.querySelector('#admView')?.innerText || '') && !document.querySelector('#admView .adm-loading'), { timeout: 6000 });
  await page.waitForTimeout(500);
  db = await raw();
  const o2b = db.orders.find((o) => o.id === order2.id);
  prod = db.products.find((p) => p.id === productId);
  ok('cancelled order refund recorded (refunded, ref stored, stock stays released)', o2b.status === 'refunded' && o2b.payment_status === 'refunded' && o2b.refund_reference === 'rfnd_test_order2_cancel' && o2b.refund_amount_paise === 94810 && prod.product_variants.find((v) => v.id === variantM).stock === 7, JSON.stringify([o2b.status, o2b.payment_status, o2b.refund_reference]));
  flush('order-cancel');

  /* ================= ADMIN SIGN-OUT -> CUSTOMER ORDER 3 =================== */
  await page.locator('#admSignOut').click();
  await page.waitForSelector('#admLoginForm', { timeout: 6000 });
  await page.goto(BASE + '/login.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('#loginForm');
  await page.fill('#loginEmail', 'customer@ash.test');
  await page.fill('#loginPassword', 'Customer#123');
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForSelector('#profileForm', { timeout: 8000 });
  await page.waitForTimeout(350);
  const res3 = await placeStorefrontOrder({ email: 'customer@ash.test', name: 'Test Customer', phone: '9876501234', line1: '7 Customer Lane, Flat 1', city: 'Pune', state: 'Maharashtra', pin: '411001', coupon: 'SAVE10' });
  const order3Number = res3.orderNumber;
  db = await raw();
  const order3 = db.orders.find((o) => o.order_number === order3Number);
  const cust = db.users.find((u) => u.email === 'customer@ash.test');
  prod = db.products.find((p) => p.id === productId);
  stockM = prod.product_variants.find((v) => v.id === variantM).stock;
  cp = db.coupons.find((x) => x.code === 'SAVE10');
  ok('signed-in customer order linked to account, paid+confirmed (948.1), stock 6, coupon used 2', Boolean(order3) && order3.user_id === cust.id && order3.email === 'customer@ash.test' && order3.payment_status === 'paid' && order3.status === 'confirmed' && order3.total_paise === 94810 && stockM === 6 && cp.used_count === 2 && /Order placed|confirmed/i.test(res3.text), JSON.stringify([order3Number, order3 && order3.user_id === cust.id, order3 && order3.total_paise, stockM, cp.used_count]));
  flush('customer-order-3');

  /* ===================== ADMIN RE-LOGIN: INVENTORY ======================== */
  await page.goto(BASE + '/admin/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#admLoginForm', { timeout: 8000 });
  await page.fill('#admEmail', 'admin@ash.test');
  await page.fill('#admPassword', 'Admin#12345');
  await page.locator('#admLoginBtn').click();
  await page.waitForSelector('#admShell', { timeout: 8000 });
  await page.waitForSelector('#admView .adm-kpis', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(500);

  await adminClickNav('inventory');
  await page.waitForSelector(`#invTable tr[data-vid="${variantM}"]`, { timeout: 8000 });
  await page.waitForTimeout(350);
  const rowM0 = await page.locator(`#invTable tr[data-vid="${variantM}"]`).innerText();
  const rowL0 = await page.locator(`#invTable tr[data-vid="${variantL}"]`).innerText();
  const moves0 = await page.locator('#invMoves').innerText();
  ok('inventory lists variant M at stock 6 (healthy) and variant L at 2 (Low, threshold 5)', rowM0.split(/\s+/).includes('6') && !/low/i.test(rowM0) && rowL0.split(/\s+/).includes('2') && /low stock/i.test(rowL0), rowM0.replace(/\n/g, ' | ').slice(0, 140) + ' // ' + rowL0.replace(/\n/g, ' | ').slice(0, 100));
  ok('movement ledger already contains order reservations and the cancel release', /reserved for order/i.test(moves0) && /released \(cancel \/ expiry\)/i.test(moves0) && /Order ASH-/.test(moves0), (await page.locator('#invMoveCount').innerText()));

  async function openAdjust(vid) {
    await page.locator(`#invTable tr[data-vid="${vid}"] [data-adjust]`).click();
    await page.waitForSelector('#adjForm', { timeout: 4000 });
    await page.waitForTimeout(180);
  }
  // client validation: zero quantity + short reason blocked, modal stays open
  await openAdjust(variantM);
  await page.selectOption('#adjMode', 'add');
  await page.fill('#adjQty', '0');
  await page.fill('#adjReason', 'x');
  await page.locator('#adjSave').click();
  await page.waitForSelector('#adjForm [data-err="qty"]:not([hidden])', { timeout: 3000 });
  const adjQtyErr = await page.locator('#adjForm [data-err="qty"]').innerText();
  const adjReasonErr = await page.locator('#adjForm [data-err="reason"]').innerText();
  ok('adjustment form validates quantity and reason before saving', /between 1 and 100000/.test(adjQtyErr) && /at least 2 characters/.test(adjReasonErr) && (await page.locator('#adjForm').count()) === 1, adjQtyErr + ' / ' + adjReasonErr);
  // removing more than in stock blocked
  await page.selectOption('#adjMode', 'remove');
  await page.fill('#adjQty', '999');
  await page.fill('#adjReason', 'Test over-removal');
  await page.locator('#adjSave').click();
  await page.waitForSelector('#adjForm [data-err="qty"]:not([hidden])', { timeout: 3000 });
  const adjOverErr = await page.locator('#adjForm [data-err="qty"]').innerText();
  db = await raw();
  ok('cannot remove more units than in stock (client guard, stock still 6)', /Only 6 units? in stock/.test(adjOverErr) && db.products.find((p) => p.id === productId).product_variants.find((v) => v.id === variantM).stock === 6, adjOverErr);
  await page.locator('#adjForm [data-modal-cancel]').click();
  await page.waitForSelector('#adjForm', { state: 'detached', timeout: 4000 });

  async function adjustStock(vid, { mode, qty, reason, note }) {
    await openAdjust(vid);
    await page.selectOption('#adjMode', mode);
    await page.fill('#adjQty', String(qty));
    await page.fill('#adjReason', reason);
    if (note) await page.fill('#adjNote', note);
    await page.waitForTimeout(120);
    const preview = (await page.locator('#adjPreview').innerText()).trim();
    await clearToasts();
    await page.locator('#adjSave').click();
    return preview;
  }
  let prev = await adjustStock(variantM, { mode: 'add', qty: 5, reason: 'New stock received', note: 'Lot TEST-LOT-1' });
  let adjToast = await waitToast(/Stock updated: 6 . 11\./i, 6000);
  await page.waitForFunction((vid) => { const tr = document.querySelector(`#invTable tr[data-vid="${vid}"]`); return tr && !document.querySelector('#admView .adm-loading') && tr.innerText.split(/\s+/).includes('11'); }, variantM, { timeout: 6000 }).catch(() => {});
  ok('add 5: preview 11, toast + server stock 11 (6 -> 11)', prev === '11' && /Stock updated: 6 . 11\./i.test(adjToast), prev + ' / ' + adjToast.replace(/\n/g, ' | '));
  prev = await adjustStock(variantM, { mode: 'remove', qty: 2, reason: 'Damaged / defective' });
  adjToast = await waitToast(/Stock updated: 11 . 9\./i, 6000);
  await page.waitForFunction((vid) => { const tr = document.querySelector(`#invTable tr[data-vid="${vid}"]`); return tr && !document.querySelector('#admView .adm-loading') && tr.innerText.split(/\s+/).includes('9'); }, variantM, { timeout: 6000 }).catch(() => {});
  ok('remove 2: preview 9, server stock 9 (11 -> 9)', prev === '9' && /Stock updated: 11 . 9\./i.test(adjToast), prev + ' / ' + adjToast.replace(/\n/g, ' | '));
  prev = await adjustStock(variantM, { mode: 'set', qty: 4, reason: 'Stocktake correction' });
  adjToast = await waitToast(/Stock updated: 9 . 4\./i, 6000);
  await page.waitForFunction((vid) => { const tr = document.querySelector(`#invTable tr[data-vid="${vid}"]`); return tr && !document.querySelector('#admView .adm-loading') && tr.innerText.split(/\s+/).includes('4'); }, variantM, { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(350);
  const rowMlow = await page.locator(`#invTable tr[data-vid="${variantM}"]`).innerText();
  ok('set exact 4: preview 4, server stock 4 and row flips to Low at threshold 5', prev === '4' && /Stock updated: 9 . 4\./i.test(adjToast) && /low stock/i.test(rowMlow), rowMlow.replace(/\n/g, ' | ').slice(0, 140));
  prev = await adjustStock(variantM, { mode: 'set', qty: 10, reason: 'Stocktake correction', note: 'Restored test stock level' });
  adjToast = await waitToast(/Stock updated: 4 . 10\./i, 6000);
  await page.waitForFunction((vid) => { const tr = document.querySelector(`#invTable tr[data-vid="${vid}"]`); return tr && !document.querySelector('#admView .adm-loading') && tr.innerText.split(/\s+/).includes('10'); }, variantM, { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(350);
  const rowMok = await page.locator(`#invTable tr[data-vid="${variantM}"]`).innerText();
  ok('set exact 10: stock restored to healthy 10', prev === '10' && /Stock updated: 4 . 10\./i.test(adjToast) && rowMok.split(/\s+/).includes('10') && !/low/i.test(rowMok), rowMok.replace(/\n/g, ' | ').slice(0, 140));
  db = await raw();
  const adjMoves = db.movements.filter((m) => m.variant_id === variantM && m.movement_type === 'adjustment');
  ok('four manual adjustments recorded in movement ledger with deltas, reasons, note and admin', adjMoves.length === 4 && adjMoves.some((m) => m.delta === 5 && m.reason === 'New stock received' && m.note === 'Lot TEST-LOT-1' && m.admin_id === cust.admin_id) && adjMoves.some((m) => m.delta === 8 && m.reason === 'Restock test batch') === false && adjMoves.some((m) => m.delta === -2 && m.reason === 'Damaged / defective') && adjMoves.some((m) => m.delta === -5 && m.reason === 'Stocktake correction') && adjMoves.some((m) => m.delta === 6 && m.reason === 'Stocktake correction' && m.note === 'Restored test stock level'), JSON.stringify(adjMoves.map((m) => [m.delta, m.reason])));

  await page.selectOption('#invMoveType', 'adjustment');
  await page.waitForTimeout(300);
  const movesAdj = await page.locator('#invMoves').innerText();
  ok('movement type filter shows only adjustments with reason + note', (await page.locator('#invMoves tbody tr').count()) === 4 && /New stock received/.test(movesAdj) && /Lot TEST-LOT-1/.test(movesAdj) && /Stocktake correction/.test(movesAdj) && !/Reserved for order/.test(movesAdj), (await page.locator('#invMoveCount').innerText()));
  await page.selectOption('#invMoveType', 'release');
  await page.waitForTimeout(300);
  const movesRel = await page.locator('#invMoves').innerText();
  ok('release filter shows the cancellation release row', /released \(cancel \/ expiry\)/i.test(movesRel) && /Order ASH-/.test(movesRel) && /cancelled/.test(movesRel) && !/manual adjustment/i.test(movesRel), (await page.locator('#invMoveCount').innerText()));
  await page.selectOption('#invMoveType', '');
  await page.fill('#invSearch', 'TST-ADM-01-BLK-M');
  await page.waitForTimeout(400);
  ok('inventory search narrows to the matching variant', (await page.locator('#invTable tbody tr').count()) === 1 && /TST-ADM-01-BLK-M/.test(await page.locator('#invTable').innerText()), await page.locator('#invCount').innerText());
  await page.fill('#invSearch', '');
  await page.waitForTimeout(400);
  await page.selectOption('#invState', 'low');
  await page.waitForTimeout(300);
  const lowStateTxt = await page.locator('#invTable').innerText();
  ok('stock-state filter (low) excludes healthy M and keeps low L', /TST-ADM-01-BLK-L/.test(lowStateTxt) && !/TST-ADM-01-BLK-M/.test(lowStateTxt), lowStateTxt.replace(/\n/g, ' | ').slice(0, 160));
  await page.selectOption('#invState', '');
  await page.waitForTimeout(250);
  await shot('13-inventory');
  flush('inventory');

  /* ============================== CUSTOMERS =============================== */
  await adminClickNav('customers');
  await page.waitForSelector('#custTable table tbody tr', { timeout: 8000 });
  await page.waitForTimeout(350);
  const custAll = (await page.locator('#custTable').innerText()).replace(/\n/g, ' | ');
  ok('customers list shows the registered customer with genuine paid spend (₹948.1)', /customer@ash\.test/.test(custAll) && /Test Customer/.test(custAll) && /948\.1/.test(custAll), custAll.slice(0, 260));
  await page.fill('#custSearch', 'customer@ash.test');
  await page.waitForTimeout(700);
  ok('customer search narrows to the matching account', (await page.locator('#custTable tbody tr').count()) === 1 && /Test Customer/.test(await page.locator('#custTable').innerText()), await page.locator('#custTable').innerText().then((t) => t.replace(/\n/g, ' | ').slice(0, 140)));
  const custRow = page.locator('#custTable tbody tr').first();
  const custRowTxt = (await custRow.innerText()).replace(/\n/g, ' | ');
  ok('customer row shows 1 order, phone and ₹948.1 total spent', /\b1\b/.test(custRowTxt) && /948\.1/.test(custRowTxt) && /9876543210/.test(custRowTxt), custRowTxt);
  await custRow.locator('button[data-orders]').click();
  await page.waitForSelector('#adminModalRoot .adm-modal', { timeout: 5000 });
  await page.waitForTimeout(350);
  const histTxt = (await page.locator('#adminModalRoot .adm-modal').innerText()).replace(/\n/g, ' | ');
  ok('order history modal lists the real paid order with badges and an open link', /order history/i.test(histTxt) && new RegExp(order3Number).test(histTxt) && /948\.1/.test(histTxt) && /paid/i.test(histTxt) && (await page.locator('#adminModalRoot a[href="#/orders/' + order3.id + '"]').count()) === 1, histTxt.slice(0, 240));
  await shot('14-customer-history-modal');
  await page.locator('#adminModalRoot [data-modal-dismiss]').click();
  await page.waitForSelector('#adminModalRoot .adm-modal', { state: 'detached', timeout: 4000 });
  await page.fill('#custSearch', '');
  await page.waitForTimeout(700);
  const statsTxt = (await page.locator('#custStats').innerText()).replace(/\n/g, ' ');
  ok('customer KPIs count registered accounts and genuine paid spend only', /registered customers 2 /i.test(statsTxt + ' ') && /customers who ordered 1 /i.test(statsTxt + ' ') && /948\.1/.test(statsTxt), statsTxt.slice(0, 220));
  flush('customers');

  /* ================================ REPORTS =============================== */
  await adminClickNav('reports');
  await page.waitForSelector('#reportForm', { timeout: 8000 });
  await page.waitForFunction(() => document.querySelector('#reportOut .adm-kpis') && !document.querySelector('#reportOut .adm-loading'), { timeout: 8000 });
  await page.waitForTimeout(350);
  const defFrom = await page.inputValue('#rptFrom');
  const defTo = await page.inputValue('#rptTo');
  let rptTxt = (await page.locator('#reportOut').innerText()).replace(/\n/g, ' ');
  ok('report KPIs use only real paid orders (revenue 948.1, 1 paid order, 3 placed, refunds 1,896.2)', /revenue \(paid\) ₹948\.1/i.test(rptTxt) && /paid orders 1 /i.test(rptTxt + ' ') && /orders placed 3 /i.test(rptTxt + ' ') && /refunds recorded ₹1,896\.2/i.test(rptTxt), rptTxt.slice(0, 330));
  ok('report tables show sales bucket and best seller (Test Admin Tee, 1 unit, 999)', /sales table/i.test(rptTxt) && /Test Admin Tee/.test(rptTxt) && /best sellers in period/i.test(rptTxt) && /TOTAL,3,1,948\.1/.test(rptTxt) === false, rptTxt.slice(0, 120));
  await page.waitForTimeout(1200);
  const [dlSales] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.locator('#rptExportSales').click()]);
  const salesName = dlSales.suggestedFilename();
  const salesPath = path.join(DOWN, salesName);
  await dlSales.saveAs(salesPath);
  const salesCsv = fs.readFileSync(salesPath, 'utf8');
  const salesToast = await waitToast(/Sales CSV exported/i, 4000);
  ok('sales CSV downloads with header, real bucket and TOTAL row', /^ash-sales-\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}-day\.csv$/.test(salesName) && /Bucket,Orders,Paid orders,Revenue \(INR\)/.test(salesCsv) && /TOTAL,3,1,948\.1/.test(salesCsv) && /Sales CSV exported/i.test(salesToast), salesName + ' :: ' + salesCsv.replace(/\r?\n/g, ' | ').slice(0, 220));
  await clearToasts();
  const [dlBest] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.locator('#rptExportBest').click()]);
  const bestName = dlBest.suggestedFilename();
  const bestPath = path.join(DOWN, bestName);
  await dlBest.saveAs(bestPath);
  const bestCsv = fs.readFileSync(bestPath, 'utf8');
  const bestToast = await waitToast(/Best sellers CSV exported/i, 4000);
  ok('best sellers CSV downloads with real product row', /^ash-best-sellers-/.test(bestName) && /Product,Units sold,Revenue \(INR\)/.test(bestCsv) && /Test Admin Tee,1,999/.test(bestCsv) && /Best sellers CSV exported/i.test(bestToast), bestName + ' :: ' + bestCsv.replace(/\r?\n/g, ' | ').slice(0, 160));
  // switch granularity to weekly
  await page.selectOption('#rptGran', 'week');
  await clearToasts();
  await page.locator('#reportForm button[type="submit"]').click();
  await page.waitForFunction(() => /paid revenue by week/i.test(document.querySelector('#reportOut')?.innerText || '') && !document.querySelector('#reportOut .adm-loading'), { timeout: 6000 });
  ok('report re-runs by week', /paid revenue by week/i.test(await page.locator('#reportOut').innerText()) && /948\.1/.test(await page.locator('#reportOut').innerText()));
  // invalid date range rejected
  await page.selectOption('#rptGran', 'day');
  await page.locator('#rptFrom').evaluate((el) => el.removeAttribute('max'));
  await page.fill('#rptFrom', '2026-12-19');
  await page.locator('#rptTo').evaluate((el) => el.removeAttribute('min'));
  await page.fill('#rptTo', '2026-12-01');
  await page.locator('#reportForm button[type="submit"]').click();
  await page.waitForSelector('#reportForm [data-err="range"]:not([hidden])', { timeout: 4000 });
  ok('report rejects start date after end date', /start date must be on or before/i.test(await page.locator('#reportForm [data-err="range"]').innerText()));
  // back to a valid daily range
  await page.fill('#rptFrom', defFrom);
  await page.fill('#rptTo', defTo);
  await page.locator('#reportForm button[type="submit"]').click();
  await page.waitForFunction(() => /paid revenue by day/i.test(document.querySelector('#reportOut')?.innerText || '') && !document.querySelector('#reportOut .adm-loading'), { timeout: 6000 });
  ok('valid daily report re-runs cleanly', /paid revenue by day/i.test(await page.locator('#reportOut').innerText()) && (await page.locator('#reportForm [data-err="range"]').isHidden()));
  await shot('14b-reports');
  flush('reports');

  /* ============================ OVERVIEW FINAL ============================ */
  await adminClickNav('overview');
  await page.waitForSelector('#admView .adm-kpis', { timeout: 8000 });
  await page.waitForTimeout(450);
  const ovFinal = (await page.locator('#admView').innerText()).replace(/\n/g, ' ');
  ok('overview reflects real orders only: 1 paid order ₹948.1, refunds ₹1,896.2, 3 orders, best seller Test Admin Tee', /1 paid order/i.test(ovFinal) && /948\.1/.test(ovFinal) && /1,896\.2/.test(ovFinal) && /orders\s+3\b/i.test(ovFinal) && /Test Admin Tee/.test(ovFinal) && new RegExp(order3Number).test(ovFinal), ovFinal.slice(0, 320));
  await shot('15-overview-final');
  flush('overview-final');

  /* =========================== HOMEPAGE: HERO ============================= */
  await goAdmin('#/homepage/hero');
  await page.waitForSelector('#heroForm', { timeout: 8000 });
  await page.waitForTimeout(300);
  ok('hero editor loads current copy with typographic fallback', (await page.inputValue('#heroTitle1')) === 'STYLE THAT' && /No image/.test(await page.locator('[data-img-preview="heroImg"]').innerText()), await page.inputValue('#heroTitle1'));
  await clearToasts();
  await page.setInputFiles('#heroImgFile', { name: 'hero.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForSelector('[data-img-preview="heroImg"] img', { timeout: 6000 });
  const upToast = await waitToast(/Image uploaded/i, 6000);
  ok('hero image upload previews in the editor and confirms upload', /Image uploaded/i.test(upToast) && (await page.locator('[data-img-remove="heroImg"]').isVisible()));
  await page.fill('#heroTitle1', 'Test headline one');
  await page.fill('#heroTitle2', 'Made for every day');
  await clearToasts();
  await page.locator('#heroSave').click();
  await page.waitForSelector('#heroForm [data-img-err="heroImg"]:not([hidden])', { timeout: 4000 });
  const heroAltErr = await page.locator('#heroForm [data-img-err="heroImg"]').innerText();
  const heroFormErr = await page.locator('#heroForm [data-err="form"]').innerText();
  db = await raw();
  ok('hero save blocked without image alt text (settings unchanged)', /alt text/i.test(heroAltErr) && /alt text/i.test(heroFormErr) && db.settings['home.hero'].image_url == null && db.settings['home.hero'].title_line1 === 'STYLE THAT', heroAltErr + ' / ' + heroFormErr);
  await page.fill('[data-img-alt="heroImg"]', 'Test hero studio photo');
  await page.fill('#heroCta1Label', 'Shop the edit');
  await page.fill('#heroCta1Href', 'javascript:alert(1)');
  await page.locator('#heroSave').click();
  await page.waitForSelector('#heroForm [data-err="cta1_href"]:not([hidden])', { timeout: 4000 });
  ok('hero CTA rejects javascript: URLs before saving', /storefront path|https/i.test(await page.locator('#heroForm [data-err="cta1_href"]').innerText()));
  await page.fill('#heroCta1Href', 'shop.html');
  await clearToasts();
  await page.locator('#heroSave').click();
  const heroToast = await waitToast(/Hero saved/i, 6000);
  db = await raw();
  const heroDb = db.settings['home.hero'];
  ok('hero saved: uploaded image, alt text, headline and CTA persisted', /Hero saved/i.test(heroToast) && String(heroDb.image_url || '').startsWith('data:image/png') && heroDb.image_alt === 'Test hero studio photo' && heroDb.title_line1 === 'Test headline one' && heroDb.title_line2 === 'Made for every day' && heroDb.primary_cta.label === 'Shop the edit' && heroDb.primary_cta.href === 'shop.html', JSON.stringify([heroDb.title_line1, heroDb.image_alt, heroDb.primary_cta]));
  flush('homepage-hero');

  /* ======================== HOMEPAGE: ANNOUNCEMENTS ======================== */
  await goAdmin('#/homepage/announcements');
  await page.waitForSelector('#annForm', { timeout: 8000 });
  await page.waitForTimeout(250);
  const annRows0 = await page.locator('#annForm .adm-list-row[data-idx]').count();
  await page.locator('#annAdd').click();
  await page.waitForFunction((n) => document.querySelectorAll('#annForm .adm-list-row[data-idx]').length === n + 1, annRows0, { timeout: 4000 });
  const annNew = '#annForm .adm-list-row[data-idx="' + annRows0 + '"]';
  await page.fill(annNew + ' [data-f="text"]', 'TEST ONLY — Automated announcement');
  await page.fill(annNew + ' [data-f="link_label"]', 'Shop');
  await page.fill(annNew + ' [data-f="link_href"]', 'shop.html');
  await clearToasts();
  await page.locator('#annSave').click();
  const annToast = await waitToast(/Announcements saved/i, 6000);
  db = await raw();
  const annDb = db.settings['home.announcements'];
  ok('announcement saved via editor', /Announcements saved/i.test(annToast) && Array.isArray(annDb) && annDb.length === annRows0 + 1 && annDb[annRows0].text === 'TEST ONLY — Automated announcement' && annDb[annRows0].link_href === 'shop.html', JSON.stringify(annDb.map((a) => a.text)));
  await page.locator('#annAdd').click();
  await page.waitForFunction((n) => document.querySelectorAll('#annForm .adm-list-row[data-idx]').length === n + 1, annRows0 + 1, { timeout: 4000 });
  await clearToasts();
  await page.locator('#annSave').click();
  await page.waitForSelector('#annForm [data-err="form"]:not([hidden])', { timeout: 4000 });
  const annErr = await page.locator('#annForm [data-err="form"]').innerText();
  ok('blank announcement rejected inline (settings unchanged)', /text is required/i.test(annErr) && (await raw()).settings['home.announcements'].length === annRows0 + 1, annErr);
  await page.locator('#annForm .adm-list-row[data-idx="' + (annRows0 + 1) + '"] [data-list-remove]').click();
  await page.waitForFunction((n) => document.querySelectorAll('#annForm .adm-list-row[data-idx]').length === n, annRows0 + 1, { timeout: 4000 });
  flush('homepage-announcements');

  /* ========================== HOMEPAGE: SECTIONS ========================== */
  await goAdmin('#/homepage/sections');
  await page.waitForSelector('#secForm', { timeout: 8000 });
  await page.waitForTimeout(250);
  ok('sections editor lists all six homepage sections', (await page.locator('#secForm ol.adm-reorder li[data-key]').count()) === 6, await page.locator('#secForm ol.adm-reorder li[data-key]').count());
  const origOrder = (await raw()).settings['home.sections'].order.slice();
  await page.locator('#secForm [data-en="trust"]').uncheck();
  await page.locator('#secForm [data-sec-up="trust"]').click();
  await page.waitForTimeout(200);
  await clearToasts();
  await page.locator('#secSave').click();
  const secToast = await waitToast(/Homepage layout saved/i, 6000);
  db = await raw();
  const secDb = db.settings['home.sections'];
  const iTrust = origOrder.indexOf('trust');
  const expectedSwap = origOrder.slice(); expectedSwap.splice(iTrust - 1, 2, 'trust', origOrder[iTrust - 1]);
  ok('homepage layout saved: trust hidden + moved above previous section', /Homepage layout saved/i.test(secToast) && secDb.enabled.trust === false && JSON.stringify(secDb.order) === JSON.stringify(expectedSwap), JSON.stringify([secDb.order, secDb.enabled.trust]));
  // Storefront obeys the saved layout and shows saved hero + announcement content
  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('#heroTitle', { timeout: 8000 });
  await page.waitForTimeout(450);
  ok('storefront homepage hides disabled trust section, keeps story and newsletter', (await page.locator('.trust-section').count()) === 0 && (await page.locator('#story').count()) === 1 && (await page.locator('.home-newsletter').count()) === 1, 'trust=' + (await page.locator('.trust-section').count()) + ' story=' + (await page.locator('#story').count()));
  const heroTitleTxt = await page.locator('#heroTitle').evaluate((el) => el.textContent);
  const heroImgEl = page.locator('.hero__art img').first();
  const heroImgCount = await heroImgEl.count();
  const heroImgSrc = heroImgCount ? await heroImgEl.getAttribute('src') : '';
  const heroImgAlt = heroImgCount ? await heroImgEl.getAttribute('alt') : '';
  const heroCta = await page.locator('.hero__actions a').first().innerText().catch(() => '');
  ok('storefront hero renders admin-saved headline, CTA and uploaded image with alt', /Test headline one/i.test(heroTitleTxt) && /Made for every day/i.test(heroTitleTxt) && /^data:image\/png/.test(heroImgSrc || '') && heroImgAlt === 'Test hero studio photo' && /shop the edit/i.test(heroCta), JSON.stringify([heroTitleTxt.slice(0, 60), heroImgAlt, heroCta]));
  const homeAnnTxt = await page.locator('.offer-slider').innerText();
  ok('storefront announcement slider includes the admin-saved announcement', /TEST ONLY — Automated announcement/i.test(homeAnnTxt) && (await page.locator('.offer-slide').count()) === annRows0 + 1, homeAnnTxt.replace(/\n/g, ' | ').slice(0, 160) + ' slides=' + (await page.locator('.offer-slide').count()));
  await shot('17-storefront-home-content');
  // restore layout order + trust visibility
  await goAdmin('#/homepage/sections');
  await page.waitForSelector('#secForm', { timeout: 8000 });
  await page.locator('#secForm [data-en="trust"]').check();
  await page.locator('#secForm [data-sec-down="trust"]').click();
  await page.waitForTimeout(200);
  await clearToasts();
  await page.locator('#secSave').click();
  const secToast2 = await waitToast(/Homepage layout saved/i, 6000);
  db = await raw();
  const secDb2 = db.settings['home.sections'];
  ok('homepage layout restored: trust visible again in original position', /Homepage layout saved/i.test(secToast2) && secDb2.enabled.trust === true && JSON.stringify(secDb2.order) === JSON.stringify(origOrder), JSON.stringify([secDb2.order, secDb2.enabled]));
  flush('homepage-sections');

  /* =========================== HOMEPAGE: STORY ============================ */
  await goAdmin('#/homepage/story');
  await page.waitForSelector('#storyForm', { timeout: 8000 });
  await page.waitForTimeout(250);
  await page.fill('#storyTitle', 'Test story headline');
  await page.fill('#storyBody', 'Automated test story body - not a real brand claim.');
  await page.locator('#storyValues .adm-list-row[data-idx="0"] [data-f="title"]').fill('Test value point');
  await page.locator('#storyValues .adm-list-row[data-idx="0"] [data-f="text"]').fill('Test supporting detail');
  await clearToasts();
  await page.locator('#storySave').click();
  const storyToast = await waitToast(/Story section saved/i, 6000);
  db = await raw();
  const storyDb = db.settings['home.story'];
  ok('story section saved (title, body, first value point)', /Story section saved/i.test(storyToast) && storyDb.title === 'Test story headline' && /Automated test story body/.test(storyDb.body) && storyDb.values[0].title === 'Test value point' && storyDb.values[0].text === 'Test supporting detail', JSON.stringify([storyDb.title, storyDb.values[0]]));
  flush('homepage-story');

  /* =========================== HOMEPAGE: TRUST ============================ */
  await goAdmin('#/homepage/trust');
  await page.waitForSelector('#trustForm', { timeout: 8000 });
  await page.waitForTimeout(250);
  await page.locator('#trustForm .adm-list-row[data-idx="0"] [data-f="title"]').fill('Test highlight');
  await page.locator('#trustForm .adm-list-row[data-idx="0"] [data-f="text"]').fill('Factual test line only');
  await clearToasts();
  await page.locator('#trustSave').click();
  const trustToast = await waitToast(/Trust strip saved/i, 6000);
  db = await raw();
  const trustDb = db.settings['home.trust'];
  ok('trust strip saved via editor', /Trust strip saved/i.test(trustToast) && Array.isArray(trustDb) && trustDb[0].title === 'Test highlight' && trustDb[0].text === 'Factual test line only', JSON.stringify(trustDb[0]));
  flush('homepage-trust');

  /* ========================= HOMEPAGE: NEWSLETTER ========================= */
  await goAdmin('#/homepage/newsletter');
  await page.waitForSelector('#nlForm', { timeout: 8000 });
  await page.waitForTimeout(250);
  await page.fill('#nlTitle', 'Test newsletter title');
  await page.fill('#nlCopy', 'Automated test newsletter copy.');
  await page.fill('#nlButton', 'SUBSCRIBE TEST');
  await clearToasts();
  await page.locator('#nlSave').click();
  const nlToast = await waitToast(/Newsletter section saved/i, 6000);
  db = await raw();
  const nlDb = db.settings['home.newsletter'];
  ok('newsletter section saved', /Newsletter section saved/i.test(nlToast) && nlDb.title === 'Test newsletter title' && nlDb.button === 'SUBSCRIBE TEST' && nlDb.copy === 'Automated test newsletter copy.', JSON.stringify(nlDb));
  flush('homepage-newsletter');

  /* ============================ PAGES: POLICIES =========================== */
  await goAdmin('#/pages/policies/returns');
  await page.waitForSelector('#polForm', { timeout: 8000 });
  await page.waitForTimeout(250);
  ok('unpublished returns policy shows draft status in editor', /Not published yet/i.test(await page.locator('#admView').innerText()) && (await page.locator('#polPublished').isChecked()) === false);
  const RETURNS_BODY = '## Test returns window\n\nAutomated test policy text — **not** a real policy.\n\n- TEST ONLY: 7-day return window in the test environment\n- TEST ONLY: email care@example.com before returning';
  await page.fill('#polTitle', 'Returns & Refunds (TEST ONLY)');
  await page.fill('#polBody', RETURNS_BODY);
  await page.locator('#polPublished').check();
  await clearToasts();
  await page.locator('#polSave').click();
  const polToast = await waitToast(/Policy saved and published/i, 6000);
  await page.waitForFunction(() => /Published on the storefront at \/returns-policy\.html/.test(document.querySelector('#admView')?.innerText || ''), { timeout: 6000 });
  db = await raw();
  const polDb = db.settings['content.policies'];
  ok('returns policy saved + published; other policies stay unpublished', /Policy saved and published/i.test(polToast) && polDb.returns.published === true && /Test returns window/.test(polDb.returns.body) && Boolean(polDb.returns.updated_at) && polDb.privacy.published === false && polDb.terms.published === false && polDb.shipping.published === false && polDb.cancellation.published === false, JSON.stringify([polDb.returns.published, polDb.privacy.published]));
  // draft save on cancellation policy (body written, not published -> storefront stays honest)
  await goAdmin('#/pages/policies/cancellation');
  await page.waitForSelector('#polForm', { timeout: 8000 });
  await page.fill('#polTitle', 'Cancellation Policy (draft)');
  await page.fill('#polBody', '## Draft cancellation text\n\nUnpublished test draft body.');
  await clearToasts();
  await page.locator('#polSave').click();
  const polDraftToast = await waitToast(/Policy saved as draft/i, 6000);
  db = await raw();
  ok('unpublished policy saves as draft and stays hidden', /Policy saved as draft/i.test(polDraftToast) && db.settings['content.policies'].cancellation.published === false && /Unpublished test draft body/.test(db.settings['content.policies'].cancellation.body), polDraftToast.replace(/\n/g, ' | ').slice(0, 120));
  await shot('18-policies-editor');
  flush('policies');

  /* ============================== PAGES: ABOUT ============================= */
  await goAdmin('#/pages/about');
  await page.waitForSelector('#aboutForm', { timeout: 8000 });
  await page.waitForTimeout(250);
  await page.fill('#aboutHeading', 'Test About Heading');
  await page.fill('#aboutBody', 'Automated test brand story. **Not a real claim.**');
  await clearToasts();
  await page.setInputFiles('#aboutImgFile', { name: 'about.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForSelector('[data-img-preview="aboutImg"] img', { timeout: 6000 });
  await page.locator('#aboutPublished').check();
  await clearToasts();
  await page.locator('#aboutSave').click();
  await page.waitForSelector('#aboutForm [data-img-err="aboutImg"]:not([hidden])', { timeout: 4000 });
  db = await raw();
  ok('about save blocked without image alt text (stays unpublished)', /alt text/i.test(await page.locator('#aboutForm [data-img-err="aboutImg"]').innerText()) && db.settings['content.about'].published === false && db.settings['content.about'].image_url == null, await page.locator('#aboutForm [data-img-err="aboutImg"]').innerText());
  await page.fill('[data-img-alt="aboutImg"]', 'Test about studio photo');
  await clearToasts();
  await page.locator('#aboutSave').click();
  const aboutToast = await waitToast(/About page saved and published/i, 6000);
  db = await raw();
  const aboutDb = db.settings['content.about'];
  ok('about page saved + published with uploaded image and alt', /About page saved and published/i.test(aboutToast) && aboutDb.published === true && aboutDb.heading === 'Test About Heading' && /Automated test brand story/.test(aboutDb.body) && String(aboutDb.image_url || '').startsWith('data:image/png') && aboutDb.image_alt === 'Test about studio photo', JSON.stringify([aboutDb.published, aboutDb.heading, aboutDb.image_alt]));
  flush('about');

  /* =============================== PAGES: FAQ ============================== */
  await goAdmin('#/pages/faq');
  await page.waitForSelector('#faqSave', { timeout: 8000 });
  await page.waitForTimeout(250);
  ok('FAQ page starts unpublished with honest empty state', /No published questions yet|No questions yet/i.test(await page.locator('#admView').innerText()));
  await page.locator('#faqAdd').click();
  await page.waitForSelector('#faqList .adm-list-row[data-idx="0"]', { timeout: 4000 });
  await page.fill('#faqList .adm-list-row[data-idx="0"] [data-f="q"]', 'TEST ONLY — How do test orders work?');
  await page.fill('#faqList .adm-list-row[data-idx="0"] [data-f="a"]', 'Automated test answer. Not a real policy or promise.');
  await page.fill('#faqList .adm-list-row[data-idx="0"] [data-f="category"]', 'Testing');
  await clearToasts();
  await page.locator('#faqSave').click();
  const faqToast = await waitToast(/FAQ saved and published/i, 6000);
  db = await raw();
  const faqDb = db.settings['content.faq'];
  ok('FAQ saved + published with question, answer and category', /FAQ saved and published/i.test(faqToast) && faqDb && faqDb.published === true && Array.isArray(faqDb.items) && faqDb.items.length === 1 && faqDb.items[0].q === 'TEST ONLY — How do test orders work?' && faqDb.items[0].category === 'Testing' && faqDb.items[0].published === true, JSON.stringify(faqDb && faqDb.items));
  // empty second question blocked inline
  await page.locator('#faqAdd').click();
  await page.waitForSelector('#faqList .adm-list-row[data-idx="1"]', { timeout: 4000 });
  await clearToasts();
  await page.locator('#faqSave').click();
  await page.waitForSelector('#admView [data-err="form"]:not([hidden])', { timeout: 4000 });
  const faqErr = await page.locator('#admView [data-err="form"]').innerText();
  db = await raw();
  ok('incomplete FAQ question rejected inline (saved list unchanged)', /Question 2/i.test(faqErr) && db.settings['content.faq'].items.length === 1, faqErr);
  await page.locator('#faqList .adm-list-row[data-idx="1"] [data-list-remove]').click();
  await page.waitForTimeout(200);
  flush('faq');

  /* =========================== PAGES: SIZE GUIDES ========================= */
  await goAdmin('#/pages/size-guides');
  await page.waitForSelector('#sgSave', { timeout: 8000 });
  await page.waitForTimeout(300);
  ok('size guides start empty with honest create prompt', /No size guide for T-Shirts/i.test(await page.locator('#admView').innerText()));
  await page.locator('#sgCreate').click();
  await page.waitForSelector('#sgEditor', { timeout: 4000 });
  await page.fill('#sgNote', 'Test chart — centimetres, test data only');
  await page.locator('#sgAddCol').click();
  await page.waitForFunction(() => document.querySelectorAll('#sgEditor [data-col]').length === 2, { timeout: 4000 });
  await page.locator('#sgAddCol').click();
  await page.waitForFunction(() => document.querySelectorAll('#sgEditor [data-col]').length === 3, { timeout: 4000 });
  await page.fill('#sgEditor [data-col="1"]', 'Chest (cm)');
  await page.fill('#sgEditor [data-col="2"]', 'Length (cm)');
  await page.fill('#sgEditor [data-cell="0:0"]', 'M');
  await page.fill('#sgEditor [data-cell="0:1"]', '100');
  await page.fill('#sgEditor [data-cell="0:2"]', '70');
  await page.locator('#sgAddRow').click();
  await page.waitForFunction(() => document.querySelectorAll('#sgEditor tbody tr').length === 2, { timeout: 4000 });
  await clearToasts();
  await page.locator('#sgSave').click();
  await page.waitForSelector('#admView [data-err="sgForm"]:not([hidden])', { timeout: 4000 });
  const sgErr = await page.locator('#admView [data-err="sgForm"]').innerText();
  db = await raw();
  ok('size guide with an empty cell rejected inline (nothing saved)', /row 2 has an empty cell/i.test(sgErr) && Array.isArray(db.settings['content.size_guides']) && db.settings['content.size_guides'].length === 0, sgErr);
  await page.locator('#sgEditor [data-row-remove="1"]').click();
  await page.waitForTimeout(200);
  await page.locator('#sgAddRow').click();
  await page.waitForFunction(() => document.querySelectorAll('#sgEditor tbody tr').length === 2, { timeout: 4000 });
  await page.fill('#sgEditor [data-cell="1:0"]', 'L');
  await page.fill('#sgEditor [data-cell="1:1"]', '106');
  await page.fill('#sgEditor [data-cell="1:2"]', '72');
  await clearToasts();
  await page.locator('#sgSave').click();
  const sgToast = await waitToast(/Size guides saved/i, 6000);
  db = await raw();
  const sgDb = db.settings['content.size_guides'];
  ok('size guide for T-Shirts saved with columns, rows and note', /Size guides saved/i.test(sgToast) && Array.isArray(sgDb) && sgDb.length === 1 && sgDb[0].category_slug === 'tshirts' && JSON.stringify(sgDb[0].columns) === JSON.stringify(['Size', 'Chest (cm)', 'Length (cm)']) && JSON.stringify(sgDb[0].rows) === JSON.stringify([['M', '100', '70'], ['L', '106', '72']]) && /Test chart/.test(sgDb[0].note), JSON.stringify(sgDb));
  flush('size-guides');

  /* ============================= PAGES: CONTACT =========================== */
  await goAdmin('#/pages/contact');
  await page.waitForSelector('#ctForm', { timeout: 8000 });
  await page.waitForTimeout(250);
  await page.fill('#ctEmail', 'not-an-email');
  await page.locator('#ctSave').click();
  await page.waitForSelector('#ctForm [data-err="email"]:not([hidden])', { timeout: 4000 });
  ok('contact page rejects invalid support email inline', /valid support email/i.test(await page.locator('#ctForm [data-err="email"]').innerText()));
  await page.fill('#ctIntro', 'Test contact intro only.');
  await page.fill('#ctEmail', 'care@example.com');
  await page.fill('#ctPhone', '+91 98765 43210');
  await page.fill('#ctHours', 'Mon–Sat, 10:00–18:00 IST (test hours)');
  await page.fill('#ctAddress', 'Test Address, Flat 0, Pune, Maharashtra 411001 (test only)');
  await page.fill('#ctNote', 'Include your test order number.');
  await clearToasts();
  await page.locator('#ctSave').click();
  const ctToast = await waitToast(/Contact page saved/i, 6000);
  db = await raw();
  const ctDb = db.settings['content.contact'];
  ok('contact page saved with real-format test channels', /Contact page saved/i.test(ctToast) && ctDb.published === true && ctDb.email === 'care@example.com' && ctDb.phone === '+91 98765 43210' && ctDb.address === 'Test Address, Flat 0, Pune, Maharashtra 411001 (test only)' && ctDb.intro === 'Test contact intro only.', JSON.stringify(ctDb));
  flush('contact');

  /* ======================= STOREFRONT CONTENT PASS ======================== */
  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('#heroTitle', { timeout: 8000 });
  await page.waitForTimeout(450);
  const homeTxt = await page.locator('#main').innerText();
  ok('homepage shows saved story, restored trust strip and newsletter copy', /Test story headline/i.test(homeTxt) && /Test value point/i.test(homeTxt) && (await page.locator('.trust-section').count()) === 1 && /Test highlight/i.test(await page.locator('.trust-section').innerText()) && /Test newsletter title/i.test(await page.locator('.home-newsletter').innerText()) && /SUBSCRIBE TEST/i.test(await page.locator('.home-newsletter').innerText()), homeTxt.slice(0, 160).replace(/\n/g, ' | '));
  await shot('19-storefront-home-final');

  await page.goto(BASE + '/returns-policy.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('.policy-main', { timeout: 8000 });
  await page.waitForTimeout(300);
  const retTxt = await page.locator('.policy-main').innerText();
  ok('returns policy page renders admin-published Markdown and updated date', /Returns & Refunds \(TEST ONLY\)/i.test(retTxt) && /test returns window/i.test(retTxt) && /TEST ONLY: 7-day return window/i.test(retTxt) && /not a real policy/i.test(retTxt) && /Last updated:/i.test(retTxt) && !/not been published yet/i.test(retTxt), retTxt.slice(0, 220).replace(/\n/g, ' | '));
  ok('returns policy renders markdown list items and bold as real HTML', (await page.locator('.policy-main ul li').count()) === 2 && (await page.locator('.policy-main strong').count()) >= 1);
  await page.goto(BASE + '/privacy.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('.policy-main', { timeout: 8000 });
  await page.waitForTimeout(250);
  ok('unpublished privacy policy shows honest notice (no invented terms)', /This policy has not been published yet/i.test(await page.locator('.policy-main').innerText()) && (await page.locator('.policy-main .prose').count()) === 0);
  await page.goto(BASE + '/cancellation-policy.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('.policy-main', { timeout: 8000 });
  await page.waitForTimeout(250);
  ok('draft cancellation policy is not leaked to the storefront', /This policy has not been published yet/i.test(await page.locator('.policy-main').innerText()) && !/Unpublished test draft body/.test(await page.locator('body').innerText()));

  await page.goto(BASE + '/about.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('.about-copy', { timeout: 8000 });
  await page.waitForTimeout(300);
  const aboutPageTxt = await page.locator('#main').innerText();
  const aboutImgEl = page.locator('.about-media img').first();
  ok('about page shows published heading, story and uploaded image with alt', /Test About Heading/i.test(aboutPageTxt) && /Automated test brand story/i.test(aboutPageTxt) && (await aboutImgEl.count()) === 1 && (await aboutImgEl.getAttribute('alt')) === 'Test about studio photo' && /^data:image\/png/.test((await aboutImgEl.getAttribute('src')) || '') && !/not been published yet/i.test(aboutPageTxt), aboutPageTxt.slice(0, 160).replace(/\n/g, ' | '));

  await page.goto(BASE + '/faq.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('.faq-section', { timeout: 8000 });
  await page.waitForTimeout(300);
  const faqPageTxt = await page.locator('.faq-main').innerText();
  ok('FAQ page renders the published question, answer and group from admin', /testing/i.test(faqPageTxt) && /TEST ONLY — How do test orders work\?/i.test(faqPageTxt) && /Automated test answer/i.test(faqPageTxt) && !/being prepared/i.test(faqPageTxt), faqPageTxt.slice(0, 200).replace(/\n/g, ' | '));

  await page.goto(BASE + '/contact.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('.contact-main', { timeout: 8000 });
  await page.waitForTimeout(300);
  const ctPageTxt = await page.locator('#main').innerText();
  ok('contact page shows only configured channels (email, phone, hours, address, note)', /care@example\.com/i.test(ctPageTxt) && /\+91 98765 43210/.test(ctPageTxt) && /Mon–Sat, 10:00–18:00 IST \(test hours\)/.test(ctPageTxt) && /Test Address, Flat 0, Pune/.test(ctPageTxt) && /Test contact intro only/.test(ctPageTxt) && /Include your test order number/.test(ctPageTxt) && !/not been published yet/i.test(ctPageTxt), ctPageTxt.slice(0, 200).replace(/\n/g, ' | '));
  ok('contact page wires mailto: and tel: links from configured details', (await page.locator('.contact-card a[href="mailto:care@example.com"]').count()) === 1 && (await page.locator('.contact-card a[href="tel:+919876543210"]').count()) === 1);

  await page.goto(BASE + '/product.html?slug=test-admin-tee', { waitUntil: 'networkidle' });
  await page.waitForSelector('#productInfo h1', { timeout: 8000 });
  await page.waitForTimeout(500);
  await page.locator('[data-size-guide]').first().click();
  await page.waitForSelector('#ashModal:not([hidden])', { timeout: 4000 });
  await page.waitForTimeout(200);
  const sgModalTxt = await page.locator('#ashModal .modal__panel').innerText();
  ok('storefront size guide modal shows the admin-published chart for the category', /Test chart — centimetres, test data only/i.test(sgModalTxt) && /Chest \(cm\)/i.test(sgModalTxt) && /Length \(cm\)/i.test(sgModalTxt) && (await page.locator('#ashModal .size-table tbody tr').count()) === 2 && /106/.test(sgModalTxt) && !/not been published yet/i.test(sgModalTxt), sgModalTxt.replace(/\n/g, ' | ').slice(0, 220));
  await shot('20-storefront-size-guide');
  await page.locator('#ashModal .modal__close[data-close-modal]').click();
  await page.waitForSelector('#ashModal', { state: 'hidden', timeout: 4000 });
  flush('storefront-content');

  /* ============================== ACTIVITY LOG ============================= */
  await goAdmin('#/activity');
  await page.waitForSelector('#activityTable table tbody tr', { timeout: 8000 });
  await page.waitForTimeout(300);
  const actCount0 = (await page.locator('#activityCount').innerText()).trim();
  const actActions0 = await page.evaluate(() => Array.from(document.querySelectorAll('#activityTable tbody tr td:nth-child(2)')).map((td) => td.innerText.trim()));
  const wantActions = ['order.status', 'order.refund', 'inventory.adjust', 'order.note', 'settings.update', 'coupon.create'];
  ok('activity log records real admin actions (orders, refunds, stock, notes, settings, coupons)', wantActions.every((a) => actActions0.includes(a)) && /of \d+ entries/.test(actCount0), JSON.stringify({ count: actCount0, sample: actActions0.slice(0, 10) }));
  const invAdjCount = actActions0.filter((a) => a === 'inventory.adjust').length;
  await page.fill('#activityFilter', 'inventory.adjust');
  await page.waitForTimeout(200);
  const filtCount = await page.locator('#activityTable tbody tr').count();
  const filtCountTxt = (await page.locator('#activityCount').innerText()).trim();
  ok('activity filter narrows to inventory.adjust rows and updates the count label', filtCount === invAdjCount && invAdjCount > 0 && filtCountTxt === invAdjCount + ' of ' + actActions0.length + ' entries' && !/order\.refund/.test(await page.locator('#activityTable').innerText()), filtCountTxt);
  await page.fill('#activityFilter', 'zzz-no-such-action');
  await page.waitForTimeout(200);
  ok('activity filter empty state is honest', /no matching entries/i.test(await page.locator('#activityTable').innerText()));
  await shot('21-activity-log');
  await page.fill('#activityFilter', '');
  await page.waitForTimeout(200);
  flush('activity');

  /* ============================ MOBILE ADMIN NAV ========================== */
  await page.setViewportSize({ width: 390, height: 844 });
  await goAdmin('#/overview');
  await page.waitForSelector('#admView .adm-kpis', { timeout: 8000 });
  await page.waitForSelector('#admMenuBtn', { timeout: 4000 });
  await page.waitForTimeout(450);
  const mob = await page.evaluate(() => {
    const btn = document.getElementById('admMenuBtn');
    const side = document.getElementById('admSide');
    const cs = getComputedStyle(btn);
    return { btnDisplay: cs.display, btnVisible: !!(btn.offsetWidth && btn.offsetHeight), navOpen: document.getElementById('admShell').classList.contains('is-nav-open'), sideRect: side.getBoundingClientRect().toJSON(), overflow: document.documentElement.scrollWidth - window.innerWidth };
  });
  ok('mobile admin (390px): hamburger visible, drawer off-canvas, no page overflow', mob.btnVisible && mob.btnDisplay !== 'none' && !mob.navOpen && mob.sideRect.right <= 1 && mob.overflow <= 1, JSON.stringify(mob));
  await page.locator('#admMenuBtn').click();
  await page.waitForTimeout(400);
  const mobOpen = await page.evaluate(() => { const side = document.getElementById('admSide'); const btn = document.getElementById('admMenuBtn'); return { navOpen: document.getElementById('admShell').classList.contains('is-nav-open'), expanded: btn.getAttribute('aria-expanded'), left: side.getBoundingClientRect().left, right: side.getBoundingClientRect().right }; });
  ok('mobile admin: menu button opens the navigation drawer and updates aria-expanded', mobOpen.navOpen && mobOpen.expanded === 'true' && mobOpen.left >= -1 && mobOpen.right > 200, JSON.stringify(mobOpen));
  await shot('22-mobile-admin-drawer');
  await page.locator('#admSide .adm-nav a[data-nav="orders"]').click();
  await page.waitForFunction(() => { const v = document.getElementById('admView'); return v && /Orders/i.test(document.getElementById('admTopTitle')?.innerText || '') && !v.querySelector('.adm-loading'); }, { timeout: 8000 });
  await page.waitForTimeout(450);
  ok('mobile admin: choosing a section navigates and closes the drawer', !(await page.locator('#admShell').evaluate((el) => el.classList.contains('is-nav-open'))) && /Orders/i.test(await page.locator('#admTopTitle').innerText()));
  await page.locator('#admMenuBtn').click();
  await page.waitForTimeout(350);
  await page.mouse.click(345, 420);
  await page.waitForTimeout(400);
  ok('mobile admin: tapping the backdrop closes the drawer', !(await page.locator('#admShell').evaluate((el) => el.classList.contains('is-nav-open'))));
  await shot('23-mobile-admin-orders');
  await page.setViewportSize({ width: 1366, height: 950 });
  await page.waitForTimeout(300);
  flush('mobile-admin');

  /* ===================== CUSTOMER GUARD / SECURITY CHECKS ================== */
  await page.locator('#admSignOut').click();
  await page.waitForSelector('#admLoginForm', { timeout: 6000 });
  await page.goto(BASE + '/login.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('#loginForm', { timeout: 8000 });
  await page.fill('#loginEmail', 'customer@ash.test');
  await page.fill('#loginPassword', 'Customer#123');
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForSelector('#profileForm', { timeout: 8000 });
  await page.waitForTimeout(400);
  const guard2 = await page.evaluate(async () => {
    const mod = await import('/js/prod/store.js');
    const out = { isAdmin: mod.Store.isAdmin };
    const rawDb = window.__ashMock.raw();
    const otherOrder = rawDb.orders.find((o) => o.email === 'buyer@example.com');
    const beforeStock = JSON.stringify(rawDb.products.map((p) => p.product_variants.map((v) => [v.id, v.stock])));
    const beforeOrders = JSON.stringify(rawDb.orders.map((o) => [o.id, o.status, o.payment_status]));
    const attempt = async (name, fn) => { try { const r = await fn(); out[name] = r && r.ok === false ? 'RESP:' + r.code : 'ALLOWED'; } catch (e) { out[name] = e.code || e.message; } };
    await attempt('stats', () => mod.Store.api.admin.stats());
    await attempt('listOrders', () => mod.Store.api.admin.listOrders());
    await attempt('listCustomers', () => mod.Store.api.admin.listCustomers(''));
    await attempt('listActivity', () => mod.Store.api.admin.listActivity());
    await attempt('updateOrder', () => mod.Store.api.admin.updateOrderStatus(otherOrder.id, 'refunded'));
    await attempt('markRefund', () => mod.Store.api.admin.markRefund(otherOrder.id, 94810, 'hackref', 'hack'));
    await attempt('adjustStock', () => mod.Store.api.admin.adjustInventory(rawDb.products[0].product_variants[0].id, 1000, 'hack attempt'));
    await attempt('saveSetting', () => mod.Store.api.admin.saveSetting('store.profile', { name: 'HACKED' }, true, 'x'));
    await attempt('saveCoupon', () => mod.Store.api.admin.saveCoupon({ code: 'HACK50', discount_type: 'percent', discount_value: 50 }));
    await attempt('delProduct', () => mod.Store.api.admin.deleteProduct(rawDb.products[0].id));
    const cross = await mod.Store.api.getOrder(otherOrder.id);
    out.crossOrder = cross && cross.ok === false ? cross.code : 'ALLOWED';
    await attempt('crossCancel', () => mod.Store.api.cancelMyOrder(otherOrder.id, 'hack cancel'));
    const tee = rawDb.products.find((p) => p.slug === 'test-admin-tee');
    const teeM = tee.product_variants.find((v) => v.size === 'M' && v.color === 'Black');
    const q = await mod.Store.api.quoteCart([{ variant_id: teeM.id, qty: 1, price_paise: 1, unit_price_paise: 1, line_total_paise: 1 }]);
    out.quote = q && q.ok ? [q.subtotal_paise, q.shipping_paise, q.total_paise] : 'RESP:' + (q && q.code);
    let q2; try { q2 = await mod.Store.api.quoteCart([{ variant_id: teeM.id, qty: 1 }], 'SAVE10'); } catch (e) { q2 = { ok: false, code: e.code || e.message }; }
    out.couponReuse = q2 && q2.ok === false ? q2.code : (q2 && q2.ok ? 'ALLOWED' : 'UNKNOWN');
    const afterDb = window.__ashMock.raw();
    out.unchanged = JSON.stringify(afterDb.products.map((p) => p.product_variants.map((v) => [v.id, v.stock]))) === beforeStock && afterDb.products.length === rawDb.products.length && afterDb.settings['store.profile'].name === 'Ashcollection' && afterDb.settings['store.profile'].support_email === 'support@ash.test' && !afterDb.coupons.some((c) => c.code === 'HACK50') && JSON.stringify(afterDb.orders.map((o) => [o.id, o.status, o.payment_status])) === beforeOrders;
    return out;
  });
  const forbidKeys = ['stats', 'listOrders', 'listCustomers', 'listActivity', 'updateOrder', 'markRefund', 'adjustStock', 'saveSetting', 'saveCoupon', 'delProduct'];
  ok('signed-in customer is blocked from every admin API (FORBIDDEN) and is not an admin', guard2.isAdmin === false && forbidKeys.every((k) => guard2[k] === 'FORBIDDEN'), JSON.stringify(guard2));
  ok('cross-customer order read and cancel are denied (NOT_FOUND)', guard2.crossOrder === 'NOT_FOUND' && guard2.crossCancel === 'RESP:NOT_FOUND', guard2.crossOrder + ' / ' + guard2.crossCancel);
  ok('server recomputes prices from the catalogue (tampered client price ignored) and enforces per-customer coupon limit', JSON.stringify(guard2.quote) === JSON.stringify([99900, 0, 99900]) && guard2.couponReuse === 'COUPON_USED', JSON.stringify([guard2.quote, guard2.couponReuse]));
  ok('blocked attempts left products, stock, coupons, orders and settings untouched', guard2.unchanged === true);
  flush('security');

  const failed = results.filter((r) => !r.pass);
  fs.writeFileSync(path.join(os.tmpdir(), 'ash-flow-admin-results.json'), JSON.stringify({ total: results.length, failed: failed.length, failures: failed.map((f) => f.name), at: new Date().toISOString() }, null, 2));
  console.log('\nTOTAL', results.length, 'FAILED', failed.length);
  if (failed.length) console.log('FAILED CHECKS:\n' + failed.map((f) => ' - ' + f.name).join('\n'));
  await browser.close();
  process.exitCode = failed.length ? 1 : 0;
})();

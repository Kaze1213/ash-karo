/* Static contracts for the live storefront/admin/order flow.
   These checks validate source wiring only; they do not execute PostgreSQL,
   RLS, Edge Functions or real Razorpay. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');
const checkout = read('js/prod/pages/checkout.js');
const cart = read('js/prod/pages/cart.js');
const dashboard = read('admin/views/dashboard.js');
const orderDetail = read('admin/views/order-detail.js');
const inventory = read('admin/views/inventory.js');
const liveBackend = read('js/prod/backend-live.js');
const storefrontSql = read('supabase/migrations/202612210002_existing_storefront_rpcs.sql');
const repairSql = read('supabase/migrations/202612210003_existing_schema_repair.sql');
const shopPage = read('js/prod/pages/shop.js');
const productPage = read('js/prod/pages/product.js');
const adminPages = read('admin/views/pages.js');
const productEditor = read('admin/views/product-editor.js');
const productDetailsBlock = productPage.slice(productPage.indexOf('function detailsHtml'), productPage.indexOf('function renderDetails'));
const productPurchaseBlock = productPage.slice(productPage.indexOf('function infoHtml'), productPage.indexOf('function detailsHtml'));
const commonPages = read('js/prod/pages/common.js');
const shopLayoutCss = read('css/shop.css');
const productLayoutCss = read('css/shop.css');
const productActionCss = read('css/prod.css');
const shopToolbarRule = shopLayoutCss.match(/\.shop-toolbar\s*\{([^}]*)\}/)?.[1] || '';
const homePage = read('js/prod/pages/home.js');
const aboutPage = read('js/prod/pages/about.js');
const homeAdmin = read('admin/views/homepage.js');
const categoriesAdmin = read('admin/views/categories.js');
const pageTemplate = read('scripts/pages.mjs');
const homeCss = read('css/home.css');
const storefrontShell = read('js/prod/shell.js');
const baseCss = read('css/base.css');

test('cart and checkout use server-side quote and order creation, not client totals', () => {
  assert.match(cart, /Store\.quote\(/);
  assert.match(checkout, /Store\.api\.createOrder\(/);
  assert.match(checkout, /const cartSnapshot = Store\.cart\.map/);
  assert.match(checkout, /items: cartSnapshot/);
  assert.match(checkout, /Store\.rememberOrderCart\(res\.order_id, cartSnapshot, res\.guest_token\)/);
  assert.match(checkout, /runLivePayment\(\)/);
  assert.match(liveBackend, /rpcSoft\('create_order'/);
  assert.match(liveBackend, /sb\.rpc\('quote_cart'/);
  assert.match(storefrontSql, /create or replace function private\.price_cart\(/);
  assert.match(storefrontSql, /for update of v,i/);
  assert.match(storefrontSql, /create or replace function public\.quote_cart\(/);
  assert.match(storefrontSql, /create or replace function public\.create_order\(/);
  assert.match(storefrontSql, /insert into public\.orders\(/);
  assert.match(storefrontSql, /insert into public\.order_items\(/);
  assert.match(storefrontSql, /update public\.inventory[\s\S]*quantity = quantity - v_qty/);
  assert.match(storefrontSql, /insert into public\.inventory_movements\(/);
  assert.match(storefrontSql, /insert into public\.payments\(order_id, provider, status, amount_paise, currency\)/);
  assert.match(cart, /Store\.quote\(/);
  assert.match(cart, /function linesHtml\(q\)/);
  assert.match(cart, /function summaryHtml\(q\)/);
  const cartLines = cart.slice(cart.indexOf('function linesHtml'), cart.indexOf('function summaryHtml'));
  assert.match(cartLines, /picture\(img/);
  assert.match(cartLines, /money\(it\.unit_price_paise\)/);
  assert.match(cartLines, /money\(it\.line_total_paise\)/);
  assert.match(cart, /money\(q\.subtotal_paise\)/);
  assert.match(cart, /money\(q\.total_paise\)/);
  assert.doesNotMatch(cart, /if \(!Store\.paymentsEnabled\(\)\)/);
  assert.match(cart, /cart-checkout-notice/);
  assert.match(cart, /Continue to checkout/);
  assert.doesNotMatch(cart, /function blockedBagHtml\(/);
  assert.match(checkout, /if \(!Store\.paymentsEnabled\(\)\)/);
});

test('admin dashboard, inventory and order details are connected to live RPCs', () => {
  assert.match(dashboard, /c\.admin\(\)\.stats\(\)/);
  assert.match(liveBackend, /rpcCall\('admin_dashboard_stats'\)/);
  assert.match(inventory, /c\.admin\(\)\.inventoryOverview\(\)/);
  assert.match(liveBackend, /rpcCall\('admin_inventory_overview'\)/);
  assert.match(orderDetail, /c\.admin\(\)\.updateOrderStatus/);
  assert.match(orderDetail, /c\.admin\(\)\.approveManualRefund/);
  assert.match(orderDetail, /c\.admin\(\)\.linkManualRefund/);
  assert.match(orderDetail, /odRefundLinkForm/);
  assert.match(orderDetail, /odLateReviewForm/);
  assert.match(orderDetail, /odPaymentRecovery/);
  assert.match(orderDetail, /c\.admin\(\)\.resetRazorpayOrderCreation/);
  assert.match(liveBackend, /rpcCall\('admin_reset_razorpay_order_creation'/);
  assert.match(liveBackend, /razorpay_order_creation_claims\(\*\)/);
  assert.match(orderDetail, /c\.admin\(\)\.addOrderNote/);
  assert.match(liveBackend, /rpcCall\('admin_update_order_status'/);
  assert.match(liveBackend, /rpcCall\('admin_approve_manual_refund'/);
  assert.doesNotMatch(liveBackend, /rpcCall\('admin_mark_refund'/);
  assert.match(liveBackend, /order_refunds\(\*\)/);
});

test('order lifecycle reserves stock, preserves paid allocations and releases only on cancellation/return', () => {
  assert.match(storefrontSql, /stock_reserved boolean not null default false/);
  assert.match(storefrontSql, /if p_to='Returned' or \(p_to='Cancelled' and coalesce\(o\.stock_reserved,false\)\) then/);
  assert.match(storefrontSql, /if new\.status in \('Cancelled','Returned','Refunded'\) then/);
  assert.match(storefrontSql, /if new\.payment_status = 'paid' then[\s\S]*reservation_expires_at := null/);
  assert.match(storefrontSql, /create or replace function public\.release_expired_reservations\(/);
  assert.match(storefrontSql, /for update skip locked/);
});

test('admin inventory alias dependencies are supplied by migration 001 and repair migration 003', () => {
  const first = read('supabase/migrations/202612210001_existing_supabase_compat.sql');
  assert.match(first, /add column if not exists price_override_paise/);
  assert.match(repairSql, /add column if not exists price_override_paise/);
  assert.match(storefrontSql, /coalesce\(v\.price_override_paise, v\.price_paise/);
  assert.match(storefrontSql, /create or replace function public\.admin_inventory_overview\(/);
});

test('homepage hero copy does not flash before settings hydration and Dashboard fields remain connected', () => {
  assert.match(homePage, /const DEFAULT_HERO = \{/);
  assert.match(homePage, /function normalizeHeroSettings\(value\)/);
  assert.match(homePage, /title_line1: 'FIND YOUR'/);
  assert.match(homePage, /title_line2: 'STYLE'/);
  assert.match(homePage, /subtitle: 'NEW SEASON DROP \/ 24'/);
  assert.match(homePage, /primary_cta: \{ label: 'SHOP COLLECTION'/);
  assert.match(homePage, /secondary_cta: \{ label: 'DISCOVER NOW'/);
  assert.match(homePage, /normalizeLegacyHeroCopy\(raw\)/);
  const heroBlock = homePage.slice(homePage.indexOf('function heroHtml'), homePage.indexOf('function categoryInitials'));
  assert.match(heroBlock, /01 \/ 04/);
  assert.match(heroBlock, /ash-hero__dots/);
  const mobileHomepageCss = homeCss.slice(homeCss.lastIndexOf('/* Mobile adjustments requested for hero copy'));
  assert.match(mobileHomepageCss, /padding-bottom:\s*32px/);
  assert.match(mobileHomepageCss, /grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(mobileHomepageCss, /overflow:\s*visible/);
  assert.match(mobileHomepageCss, /\.ash-audience-card__copy small,\s*\.ash-home \.ash-audience-card__badge\s*\{\s*display:\s*none/s);
  assert.doesNotMatch(homePage.slice(homePage.indexOf('function storyHtml'), homePage.indexOf('function trustHtml')), /ash-hero__indicator/);
  assert.match(homePage, /brand__descriptor/);
  assert.match(homePage, /Store\.setting\('home\.hero', null\)/);
  assert.match(homePage, /hidden === true/);
  assert.match(homePage, /removeAttribute\('data-home-hero-pending'\)/);
  assert.match(pageTemplate, /page\.page === 'home' \? 'class="ash-home" ' : ''/);
  assert.match(pageTemplate, /page\.page === 'home' \? ' data-home-hero-pending'/);
  assert.match(pageTemplate, /<noscript><style>body\[data-home-hero-pending\] \.hero__copy \{ visibility: visible !important; \}<\/style><\/noscript>/);
  assert.match(homeCss, /body\[data-home-hero-pending\] \.hero__copy\s*\{\s*visibility:\s*hidden/);
  assert.doesNotMatch(homeCss, /body\[data-home-hero-pending\] \.hero__(actions|title)/);
  assert.match(homePage, /esc\(h\.kicker\)/);
  assert.match(homePage, /esc\(h\.subtitle\)/);
  assert.match(homePage, /esc\(h\.text\)/);
  assert.match(homeAdmin, /field\('heroKicker', 'kicker'/);
  assert.match(homeAdmin, /normalizeHeroEditorCopy\(getSetting\('home\.hero'/);
  assert.match(homeAdmin, /SHOP COLLECTION/);
  assert.match(homeAdmin, /DISCOVER NOW/);
  assert.match(homeAdmin, /field\('heroTitle1', 'title_line1'/);
  assert.match(homeAdmin, /field\('heroTitle2', 'title_line2'/);
  assert.match(homeAdmin, /field\('heroSubtitle', 'subtitle'/);
  assert.match(homeAdmin, /id="heroText" name="text"/);
  assert.match(homeAdmin, /saveSetting\('home\.hero', \{/);
  assert.match(homeAdmin, /kicker, title_line1: title1, title_line2: title2, subtitle, text/);
  assert.match(homeAdmin, /image_url: image_url \|\| null/);
  assert.match(homeAdmin, /cta1_hidden/);
  assert.match(homeAdmin, /cta2_hidden/);
  assert.match(homeAdmin, /Hide primary button/);
  assert.match(homeAdmin, /Hide secondary button/);
  assert.match(homeAdmin, /primary_cta: \{ label: c1Hidden \? '' : \(c1l \|\| 'SHOP COLLECTION'\)/);
  assert.match(homeAdmin, /secondary_cta: \{ label: c2Hidden \? '' : \(c2l \|\| 'DISCOVER NOW'\)/);
});

test('reference homepage layout remains connected to live Admin and Supabase content', () => {
  assert.match(homePage, /Store\.setting\('home\.hero', null\)/);
  assert.match(homePage, /Store\.setting\('home\.story', \{\}\)/);
  assert.match(homePage, /Store\.setting\('home\.trust', \[\]\)/);
  assert.match(homePage, /Store\.categories\.slice\(0, 6\)/);
  assert.match(homePage, /picture\(c\.image_url/);
  assert.match(homePage, /const CATEGORY_SUBTITLES =/);
  assert.match(homePage, /categorySubtitle\(c\)/);
  assert.match(homePage, /display\.card_badge/);
  assert.match(homePage, /card_badge: 'Explore'/);
  assert.match(homePage, /Store\.api\.listProducts\(\{\}\)/);
  assert.match(homePage, /Store\.api\.listProducts\(\{\}\)/);
  assert.match(homePage, /data-grid=/);
  assert.match(homePage, /productCard/);
  assert.match(homeAdmin, /saveSetting\('home\.hero', \{/);
  assert.match(categoriesAdmin, /image_url/);
  assert.match(liveBackend, /async listCategories\(\)/);
  assert.match(liveBackend, /async listProducts\(params = \{\}\)/);
  assert.match(storefrontShell, /data-cart-link/);
  assert.match(storefrontShell, /data-open-search/);
  assert.match(storefrontShell, /data-open-wishlist/);
  assert.match(storefrontShell, /header-search__label/);
  assert.match(storefrontShell, /header-wishlist/);
  assert.match(storefrontShell, /return isHome \? headerHtml \+ announcementHtml : announcementHtml \+ headerHtml;/);
  assert.match(pageTemplate, /class="ash-home"/);

  const referenceCss = homeCss.slice(homeCss.indexOf('/* ASH reference homepage visual system.'));
  assert.match(referenceCss, /\.ash-home \.hero\.ash-hero/);
  assert.match(referenceCss, /\.ash-home \.ash-category-grid/);
  assert.match(referenceCss, /\.ash-home \.product-grid/);
  assert.match(referenceCss, /@media \(max-width: 639px\)/);
  assert.match(referenceCss, /grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(referenceCss, /\.ash-home \.header-wishlist/);
});

test('About page reuses the Dashboard Our Story image and eagerly loads its main photo', () => {
  assert.match(aboutPage, /Store\.setting\('content\.about', \{\}\)/);
  assert.match(aboutPage, /Store\.setting\('home\.story', \{\}\)/);
  assert.match(aboutPage, /const aboutImage = String\(about\.image_url \|\| story\.image_url \|\| ''\)\.trim\(\)/);
  assert.match(aboutPage, /picture\(aboutImage, \{ alt: aboutImageAlt, eager: true, fetchPriority: 'high' \}\)/);
  assert.match(aboutPage, /story\.image_alt/);
  assert.match(homeAdmin, /imageFieldHtml\('storyImg'/);
  assert.match(homeAdmin, /reused on the About page when no About-specific image is set/);
});

test('homepage announcements sit below the main header and above the hero, sliding smoothly without a visible pause control', () => {
  const headerBlock = storefrontShell.slice(storefrontShell.indexOf('function renderHeader'), storefrontShell.indexOf('/* ------------------------------- footer'));
  assert.match(headerBlock, /return isHome \? headerHtml \+ announcementHtml : announcementHtml \+ headerHtml/);

  const announcementBlock = storefrontShell.slice(storefrontShell.indexOf('function renderAnnouncement'), storefrontShell.indexOf('function pageCategories'));
  const announcementSettings = storefrontShell.slice(storefrontShell.indexOf('function homeAnnouncements'), storefrontShell.indexOf('function renderAnnouncement'));
  assert.match(announcementSettings, /FREE SHIPPING ON ORDERS OVER ₹1999/);
  assert.match(announcementBlock, /data-offer-prev/);
  assert.match(announcementBlock, /data-offer-next/);
  assert.doesNotMatch(announcementBlock, /data-offer-toggle|offer-toggle|offer-controls|offer-dots/);

  const sliderBehavior = storefrontShell.slice(storefrontShell.indexOf('function initOfferSlider'), storefrontShell.indexOf('/* --------------------------------- modals'));
  assert.match(sliderBehavior, /setInterval/);
  assert.match(sliderBehavior, /mouseenter/);
  assert.match(sliderBehavior, /mouseleave/);
  assert.match(sliderBehavior, /visibilitychange/);
  assert.match(sliderBehavior, /prefers-reduced-motion/);
  assert.doesNotMatch(sliderBehavior, /data-offer-toggle|offer-toggle|paused/);

  assert.match(baseCss, /\.offer-slider__inner\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*height:\s*100%/s);
  assert.match(baseCss, /\.offer-slider__viewport\s*\{[^}]*flex:\s*1;[^}]*height:\s*100%/s);
  assert.match(baseCss, /\.offer-slide__text\s*\{[^}]*font-size:\s*12px/s);
  assert.match(baseCss, /\.offer-slider__track\s*\{[^}]*transition:\s*transform 700ms cubic-bezier\(0\.22, 0\.61, 0\.36, 1\)/s);
  assert.match(baseCss, /\.offer-slider\s*\{[^}]*z-index:\s*70/s);
  const mobileOfferCss = baseCss.slice(baseCss.indexOf('@media (max-width: 640px)'), baseCss.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(mobileOfferCss, /\.offer-slider\s*\{[^}]*height:\s*56px/s);
  assert.match(mobileOfferCss, /\.offer-slide__text\s*\{[^}]*font-size:\s*11px/s);
  assert.match(mobileOfferCss, /-webkit-line-clamp:\s*2/);
  assert.match(baseCss, /@media \(prefers-reduced-motion: reduce\)/);
  const announcementAdmin = homeAdmin.slice(homeAdmin.indexOf('function annTab'), homeAdmin.indexOf('/* --------------------------------- sections'));
  assert.match(announcementAdmin, /below the main header and above the hero/);
  assert.match(announcementAdmin, /remains in the top bar/);
});

test('homepage category and Our Story photos have explicit admin upload/save controls', () => {
  assert.match(homePage, /const cats = Store\.categories\.slice\(0, 6\)/);
  const quickBrowse = homePage.slice(homePage.indexOf('function quickBrowseHtml'), homePage.indexOf('const CATEGORY_SUBTITLES'));
  assert.match(homePage, /DEFAULT_AUDIENCES = \{[\s\S]*title: 'MALE'[\s\S]*title: 'FEMALE'[\s\S]*title: 'KIDS'/);
  assert.match(quickBrowse, /Store\.setting\('home\.audiences'/);
  assert.match(quickBrowse, /picture\(item\.image_url/);
  assert.doesNotMatch(quickBrowse, /NEW ARRIVALS|FEATURED|ALL PIECES/);
  assert.doesNotMatch(quickBrowse, /Store\.categories\.slice/);
  assert.match(homePage, /const media = c\.image_url[\s\S]*?picture\(c\.image_url/);
  assert.match(categoriesAdmin, /Homepage card image \(optional\)/);
  assert.match(categoriesAdmin, /uploadImageFile\(file, 'site'\)/);
  assert.match(categoriesAdmin, /image_url: image \|\| null/);
  assert.match(categoriesAdmin, /Wait for the homepage image upload to finish before saving/);
  assert.match(homeAdmin, /MANAGE CATEGORY IMAGES/);
  assert.match(homeAdmin, /\['story', 'Our Story'\]/);
  assert.match(homeAdmin, /imageFieldHtml\('storyImg'/);
  assert.match(homeAdmin, /wireImageField\(host\.querySelector\('#storyForm'\)/);
  assert.match(homeAdmin, /Wait for the Our Story image upload to finish before saving/);
  assert.doesNotMatch(homeAdmin, /storyTitle|MODERN ESSENTIALS, HONESTLY PRICED/);
  const story = homePage.slice(homePage.indexOf('function storyHtml'), homePage.indexOf('function trustHtml'));
  assert.doesNotMatch(story, /story__title|s\.title|MODERN ESSENTIALS, HONESTLY PRICED/);
  assert.match(story, /s\.image_url/);
});

test('removes only the redundant shop, tax and page-header helper copy', () => {
  assert.doesNotMatch(shopPage, /Browse every published piece/);
  assert.doesNotMatch(shopPage, /Prices include applicable taxes/);
  assert.doesNotMatch(shopPage, /shopCount/);
  assert.match(shopPage, /data-toggle-filters/);
  assert.match(shopPage, /data-category-filter/);
  assert.match(shopPage, /showContextHeading/);
  assert.match(commonPages, /const heading = eyebrow \|\| title \|\| aside/);
  assert.doesNotMatch(cart, /Your pieces, ready when you are/);
  assert.doesNotMatch(cart, /cartCountLabel/);
  assert.match(cart, /title: 'Your cart'/);
  assert.match(cart, /label: 'Cart'/);
  assert.doesNotMatch(cart, /summary-tax/);
  assert.match(checkout, /Guest checkout is available — an account is optional/);
  assert.doesNotMatch(checkout, /summary-tax/);
  assert.doesNotMatch(productPage, /Inclusive of all taxes/);
  assert.doesNotMatch(productPage, /Style code:|data-pdp-sku/);
  assert.doesNotMatch(productPage, /pdp-detail__icon/);
  assert.match(productLayoutCss, /\.pdp-accordions summary::after/);
  assert.match(productLayoutCss, /\.pdp-gallery\s*\{\s*position:\s*static;/);
  assert.doesNotMatch(productLayoutCss, /\.pdp-gallery\s*\{[^}]*position:\s*sticky/s);
  assert.match(shopToolbarRule, /position:\s*static/);
  assert.doesNotMatch(shopToolbarRule, /position:\s*sticky/);
});

test('product description is plain text below the product and comes from the Dashboard field', () => {
  assert.match(productPage, /<section class="pdp-details-full" id="productDetails"/);
  assert.match(productPage, /host\.innerHTML = detailsHtml\(state\.product\)/);
  assert.match(productPage, /renderGallery\(\); renderInfo\(\); renderDetails\(\)/);
  assert.doesNotMatch(productPurchaseBlock, /detailsHtml\(/);
  assert.doesNotMatch(productPurchaseBlock, /data-size-guide|Size guide/i);
  assert.match(productPurchaseBlock, /data-size="/);
  assert.match(productPurchaseBlock, /aria-label="Choose size"/);
  assert.match(productDetailsBlock, /const description = String\(p\.description \|\| ''\)\.trim\(\)/);
  assert.match(productDetailsBlock, /class="pdp-description"/);
  assert.match(productDetailsBlock, /pdp-description__text/);
  assert.match(productDetailsBlock, /esc\(description\)\.replace\(\/\\n\/g, '<br>'\)/);
  assert.doesNotMatch(productDetailsBlock, /<details|<summary|p\.fabric|p\.fit|Fabric|Fit/);
  assert.match(productEditor, /label for="peDesc">Description shown below product/);
  assert.match(productEditor, /This text appears directly below the product, without any click or expand action/);
  assert.match(productEditor, /description: form\.elements\.description\.value\.trim\(\)/);
  assert.match(productLayoutCss, /\.pdp-details-full\s*\{\s*width:\s*100%/);
  assert.match(productLayoutCss, /margin-top:\s*clamp\(16px, 2vw, 24px\)/);
  assert.match(productLayoutCss, /\.pdp-description__text\s*\{[^}]*font-size:\s*13px/s);
});

test('product purchase controls follow the reference order on desktop and mobile', () => {
  const qty = productPurchaseBlock.indexOf('class="pdp-buy-row"');
  const stock = productPurchaseBlock.indexOf('data-pdp-stock');
  const buyNow = productPurchaseBlock.indexOf('data-buy-now');
  const addToCart = productPurchaseBlock.indexOf('data-add-to-bag');
  const wishlist = productPurchaseBlock.indexOf('data-wishlist=');
  assert.ok(qty >= 0 && qty < stock && stock < buyNow && buyNow < addToCart && addToCart < wishlist,
    'Expected Quantity → Availability → Buy It Now → Add to Cart → Wishlist');
  const quantityRow = productPurchaseBlock.slice(qty, stock);
  assert.match(quantityRow, /class="qty-control"/);
  assert.doesNotMatch(quantityRow, /data-add-to-bag/);
  assert.match(productPurchaseBlock, /btn--light btn--block buy-now/);
  assert.match(productPurchaseBlock, /btn--dark btn--lg btn--block pdp-add/);

  assert.match(productActionCss, /\.pdp-buy-row \.qty-control\s*\{[^}]*width:\s*168px/s);
  assert.match(productActionCss, /\.pdp-add\s*\{[^}]*width:\s*100%/s);
  const mobilePurchaseCss = productActionCss.slice(productActionCss.indexOf('@media (max-width: 699px)'), productActionCss.indexOf('/* ---------------------------------- cart'));
  assert.doesNotMatch(mobilePurchaseCss, /order:\s*-1|flex-basis:\s*100%/);
  assert.match(mobilePurchaseCss, /\.pdp-buy-row \.qty-control[^}]*width:\s*168px/s);
});

test('product page hides the nonessential shipping, returns and secure-payment info block', () => {
  const start = productPage.indexOf('function infoHtml()');
  const end = productPage.indexOf('function detailsHtml(', start);
  const info = productPage.slice(start, end);
  assert.doesNotMatch(info, /pdp-perks|pdp-perk|Secure payment|Shipping details shown at checkout|returnDays/);
  assert.match(info, /data-add-to-bag/);
  assert.match(info, /data-buy-now/);
  assert.match(info, /data-wishlist=/);
  assert.match(info, /data-size=/);
});

test('Size Guide is removed from product, Quick Add, footer and admin while size selection stays', () => {
  assert.doesNotMatch(productPage, /Size guide|data-size-guide|openSizeGuide/i);
  assert.match(productPage, /aria-label="Choose size"/);
  assert.match(productPage, /data-size="/);

  assert.doesNotMatch(storefrontShell, /Size guide|sizeGuideHtml|openSizeGuide|data-open-size-guide/i);
  assert.match(storefrontShell, /data-qa-size/);
  assert.match(storefrontShell, /Please choose a size/i);

  assert.doesNotMatch(adminPages, /size-guides|sizeGuidesTab|content\.size_guides|Size guides/i);
  assert.match(adminPages, /\['faq', 'FAQ'\]/);
  assert.match(adminPages, /\['contact', 'Contact page'\]/);

  assert.doesNotMatch(baseCss, /size-table|Size guide/i);
  assert.match(baseCss, /\.table-wrap\s*\{/);
});

test('Buy It Now alone receives the bright green primary action styling', () => {
  assert.match(productPage, /class="btn btn--light btn--block buy-now" data-buy-now/);
  assert.match(productLayoutCss, /\.pdp-info \.buy-now\s*\{[^}]*background:\s*#00c853/);
  assert.match(productLayoutCss, /\.pdp-info \.buy-now:hover\s*\{[^}]*background:\s*#00b84a/);
  assert.doesNotMatch(productLayoutCss, /\.pdp-info \.pdp-add\s*\{/);
});

test('checkout/payment confirmation never treats authorization as captured revenue', () => {
  const verify = read('supabase/functions/razorpay-verify/index.ts');
  assert.match(verify, /payment\.status !== "captured"/);
  assert.ok(!/\["captured",\s*"authorized"\]\.includes\(payment\.status\)/.test(verify));
  assert.match(storefrontSql, /status = 'captured'/);
});

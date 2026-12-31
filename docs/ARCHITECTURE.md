# Architecture

## 1. System overview

```
                       ┌──────────────────────── Cloudflare Pages ────────────────────────┐
  Browser (storefront) │  /  /shop.html /product.html /cart.html /checkout.html ...      │
  → static dist/       │  /admin/ (index.html + admin.js SPA)                            │
                       │  /js/config.js (publishable Supabase URL + anon key + site URL) │
                       │  /_headers (CSP, HSTS, X-Frame-Options, …)  /_redirects         │
                       └───────────────┬───────────────────────────────┬─────────────────┘
                                       │ PostgREST / Auth / Storage    │ Edge Function calls
                                       ▼                               ▼
                       ┌──────────────────────────── Supabase ───────────────────────────┐
                       │ Existing ASH Postgres schema · RLS · SECURITY DEFINER RPCs          │
                       │ Auth (email/password + verification) · Storage (existing product-images bucket; verify other buckets)       │
                       │ Edge Functions (Deno):                                          │
                       │   razorpay-create  razorpay-verify  razorpay-webhook             │
                       │   notify-order     cleanup-reservations                          │
                       └───────────────┬───────────────────────────────┬─────────────────┘
                                       │ Orders API / Payments API     │ Resend / WhatsApp Cloud API
                                       ▼                               ▼
                                  Razorpay                        Email / WhatsApp
                                       │ webhook (signed raw body)
                                       └────────────► razorpay-webhook
```

* **No server of our own.** The only always-on compute is Supabase (managed
  Postgres/Auth/Storage/Edge Functions) plus the static Cloudflare Pages hosting.
* **Two runtimes on the frontend:** the storefront pages (`js/prod/pages/*.js`, one
  ES module per page) and the admin SPA (`admin/`). Both share `js/prod/store.js`
  and `js/prod/util.js`-style helpers; admin uses its own `admin/core.js`.
* **Mock backend** (`js/prod/backend-mock.js`) is loaded only when
  `window.ASH_CONFIG.backend === 'mock'` (i.e. `--mock` test builds). `backend-live.js`
  is the real Supabase adapter. `store.js` picks one dynamically and exposes a single
  `Store` API to pages/admin.

### 1.1 Backend adapter contract (`js/prod/store.js`)

* Auth: `getSession`, `onAuthStateChange`-style listener, `signUp`, `signIn`,
  `signOut`, `resetPassword`, `updatePassword`, `resendVerification`, `updateProfile`.
* Catalogue: `getCategories`, `getProducts(query)` (search/category/price/size/colour/
  sort/pagination), `getProduct(slug)`, `getRelated`, best sellers for "popularity".
* Cart: guest cart in `localStorage`; signed-in cart synced to `carts`/`cart_items`
  via `sync_cart`/`get_cart`; `quoteCart` calls the server `quote_cart` RPC for every
  revalidation (line prices, discounts, shipping).
* Wishlist: guest localStorage list; signed-in via `wishlists`/`wishlist_items` +
  `merge_wishlist`/`get_wishlist`; merged on login.
* Orders: `createOrder` (RPC `create_order`), `getOrder(id, token)`,
  `trackOrder(orderNumber, contact)`, `cancelOrder`, `requestReturn`.
* Payments: `pay.js` calls Edge Functions `razorpay-create` and `razorpay-verify` and
  loads `https://checkout.razorpay.com/v1/checkout.js`.
* Newsletter: `subscribe_newsletter` RPC.
* Admin (all rejected unless `private.is_admin()`): dashboard stats, products
  (`admin_save_product`, `admin_duplicate_product`, `admin_delete_product`,
  `admin_set_primary_image`), categories, orders (`admin_update_order_status`,
  `admin_approve_manual_refund`, `admin_resolve_late_payment_review`), inventory
  (`admin_adjust_inventory`, `admin_inventory_overview`),
  customers (`admin_list_customers`), coupons, settings (`site_settings` upsert),
  reports (`admin_sales_report`), activity (`admin_activity_logs`), storage uploads,
  `notify-order` Edge Function.

Manual refunds are owner-controlled. The admin approval RPC only records an
approval and never moves money; the owner initiates the refund in Razorpay Dashboard.
The `order_refunds` ledger supports multiple partial refunds. Only signed refund
webhooks followed by a fresh Razorpay refund lookup update provider status. Full
refund status is reached only when confirmed processed refunds equal the captured
payment amount. Late captured payments enter `late_payment_reviews`; the owner
chooses fulfilment (which re-reserves inventory atomically) or a manual refund.

The mock implements the same method names and return shapes against a `localStorage`
database (`ashcollection.mock.v1`) and mirrors server-side validations so the E2E
suites exercise realistic flows. It also exposes `window.__ashMock` for tests
(`raw`, `mutate`, `seedCatalogue`, `seedAdmin`, `seedCustomer`, `confirmEmail`,
`markPaid`, `reset`). Non-mock builds never copy `backend-mock.js`.

## 2. Build & hosting (Cloudflare Pages)

`node scripts/build.mjs`:

1. Validates env: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SITE_URL` required in
   strict mode; rejects `service_role`/`sb_secret_` keys by JWT payload role or
   prefix; `--allow-unconfigured` produces an honest keyless preview; `--mock`
   produces the test build.
2. Wipes only an output directory it owns (`.ash-build` marker) and writes a new one.
3. Generates every HTML page from `scripts/pages.mjs` (`layout()`): per-page title,
   meta description, canonical, robots, Open Graph/Twitter tags, `WebSite` JSON-LD,
   the storefront shell markup, page-specific CSS links, and the page module script.
   Admin pages are separate static HTML under `admin/` (copied, not templated).
4. Writes generated `/js/config.js` (publishable values only) and copies `css/`,
   `fonts/`, `vendor/`, `admin/`, `js/prod/` (minus `backend-mock.js` for non-mock
   builds), `favicon.svg`, `og-image.png`.
5. Fetches published product slugs from PostgREST (anon key, RLS) to add product URLs
   to `sitemap.xml` (with `lastmod`); writes `robots.txt`.
6. Writes `_headers` (CSP with hashed JSON-LD `script-src`, HSTS, `X-Frame-Options:
   DENY`, `nosniff`, Referrer-Policy, Permissions-Policy, no-store for `/admin/*`
   and `/js/config.js`) and `_redirects` (pretty paths + admin SPA).
7. Sanity check: refuses production output containing test/demo artefacts or secrets.

## 3. Pages

22 sections + 404 generated in `scripts/pages.mjs`:

| Group | Pages |
| --- | --- |
| Homepage | `index.html` (hero, announcements, categories, featured, new arrivals, story, trust strip, newsletter — all settings-driven, sections orderable/hideable) |
| Catalogue | `shop.html` (search, category/price/size/colour filters, sort, pagination), `product.html?slug=…` (gallery, SKU, prices, variants, stock, qty, add to cart, buy now, wishlist, related, shipping/returns, size guide, Product+Breadcrumb JSON-LD) |
| Purchase | `cart.html` (lines, qty, coupon, server quote, shipping), `checkout.html` (guest-first form + optional sign-in, Indian mobile/PIN/state validation, order summary, online payment when enabled else honest "payments not enabled"/COD-free state), `order-confirmation.html` (order + payment status, retry payment, guest token in URL), `track.html` (order number + email/phone) |
| Account | `wishlist.html`, `login.html`, `register.html`, `verify-email.html`, `forgot-password.html`, `reset-password.html`, `account.html` (profile, addresses, order history, wishlist, sign out) |
| Content | `about.html`, `contact.html`, `faq.html`, `privacy.html`, `terms.html`, `shipping-policy.html`, `returns-policy.html`, `cancellation-policy.html` (policy pages use `data-policy="privacy|terms|shipping|returns|cancellation"`) |
| System | `404.html` |

Noindex: all account/auth/cart/checkout/confirmation/track pages and 404.
Admin is served at `/admin/` and is fully `noindex` via meta + `_headers`.

### 3.1 Storefront shell

`initShell(activeKey)` renders the shared announcement bar, header/nav (categories
from DB, account/cart/wishlist/track links), search, mobile drawer, footer links,
newsletter form, toasts and modal host into each page's `#ashHeader/#ashFooter/...`
mount points. Header/footer links to pages that are honestly empty still work;
policies show "not published yet" when unpublished. The top bar shows a "Payments in
test mode" label while `checkout.test_mode` is true and online payments are enabled.

On the homepage the header is a transparent overlay with white ink over the hero while
`home.announcements` is empty, and swaps to a solid white bar with dark ink after the
page is scrolled 24px (other pages always use the solid header). If the owner adds
announcements they render above the solid header on every page. The brand lockup is an
inline SVG (`ASH` + `COLLECTION & JEANS`); the centre nav is Home, Shop, Collections
(with a category submenu), About Us, Contact; the right side has Search, Account and the
outlined `BAG (n)` button. See §6.1 for the restyle details.

## 4. Database (Supabase Postgres)

Historical greenfield bootstrap SQL is preserved in `supabase/bootstrap-reference/` and is not an active migration set. The active `supabase/migrations/` folder contains only the additive existing-project compatibility migration. Do not apply the reference bootstrap files to the owner's already-migrated Supabase project.

| File | Contents |
| --- | --- |
| `bootstrap-reference/0001_schema.sql` | Extensions/enums (`order_status`, `payment_status`, `discount_type`, …) and 24 tables: `profiles`, `user_roles`, `addresses`, `categories`, `products`, `product_images`, `product_variants`, `coupons`, `orders`, `order_items`, `payments`, `coupon_redemptions`, `order_status_history`, `order_notes`, `webhook_events`, `inventory_movements`, `wishlists`, `wishlist_items`, `carts`, `cart_items`, `site_settings`, `admin_activity_logs`, `newsletter_subscribers`, `rate_limits`; sequences, constraints, indexes, search vector. |
| `bootstrap-reference/0002_functions.sql` | Helper functions (`private.err`, `is_admin`, `require_admin`, `log_admin`, `setting_int`, `setting_bool`, `check_rate_limit`, `handle_new_user`, `validate_product_publish`, `guard_published_image`, `guard_published_variant`, `guard_variant_deactivate`, `price_cart`, `release_order_stock`, `release_order_coupon`), customer RPCs (`quote_cart`, `create_order`, `get_order`, `track_order`, `cancel_my_order`, `request_return`, `subscribe_newsletter`, `merge_wishlist`, `get_wishlist`, `sync_cart`, `get_cart`), payment RPCs (`confirm_payment`, `fail_payment`, `release_expired_reservations`), admin RPCs (`admin_adjust_inventory`, `admin_set_primary_image`, `admin_delete_product`, `admin_duplicate_product`, `admin_update_order_status`, `admin_mark_refund`, `admin_dashboard_stats`, `admin_list_customers`, `admin_sales_report`), and function `EXECUTE` grants. |
| `bootstrap-reference/0003_rls_grants.sql` | Enables RLS on every table, revokes all from `anon`/`authenticated`, grants minimal table/column privileges, creates policies (own rows via `(select auth.uid())`, admin policies via `(select private.is_admin())`, public read only for published catalogue/settings). |
| `bootstrap-reference/0004_storage.sql` | Buckets `product-images`, `site-assets` (public read, 5 MB, jpeg/png/webp) and admin-only insert/update/delete policies. |
| `bootstrap-reference/0005_seed.sql` | 4 categories (`tshirts`, `shirts`, `jeans`, `cargo`) and neutral default settings. No products, coupons, reviews, business details or published policies. |
| `bootstrap-reference/0006_admin_product_rpc.sql` | `admin_save_product(p_product, p_variants, p_images)`: atomic product + variant + image save with validation, SKU uniqueness, publish guards; variant deactivation guard. |
| `bootstrap-reference/0007_checks_and_helpers.sql` | Sequence grants for `order_notes`/`admin_activity_logs`, coupon constraints, `best_seller_ids()` and `admin_inventory_overview()` for the clean-room schema only. |\n| `202612210001_existing_supabase_compat.sql` | Active additive compatibility migration for the existing ASH schema; see `docs/EXISTING_SUPABASE_COMPATIBILITY.md` and run the read-only preflight first. |

### 4.1 Order creation and inventory

`create_order(p_items, p_contact, p_address, p_coupon, p_notes)` (SECURITY DEFINER):

1. Checks `checkout.accepting_orders`; resolves caller (`auth.uid()` optional for
   guest) and normalises contact fields (email, Indian 10-digit mobile `[6-9]`,
   PIN `[1-9]xxxxx`, state).
2. Locks every requested variant row `FOR UPDATE`; recomputes line prices from the
   live `product_variants`/`products` (variant price override or product price), never
   accepts client prices.
3. Applies coupon rules inside `private.price_cart`: active, time window, min order,
   percent (capped by `max_discount_paise`) or fixed, usage limit and per-customer
   limit (same `user_id` or same lowercased email).
4. Computes shipping from `shipping.fee_paise` / `shipping.free_threshold_paise`.
5. Rejects insufficient stock (`INSUFFICIENT_STOCK`) — no overselling.
6. Inserts `orders` (status `pending`, payment `pending`, `reservation_expires_at =
   now() + shipping.reservation_minutes`), `order_items` (snapshot name/SKU/size/colour/
   price), `order_status_history` (null → pending), `inventory_movements`
   (`reservation`, `-qty`, reason `Reserved for order …`), decrements
   `product_variants.stock`, records `coupon_redemptions` and increments
   `coupons.used_count`, creates a `payments` attempt (status `created`), and returns
   the order id, order number and a guest access token.

Stock is therefore reserved immediately, and released by:
* `cancel_my_order` / admin `admin_update_order_status(..., 'cancelled')` →
  `release_order_stock` (`release` movements, `+qty`), `release_order_coupon`
  (decrement usage, delete redemption), paid orders become `refund_pending`;
* `release_expired_reservations` (scheduled Edge Function `cleanup-reservations`) →
  cancels pending unpaid orders past their reservation window, releases stock and
  coupons, marks payment attempt `failed`.

### 4.2 Order status model

`order_status`: `pending`, `confirmed`, `processing`, `packed`, `shipped`, `delivered`,
`cancelled`, `return_requested`, `returned`, `refund_pending`, `refunded`.
Allowed transitions are defined in `admin_update_order_status` (and mirrored in the
mock): only paid orders can be confirmed; shipped requires courier + tracking number
(+ optional http(s) tracking URL); `refunded` is only reachable through
`admin_mark_refund` so the amount/reference/time are always stored; every transition
writes `order_status_history` and `admin_activity_logs`. Customers can cancel while
pending/confirmed (if `checkout.allow_customer_cancel`) and request a return after
delivery when the window is configured and open; returns follow
`return_requested → returned → refund_pending → refunded`.
`payment_status`: `pending`, `paid`, `failed`, `refund_pending`, `refunded`.
Payments are only set to `paid` by `confirm_payment` (service-role RPC invoked by
verified Edge Functions), never by admins or clients.

### 4.3 Admin dashboard (`/admin`)

SPA (`admin/admin.js` + `admin/core.js` + `admin/views/*`):

| Route | View | Notes |
| --- | --- | --- |
| `#/overview` (or login) | `dashboard.js` | Real revenue (paid, non-cancelled/refunded), status counts, stock alerts, 14-day chart, recent orders, best sellers, activity feed, quick actions. |
| `#/products`, `#/products/new`, `#/products/:id` | `products.js`, `product-editor.js` | List/filter/search; editor for all fields (name, slug, category, description, MRP/price, featured, status, variants with SKU/size/colour/price override/stock/active, images with upload, preview, alt text, reorder, primary, remove), publish validation surfaced from DB errors, duplicate/archive/publish/unpublish/delete. |
| `#/categories` | `categories.js` | CRUD, slug, sort order, active, show-in-nav, image upload. |
| `#/orders`, `#/orders/:id` | `orders.js`, `order-detail.js` | Filter/search, status badges, detail with items, totals, customer/address, guest badge, payment attempts, status timeline, transition actions with courier/tracking, internal notes, cancel, return completion, refund modal (amount/reference), notification send (`notify-order`). |
| `#/inventory` | `inventory.js` | Stock by variant, search/filter state, low/out badges, adjust modal (add/remove/set with reason/note) → `admin_adjust_inventory`, movement ledger with filters. |
| `#/customers` | `customers.js` | Search, registered customers, genuine paid spend/order stats, order history modal per customer; no secrets exposed. |
| `#/coupons` | `coupons.js` | Code, percent/fixed, min order, max discount, start/expiry, usage limit, per-customer limit, active toggle, duplicate-code validation. |
| `#/reports` | `dashboard.js` (`renderReports`) | Daily/weekly/monthly sales, revenue, paid orders, AOV, orders placed, refunds, best sellers; CSV export of sales buckets and best sellers from real data only. |
| `#/homepage`, `#/pages`, `#/settings`, `#/activity` | `homepage.js`, `pages.js`, `settings.js`, `dashboard.js` activity | Hero/announcements/sections order + visibility/story/trust/newsletter; policy pages (Markdown editor + publish toggle), About, FAQ, size guides per category, Contact; store profile/launch blockers, shipping/checkout/payments switches, low-stock threshold, admin users info; filterable activity log. |

Admin authentication: Supabase Auth email/password session; every admin API call is
authorised again in Postgres via `private.require_admin()` and RLS. Logging in with a
customer account is rejected in the UI with a clear message and the storefront APIs
return `FORBIDDEN`. There is **no admin signup** — the first admin is inserted with
SQL (see `docs/DEPLOYMENT.md`). Admin CSS is independent of storefront CSS
(`admin/admin.css`) and uses the ASH ink/blue/accent tokens in a dense dashboard
layout. Mobile drawer navigation is included and tested.

### 4.4 Edge Functions (`supabase/functions/`)

| Function | Auth | Purpose |
| --- | --- | --- |
| `razorpay-create` | guest token or owner JWT | Creates/reuses Razorpay order for a pending ASH order (amount from DB), returns hosted checkout parameters; refuses live keys without `RAZORPAY_LIVE_APPROVED=true`. |
| `razorpay-verify` | guest token or owner JWT + HMAC signature | Verifies checkout signature, checks Razorpay payment amount/order/currency, captures if needed, calls `confirm_payment`. |
| `razorpay-webhook` | `X-Razorpay-Signature` HMAC over raw body | De-duplicates by event id, handles `payment.captured`/`order.paid` and `payment.failed`; idempotent. |
| `notify-order` | admin JWT (role re-checked in DB) | Sends email (Resend) and/or WhatsApp Cloud API updates; reports only provider-accepted sends, logs attempts. |
| `cleanup-reservations` | `x-cron-secret` or service-role bearer | Calls `release_expired_reservations()`; schedule every few minutes (cron/pg_cron/external). |

## 5. Key flows

**Guest checkout:** cart (localStorage) → `quote_cart` validates stock/coupon →
checkout collects contact/address (validated client and server side) →
`create_order` reserves stock and returns an order + guest token. If online payments
are disabled the confirmation page states the honest "online payment not enabled /
order received as pending" state; when enabled, "Pay now" runs `payWithRazorpay`
(`razorpay-create` → `checkout.js` → `razorpay-verify`) and the webhook provides the
authoritative confirmation. Confirmation/receipt links include the secret guest
token so only the buyer can view that order.

**Signed-in customer:** register (email confirmation required; unverified login
blocked honestly) → account page: profile edit, saved addresses, order history with
details, cancel/return requests, wishlist sync. Signing in merges the local guest
wishlist (`merge_wishlist`) and cart (`sync_cart`).

**Storefront catalogue:** all content comes from settings/categories/products at
runtime. With no published products the homepage/shop show honest empty states
("no products published yet"), never sample items.

**Admin onboarding:** complete store profile (support email/phone, business address,
legal name) → launch blockers UI clears → configure shipping/checkout → write and
publish policies/About/FAQ/size guides/Contact → create products with real uploaded
images and variants → test orders → reports.

## 6. Design preservation — original vs new

Baseline before any change (captured in `docs/design/baseline/`):

* **Tokens:** `--ink #0c0c0d`, `--muted #6a6b70`, `--accent #1457ff`, `--paper #fff`,
  `--line #e8e7e3`; display font **Archivo**, body font **Manrope** (self-hosted woff2).
* **Look:** oversized uppercase Archivo headings with tight tracking, small uppercase
  Manrope micro-labels, hairline `#e8e7e3` borders, 0-radius square blocks, 1px
  hover borders, generous white space, full-bleed editorial hero, centred marquee
  announcement bar, 3-column product card grid, sticky slim header with underline
  nav hover, card-based cart/checkout summary panels.
* **Files kept:** `css/base.css`, `css/components.css`, `css/home.css`,
  `css/shop.css`, `css/checkout.css`, `fonts/*`, `favicon.svg`.

What changed and why:

| Area | Original | Production build | Reason |
| --- | --- | --- | --- |
| Visual language | Same tokens/fonts/layout primitives | Monochrome palette and editorial layout retained; `css/prod.css` adds only new component classes with the same tokens (states, account, alerts, drawers, modals, admin uses separate `admin/admin.css` in the same palette). Storefront restyled to the owner's reference (§6.1) | Brand identity + owner brief |
| Hero/story images | `hero-editorial.jpg`, `promo-editorial.jpg` stock-editorial images | Those files stay removed. Hero defaults to the bundled `assets/home-hero.jpg` (owner-supplied reference photo; admin upload in Homepage settings overrides it, alt required); story keeps typographic ASH artwork until the admin uploads an authentic image; no stock/AI product photos | Owner-requested hero; no unverified product imagery |
| Catalogue sections | Hardcoded demo products from `data/catalogue.json` / `js/store.js` | DB-driven featured/new/categories from real published products; honest empty state when none; homepage shows the first 3 categories | No demo/fake data |
| Announcements/trust/story/newsletter copy | "New Season Drop", "Secure Payments — Razorpay", "Easy Returns", "First access…", "no markups" etc. | Settings-driven neutral copy seeded in `bootstrap-reference/0005_seed.sql` / mock; owner edits in Admin → Homepage; no unconfirmed promises. Only exception: the hero kicker `PREMIUM LOOK. AFFORDABLE PRICES.` is seeded because the owner asked to match the reference screenshot — owner confirmation pending | Truthful pre-launch content |
| Cards/badges | Fake bestseller/discount badges, star ratings | Only real computed badges (e.g. % off from MRP vs price, stock state from variant qty, "New" from created date if real); no ratings/reviews | No fabricated social proof |
| Checkout | Demo checkout with simulated success | Guest-first checkout, server quote, real Razorpay flow when enabled, honest disabled state otherwise | Real commerce + honesty |
| Account | localStorage demo login | Real Supabase Auth/account pages | Requirement |
| Admin | Local JSON-file catalogue editor (`tools/`) | `/admin` SPA backed by Supabase RLS/RPCs | Requirement |
| Responsive | Original breakpoints | Same breakpoints; mobile drawer, stacked admin tables/cards, tested at 390px and 1366px | Preserve responsive behaviour |

The baseline screenshots remain in `docs/design/baseline/` for visual comparison.
After a live deployment the same pages with real content should be re-captured for
side-by-side review; the mock-build E2E screenshots are generated during tests into
the OS temp directory (not committed).

### 6.1 Storefront restyle to the owner's reference (2026-12-21)

The owner supplied two visual references — a hero screenshot (1717×916) and a full
landing mockup (1402×1122) — and asked for the storefront to match them. The reference
images are kept outside the repository; only the converted hero photo ships.

* **Fonts** (self-hosted woff2, licenses in `fonts/`): **Big Shoulders Display** 900
  (`--font-hero`, hero headline), **Archivo** (`--font-display`: brand, nav, buttons,
  section/page titles), **Manrope** (`--font-body`: body copy, section eyebrows and
  category section title), **Barlow Condensed** 700 (`--font-condensed`: category card
  labels). OFL texts: `fonts/big-shoulders-display-OFL.txt`,
  `fonts/barlow-condensed-OFL.txt`. Bebas Neue was dropped before shipping.
* **Palette:** monochrome — `--accent #0c0c0d` (the original electric-blue accent is no
  longer used on the storefront); ink `#0c0c0d`, muted `#6a6b70`, line `#e8e7e3`,
  paper `#ffffff`, soft `#f5f4f1`.
* **Header:** 90px transparent overlay over the hero (white text/icons, 1.5px underline
  on the active nav item, 1px white outlined `BAG (0)` with the count always visible);
  turns solid white with ink text after 24px of scroll. Mobile header is 68px with a
  hamburger drawer (account/bag/wishlist buttons + categories). The announcement bar
  only renders when the owner configures `home.announcements`; in that case the header
  is solid on the homepage as well.
* **Hero:** full-bleed `assets/home-hero.jpg` when `home.hero.image_url` is unset (an
  admin-uploaded image + alt text replaces it), subtle shading limited to the left and
  top/bottom edges, copy block left-aligned at 4.37vw: kicker, two-line Big Shoulders
  Display 900 headline (`STYLE THAT` / `DEFINES YOU.`, 108.75px at 1717w, 101px line
  step), 112×2px white rule, two-line Manrope subtext, solid white `SHOP NOW →` and
  outlined `NEW ARRIVALS` buttons (56px tall, square). Mobile bottom-aligns the copy and
  stacks full-width buttons.
* **Categories:** centred heading (`FIND YOUR STYLE` / `EXPLORE OUR COLLECTION` /
  44px rule) and a 3-column grid of 326:303 cards (10px gap) showing the first three
  categories. Each card uses the category image when set, otherwise a monochrome
  `01/02/03` placeholder, with a bottom-centre overlay: Barlow Condensed label +
  `VIEW COLLECTION →`. Single column at ≤699px.
* **Trust/story/newsletter:** retained from the production build. The mockup's
  hardcoded trust claims (`PREMIUM QUALITY / Made to Last`, `FAST DELIVERY / Pan India`,
  `EASY RETURNS / Hassle Free`) were **not** hardcoded; `home.trust` stays
  settings-driven with neutral seed copy. The story section keeps its typographic
  artwork placeholder until real imagery is uploaded.
* **Still requires owner confirmation before launch:** use of the slogan
  `PREMIUM LOOK. AFFORDABLE PRICES.` and the rights to the hero photograph (see
  `docs/RESEARCH.md` §1 and `docs/TEST_REPORT.md` §5).

## 7. Honesty and launch-blocker guardrails

* Product publish is impossible without ≥1 real uploaded image and ≥1 active in-stock
  variant (DB trigger + RPC validation + admin UI).
* Policies and About/Contact/FAQ are unpublished by default; storefront shows
  "not been published yet" rather than fake legal text.
* Store profile starts with null email/phone/address/legal name; settings view lists
  these as launch blockers.
* `checkout.online_payments_enabled=false`, `checkout.test_mode=true`,
  `RAZORPAY_LIVE_APPROVED` unset; live payments require two deliberate switches.
* Shipping fee/threshold/return window default to 0 (free shipping / returns not
  configured) and copy is neutral ("Check our Returns & Refunds page").
* Notifications never claim success without provider acceptance.

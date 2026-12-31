# Research & Decisions

This document records what was researched before building, what was found in the
original repository, and how each finding shaped the implementation.

## 1. Starting point — the original repository

The `main` branch (`f3bc1c1`, with `b5f2c56` on this branch as the base) was a static
ASH men's fashion showcase:

* Plain HTML/CSS/JS pages (`index.html`, `shop.html`, `product.html`, `cart.html`,
  `checkout.html`) rendered from hardcoded demo content in `js/store.js` / `js/boot.js`
  with `data/catalogue.json`.
* A local demo customer "account" used `localStorage` and simulated checkout without
  a server, real payments or stock.
* Visual identity: editorial monochrome base with a single electric-blue accent.
  Tokens captured in `docs/design/baseline/baseline-tokens.json`:
  `--ink #0c0c0d`, `--muted #6a6b70`, `--accent #1457ff`, `--paper #ffffff`,
  `--line #e8e7e3`; display font Archivo, body font Manrope; generous whitespace,
  oversized uppercase display headings, uppercase micro-labels, bordered cards,
  square corners, full-bleed editorial hero with typographic artwork.
  Baseline screenshots are in `docs/design/baseline/` (home desktop/mobile, shop,
  product, cart, checkout).
* The original repository also carried editorial images (`hero-editorial.jpg`,
  `promo-editorial.jpg`) and an old OG image. These were removed from the production
  build and repository because they cannot be verified as licensed owner assets and
  were being used as product/editorial imagery; the layout keeps its typographic art
  placeholders until the owner uploads real photos.
* A local `tools/catalogue-editor` page only wrote a JSON file; no orders, users,
  inventory, payments or security.
* **Restyle reference (2026-12-21):** the owner supplied a hero screenshot
  (`Minimalist Fashion Editorial Hero.png`, 1717×916) and a landing mockup
  (`ASH Collection_ Modern Menswear Landing Page.png`, 1402×1122) and asked for the
  storefront to match them. Those two reference images stay outside the repository.
  * **Hero photo:** `assets/home-hero.jpg` is a 1717×916 JPEG converted on the owner's
    machine from `Sunlit Minimalist Street Portrait.png` (also supplied by the owner);
    it is used as the default hero when `home.hero.image_url` is empty. **The owner
    must confirm the usage rights for this photo before public launch** — if it cannot
    be confirmed it must be replaced with an owned photo (Admin → Homepage upload or by
    replacing the file).
  * **Slogan:** the seeded hero kicker `PREMIUM LOOK. AFFORDABLE PRICES.` reproduces
    the reference screenshot at the owner's request. It is not an independently
    verified claim; the owner must confirm they want to publish it. The static audit
    allows only that exact kicker string and still blocks every other unconfirmed
    marketing claim in the seed.
  * **Not copied from the mockup:** the mockup's hardcoded trust badges (`Premium
    Quality / Made to Last`, `Fast Delivery / Pan India`, `Easy Returns / Hassle
    Free`) were treated as unverified and left out; the trust strip stays
    settings-driven (`home.trust`) with neutral copy. Category imagery in the mockup
    (three model photos) was not supplied, so category cards show monochrome index
    placeholders until the owner uploads real images; the empty product sections keep
    their honest empty states.
  * **Fonts:** Big Shoulders Display (hero headline) and Barlow Condensed (category
    card labels) were added from Google Fonts under the SIL Open Font License 1.1
    (license texts stored beside the woff2 files in `fonts/`); Archivo and Manrope
    remain for display/body. The original blue accent was replaced by the monochrome
    ink accent to match the reference.
  * **Layout decisions:** transparent overlay header over the hero only on the
    homepage with no announcements (solid after 24px scroll); hero copy block
    left-aligned, vertically centred and pixel-tuned against the 1717×916 reference
    (headline font, size, line step, kicker/sub/button positions verified by bounding
    box comparisons); section title and category grid proportions measured from the
    1402×1122 mockup and scaled to the responsive container. See
    `docs/ARCHITECTURE.md` §6.1.

**Decision:** keep the original CSS files (`css/base.css`, `components.css`,
`home.css`, `shop.css`, `checkout.css`) and layout so the ASH look survives, and add
one prod stylesheet (`css/prod.css`) for new components (storefront data states,
account pages, admin dashboard). See `docs/ARCHITECTURE.md` §Design preservation for
the before/after comparison.

## 2. Storefront & checkout UX research

| Source | Finding | Applied as |
| --- | --- | --- |
| Baymard, guest checkout research — https://baymard.com/research/checkout-usability | Forced account creation is a top abandonment cause; guest checkout should be prominent, with account creation offered as an optional benefit. | Checkout opens for guests by default; a single optional "Save these details / sign in" path; order access via a secret guest token in the URL (`order-confirmation.html?...&token=…`) and Track Order with order number + contact. |
| Baymard, product page UX — https://baymard.com/research/ecommerce-product-page | Product pages need clear price, availability, variant selection with per-variant stock state, images, shipping/returns information and no fake urgency. | PDP shows SKU, MRP/price, variant picker (size/colour) with stock badges, quantity limited to availability, Add to cart / Buy now / wishlist, related products, shipping/returns blocks from settings, size guide modal fed by admin data. |
| Shopify product & inventory docs — https://help.shopify.com/en/manual/products https://help.shopify.com/en/manual/inventory | Inventory is tracked at the variant (size × colour) level with SKUs and stock adjustments with history. | `product_variants` table (size, colour, SKU unique, price override, stock), `inventory_movements` ledger, atomic `admin_adjust_inventory` + stock reservation/release in order RPCs, low-stock threshold setting. |
| WooCommerce product/order management docs — https://woocommerce.com/document/managing-products/ https://woocommerce.com/document/managing-orders/ | Separate product editing, order queue and detail timeline. | Admin sections: Products + full-screen editor, Categories, Orders + order detail; each order has `order_status_history` (timestamped), internal notes, courier/tracking fields, payment attempts. |
| Amazon India variation guidance — https://sell.amazon.in/seller-blog/how-to-create-product-variations | Shoppers expect size/colour variation selectors and clear per-variation availability. | Variant matrix in PDP and product editor; unpublished unless at least one real image and active variant. |

### Catalogue & filter decisions

* Product publication is gated by DB triggers (`validate_product_publish`,
  `guard_published_image`, `guard_published_variant`, `guard_variant_deactivate`), not
  just UI checks: a product cannot be published without an uploaded image and at
  least one active variant with stock > 0; a published variant cannot be deactivated
  if it is the last available one; an image cannot be removed if it is the only one
  on a published product.
* Sort options include price (low/high), newest and popularity only when derived
  from genuine paid, non-cancelled, non-refunded sales (`best_seller_ids()` in
  migration 0007). No fake ratings/reviews filters exist.
* Search, category, price, size, colour filters + pagination are URL query
  parameters and run against published data only.

## 3. Supabase architecture research

| Source | Finding | Applied as |
| --- | --- | --- |
| Supabase Row Level Security guide — https://supabase.com/docs/guides/database/postgres/row-level-security | RLS must be enabled on every exposed table; default grants should be revoked and re-granted minimally; `SECURITY DEFINER` functions need a fixed `search_path` and must not be exposed accidentally. | Migration `0003_rls_grants.sql`: RLS on all 24 public tables, `revoke all … from anon, authenticated`, then narrow table/column grants and policies. Every `SECURITY DEFINER` function uses `set search_path = ''` and explicit `public.`/`private.` references; function `EXECUTE` is revoked from `PUBLIC`, then granted per RPC. |
| Supabase performance/RLS advice — https://supabase.com/docs/guides/database/postgres/row-level-security#performance | Wrap `auth.uid()` in a sub-select `(select auth.uid())` and wrap admin checks in a stable helper. | Policies use `(select auth.uid())` and `(select private.is_admin())`; indexes on `user_id`, `order_id`, `variant_id`, `slug`, `sku`, `status`. |
| Supabase Storage access control — https://supabase.com/docs/guides/storage/security/access-control | Storage buckets enforce size/MIME limits; object policies restricted to admins; public buckets for public assets. | `0004_storage.sql`: two public-read buckets `product-images` and `site-assets`, `file_size_limit = 5242880`, allowed MIME types `image/jpeg`, `image/png`, `image/webp`; insert/update/delete only for authenticated users passing `private.is_admin()`. Build refuses paths outside these types. |
| Supabase Auth — https://supabase.com/docs/guides/auth | Email/password + email verification; handle new users with a trigger; never trust user metadata for roles. | `private.handle_new_user()` trigger creates profiles on signup; roles live in `user_roles` (no insert policy for browser roles; only service_role/SQL can add admins). Auth flows: register, login, email verification, forgot/reset password, profile, addresses. |

### Database design decisions

* **Money** is stored as integer **paise** everywhere (`price_paise`, `mrp_paise`,
  `total_paise`, …) to avoid floating point. Formatting to `₹` happens in the UI.
* **Orders**: `orders` + `order_items` (denormalised product/variant name/SKU/price at
  purchase time), `payments` (one or more attempts per order), `order_status_history`,
  `order_notes`, `coupon_redemptions`, `inventory_movements`, `webhook_events`.
* **Server-side pricing**: `private.price_cart(items, coupon)` recomputes every line
  from the catalogue and variant table, validates stock, applies coupon rules
  (percent or fixed, min order, max discount, start/expiry, global usage limit,
  per-customer limit matched by user id or lowercased order email), and computes
  shipping from settings (flat fee, free threshold). `quote_cart` exposes it for the
  cart/checkout; `create_order` uses it again inside a single transaction with
  `for update` row locks so the browser can never set prices, discounts or shipping.
* **Inventory**: `create_order` decrements `product_variants.stock` immediately and
  writes a `reservation` movement (`Reserved for order …`); `release_expired_reservations`
  and cancellation release stock (`release` movement) and restore coupon usage.
  Check constraints keep stock ≥ 0.
* **Settings** (`site_settings` JSONB key/value): `store.profile`,
  `home.announcements`, `home.hero`, `home.sections`, `home.story`, `home.trust`,
  `home.newsletter`, `shipping.fee_paise`, `shipping.free_threshold_paise`,
  `shipping.return_window_days`, `shipping.reservation_minutes`,
  `shipping.notes`, `checkout.online_payments_enabled`, `checkout.test_mode`,
  `checkout.accepting_orders`, `checkout.allow_customer_cancel`,
  `ops.low_stock_threshold`, `content.policies`, `content.about`, `content.faq`,
  `content.size_guides`, `content.contact`. Policy/About/Contact bodies are Markdown
  rendered through a small sanitising renderer (`renderMarkdown` escapes HTML first).
  Policies ship `published: false` with empty bodies; pages honestly say they are
  not published yet instead of showing invented legal text.
* **Rate limiting**: small `rate_limits` table + `private.check_rate_limit(bucket,
  max, window_seconds)` used by `subscribe_newsletter` (5/hour per email hash) and
  `track_order` (15/hour per contact + order number hash). The client IP is not
  required; create_order is protected by stock locks, coupon limits and the payment
  window instead of an IP bucket.
* **Audit/activity**: `admin_activity_logs` records admin actions (status changes,
  inventory adjustments, refunds, settings, product saves, notification attempts);
  admin **Activity** view reads it with a text filter.

## 4. Payments & webhooks research (Razorpay)

Sources: Razorpay Orders API — https://razorpay.com/docs/api/orders/ ; payment
verification — https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/#verify-payment-signature ;
webhooks — https://razorpay.com/docs/webhooks/ ; payment capture — https://razorpay.com/docs/api/payments/capture/ .

| Finding | Applied as |
| --- | --- |
| Order creation must happen server-side with the key secret; the amount must come from the server's own record. | `razorpay-create` reads the ASH order, checks ownership (guest token or Supabase JWT owner), status `pending`, payment window not expired, then calls Razorpay `POST /v1/orders` with `amount = order.total_paise` and `currency = INR`. It never reads an amount from the request body. |
| Checkout success signature is `HMAC_SHA256(razorpay_order_id + "|" + razorpay_payment_id, key_secret)`. | `razorpay-verify` recomputes the HMAC with the stored secret and compares constant-time (`safeEqual`). Then it fetches the payment from Razorpay and checks `order_id`, `amount == order.total_paise`, `currency == INR`, captures if only authorised, and only then calls `confirm_payment` with `p_signature_verified = true`. |
| Browser callbacks are not trustworthy on their own; webhooks are the authoritative async confirmation. | `razorpay-webhook` verifies `X-Razorpay-Signature` HMAC-SHA256 over the **raw request body bytes** before parsing JSON. It handles `payment.captured` / `order.paid` → `confirm_payment` and `payment.failed` → `fail_payment`. Unhandled events are acknowledged and recorded. |
| Webhooks can be delivered more than once / out of order. | `webhook_events(event_id text primary key)` plus an explicit lookup keyed by `X-Razorpay-event-id` (falling back to `sha256:<raw body>`); duplicates return `{ ok: true, duplicate: true }`. `confirm_payment` is idempotent: an already-paid `provider_payment_id` returns `already_processed`; orders already paid/refunded do not move; amount mismatch logs `payment.amount_mismatch` and refuses; a payment captured after cancellation is recorded in an owner review queue; it is never automatically refunded or fulfilled. |
| Never store card/CVV/UPI PIN data. | Only provider ids, amount, status, method and a small summary/failure reason are stored in `payments` (`provider_order_id`, `provider_payment_id`, `signature_verified`, `raw_summary`). Hosted Razorpay Checkout collects card data on Razorpay's domain. |
| Live keys must not be activated by a deploy accident. | `checkout.online_payments_enabled` defaults **false**; `checkout.test_mode` defaults **true**; `razorpay-create` refuses `rzp_live_` keys unless `RAZORPAY_LIVE_APPROVED=true` is explicitly set in Supabase secrets. |

## 5. Notifications research

* Transactional email via Resend (`RESEND_API_KEY`, `NOTIFY_FROM_EMAIL`) and
  WhatsApp Cloud API (`WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`,
  `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG`) are wired in `notify-order`
  (admin-only, JWT verified then `user_roles.role = 'admin'`).
* The function builds status-specific copy for confirmed/processing/packed/shipped/
  delivered/cancelled/return_requested/returned/refund_pending/refunded and returns a
  per-channel result. A channel is reported as sent **only** if the provider API
  accepted the request (2xx); otherwise the reason is returned and logged
  (`notification.attempt`). With no credentials configured it fails honestly
  (`NOT_CONFIGURED` / "not configured") — nothing pretends to be sent.
* The mock backend mirrors this by reporting not-configured.

## 6. SEO / accessibility / performance research

* Unique `<title>`, meta description, canonical, Open Graph/Twitter tags per page
  generated in `scripts/pages.mjs`; admin pages are `noindex, nofollow` with
  `X-Robots-Tag`. `sitemap.xml` includes static indexable pages plus published
  product URLs fetched at build time from the Supabase REST endpoint (anon key,
  RLS restricts to published rows); `robots.txt` disallows `/admin` and transactional
  pages. Structured data: `WebSite` on every page, `Product` + `BreadcrumbList` on
  rendered product pages from real product data, **no** `aggregateRating` (there are
  no reviews).
* Accessibility: semantic landmarks, skip link, labelled forms, error text tied to
  inputs, keyboard-operable menus/modals (focus trap/escape in shell and admin
  modal), visible `:focus-visible` styles, alt text (required for uploaded images),
  aria-live status/toast regions. Loading, empty and error states exist for every
  data view.
* Performance: static HTML + CSS + vanilla ES modules, preloaded self-hosted woff2
  fonts, lazy-loaded images (`loading="lazy"` below the fold, `decoding="async"`),
  a single vendored `vendor/supabase.js` (supabase-js v2.120.1 UMD), no framework or
  runtime build step. CSP disallows inline scripts except a hashed JSON-LD block.

## 7. Tooling constraints & verification approach

The build environment had Node.js only (no npm registry access, no Supabase CLI,
Deno, Docker or Postgres). Therefore:

* SQL migrations and Edge Functions were written and **manually reviewed**, plus
  covered by static assertion tests (`tests/payments.test.cjs`,
  `tests/security-audit.test.cjs`). They have **not** been executed against a live
  Postgres/Supabase project; this is recorded as **BLOCKED / NOT TESTED**.
* The complete customer, auth and admin workflows were executed in a real browser
  against the in-browser mock backend (`js/prod/backend-mock.js`) that mirrors the
  RPC semantics; the flows and expected results are in `tests/e2e/` and recorded in
  `docs/TEST_REPORT.md`. Mock tests prove the UI/logic and state transitions; they do
  not prove the SQL/RLS/Razorpay live wiring.
* Razorpay signature math is covered by independent `node:crypto` reference tests.

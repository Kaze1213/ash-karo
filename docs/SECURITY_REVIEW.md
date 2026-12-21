# Security Review

Date: 2026-12-19 (branch `ash-production-build`)

This review covers the code and migrations in this repository. **Live verification
against a Supabase project (RLS tests, Supabase Security Advisor, real Razorpay
test-mode requests, Cloudflare headers in production) is BLOCKED** because no
project, credentials or deploy access were available. Those items are listed in §7
with the exact steps to complete them.

## 1. Trust boundaries & assets

| Boundary | Untrusted input | Sensitive assets |
| --- | --- | --- |
| Browser ↔ Supabase PostgREST/Auth/Storage | All customer/admin requests; anon key is public by design | Customer PII (profiles, addresses, orders, payments, wishlists), catalogue/inventory, coupons, settings, admin roles |
| Browser ↔ Edge Functions | Order ids/tokens, payment callback values, admin notification requests | `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, WhatsApp token, `CRON_SECRET` |
| Razorpay ↔ `razorpay-webhook` | Webhook JSON + signature header | Payment/order state, stock reservations |
| Admin ↔ `/admin` | Admin login, all CRUD forms, image uploads | Catalogue, prices, stock, refunds, settings, content |

Money is integer paise; only server code decides amounts, discounts, stock, order
status, payment status and admin visibility.

## 2. Authentication & authorisation

**Customers** — Supabase Auth email/password. Email confirmation is required for
sign-in (unverified accounts are blocked with a clear verification/resend screen;
tested in `flow-auth`). Password reset via recovery link. `handle_new_user` creates a
`profiles` row; `user_roles` is never writable by browser roles.

**Admins** — role stored in `public.user_roles(role='admin')`. There is **no public
admin registration, invite or API that grants the admin role**. First admin is
provisioned once with SQL in the Supabase SQL editor (`docs/DEPLOYMENT.md`). Admin
SPA login requires a valid Supabase session *and* the role; the UI rejects
non-admin accounts and signs them out. Every admin read/write is independently
enforced server-side:

* RLS policies on admin-managed tables call `(select private.is_admin())`.
* Admin RPCs (`admin_save_product`, `admin_adjust_inventory`, `admin_update_order_status`,
  `admin_mark_refund`, `admin_duplicate_product`, `admin_delete_product`,
  `admin_dashboard_stats`, `admin_list_customers`, `admin_sales_report`,
  `admin_inventory_overview`, `admin_set_primary_image`) call
  `private.require_admin()` and raise `FORBIDDEN` (SQLSTATE 42501) for non-admins.
* `notify-order` Edge Function verifies the bearer JWT with `auth.getUser()` and
  re-checks `user_roles.role = 'admin'`.
* Storage insert/update/delete policies require `private.is_admin()`.

**Evidence:** `flow-admin` part 2D imports the store, signs in as a customer and
calls every admin API — all return `FORBIDDEN` / `isAdmin: false`; cross-customer
order read/cancel returns `NOT_FOUND`; blocked calls leave products, stock, coupons,
orders and settings byte-identical in the mock DB. Static test
`tests/security-audit.test.cjs` confirms `require_admin()` in every admin RPC, no
insert policy/grant on `user_roles`, and `FORBIDDEN` handling.

## 3. Data protection (RLS & least privilege)

* RLS enabled on **all 24** public tables (`supabase/bootstrap-reference/0003_rls_grants.sql`); asserted by test.
* `revoke all on table … from anon, authenticated` first, then explicit grants:
  * public read (select) only for published catalogue rows (`products` with
    `status='published'`, their `product_images`/`product_variants`),
    active categories, public `site_settings` rows (`is_public = true`), and
    non-sensitive helper RPCs (`quote_cart`, `best_seller_ids`).
  * `orders`, `order_items`, `order_status_history`, `coupon_redemptions`: select
    only own rows (`user_id = (select auth.uid()) or (select private.is_admin())`);
    no direct insert/update/delete grants for browser roles — changes go through
    `create_order`, `cancel_my_order`, `request_return`, admin RPCs.
  * `payments`: select only own/admin (via order ownership); **no write grants at
    all** to `anon`/`authenticated`; confirmed only by `confirm_payment` /
    `fail_payment` granted to `service_role` and invoked from verified Edge
    Functions or cleared through an admin RPC that never sets `paid`.
  * `products`, `product_variants`, `inventory_movements`, `coupon_redemptions`:
    admin reads plus write RPCs; customers cannot alter prices or stock.
  * `addresses`, `wishlists`, `wishlist_items`, `carts`, `cart_items`, `profiles`:
    own-row policies using `auth.uid()`; profile updates limited to
    `full_name`/`phone` column grants.
  * `coupons`: admin-editable via RLS; customers only receive computed discounts
    from `quote_cart`/`create_order`, never coupon table rows.
  * `admin_activity_logs`, `newsletter_subscribers`, `webhook_events`, `rate_limits`,
    `user_roles`, `order_notes`: admin/service only; anon has no grants.
* Every `SECURITY DEFINER` function uses `set search_path = ''` and schema-qualified
  references, avoiding search-path hijacking. `EXECUTE` is revoked from `PUBLIC` and
  re-granted per function; `confirm_payment`, `fail_payment`,
  `release_expired_reservations` are **service_role only**.
* Column/row checks and constraints (stock ≥ 0, money ≥ 0, status enums, percent
  1–100, expiry > start, coupon code format, unique SKU/slug/code, single primary
  image index) stop invalid or inconsistent states even if a client is bypassed.
* `auto_excerpt`/`set_updated_at` triggers and publish guards (`validate_product_publish`,
  `guard_published_image`, `guard_published_variant`, `guard_variant_deactivate`)
  prevent publishing empty/fake products.

## 4. Input validation & output escaping

* **Client:** validation helpers for email, Indian mobile (`^[6-9]\d{9}$`), PIN
  (`^[1-9]\d{5}$`), state list, required fields, URL allow-list, price/stock integer
  bounds, image type/size (JPEG/PNG/WebP ≤ 5 MB). Errors are shown inline and tied to
  inputs.
* **Server:** the same rules are re-validated in SQL (`private.err` messages with
  codes) and Edge Functions; lengths are bounded (`left(btrim(...), n)`), numbers are
  range-checked, quantities capped to stock.
* **Output escaping:** all dynamic HTML passes through `esc()`/`attr()` in storefront
  and admin (admin `core.esc`). Markdown policy rendering (`renderMarkdown`) escapes
  all HTML first, then only emits a whitelist of tags (`p, br, strong, em, ul, ol,
  li, h2–h4, a[http(s)]) with escaped attributes. Product images/URLs are rendered via
  `attr()`. `notify-order` escapes values inserted into HTML email templates.
* **CSP** (generated `_headers`): `default-src 'self'`; `script-src 'self'` plus the
  SHA-256 hash of the single static JSON-LD block (no `'unsafe-inline'`/`'unsafe-eval'`);
  `style-src 'self' 'unsafe-inline'` (dynamic inline styles in existing ASH markup);
  `img-src 'self' data: blob: https://*.supabase.co`; `connect-src 'self' <project> wss://<project> https://api.razorpay.com`;
  `frame-src https://api.razorpay.com https://checkout.razorpay.com`; `object-src 'none'`;
  `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'`. No inline
  `<script>` or `on*` handlers in generated pages (asserted by build test).
* **Other headers:** HSTS (1 year, subdomains), `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy` disabling camera/mic/geolocation/payment except Razorpay
  origins, `X-Robots-Tag: noindex` + `Cache-Control: no-store` on `/admin/*`.
* **Rate limiting:** `rate_limits` table + `check_rate_limit` for newsletter
  (5/hour per email hash) and order tracking (15/hour per contact+order hash).
  Admin login rate limiting is delegated to Supabase Auth (enable Supabase's built-in
  auth rate limits / CAPTCHA in the dashboard — see §7).

## 5. Commerce-specific abuse cases

| Attack | Control | Test |
| --- | --- | --- |
| Change price/amount in browser | `quote_cart`/`create_order` recompute from DB variants; `razorpay-create` uses `orders.total_paise`; `confirm_payment` checks amount | `flow-admin` security: tampered price `[99900,0,99900]` ignored; `payments.test.cjs` asserts source |
| Set negative/infinite quantity or oversell | qty bounds; variant rows locked `FOR UPDATE`; stock check inside transaction; DB check `stock >= 0`; reservations expire | `flow-customer`/`flow-admin` stock tests; static SQL checks |
| Reuse coupon / ignore limits | server validates active/window/min-order/max-discount/usage limits; per-customer limit by `user_id` or lowercased order email; redemption recorded | `flow-admin` coupon limit tests (`COUPON_USED`), quote tests; `flow-customer` coupon applied server-side |
| Access another customer's order | `get_order(order_id, token)` and `track_order(number, contact)` require matching guest token or owner/admin; RLS on orders; customer RPCs return `NOT_FOUND` | `flow-auth` cross-account order tests; `flow-admin` final security check |
| Forge payment success via browser callback / fake webhook | browser success alone never confirms; `razorpay-verify` verifies HMAC signature then queries Razorpay for amount/order/currency; webhook verifies HMAC over raw body; duplicates ignored | `payments.test.cjs` (source assertions + HMAC math) — live Razorpay NOT TESTED |
| Replay webhook | `webhook_events` PK + explicit lookup by `x-razorpay-event-id`; `confirm_payment` idempotent | static assertions; live NOT TESTED |
| Capture payment after cancellation | `confirm_payment` records it and returns `late_capture`, order stays cancelled with `payment_status = paid` flagged for refund | SQL review |
| Customer calls admin API / mutates DB directly | `require_admin()` + RLS + no write grants on orders/payments/products | `flow-admin` security checks (all FORBIDDEN) |
| Admin changes payment status without money moving | no admin RPC sets `payment_status` to paid; `admin_mark_refund` only paid/refund_pending → refunded with amount ≤ paid total and reference; `admin_update_order_status` requires paid before confirmed | `flow-admin` order/refund tests |
| XSS via product/content inputs | escaping everywhere, Markdown whitelist, CSP, image URL validation; admin inputs rendered via `esc` | static audit, E2E with HTML-ish payloads in admin content/notes (see `flow-admin` tests) |
| Upload malicious/oversize file | bucket limits (5 MB, jpeg/png/webp) + admin-only storage policies + client type/size checks before upload | `security-audit` storage test; live storage policy test NOT TESTED |
| Secret leakage | anon key only in `js/config.js`; build fails if `service_role`/`sb_secret_`/wrong-role JWT is passed; static scan of browser/server files for JWTs, `rzp_live_/rzp_test_`, `sb_secret_`, `Deno.env` in browser code | `build.test.cjs`, `security-audit.test.cjs` |
| Open redirect / javascript: URL | `validLink()` / URL validation on admin-entered links; tracking URLs must start `http(s)://`; server rejects non-http(s) tracking URL | static + admin validation tests |

## 6. Payments security detail

* `razorpay-create`: authorises by guest token (constant string equality via
  `Boolean(token && order.guest_token && String(token) === String(order.guest_token))`
  — the token is a random 122-bit UUID returned only to the buyer) or JWT owner via
  `auth.getUser`; requires pending order/payment and non-expired reservation; refuses
  live keys unless `RAZORPAY_LIVE_APPROVED=true`; reuses a pending provider order on
  retries; returns only `key_id` (never the secret).
* `razorpay-verify`: recomputes `HMAC_SHA256(order_id|payment_id, key_secret)` and
  compares with `safeEqual` (constant-time loop over all characters); checks the
  provider order id belongs to a `payments` row of this order; fetches the payment
  from Razorpay with Basic auth server-side; verifies `order_id`, `amount ==
  total_paise`, `currency == INR`; captures authorised payments; calls
  `confirm_payment` (idempotent if already paid).
* `razorpay-webhook`: reads `await req.text()` raw, computes HMAC with
  `RAZORPAY_WEBHOOK_SECRET`, constant-time compares, parses only after verification;
  de-duplicates by `x-razorpay-event-id` (fallback hash of raw body) against
  `webhook_events`; confirms/fails via service-role RPCs; unhandled events are
  acknowledged and recorded; failures return 500 so Razorpay retries idempotently.
* No card/CVV/UPI PIN data is collected, transmitted or stored by ASH; card entry
  happens on Razorpay's hosted checkout. `payments` stores provider ids, amount,
  status, method label, `signature_verified` flag and a small summary.
* `js/prod/pay.js` loads `https://checkout.razorpay.com/v1/checkout.js` on demand; the
  amount/order id/key id come from `razorpay-create`; the browser result is sent to
  `razorpay-verify`; the confirmation page tolerates verify failure by polling order
  status (webhook may still confirm).

## 7. BLOCKED live verification checklist (do at deployment)

1. **Supabase Security Advisor** — Dashboard → Advisors → Security Advisor: run after
   after the existing-project preflight and compatibility migration; do not run the archived bootstrap files on the existing project. Resolve every finding (expected focus: RLS enabled, functions
   with mutable `search_path`, exposed `SECURITY DEFINER` functions, auth settings).
2. **RLS live tests** with two customers + one admin (Supabase SQL editor or anon
   PostgREST requests): customer A cannot select/update customer B's orders,
   addresses, wishlists, carts; anon/customer cannot insert/update products, variants,
   coupons, payments or orders directly; customer calling `admin_*` RPCs gets
   `FORBIDDEN`; `confirm_payment`/`fail_payment`/`release_expired_reservations`
   refuse anon/authenticated (`permission denied`).
3. **Storage policies** — anon upload/delete denied; customer upload denied; admin
   upload of a valid JPEG/PNG/WebP succeeds; >5 MB or `text/html` rejected by bucket.
4. **Auth settings** — Dashboard → Authentication → URL Configuration: set Site URL
   to the production origin, add `https://<domain>/**` redirect URLs (and localhost
   for dev); enable "Confirm email"; enable leaked-password protection / rate limits
   / CAPTCHA as desired; review email templates.
5. **Razorpay test mode** — run test payment (success, failure, cancellation,
   webhook duplicate, wrong signature) and confirm orders/payments/stock transitions;
   verify webhook signature validation with Razorpay's test webhook tool.
6. **Production headers** — after Cloudflare deploy, check response headers on `/`,
   `/admin/`, `/js/config.js` and `curl -I` for CSP/HSTS/XFO; confirm CORS on Edge
   Functions (currently `Access-Control-Allow-Origin: *` on JSON endpoints — acceptable
   because auth is by bearer/token, tighten to the store origin if desired).
7. **Secret hygiene** — confirm only `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SITE_URL`
   exist in Cloudflare Pages env; all other secrets only in Supabase function
   secrets; rotate any key that was ever pasted into chat/tickets.

## 8. Defects found and fixed during this build

* **Mock/live parity bug (found by E2E):** admin moving an order to
  `return_requested` did not record `return_requested_at` / `return_reason` in the
  mock; fixed in `js/prod/backend-mock.js` and the live SQL
  (`admin_update_order_status` in `supabase/bootstrap-reference/0002_functions.sql`) now sets the timestamp and
  optional note on that transition. Tests now assert both fields.
* **Unsubstantiated marketing copy in seeds (found during review):** initial seed
  strings ("Premium Look. Affordable Prices.", "Secure Payments", "Easy Returns",
  "Quality Products", "no markups", "First access to new drops…", "New season · Drop
  01") were replaced with neutral factual copy in `0005_seed.sql` and the mock
  defaults; a static test blocks their return. The newsletter privacy line no longer
  promises "unsubscribe anytime" (there is no self-serve unsubscribe flow yet); it
  points to the Privacy Policy and Contact page.
* **Admin image preview not repainting after upload:** `wireImageField` now calls
  `paint()` after upload so the preview updates immediately.
* **Owner-requested restyle exceptions (2026-12-21):** the static audit now
  allowlists `assets/home-hero.jpg` (hero photo converted from an owner-supplied
  image, usage rights confirmation pending) and the exact hero kicker string
  `PREMIUM LOOK. AFFORDABLE PRICES.` in `0005_seed.sql`/mock defaults because the
  owner asked to match the supplied reference screenshot. No other marketing claim was
  re-allowed; the audit still blocks `Secure Payments`, `Easy Returns`, `Quality
  Products`, `no markups`, etc. Both exceptions must be confirmed in writing by the
  owner before launch, or replaced with owned assets/copy. The mockup's trust badges
  were not hardcoded.
* **Legacy demo artefacts removed:** old root HTML, demo JS, `data/catalogue.json`,
  `tools/`, editorial JPEGs, old OG image, old docs and old test were deleted so they
  cannot leak into builds or confuse deployment.

## 9. Residual risks / recommendations

* **No live execution yet** of the new compatibility migration, RLS policies, Edge Functions or
  Razorpay — treat deployment testing (§7) as mandatory before taking real orders.
* **Rate limiting** is partial (newsletter, tracking); order creation relies on
  stock locks, coupon limits and payment expiry, not IP throttling. Supabase Auth and
  Cloudflare provide edge-level protections; consider adding Turnstile/CAPTCHA if
  abuse appears.
* **CORS** on Edge Functions is `*` with token/JWT auth; restrict to the production
  origin if you want tighter browser-side isolation.
* **Admin session security** is Supabase Auth; enable MFA for the owner's Supabase
  account and consider short JWT expiry in Auth settings.
* **Unsubscribe**: newsletter subscriptions exist, but self-serve unsubscribe is not
  implemented; the Privacy Policy/Contact page must explain how to opt out before
  sending bulk mail (launch blocker for marketing email).
* **No self-serve return label/courier integration** by design — shipping and
  returns are manual workflows in admin with customer-visible statuses/tracking.
* **Vendor `vendor/supabase.js`** is a pinned UMD build (v2.120.1) and must be updated
  deliberately if Supabase publishes security fixes.

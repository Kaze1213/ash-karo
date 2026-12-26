# ASH Production-Readiness Audit — 2026-12-21

## Scope and evidence

Target storefront preview: https://ash-karo-5xdt4bxxe-keize2.vercel.app/

Supabase project: `ash-karo` (`sbigijmicuezkkduwcmp`), production database branch `main`.

GitHub branch: `fix/supabase-compat-20261221`.

- The public guest journey was browser-tested on the Vercel preview. No customer account was registered, no admin credentials were submitted, no order was created, and no payment/refund was initiated.
- The cart used for the browser test was cleared at the end. A guest wishlist entry remained in that isolated browser profile; it is browser-local and is not a production database change.
- Supabase schema, triggers, required RPC signatures, RLS policies, inventory and migration history were inspected with SELECT-only checks, except the already-authorized additive repair migration and guarded migration-history reconciliation documented in the PR.
- GitHub Actions on commit `2169093c6471119a07cd7371d6fd15241ecc3159`: **31/31 tests passed**. These are build, syntax, static security, payment-contract and live-flow source-contract tests. They do not execute a real PostgreSQL order, authenticated admin session, Edge Function, Razorpay transaction or live RLS session.
- The browser preview did not expose its own build/commit identifier. The last previously verified Vercel preview deployment was commit `31eaa5b`; the new order-transition fix is on commit `2169093` and its new preview was not independently browser-verified in this audit.

## Public website test results

### Passed in guest preview browser test

- Homepage, shared header/footer, public navigation and image loading.
- Shop listing: two published products appeared; category, price, availability, size and colour filters rendered; sort options rendered; searching `oversize` returned two results.
- Product detail: gallery, SKU, price/MRP, size and colour selection, stock message, quantity control, expandable product information and size-guide area rendered.
- Product validation: add-to-bag without selecting a size displayed an inline error. Add-to-bag with a selected variant worked.
- Guest wishlist save worked.
- Cart item persisted across navigation/reload; quantity updates, remove and header bag count worked. The bag was emptied at the end.
- Checkout displayed the intended disabled-ordering notice. No address form, place-order control or payment button was exposed while ordering was disabled.
- Login, registration, forgot-password and track-order pages loaded; empty/invalid inputs produced validation messages. No form was submitted.
- Wishlist, About, Contact, FAQ, Privacy, Terms, Shipping, Returns & Refunds, Cancellation and 404 routes loaded.
- No console or network error was observed during the reported guest journey.

### Known pre-launch content gaps

- Only **two published products** were visible in the tested preview. The catalogue needs the real launch assortment, actual photographs, accurate prices, variants, SKUs and verified stock.
- Contact page states that customer-care details are still being configured.
- FAQ is an unpublished/placeholder state.
- Privacy, Terms, Shipping, Returns & Refunds, and Cancellation pages are explicitly unpublished placeholders. They must be written, reviewed and published before accepting customer orders.
- About page is text-led and had no product/editorial photographs in this test. This is a presentation improvement, not a checkout blocker.
- Actual mobile/responsive interaction was not completed in the live preview browser test. Earlier mock-build responsive checks are not a substitute for testing the current live preview on mobile.
- The browser report initially described “Find your style” / “Explore our collection” as non-working hero CTAs. In the actual source, those strings are the category-section eyebrow/title; hero links are built from database-backed homepage settings and default to `shop.html` / `shop.html?sort=newest`. Treat this as **not a confirmed defect** until the rendered hero buttons are clicked against the newly deployed preview.

## Admin dashboard: access and protection

Admin entry URL on the production domain is `https://<store-domain>/admin/`. On the preview it is `https://ash-karo-5xdt4bxxe-keize2.vercel.app/admin/`.

Source-level checks confirm:

- `admin/index.html` has `robots=noindex,nofollow`.
- Vercel config adds `X-Robots-Tag: noindex, nofollow` and `Cache-Control: no-store` to `/admin` and its subpaths. The site also sets CSP `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, HSTS and a strict referrer policy.
- The public storefront navigation/footer does not offer a customer-facing Admin link. Customers are not shown the dashboard in normal shopping navigation.
- There is no public admin registration form. The route presents a staff sign-in screen when no authorized admin session exists.
- After sign-in, the application checks the signed-in user against `user_roles` for `admin` or `super_admin`. A customer-only account is signed out and returned to the staff sign-in screen.
- Admin RPCs and table policies have server-side role checks/RLS. Admin security does not rely on hiding the URL.
- **Important:** `/admin/` is not a secret URL. Anyone who guesses or is given the path can see the staff sign-in screen, but they should not see dashboard data or perform actions without an authorized admin session. Noindex is an indexing control, not an access-control system.
- The authenticated admin dashboard, its live data, product saves, inventory adjustments, order transitions, report generation, uploads and customer-privilege rejection were **not executed against the live project in this audit**. The repository has historical mock-build admin E2E coverage, not live production proof.

Recommended owner workflow: open `/admin/`, sign in with the existing Supabase Auth account that has an `admin` or `super_admin` row in `public.user_roles`; the Overview is the landing route. Use Products to manage catalogue, Inventory to adjust stock, Orders to process orders, and Settings to configure the store. Keep the admin account protected with MFA and never share its password.

## What an order will contain

The server-side `create_order` RPC receives a cart, customer contact details, delivery address, optional coupon and optional order note. It re-prices and checks stock server-side; the browser does not decide the authoritative total.

The order record stores, among other fields:

- Order ID/number, creation time, registered customer ID when signed in, or a guest-access token.
- Customer name, email and phone.
- Recipient name/phone and delivery address: line 1, line 2, landmark, city, state, PIN code and country.
- Subtotal, discount, shipping, total, currency, coupon ID/code, customer note.
- Order status, payment status/method, stock-reservation flag and reservation expiry.
- Cancellation, return and refund metadata when applicable.

Each order item stores product/variant references, product name/slug, SKU, size, colour, image, unit price, MRP, quantity and line total. Payment attempts are stored separately with provider, amount/currency, Razorpay order/payment IDs, status, verification summary and timestamps. Status history and private admin notes are separate records.

The Admin Orders list shows order number/date, customer name/email/phone, item units/lines, total, order status and payment status. The order detail view additionally shows line items/SKUs, delivery address, customer-vs-guest type, totals/discount/coupon, payment attempts, status timeline, courier/tracking, cancellation/return details, refund record and internal admin notes.

## How staff should fulfil an order

1. Customer adds a real variant to the bag. The server quote validates current price, coupon and available quantity.
2. Customer submits valid name, email, Indian mobile number, delivery address/PIN and optional note. Server-side order creation reserves stock and records a Pending order/payment attempt only if order acceptance and online payments are enabled.
3. The Razorpay-create Edge Function creates the hosted payment order using the server-side amount. The browser must never supply the trusted amount.
4. Razorpay payment is verified by the server using the checkout HMAC and a fresh Razorpay API lookup of order ID, amount, currency and captured status. The webhook separately verifies the raw-body HMAC and de-duplicates event IDs. Only a captured payment should confirm the order.
5. After successful captured payment, the order becomes Confirmed. Staff open **Admin → Orders → order number** to review contact/address, item/SKU/size/colour/quantity, amount and payment state.
6. Staff move it through **Processing → Packed → Shipped → Delivered**. Courier name and tracking number are required when marking Shipped; tracking URL is optional. The customer-facing order page/track page can then show the shipment details.
7. Cancellation and physical return paths release stock only when appropriate. A refund must first be processed in the Razorpay dashboard; the Admin refund form records the actual refund amount and Razorpay refund reference. The “Record refund” action does not itself move money.
8. Notification sending is optional and depends on configured Resend email and/or WhatsApp Cloud API secrets. The UI should report “not configured” or provider failure honestly.
9. Expired pending reservations need a scheduled invocation of `cleanup-reservations`; the endpoint requires `CRON_SECRET` or a service-role bearer token. A scheduled job/cron has not been proven active in this audit.

## Defect found and fixed in the branch

The order-detail UI previously offered **Confirmed → Packed**, but the live `private.apply_order_status` SQL only permits **Confirmed → Processing** or **Confirmed → Cancelled**. Selecting Packed directly would be rejected by the database.

- Fixed `admin/views/order-detail.js` so Confirmed offers only Processing/Cancelled.
- Added a regression test tying the admin option to the live SQL rule.
- GitHub Actions on commit `2169093`: **31/31 PASS**.
- The fix is on the draft PR branch. Do not assume the preview contains it until the new branch deployment is verified.

## Production launch blockers / required checks

1. **Vercel production configuration:** the previously inspected Vercel settings had `SUPABASE_URL` scoped to Preview only. Verify and enable it for Production; ensure `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`) and the correct `SITE_URL` are also available in Production. Never put service-role or Razorpay secret keys in browser variables.
2. **Deploy and verify Supabase Edge Functions:** `razorpay-create`, `razorpay-verify`, `razorpay-webhook`, `notify-order`, and `cleanup-reservations`. Confirm deployment region/configuration and run authenticated test requests. This audit did not verify their deployed versions.
3. **Function secrets:** configure the Supabase service-role secret for server functions, Razorpay test key ID/secret, webhook secret, live-approval flag (keep live approval false), and any notification/cron secrets. Keep all secrets in Supabase Edge Function secrets, not Vercel/browser config.
4. **Razorpay test-mode E2E:** test success, failure, user cancellation, wrong signature, mismatched amount/order, webhook duplicate, delayed webhook and reservation expiry. Confirm DB order/payment/stock/history outcomes for each. Do not switch live keys or turn on online payments before this passes.
5. **Reservation cleanup schedule:** create and verify a recurring scheduler for `cleanup-reservations`; monitor failures and released reservation counts.
6. **Admin login and role:** verify the intended owner's Supabase Auth account has an `admin`/`super_admin` row in `user_roles`; test authorized login, customer-account rejection, logout/session expiry and MFA. Live authenticated admin dashboard tests remain outstanding.
7. **Admin functional E2E:** test Overview, product create/edit/publish, image upload, inventory adjustment/history, order detail/status, courier/tracking, internal notes, return/refund recording, coupons, customer access, reports/CSV and settings. Verify RLS against a normal customer account.
8. **Business information and legal content:** enter real support email/phone, business address, legal name and GSTIN only if applicable; publish Privacy, Terms, Shipping, Returns/Refunds and Cancellation policies; fill FAQs and confirm About/Contact. No placeholder legal terms should remain when checkout is enabled.
9. **Catalogue and stock:** add the intended real catalogue with approved images, exact variants/SKUs, prices/MRP and stock; verify every saleable variant matches operational `inventory.quantity`. Current preview showed only two products.
10. **Store settings:** set shipping fees/free-shipping threshold, return window, order acceptance and payment switches based on actual policy and operational readiness. Keep `checkout.online_payments_enabled=false` until test mode is fully proven.
11. **Mobile/device check:** verify current preview and final production on common iOS/Android widths, Safari/Chrome, address entry, keyboard, product selection, bag, admin drawer and order tracking.
12. **Monitoring and operational process:** configure order email/WhatsApp if desired; define daily order review, packing, courier booking, tracking updates, returns inspection and reconciliation of refunds/payouts.
13. **Final release:** verify production headers/config, domain/SSL, sitemap/canonical/robots, Supabase Auth redirect URLs, backups/restore point, security advisor and alerting. Only then approve live payments and promote/merge the draft PR.

## Final verdict

**Preview / staging: suitable for further owner testing with online ordering disabled.**

**Production accepting orders: NOT READY.** The main remaining blockers are live Edge Function and Razorpay test-mode verification, authenticated admin testing, Production environment configuration, published legal/contact details, catalogue completion, and a working reservation-cleanup schedule. The exact authenticated admin/browser checks were not completed here because the live browser session could not be restarted; no successful result is claimed for them.

# Test Report — what was executed, what is blocked

Last recorded baseline run: 2026-12-21, branch `ash-production-build` (includes the owner-requested
storefront restyle; see §3.6).

**Branch-specific status:** the test counts below are historical mock-build results,
not a fresh run of the current existing-Supabase compatibility branch. The active
migration set and payment/build compatibility tests have changed since that run.
A GitHub Actions workflow has been added to re-run the Node test suite on this
branch; live PostgreSQL, RLS, Storage, Edge Functions and Razorpay test-mode execution
remain unverified until the owner runs the migration and test checklist.

## 1. Test environment

| Item | Value |
| --- | --- |
| OS / shell | Windows (win32), PowerShell |
| Node.js | v24.24.0 (no project `node_modules`; app has zero runtime deps) |
| Browser | Google Chrome (headless, via Playwright on the test machine — not a repo dependency) |
| Backend under test | **Mock backend only** (`js/prod/backend-mock.js`, `--mock` test build). It mirrors the SQL RPC semantics in `localStorage` and is excluded from production builds |
| Not available | Supabase project/CLI, Postgres, Deno, Docker, Razorpay account/keys, Cloudflare account, Vercel account, real product photos, business details |

Consequences: everything that requires real infrastructure is **BLOCKED / NOT
TESTED** (§5). SQL migrations, RLS policies and Edge Functions were reviewed
manually and covered by static source/unit assertions, **not executed**. Payment
signature code was validated against independent `node:crypto` reference math,
**not against Razorpay**.

## 2. Automated unit / static / build tests — `node --test tests/*.test.cjs`

**Result: 20 / 20 PASS** (`tests/build.test.cjs` 5, `tests/payments.test.cjs` 6,
`tests/security-audit.test.cjs` 9).

| File | What each test asserts |
| --- | --- |
| `tests/build.test.cjs` | Strict build fails without env vars; strict build rejects `service_role`/`sb_secret_`/wrong-role keys in `SUPABASE_ANON_KEY`; configured build emits unique titles/meta/canonical/OG/JSON-LD, CSP `_headers` (hashed JSON-LD only, no inline script/handlers), `robots.txt`, `sitemap.xml`, and no demo artefacts, no `aggregateRating`, admin noindex; `--allow-unconfigured` builds honestly with empty sitemap and no keys; `--mock` build includes the mock backend and is marked test-only. |
| `tests/payments.test.cjs` | `razorpay-create` never takes an amount from the request and refuses live keys without `RAZORPAY_LIVE_APPROVED`; `razorpay-verify` recomputes `HMAC_SHA256(order_id\|payment_id, key_secret)` in constant time and re-checks order/amount/currency with Razorpay before confirming; `razorpay-webhook` verifies HMAC over the **raw** body before parsing and de-duplicates by event id; SQL `webhook_events` PK + idempotent `confirm_payment` + `service_role`-only grant; reference HMAC math for both checkout and raw-body webhook signatures computed independently with `node:crypto` in the test. |
| `tests/security-audit.test.cjs` | RLS enabled on all 24 public tables, revoke-first grants, admin policies via `private.is_admin()`; every admin RPC calls `private.require_admin()`, no public admin signup/grant; storage buckets admin-only writes + MIME/size limits; no secrets/JWT/`rzp_` key literals in browser/server source; legacy demo files and unverified/AI imagery removed (only `og-image.png`, the owner-supplied hero `assets/home-hero.jpg` whose rights confirmation is tracked in `docs/RESEARCH.md`, and docs baselines remain); honest seed (4 categories only, no products/coupons/policies, null business info, neutral copy — the only marketing line allowed is the exact owner-requested hero kicker `PREMIUM LOOK. AFFORDABLE PRICES.`, every other claim such as `Secure Payments`, `Easy Returns`, `Quality Products`, `no markups` stays blocked; policies unpublished); no fake ratings/reviews/claims; every shipped and server JS file passes `node --check`; migrations ordered `0001…0007`, additive, no destructive top-level statements. |

## 3. Browser E2E (Playwright, mock/test build only) — `node scripts/e2e.mjs`

Runner builds `--mock` into a temporary `dist-e2e/`, serves it, runs the flows and
deletes the output. Latest run: **all flows passed** (results in §3.5).

### 3.1 Customer flow — `tests/e2e/flow-customer.cjs` — 26 / 26 PASS

Home with seeded DB catalogue (no demo banner), shop listing/category filter/search,
console clean; product page (title, Product+Breadcrumb JSON-LD, variant stock, guest
wishlist toggle, honest unpublished size guide); cart line + header count; client
checkout validation catches bad PIN; mock payment panel labelled test build; paid
confirmation; mock DB has paid/confirmed order with decremented stock; track order
shows status; guest wishlist page lists the saved product; console clean throughout.

### 3.2 Auth / account flow — `tests/e2e/flow-auth.cjs` — 53 / 53 PASS

Register validation + verification notice; unverified login blocked honestly; login
redirects to account; header greets first name; profile update persisted; address
PIN validation, add/edit/delete/set-default; empty orders/wishlist states; sign-out
resets header; account gated when signed out; guest wishlist local save; forgot
password generic response; guest wishlist merged into server on login and visible
in account wishlist tab; signed-in bag synced and persists across reload; checkout
recognises signed-in user + saved address (email locked); checkout mobile validation;
signed-in order confirmed+paid and linked to the customer account; account order
tab lists it; quantity exactly 1 (no cart double-merge); order details timeline;
customer cancels confirmed order → stock released, payment marked refund pending,
no further cancel/return buttons; password reset works, old password rejected, new
password signs in; **customer blocked from admin APIs** (security part inside flow).

### 3.3 Admin flow — `tests/e2e/flow-admin.cjs` — 204 / 204 PASS

Admin login (customer account rejected from `/admin`); overview KPIs/stock
alerts/charts/recent orders/best sellers/activity computed from real paid,
non-cancelled/non-refunded orders; product editor (fields, validation, image upload
with preview/primary/reorder/remove, variants with SKU/size/colour/stock, duplicate,
publish/unpublish, archive, safe delete, incomplete-publish rejection); category CRUD;
orders list/filters/detail/status transitions (confirmed → processing → packed →
shipped with courier+tracking required → delivered), timestamped history, internal
notes, return request/complete, refund with amount+reference, cancellation releases
stock, no arbitrary payment mutation, notification action honestly reports
"not configured"; inventory overview, adjustments (add/remove/set), movement
history, low/out badges; customers list/search/genuine totals and order history;
coupons CRUD + validation + per-customer usage limit + expiry + disable + usage
enforcement; reports (daily/weekly/monthly sales, revenue, AOV, best sellers,
CSV export) from real data only; homepage editor (announcements, hero upload preview,
sections order/visibility, story, trust, newsletter) persisted to storefront;
pages/policies UI + publish toggle + honest storefront "not published yet";
settings store profile/shipping/checkout switches/launch blockers; activity log;
**security phase** — admin API checks, customer-privilege escalation attempts all
`FORBIDDEN`, cross-customer order access/cancel denied, price tampering ignored,
stock/coupons/orders/settings untouched by rejected calls (byte-identical DB state).

### 3.4 Smoke & accessibility

* `tests/e2e/smoke.cjs` — **52 / 52 PASS**: all 22 static pages + 404 + `/admin/`
  load without console/page errors (the expected 404 resource log on the unknown
  URL is the only allowed console line) and every tested admin hash route
  (`#/overview`, products/new, categories, orders, inventory, customers, coupons,
  reports, activity, homepage sub-routes, pages sub-routes, settings, unknown route)
  renders without error state. The 24 page loads (22 built storefront pages + an
  unknown URL hitting the 404 page + the admin login page) and 28 admin hash routes
  total 52.
* `tests/e2e/a11y.cjs` — **19 / 19 PASS, 0 serious/critical axe violations**
  (axe-core WCAG 2.0/2.1/2.2 A-AA + best-practice, desktop viewport) on home
  (seeded + empty catalogue), product, shop, cart, checkout, login, register,
  forgot-password, track, about, contact, faq, returns-policy, privacy, wishlist,
  admin overview and admin product editor. Minor/moderate notes only (one `region`
  notice on home, `aria-allowed-role` on product, `heading-order` +
  `landmark-complementary-is-top-level` on shop, complementary landmark on
  contact/faq/policy pages).
* Responsive: mobile (390 px) and desktop (1366 px) layouts were exercised during
  development for home, shop, product, cart, checkout, auth/account, policies and
  the admin dashboard (drawer navigation); baseline screenshots of the original
  design are in `docs/design/baseline/` for visual comparison.

### 3.5 Latest combined run output

Run command (test machine only; Playwright/Chrome/axe are not repo dependencies):

```powershell
$env:PLAYWRIGHT_PATH = '<...>/node_modules/playwright'
$env:CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$env:AXE_PATH = '<...>/axe.min.js'
node scripts/e2e.mjs
```

Recorded run (mock build, 2026-12-21, after the restyle): exit code **0**.

```
=== E2E flow: customer (flow-customer.cjs) ===   TOTAL 26 FAILED 0   Flow customer passed.
=== E2E flow: auth (flow-auth.cjs) ===           TOTAL 53 FAILED 0   Flow auth passed.
=== E2E flow: admin (flow-admin.cjs) ===         TOTAL 204 FAILED 0  Flow admin passed.
=== E2E flow: smoke (smoke.cjs) ===              SMOKE TOTAL 52 FAILED 0 (page issues: 0)  Flow smoke passed.
=== E2E flow: a11y (a11y.cjs) ===                TOTAL 19 FAILED 0 (serious/critical nodes: 0)  Flow a11y passed.
```

Honest note on one flaky step: the first combined run had the admin flow time out
on a single 5-second wait for the inline "duplicate coupon code" error. The same
flow passed 204/204 in isolation immediately afterwards, and the check was shown
to work in a focused browser debug (error rendered in ~1 s). The wait in the flow
was raised from 5 s to 10 s; the subsequent full run above passed all flows. No
product defect was found or left open. During the post-restyle verification the
admin flow failed twice at the inline "duplicate category slug" step; a focused
browser debug showed the cause was the test itself: two back-to-back `fill()`
calls on the name and slug fields occasionally landed the second value in the
name field (making name `Duplicate Slug Cattshirts` and the auto-slug valid, so
the category was legitimately created). The flow now waits for the auto-slug to
appear before filling the slug field; two consecutive full runs passed 204/204.
No product defect was found or left open.

The full runner also builds a fresh `--mock` output, verifies the mocked
payment-panel is labelled test-only, and removes the temporary output directory.

### 3.6 Storefront restyle verification (2026-12-21, mock build)

The owner-requested restyle (see `docs/ARCHITECTURE.md` §6.1) was rebuilt with
`node scripts/build.mjs --mock` (23 pages, 86 files) and verified in headless Chrome
against the local mock build; console and page errors were empty at every viewport.

* **Hero at 1717×916 vs the reference screenshot** — dark-ink/white-ink bounding boxes
  measured on canvas from the reference and from a screenshot of the built page:

  | Element | Reference (x, y..x, y; w×h) | Built page |
  | --- | --- | --- |
  | Brand `ASH` | 39,32..119,58 (81×27) | 39,32..118,58 (80×27) |
  | Brand `COLLECTION & JEANS` | 132,47..313,57 (182×11) | 132,47..313,57 (182×11, exact) |
  | Kicker | 77,312..466,323 (390×12) | 77,311..466,321 (390×11) |
  | Headline line 1 | 77,353..534,440 (458×88) | 77,353..534,441 (458×89) |
  | Headline line 2 | 78,454..598,540 (521×87) | 79,454..598,542 (520×89) |
  | Rule | 76,563..187,564 (112×2) | 76,563..187,564 (112×2, exact) |
  | Subtext line 1 | 77,591..347,608 (271×18) | 77,591..347,608 (271×18, exact) |
  | Subtext line 2 | 77,619..194,635 (118×17) | 77,619..195,636 (119×18) |
  | `SHOP NOW` button box | 77,665..275,718 (199×54) | 77,664..275,719 (199×56) |
  | `NEW ARRIVALS` button box | 296,664..503,719 (208×56) | 296,664..504,720 (208×56, exact size) |
  | `NEW ARRIVALS` label ink | 320,686..489,718 | 320,686..489,719 |

  The headline font was chosen by rendering candidates against the reference
  (Big Shoulders Display 900 scored IoU 0.76 vs Oswald 0.58 for the same cap height).
  Header nav sits at x=560..1117 with the active underline at y=63; the `BAG (0)` box is
  120×46 at the right padding. Remaining deltas are ≤2px and from font antialiasing,
  except `NEW ARRIVALS` label ink which extends 1px lower (686..719 vs 686..718).
* **Categories vs the 1402×1122 mockup** — eyebrow/title widths 107/324px at 1402w
  (mockup 103/317px), 44px rule, cards use the mockup's 326:303 aspect and 10px gap with
  a 3-column grid; card labels use Barlow Condensed 700 and the bottom-centre overlay
  sits at 19% of card height like the mockup. Placeholder art (01/02/03 gradients) is
  shown until category images are uploaded.
* **Responsive checks** — 1717×916, 1440×900, 1402×1122, 1024×768, 768×1024, 390×844
  and 360×740: no horizontal overflow at any width; mobile header is 68px with the
  hamburger drawer (categories, sign-in, track, wishlist, bag); mobile hero
  bottom-aligns copy and stacks 48px buttons; category grid collapses to one column at
  ≤699px.
* **State checks** — scrolled header changes from transparent/white-ink overlay to
  solid white/dark ink after 24px; Collections submenu opens with the four seeded
  categories; mobile drawer opens/closes; admin-saved hero headline/CTA/image/alt
  override the defaults on the storefront (covered by admin flow); announcements render
  above a solid header only when the owner adds them (`offer-slider` asserted in admin
  flow, absent by default); newsletter, story, trust strip and footer unchanged.
* **Regressions caught and fixed during the restyle**: the empty catalogue state's
  inline arrow SVG had no width class once `home.css` was rewritten and rendered as a
  giant triangle; scoped `.catalogue-empty .text-link svg` sizing was added. The static
  audit was updated only to allowlist `assets/home-hero.jpg` and the exact owner-requested
  hero kicker.
* **Not pixel-matched / deliberately omitted**: mockup trust badges (kept neutral and
  DB-driven), category/model photography (real images not supplied; placeholders), and
  the mockup's phone overlay (a promo-image element, not a page section).

## 4. Defects found & fixed during testing

| Found by | Defect | Fix |
| --- | --- | --- |
| E2E admin flow | Admin transition to `return_requested` did not record `return_requested_at`/`return_reason` in the mock, diverging from the live SQL RPC | Mock `updateOrderStatus` and SQL `admin_update_order_status` (`0002_functions.sql`) both set the timestamp and optional note; test asserts it |
| Static audit / review | Seed copy contained unverified marketing claims ("Premium Look. Affordable Prices.", "Secure Payments", "Easy Returns", "no markups", "New season · Drop 01", "First access…") | Replaced with neutral factual copy in `0005_seed.sql` and mock defaults; static test blocks them from returning |
| Review | Newsletter line promised "unsubscribe anytime" with no self-serve unsubscribe | Copy now points to the Privacy Policy and Contact page; noted as a policy requirement |
| E2E admin flow | Hero image field preview did not repaint after upload | `admin/views/settings-util.js` `wireImageField` repaints after upload |
| E2E auth flow | Cancelling/returning/order flows after seed changes; cart double-merge on login | Fixed and covered (order quantity exactly 1 after login with existing bag) |
| E2E a11y harness | Non-existent `[data-add-cart]` selector (old design) timed out | Harness updated to current DOM (`[data-add-to-bag]`, `Store.addToCart`) |
| Unit tests | Static assertions initially matched function definitions instead of grants (`confirm_payment`) and mis-detected admin writes; build test expected OG tags on admin page | Assertions corrected (only one `service_role` grant, full-function scan for `require_admin()`, admin checked for `noindex`) |
| Restyle visual check | Un-sized inline arrow SVG inside `.catalogue-empty` rendered as a full-width black triangle after `css/home.css` was rewritten | Scoped `.catalogue-empty .text-link svg` sizing + wrapping rules added in `css/home.css` |

## 5. Honest status checklist (PASS / FAIL / BLOCKED / NOT TESTED)

### Implemented & verified on the mock/test build

| Area | Status | Evidence |
| --- | --- | --- |
| Build (strict/env validation/SEO/CSP/sitemap/robots/no-demo) | **PASS** | build tests 5/5 |
| Design preservation (original CSS tokens kept, prod additions, baseline screenshots) | **PASS** | `docs/design/baseline/`, `docs/ARCHITECTURE.md` §6 |
| Storefront restyle to the owner's hero screenshot + landing mockup | **PASS** (mock build, visual + bounding-box checks) | `docs/TEST_REPORT.md` §3.6, `docs/ARCHITECTURE.md` §6.1 |
| Storefront pages: home, shop, product, cart, wishlist, checkout (guest), confirmation, track, auth pages, account, policies/about/contact/faq, 404 | **PASS** (mock) | customer 26/26, auth 53/53, smoke 52/52 |
| Search/filter/sort/pagination, variants/stock, size guide, related | **PASS** (mock) | customer flow |
| Guest checkout + optional accounts, Indian mobile/PIN/state validation | **PASS** (mock) | customer/auth flows |
| Auth: register/login/logout/verify-gate/forgot/reset/profile/addresses/orders/wishlist merge/cart sync | **PASS** (mock) | auth flow 53/53 |
| Admin `/admin`: overview, products CRUD/images/variants, categories, orders/status/history/notes/refund, inventory ledger, customers, coupons, reports+CSV, homepage, pages/policies, settings, activity | **PASS** (mock) | admin flow 204/204 |
| Role separation: customers blocked from admin APIs, cross-customer access denied, price/stock/coupon tampering ignored | **PASS** (mock) | admin flow security phase, auth flow |
| Payments source: server-side order amount, HMAC verification, raw-body webhook, idempotency, live-key guard | **PASS** (static + crypto reference only) | payments tests 6/6 |
| SQL static audit: RLS all tables, least-privilege grants, `require_admin()`, storage limits, additive migrations, no secrets | **PASS** (static) | security-audit tests 9/9 |
| Honest content: no demo products/ratings/reviews/claims; policies unpublished; business info null; publish guard | **PASS** | static audit + UI empty states in smoke/a11y |
| Accessibility (axe serious/critical), responsive desktop/mobile | **PASS** | a11y 19/19, visual/dev checks |
| All shipped/server JS syntax | **PASS** | `node --check` in security-audit test (3,456 ms) |

### Blocked / not tested (requires credentials or infrastructure not available)

| Item | Status | Why / what is needed |
| --- | --- | --- |
| Apply the existing-project compatibility migration | **BLOCKED / NOT RUN** | existing DB schema is now known at table/column level; run the read-only preflight and review all RPC signatures before applying `202612210001_existing_supabase_compat.sql` |
| Execute RLS/grants/functions/triggers in real Postgres | **BLOCKED / NOT TESTED** | the live project exists, but no SQL migration or runtime test has been executed from this branch; unit tests only read SQL text |
| Supabase Security Advisor + Performance Advisor | **BLOCKED** | needs project access |
| Live RLS tests with real anon/authenticated/service_role JWTs | **BLOCKED / NOT TESTED** | needs project; checklist in `docs/SECURITY_REVIEW.md` §7 |
| Storage buckets/policies live (upload valid file, reject >5 MB / wrong MIME, anon denied) | **BLOCKED / NOT TESTED** | needs project storage |
| Deploy & execute Edge Functions (Deno) | **BLOCKED / NOT TESTED** | no Deno/Supabase CLI; code reviewed + static tests only |
| Live Auth: real signup confirmation email, reset email, sessions | **BLOCKED / NOT TESTED** | needs Supabase Auth + email; mock auth passes |
| Live storefront against Supabase (`backend-live.js` REST queries, RPC calls, Storage uploads) | **BLOCKED / NOT TESTED** | never executed against the owner's existing project; remaining RPC contracts must be checked via `supabase/EXISTING_PROJECT_PREFLIGHT.sql` |
| Razorpay test-mode: order create, hosted checkout, success/failure/cancel, refund, real webhook delivery, duplicate replay, wrong signature | **BLOCKED / NOT TESTED** | no Razorpay keys/webhook; signature math verified independently; mock payment only in tests |
| Razorpay live payments | **BLOCKED — requires explicit owner approval** | off by default (`checkout.online_payments_enabled=false`, test mode on, `RAZORPAY_LIVE_APPROVED` unset) |
| Notifications via Resend / WhatsApp | **BLOCKED / NOT TESTED** (unconfigured honest state verified in admin flow) | no provider credentials/verified sender/template |
| `cleanup-reservations` schedule | **BLOCKED / NOT TESTED** | function + endpoint auth implemented; no scheduler configured |
| Cloudflare Pages deploy, `_headers`/`_redirects` live, HTTPS custom domain | **BLOCKED / NOT TESTED** | no Cloudflare access; headers generated and asserted by build test |
| Vercel deploy, live `vercel.json` headers/rewrites, HTTPS domain | **BLOCKED / NOT TESTED** | no Vercel account; `vercel.json` JSON/header semantics simulated locally over a mock build served with the exact same headers and rewrites: home/shop/product/cart/login/policy/track/404/`/admin` + admin sign-in & overview loaded with 0 CSP violations, 0 console errors; env-var build failure reproduced locally (`exit 1`, missing `SUPABASE_URL`/`SUPABASE_ANON_KEY`/`SITE_URL`) |
| Google Search Console / OG preview on live domain | **BLOCKED / NOT TESTED** | needs deployed domain |
| Business info, support contacts, legal policies, shipping/returns/cancellation text, size charts | **BLOCKED — content from owner required** | left null/unpublished honestly; listed as launch blockers |
| Owner confirmation of the hero slogan (`PREMIUM LOOK. AFFORDABLE PRICES.`) and usage rights for the hero photograph (`assets/home-hero.jpg`) | **BLOCKED — owner confirmation required** | reproduced only because the owner asked to match the supplied screenshot; allowed by a narrow audit exception; replace with owned assets/copy if not confirmed (`docs/RESEARCH.md` §1) |
| Real category/story/product photographs and catalogue | **BLOCKED — assets from owner required** | category cards show monochrome index placeholders and story keeps typographic artwork until images are uploaded; catalogue seeds empty; publishing is blocked without uploaded images + in-stock variants |
| Performance budget measurements on production (Lighthouse/CWV) | **NOT TESTED live** | static site, local assets; measure after deploy |
| Real-device (iOS/Android) testing | **NOT TESTED** | only headless Chrome at 390 px / 1366 px here |

No requirement in the checklist above is reported as PASS on live infrastructure.
Nothing is deployed, no live keys are present, and no simulated success is
reachable in a production build (mock backend is only included by `--mock`).

## 6. How to re-run

```bash
node --test tests/*.test.cjs          # 20 static/unit tests, no browser needed
node scripts/e2e.mjs                  # mock build + smoke/customer/auth/admin (needs PLAYWRIGHT_PATH, CHROME_PATH)
node scripts/e2e.mjs customer         # one flow: customer | auth | admin | smoke | a11y (a11y needs AXE_PATH)
```

E2E artefacts (screenshots, flow state JSON) are written to the OS temp directory
(`ASH_TEST_SHOTS` / `ASH_TEST_DOWNLOADS` override); nothing is written into git.

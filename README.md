# Ashcollection — production storefront + admin dashboard

A complete e-commerce build for the ASH menswear brand: a static, dependency-free
storefront and admin dashboard in vanilla HTML/CSS/ES modules, backed by Supabase
(Postgres + Row Level Security + Auth + Storage + Edge Functions) and Razorpay
hosted checkout, ready to deploy on Cloudflare Pages or Vercel (`vercel.json`).

> **Current status:** all code, migrations, policies and tests are complete in this
> repository, but **nothing is live yet**. An existing Supabase project is available, but this repository has not yet been
> executed against its live RPCs, RLS policies, Storage or Auth. Razorpay, hosting,
> business details and real product photos are also still launch dependencies. Live
> checks remain **BLOCKED / NOT TESTED** in `docs/TEST_REPORT.md`.
> Follow `docs/DEPLOYMENT.md` for the existing-project preflight and safe migration path. The live Supabase integration is not considered verified until the preflight report and real RPC tests pass.

## What is in this repository

| Area | Path | Notes |
| --- | --- | --- |
| Storefront pages (build-generated) | `scripts/pages.mjs` → `dist/` | 22 pages + 404, built by `scripts/build.mjs` |
| Storefront runtime | `js/prod/` | `store.js` (API facade), `backend-live.js` (Supabase), `backend-mock.js` (test-only), `shell.js`, `util.js`, `pay.js`, `pages/*` |
| Admin dashboard (SPA) | `admin/` | Real admin at `/admin` with hash routes |
| Styling | `css/base.css`, `components.css`, `home.css`, `shop.css`, `checkout.css` + `css/prod.css` | ASH CSS files (restyled Dec 2026 to the owner's reference: monochrome palette, overlay header, Big Shoulders Display hero, 3-card collection grid) + production component additions |
| Database compatibility | `supabase/migrations/202612210001_existing_supabase_compat.sql` | Additive compatibility migration for the existing ASH Supabase schema; old clean-room bootstrap SQL is archived under `supabase/bootstrap-reference/` and must not be pushed to the existing project |
| Edge Functions (Deno) | `supabase/functions/` | `razorpay-create`, `razorpay-verify`, `razorpay-webhook`, `notify-order`, `cleanup-reservations`, `_shared/util.ts` |
| Build & local tooling | `scripts/` | `build.mjs`, `serve.mjs`, `e2e.mjs`, `pages.mjs` |
| Tests | `tests/` | `tests/*.test.cjs` (Node test runner) + `tests/e2e/*.cjs` (Playwright, mock build only) |
| `vercel.json` (repo root) | Vercel build/output, security headers, admin noindex cache headers, pretty-path rewrites |
| Design baseline | `docs/design/baseline/` | Screenshots + tokens captured from the original site before the rewrite |
| Documentation | `docs/` | `RESEARCH.md`, `ARCHITECTURE.md`, `SECURITY_REVIEW.md`, `DEPLOYMENT.md`, `TEST_REPORT.md` |

## Quick start (local preview, no credentials)

Requires Node.js 20+ (developed on Node 24). There are no npm dependencies for the
app itself.

```bash
node scripts/build.mjs --mock      # test/dev build with in-browser mock backend (NEVER deploy)
node scripts/serve.mjs --dir=dist --port=4180
# open http://localhost:4180/ and http://localhost:4180/admin/
```

* `node scripts/build.mjs` — strict production build. Requires `SUPABASE_URL`
  and a browser-safe `SUPABASE_ANON_KEY` (or Vercel's existing
  `SUPABASE_PUBLISHABLE_KEY`). Uses explicit `SITE_URL` when supplied; on Vercel,
  it can derive the site URL from enabled system environment variables. It refuses
  to build if a `service_role`/secret key is supplied. See `.env.example`.
* `node scripts/build.mjs --allow-unconfigured` — honest keyless preview build; pages
  render a clear "not connected" state instead of fake data.
* `node scripts/build.mjs --mock` — builds with `js/prod/backend-mock.js` (localStorage
  database) for tests. The build prints a warning and the production build refuses
  to include the mock.

Mock-only test helpers (never present in production builds): open the browser
console and use `window.__ashMock.seedCatalogue()`, `seedAdmin()` (admin@ash.test /
Admin#12345), `seedCustomer()` (customer@ash.test / Customer#123), `reset()`.

## Tests

```bash
node --test tests/*.test.cjs       # 20 unit/static/build/payment/security tests (no browser needed)

# E2E (requires Playwright + Chrome on the test machine; runs against a mock build only)
PLAYWRIGHT_PATH=/path/to/node_modules/playwright CHROME_PATH=/path/to/chrome node scripts/e2e.mjs
```

Last local run on the mock build: **20/20** unit/static tests, **26/26** customer
flow, **53/53** auth/account flow, **204/204** admin flow, **52/52** smoke page/admin
route loads, **19/19** axe accessibility audits (0 serious/critical violations).
Live Supabase, Razorpay test-mode and Cloudflare deployment are **NOT TESTED** (no
credentials). See `docs/TEST_REPORT.md` for the full PASS/FAIL/BLOCKED/NOT TESTED
checklist.

## Architecture in one paragraph

`scripts/build.mjs` statically generates the HTML shell for every page, copies
`css/`, `fonts/`, `admin/`, `vendor/supabase.js`, `og-image.png` and `js/prod/`, then
writes `js/config.js` (publishable runtime config), `sitemap.xml`, `robots.txt`,
`_headers` (CSP/security headers) and `_redirects` for Cloudflare Pages. The browser
loads `js/prod/store.js`, which talks either to Supabase (`backend-live.js`: PostgREST
reads under RLS + validated `SECURITY DEFINER` RPCs for every write) or to the
localStorage mock (`backend-mock.js`, test builds only). Prices, coupons, shipping,
stock reservation, order creation, payment confirmation, inventory movement and
admin actions are all computed server-side in Postgres RPCs; the browser never
decides amounts, stock or order/payment status. Razorpay hosted checkout is created
and verified by Edge Functions using server-held keys, with raw-body webhook HMAC
verification and event de-duplication. Full details: `docs/ARCHITECTURE.md`.

## Launch checklist (short version)

1. Create the Supabase project, `supabase link`, `supabase db push`, deploy the five
   Edge Functions, set function secrets (`docs/DEPLOYMENT.md`).
2. Grant the first admin with the one-time SQL snippet (no public admin signup exists).
3. Configure Auth (site URL, redirect URLs, email confirmation) and confirm the two
   Storage buckets/policies were created by migration `0004`.
4. Sign in at `/admin`, complete **Settings → Store profile** and **Settings → Shipping
   & checkout**, then publish every policy page (Privacy, Terms, Shipping, Returns &
   Refunds, Cancellation), About, FAQ, size guides and Contact details.
5. Upload real product photos and create products with variants/SKUs — nothing can
   be published without a real image and an in-stock variant (enforced by DB triggers).
6. Razorpay: create **test-mode** keys, set secrets, add webhook
   `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook` for
   `payment.captured`, `payment.failed`, `order.paid`; test with test cards; keep
   `checkout.online_payments_enabled = false` until the owner approves going live.
7. Host it on Cloudflare Pages (build command `node scripts/build.mjs`, output
   directory `dist`, env vars `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SITE_URL`) or on
   Vercel (`vercel.json` supplies build command, output directory, headers and
   rewrites; set the same three env vars and deploy branch `ash-production-build` —
   see `docs/DEPLOYMENT.md` §8 "Vercel alternative"). Add the custom domain.
8. Run `docs/DEPLOYMENT.md` §Post-launch (Supabase Security Advisor, Search Console,
   notification provider credentials, cron for `cleanup-reservations`).

## Honesty rules baked into the product

* No demo products, ratings, reviews, sales counts or badges anywhere in the
  production build or seed.
* Seed contains categories, settings and neutral copy only — business email, phone,
  address, legal name, GSTIN, socials, policies, FAQ, size guides and about/contact
  copy start empty or unpublished. Empty/unpublished pages say so plainly.
* Online payments are **off** by default (`checkout.online_payments_enabled=false`)
  and `checkout.test_mode=true`. Live Razorpay keys additionally require
  `RAZORPAY_LIVE_APPROVED=true` on the Edge Function.
* Product publication is blocked at the database level unless the product has at
  least one real uploaded image and an active variant with stock.
* Notifications (`notify-order`) report "sent" only after the provider accepts the
  message; otherwise they record and display the honest failure reason.

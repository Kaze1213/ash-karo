# Deployment & Launch Runbook

Everything in this repository is code-only. **No live deployment has been done.**
The steps below are the exact procedure to take it live, in order. Items marked
**[BLOCKED until credentials]** have never been executed anywhere and must be
verified by you on real infrastructure before accepting real orders.

> Golden rules
> * Never deploy a `--mock` build (`dist-e2e/`, `--mock`). The strict build refuses
>   test artefacts and server secrets.
> * Only `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SITE_URL` go into Cloudflare Pages.
>   Everything else lives in Supabase Edge Function secrets.
> * Do not switch on live payments, do not publish a policy or business detail you
>   have not confirmed, and do not run destructive SQL on existing data.

---

## 0. Prerequisites

| Item | Needed for |
| --- | --- |
| Existing ASH Supabase project (do not create a replacement) | DB, Auth, Storage, Edge Functions |
| Supabase CLI (`npm i -g supabase`, or `npx supabase`) | inspect/apply the additive compatibility migration and deploy functions after schema review |
| Razorpay account (**test mode first**) | online payments |
| Cloudflare account + GitHub repo access | Pages hosting |
| Real business details: legal name, support email/phone, business address, socials, GSTIN (if applicable), confirmed shipping/returns/cancellation/privacy/terms text, approved size charts | store profile + policy pages (launch blockers) |
| Real product photographs (JPEG/PNG/WebP, ≤ 5 MB each) | catalogue publishing (DB blocks publishing without them) |
| Optional: Resend account + verified sender domain; Meta WhatsApp Cloud API app/template | email/WhatsApp notifications |

**Existing ASH Supabase project: do not run the old `0001…0007` bootstrap SQL.**
Those files describe a separate clean-room schema and do not match the database
already holding your products, orders, roles and inventory. They are now kept under
`supabase/bootstrap-reference/` for reference only.

For the existing project, first run the read-only reports in
`supabase/EXISTING_PROJECT_PREFLIGHT.sql` and
`supabase/EXISTING_PROJECT_MIGRATION_CHECK.sql`. The active migrations are ordered:
`202612210001_existing_supabase_compat.sql` adds compatibility columns and admin
support tables; `202612210002_existing_storefront_rpcs.sql` adds checkout, order,
inventory and admin RPCs; `202612210003_existing_schema_repair.sql` is an idempotent
repair guard for catalogue aliases and admin support objects if an earlier step was
skipped or partially applied. All are additive. Do not deploy Edge Functions or
enable checkout until the migration check confirms the required columns and RPCs
exist. Function deployment needs the CLI or Dashboard function editor.

---

## 1. Existing Supabase project & database **[MIGRATION HISTORY DRIFT: DO NOT PUSH YET]**

1. Use the existing ASH Supabase project. Do not create a replacement project and
   do not run the archived `supabase/bootstrap-reference/0001…0007` files.
   The remote migration history also contains legacy remote-only entries
   `20261218171105`, `20261218171208`, and `20261218171232`; leave those entries
   untouched.
2. The read-only Production audit found the remote ledger contains
   `202612210001`, `202612210002`, and `202612210003`. Six later local migration
   versions are absent from that ledger:
   `202612220001`, `202612270001`, `202612290001`, `202612290002`,
   `202612290003`, and `202612300001`. Separate inventory queries found selected
   effects from those six versions already present (settings constraint, department
   column/index, webhook-claim schema/function, failed-session expiry and cleanup
   jobs, and the five-minute reservation setting). These selected checks do **not**
   prove every statement in all six migration files matches Production.
3. The same audit found the two payment-safety migrations are genuinely missing:
   `202612310001_manual_refund_reconciliation.sql` and
   `202612310002_razorpay_order_creation_idempotency.sql`. In particular,
   `order_refunds`, `late_payment_reviews`, and
   `razorpay_order_creation_claims` are absent, along with their new RPCs. The old
   `admin_mark_refund` function also still has broad EXECUTE grants; migration
   `202612310001` revokes them and installs the owner-only refund workflow.
4. **Do not run `supabase db push` or `supabase migration repair` yet.** The ledger
   and selected schema effects are out of sync. A normal push could try to re-run the
   six older files against objects that already exist. Run the read-only report
   `supabase/EXISTING_PROJECT_MIGRATION_HISTORY_AUDIT.sql` in the existing project's
   SQL Editor and inspect every `ok` result. If all six checks pass and the
   six versions are absent from the ledger, share the full JSON report for review
   before any history change. Do not run `migration repair` based only on a green
   report: these are semantic fingerprints, not byte-for-byte proof. After review,
   reconcile only confirmed versions, then apply only migrations
   `202612310001` and `202612310002` in timestamp order. If any check fails, stop
   and inspect that migration's specific effect.
5. After the two payment migrations are applied, run a postflight check for the
   refund ledger, late-payment review, order-creation claims, owner-only RPC guards,
   function grants and the `partially_refunded` order status. Deploy Edge Functions
   only after the database postflight succeeds. Keep Razorpay in Test Mode.
6. Compare all reports against the existing project's real table columns, enum
   labels, RPC signatures, triggers, RLS policies, Storage buckets and cron jobs.
   A successful Vercel build does not apply SQL or validate live PostgreSQL/RLS/RPC
   behaviour.

> If you later change schema: add a new migration file; never edit an already-applied
> migration or drop production data without explicit owner approval and a backup.

---

## 2. Edge Functions & secrets **[BLOCKED until credentials]**

`supabase/config.toml` already sets `verify_jwt = false` for every function because
each function performs its own auth (guest order token / owner JWT / webhook HMAC /
admin JWT+role / cron secret). Deploy all five:

```bash
supabase functions deploy razorpay-create razorpay-verify razorpay-webhook notify-order cleanup-reservations
```

If your CLI version does not pick up `verify_jwt` from `config.toml`, add
`--no-verify-jwt` to the deploy command (the functions still enforce their own auth;
leaving Supabase JWT verification on would block guest checkout and Razorpay webhooks).

Set secrets (never put these in Cloudflare or commit them):

```bash
supabase secrets set \
  RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx \
  RAZORPAY_KEY_SECRET=<razorpay test key secret> \
  RAZORPAY_WEBHOOK_SECRET=<random secret you also enter in Razorpay webhook> \
  RAZORPAY_LIVE_APPROVED=false \
  CRON_SECRET=<long random string> \
  STORE_URL=https://<your-domain>
```

Optional notification secrets (omit to keep notifications honestly "not configured"):

```bash
supabase secrets set RESEND_API_KEY=... NOTIFY_FROM_EMAIL="Ashcollection <orders@yourdomain>" \
  WHATSAPP_TOKEN=... WHATSAPP_PHONE_NUMBER_ID=... WHATSAPP_TEMPLATE_NAME=... WHATSAPP_TEMPLATE_LANG=en
```

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by
Supabase into Edge Functions — do not set them manually. `STORE_URL` and
`NOTIFY_FROM_EMAIL` should be the final HTTPS public domain.

Function URLs:

```
https://<project-ref>.supabase.co/functions/v1/razorpay-create
https://<project-ref>.supabase.co/functions/v1/razorpay-verify
https://<project-ref>.supabase.co/functions/v1/razorpay-webhook
https://<project-ref>.supabase.co/functions/v1/notify-order
https://<project-ref>.supabase.co/functions/v1/cleanup-reservations
```

---

## 3. Supabase Auth configuration **[BLOCKED until credentials]**

Dashboard → **Authentication → URL Configuration**:

* **Site URL:** `https://<your-domain>`
* **Redirect URLs:** `https://<your-domain>/**`
  (the app uses `window.location.origin + '/verify-email.html'` for signup
  confirmation/resend and `'/reset-password.html'` for password reset; add
  `http://localhost:4180/**` only if you test locally against the live backend).

Dashboard → **Authentication → Providers → Email**: enable Email provider,
**Confirm email ON** (unverified accounts cannot sign in; the UI explains this and
offers resend). Review the Confirm-signup / Reset-password email templates so they
link to `{{ .ConfirmationURL }}`.

Recommended: Authentication → Settings → enable leaked-password protection, set
rate limits/CAPTCHA as appropriate for your traffic.

---

## 4. First admin account (one-time, no public admin signup)

The user must exist in Supabase Auth and have a row in `public.user_roles` with
`role = 'super_admin'` or `role = 'admin'`. The current owner already has
`super_admin`; do not insert a duplicate or downgrade that role. There is no UI/API
to grant admin.

1. Create the owner's account: either register at `https://<domain>/register.html`
   and click the confirmation email, or Dashboard → Authentication → Users → **Add
   user** → Create new user (enter email + password, mark email confirmed).
2. Copy the user's UUID from Authentication → Users.
3. Run in SQL Editor:

   ```sql
   insert into public.user_roles (user_id, role)
   values ('<auth-user-uuid>', 'admin')
   on conflict (user_id, role) do nothing;

   -- verify
   select u.id, u.email, r.role
   from auth.users u join public.user_roles r on r.user_id = u.id
   where r.role in ('super_admin', 'admin');
   ```

4. Sign in at `https://<domain>/admin/` with that email/password. Customer accounts
   are rejected there with a clear message. Add other admins the same way; remove
   with `delete from public.user_roles where user_id = '…' and role = 'admin';`.

---

## 5. Admin onboarding (required before launch)

Sign in at `/admin` and complete in this order. The **Store profile** view lists
launch blockers until the mandatory fields are filled.

1. **Settings → Store profile:** brand name/tagline, support email, support phone,
   support hours (optional), business address, legal name, GSTIN if applicable,
   social links (only real ones).
2. **Settings → Shipping & checkout:** shipping fee (paise/₹), free-shipping
   threshold, return window days (0 disables online return requests), reservation
   minutes (default 30), shipping/dispatch/delivery/courier notes (only confirmed
   info). Checkout switches: keep **Online payments OFF** and **Test mode ON** until
   step 7 passes; keep **Accepting orders** on; customer cancel optional. Low-stock
   threshold (default 3).
3. **Pages & policies:** write and publish only owner-approved text for Privacy,
   Terms, Shipping, Returns & Refunds, Cancellation; About; FAQ; Size guides (per
   category columns + rows); Contact intro. Until published, storefront pages
   honestly say they are not published yet.
4. **Homepage:** announcements, hero (upload real hero image + alt text or keep the
   bundled default `assets/home-hero.jpg`; confirm the hero photo rights and the seeded
   kicker slogan `PREMIUM LOOK. AFFORDABLE PRICES.` before launch — see
   `docs/RESEARCH.md` §1), section order/visibility, story, trust strip, newsletter
   copy. Replace the neutral seed copy with approved brand copy.
5. **Categories:** the four seeded categories (`tshirts`, `shirts`, `jeans`, `cargo`)
   — rename/reorder/add/remove as needed.
6. **Products:** upload only real, owner-supplied photographs (alt text required);
   set MRP/price, variants with unique SKUs/size/colour/stock; publishing is blocked
   by the DB unless ≥1 uploaded image and ≥1 active in-stock variant exist. Products
   remain drafts/unpublished until you publish them.
7. **Coupons** (optional), verify everything on the storefront at mobile + desktop.

> If you have no real photos for a product, keep it unpublished; leave the
> catalogue empty rather than using stock/AI images.

---

## 6. Storefront build variables (Cloudflare Pages)

| Variable | Value | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | public |
| `SUPABASE_ANON_KEY` | anon or publishable key from Supabase → Project Settings → API | public; **never** `service_role`/secret — the build refuses those |
| `SITE_URL` | `https://<your-domain>` (no trailing slash) | used for canonical, OG, sitemap, robots |
| `NODE_VERSION` | `22` (or `20`/`24`) | optional; Cloudflare uses a recent default |

Build command: `node scripts/build.mjs` — Output directory: `dist`.

Strict build fails with a clear message if any of the three vars is missing.
`--allow-unconfigured` exists only for keyless previews (storefront shows an honest
"not configured" state). `--mock` is for tests only and must never be deployed.

---

## 7. Razorpay (test mode first) **[BLOCKED until credentials]**

1. Create/login at https://dashboard.razorpay.com → switch to **Test Mode** →
   Account & Settings → API Keys → Generate Test Key. Put `rzp_test_…` and its secret
   into `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` function secrets (§2).
2. Account & Settings → **Webhooks** → Add New Webhook:
   * URL: `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook`
   * Secret: the same value as `RAZORPAY_WEBHOOK_SECRET`
   * Active events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed`, `refund.failed`
     (refund events are required for ASH to reconcile owner-created refunds).
   * Keep duplicate webhook delivery enabled (the function de-duplicates by event id).
3. Admin → Settings → Checkout: enable **Online payments**, keep **Test mode**
   checked. The storefront header will show "Payments in test mode".
4. Place test orders on the storefront:
   * **Success:** test card (e.g. Razorpay test card `4111 1111 1111 1111`, any future
     expiry/CVV) or test UPI → order becomes `confirmed` / `paid`; stock movement
     `reservation` exists; webhook shows 200 and is recorded in `webhook_events`; order
     detail shows signature verified; notification attempt (if configured) reports
     sent only on provider 2xx.
   * **Failure:** Razorpay test failure card → payment attempt `failed`; order stays
     pending until reservation expires; after expiry `cleanup-reservations` (step 10)
     cancels it and releases stock + coupon.
   * **Cancel/dismiss:** browser closes; webhook `payment.failed`/expiry handles it.
   * **Replay webhook** from Razorpay dashboard → response `{ ok: true, duplicate: true }`.
   * **Refund:** the `super_admin` owner approves the exact full or partial amount in ASH Admin.
     The owner then creates that same refund manually in the Razorpay Dashboard (Test Mode),
     links the resulting `rfnd_…` ID in the ASH order, and waits for Razorpay's verified
     `refund.processed` event. ASH records a refund as processed only after provider
     confirmation; ASH never calls the Razorpay refund-creation API.
   * **Tampering checks:** change price in browser devtools before checkout → server
     quote/order total unaffected; call admin RPC as a customer → `FORBIDDEN`.
5. **Live payments — only with explicit owner approval:**
   * Complete Razorpay KYC/activation.
   * Replace `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` with live keys (`rzp_live_…`).
   * Set `RAZORPAY_LIVE_APPROVED=true` in Supabase secrets (the create function
     refuses live keys without this).
   * In Admin → Settings, uncheck **Test mode**; keep Online payments enabled.
   * Confirm domain is HTTPS and legal policies are published.
   * To kill online payments instantly: Admin → Settings → Online payments OFF, or
     remove `RAZORPAY_LIVE_APPROVED` / rotate keys.

No COD exists in this build (`payment_method` only `razorpay`); pending unpaid orders
are reservations, not orders to fulfil.

---

## 8. Cloudflare Pages deployment **[BLOCKED until credentials]**

1. Push the branch to GitHub (this branch: `ash-production-build`; keep `main`
   untouched until you approve merging).
2. Cloudflare Dashboard → Workers & Pages → Create → Pages → **Connect to Git** →
   select `Kaze1213/ash-karo` → pick branch.
3. Framework preset: **None**. Build command: `node scripts/build.mjs`. Build output
   directory: `dist`. Root directory: `/`.
4. **Environment variables** (Production, and Preview if you preview with a real
   backend): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SITE_URL` (see §6). If preview
   URLs differ, set `SITE_URL` to the final production domain for Production and the
   branch alias for Preview, or previews will point canonicals/OG at production.
5. Deploy. Cloudflare applies `_headers` (CSP/HSTS/etc.) and `_redirects` from
   `dist/`.
6. **Custom domain:** Pages → Custom domains → add `yourdomain` → follow DNS
   (CNAME to `<project>.pages.dev` or apex via Cloudflare DNS). Ensure SSL/TLS mode
   is Full; HTTPS is required by CSP `upgrade-insecure-requests`, Razorpay, and
   Supabase auth redirects.
7. Verify with `curl -I https://<domain>/`:
   `content-security-policy`, `strict-transport-security`, `x-frame-options: DENY`,
   `x-content-type-options: nosniff`; `/admin/` includes `noindex`; `/js/config.js`
   contains only URL + anon key; `/js/prod/backend-mock.js` returns 404.
8. **Sitemap note:** product URLs are fetched from Supabase at build time. After
   publishing/unpublishing products, trigger a rebuild - add a Cloudflare Pages
   **Deploy Hook** or rely on the next git build. Static pages are always included.

### Vercel alternative

The same static build also runs on Vercel. `vercel.json` (repo root) supplies the
build command, output directory, security headers and pretty-path rewrites that
Vercel needs; Cloudflare's `_headers`/`_redirects` files are ignored there.

1. Vercel -> **Add New -> Project** -> import `Kaze1213/ash-karo`.
2. **Production Branch:** set to `ash-production-build` (Vercel -> Settings -> Git).
   Do not use `main` until it contains this branch - the old `main` is the previous
   preview site.
3. Framework Preset: **Other**. Leave Build Command and Output Directory at the
   values from `vercel.json` (`node scripts/build.mjs`, `dist`). There are no npm
   dependencies to install.
4. **Settings -> Environment Variables** - add for Production (and Preview if you
   want previews to work):
   * `SUPABASE_URL` = `https://<project-ref>.supabase.co`
   * `SUPABASE_ANON_KEY` = Supabase anon/publishable key
   * `SITE_URL` = `https://<project>.vercel.app` or your custom domain (no trailing slash)

   Until all three exist for the target environment, `npm run build` intentionally
   exits 1 with `BUILD FAILED: Missing required environment variable(s): ...`.
   After adding them, trigger a **Redeploy**. Never put service-role, Razorpay or
   other secrets in Vercel env vars.
5. Deploy. `vercel.json` sets `Content-Security-Policy`, HSTS, `X-Frame-Options`,
   `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`,
   `Cross-Origin-Opener-Policy`, `/admin` + `/admin/*` `noindex`/`no-store`, and
   rewrites `/admin`, `/home`, `/shop`, `/cart`, `/checkout`, `/account`, `/track`.
   (The Vercel CSP is static and omits the per-build JSON-LD hash used in the
   Cloudflare `_headers`; in Chromium, `<script type="application/ld+json">` data
   blocks are not blocked by `script-src`, verified locally.)
6. **Keyless look only:** if Supabase is not ready yet, override the Build Command
   in Vercel to `node scripts/build.mjs --allow-unconfigured`. The storefront will
   show honest "not connected"/empty states - not a working shop.
7. **Custom domain:** Vercel -> Settings -> Domains, then set `SITE_URL` to the final
   HTTPS domain, update Supabase Auth Site URL/redirect URLs to it, and Redeploy.
8. **Post-deploy check:** `curl -I https://<domain>/` shows the CSP/HSTS/XFO headers;
   `/admin` loads the admin sign-in (rewrite) with `noindex`; `/shop` serves the
   shop page; `/js/prod/backend-mock.js` returns 404; `/js/config.js` contains only
   the Supabase URL + anon key.

> Vercel has not been deployed/tested from this build environment (no Vercel
> account). Locally, the mock build was served with the exact `vercel.json`
> headers and rewrites and loaded in Chrome: no CSP violations, pages and admin
> loaded. See `docs/TEST_REPORT.md`.

---

## 9. Notifications (optional, honest when unconfigured)

* **Email (Resend):** create API key, verify your sending domain (DNS SPF/DKIM),
  set `RESEND_API_KEY` and `NOTIFY_FROM_EMAIL` (e.g. `Ashcollection <orders@yourdomain>`).
* **WhatsApp (Meta Cloud API):** create app, get permanent token + phone-number id,
  create/approve a utility template with status placeholders, set `WHATSAPP_TOKEN`,
  `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG`.
* Use Admin → Order detail → **Send notification**. The UI reports per-channel
  result; "sent" only appears after the provider returns 2xx. With no secrets the
  function returns "not configured" and logs the attempt.
* Every status (confirmed, processing, packed, shipped, delivered, cancelled, return
  requested, returned, refund pending, refunded) has copy in `notify-order/index.ts`.
* Transactional email/WhatsApp to customers also requires the Privacy Policy to
  disclose the processors — publish approved policy text before enabling.

---

## 10. Scheduled reservation cleanup **[BLOCKED until configured]**

Pending orders hold stock until `reservation_expires_at` (default 30 min). Schedule
`cleanup-reservations` every 5 minutes to release stock/coupons:

* **Supabase Cron (pg_cron + pg_net):** create a schedule that `net.http_post`s to
  `https://<project-ref>.supabase.co/functions/v1/cleanup-reservations` with header
  `x-cron-secret: <CRON_SECRET>` and `Content-Type: application/json`, body `{}`.
* Or any external scheduler (GitHub Actions `schedule`, cron-job.org, Cloudflare
  Worker cron) doing the same POST with the `x-cron-secret` header.
* Manual test:

  ```bash
  curl -X POST https://<project-ref>.supabase.co/functions/v1/cleanup-reservations \
    -H "x-cron-secret: <CRON_SECRET>" -H "Content-Type: application/json" -d '{}'
  # → {"ok":true,"released":N}
  ```

Without this, expired pending orders keep stock reserved until manually cancelled in
Admin.

---

## 11. Post-launch verification checklist **[BLOCKED until credentials]**

* [ ] `supabase db push` applied 0001–0007 cleanly; tables/buckets/RLS confirmed.
* [ ] Supabase Security Advisor + Performance Advisor clean or accepted.
* [ ] Live RLS tests (two customers + admin) per `docs/SECURITY_REVIEW.md` §7.
* [ ] Edge Functions deployed with correct `verify_jwt` behaviour; secrets set;
      live/test keys as appropriate.
* [ ] Auth: Site URL/redirect URLs set; register → confirmation email → login →
      forgot/reset password → account page works on the real domain.
* [ ] First admin created; `/admin/` login works; customer rejected.
* [ ] Store profile blockers cleared; all policies/About/FAQ/size guides/Contact
      reviewed and published; homepage copy reviewed.
* [ ] Products created with real images/variants; storefront shows them; publish
      guards verified (cannot publish without image/in-stock variant).
* [ ] Razorpay test-mode success, failure, cancel, duplicate webhook, refund, and
      tampering checks pass.
* [ ] Cron for `cleanup-reservations` firing.
* [ ] Cloudflare production headers/CSP verified; `/admin/` noindex; custom domain
      HTTPS valid; `robots.txt` + `sitemap.xml` reachable.
* [ ] Google Search Console: verify domain, submit `https://<domain>/sitemap.xml`.
* [ ] OG image/tags preview (e.g. opengraph.xyz / WhatsApp link preview).
* [ ] Real-device check of home, shop filters, product variants, cart, guest
      checkout, account, track, admin mobile drawer.
* [ ] Owner approval recorded for live Razorpay keys + `RAZORPAY_LIVE_APPROVED=true`
      + Test mode off; then one small live order verified end-to-end.

---

## 12. Rollback

* **Frontend:** Cloudflare Pages → Deployments → Rollback to a previous deployment.
  Freeze the latest deployment if needed.
* **Payments kill switch:** Admin → Settings → Online payments OFF (and optionally
  unset `RAZORPAY_LIVE_APPROVED` in Supabase secrets). Pending reservations expire.
* **Database:** migrations are additive and have never dropped data. For bad data,
  use Supabase backups/PITR (Plan-dependent) or write a targeted corrective
  migration; do not run destructive SQL without explicit approval and a backup.
* **Edge Functions:** redeploy a previous version from git history with
  `supabase functions deploy`.

---

## 13. Environment variable quick reference

| Variable | Where | Public? | Purpose |
| --- | --- | --- | --- |
| `SUPABASE_URL` | Cloudflare build env | yes | project URL |
| `SUPABASE_ANON_KEY` | Cloudflare build env | yes | RLS-scoped API key (or `sb_publishable_…`) |
| `SITE_URL` | Cloudflare build env | yes | canonical/OG/sitemap origin |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase auto-injected | **NO** | admin DB client inside Edge Functions only |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Supabase secrets | **NO** | Razorpay Orders/Payments API auth |
| `RAZORPAY_WEBHOOK_SECRET` | Supabase secrets | **NO** | verify `X-Razorpay-Signature` on raw body |
| `RAZORPAY_LIVE_APPROVED` | Supabase secrets | **NO** | must be `true` to allow `rzp_live_` keys |
| `CRON_SECRET` | Supabase secrets | **NO** | auth for `cleanup-reservations` |
| `STORE_URL` | Supabase secrets | no (link target) | links inside notification messages |
| `RESEND_API_KEY`, `NOTIFY_FROM_EMAIL` | Supabase secrets | **NO** | email notifications |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG` | Supabase secrets | **NO** / template meta | WhatsApp notifications |

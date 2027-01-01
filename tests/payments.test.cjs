/* Payment-flow verification tests.

   The Supabase Edge Functions (Deno) cannot be executed in this environment, so
   these tests (a) assert the security-critical properties of the function
   source and SQL migrations, and (b) exercise the exact HMAC/signature
   algorithm in Node's crypto as an independent reference for the documented
   checkout + webhook verification math.

   Live Razorpay test-mode execution is NOT TESTED here — see docs/DEPLOYMENT.md.
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const fn = (name) => read(`supabase/functions/${name}/index.ts`);
const util = read('supabase/functions/_shared/util.ts');
const storefrontSql = read('supabase/migrations/202612210002_existing_storefront_rpcs.sql');
const webhookSql = read('supabase/migrations/202612290001_razorpay_webhook_atomic_claim.sql');

test('razorpay-create never trusts a client amount and guards live keys', () => {
  const src = fn('razorpay-create');
  assert.match(src, /RAZORPAY_KEY_SECRET/);
  assert.match(src, /RAZORPAY_LIVE_APPROVED/);
  assert.match(src, /keyId\.startsWith\("rzp_live_"\)/);
  assert.match(src, /order\.total_paise/);
  assert.ok(!/body\??\.amount|body\.amount/.test(src), 'amount must come from the stored order, not the request body');
  assert.match(src, /order\.payment_status !== "pending"/);
  assert.match(src, /RESERVATION_EXPIRED/);
  assert.match(src, /authorised/);
  assert.match(src, /admin\.auth\.getUser\(jwt\)/);
  assert.ok(!/keySecret\s*[,}]/.test(src.replace(/btoa\(`\$\{keyId\}:\$\{keySecret\}`\)/g, '')), 'key secret must never be returned to the browser');
  const finalResponse = src.slice(src.lastIndexOf('return json({'));
  assert.ok(finalResponse.length > 0, 'Checkout response must exist');
  assert.ok(!finalResponse.includes('keySecret'), 'response payload must not include the key secret');
  assert.match(finalResponse, /razorpay_order_id: rzpOrderId/);
  assert.match(finalResponse, /reservation_expires_at: finalOrder\.reservation_expires_at/);
});

test('razorpay-create serializes provider order creation and never opens checkout before DB persistence', () => {
  const src = fn('razorpay-create');
  const migration = read('supabase/migrations/202612310002_razorpay_order_creation_idempotency.sql');
  assert.match(src, /claim_razorpay_order_creation/);
  assert.match(src, /complete_razorpay_order_creation/);
  assert.match(src, /fail_razorpay_order_creation/);
  assert.match(src, /PAYMENT_ORDER_PERSISTENCE_FAILED/);
  assert.match(src, /ORDER_CREATION_RECOVERY_REQUIRED/);
  assert.match(src, /completed\.checkout_ready !== true/);
  assert.match(src, /receipt: `\$\{order\.order_number\}-\$\{claimToken\.slice\(0, 8\)\}`/);
  assert.doesNotMatch(src, /await admin\.from\("payments"\)\.update/);
  assert.match(migration, /SELECT \* INTO o[\s\S]*?FOR UPDATE/);
  assert.match(migration, /ORDER_CREATION_IN_PROGRESS/);
  assert.match(migration, /ORDER_CREATION_RECOVERY_REQUIRED/);
  assert.match(migration, /provider_order_id text UNIQUE/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.claim_razorpay_order_creation\(uuid, uuid, integer\)[\s\S]*?TO service_role/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.complete_razorpay_order_creation\(uuid, uuid, text\)[\s\S]*?TO service_role/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.fail_razorpay_order_creation\(uuid, uuid, text\)[\s\S]*?TO service_role/i);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.admin_reset_razorpay_order_creation\([\s\S]*?p_order_id uuid,[\s\S]*?p_note text/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_reset_razorpay_order_creation\(uuid, text\)[\s\S]*?TO authenticated/i);
  assert.match(migration, /owner_dashboard_checked/);
  assert.match(migration, /razorpay_order_creation_claims_admin_read/);
});

test('webhook reconciles capture versus reservation-expiry races into owner review', () => {
  const src = fn('razorpay-webhook');
  const helper = src.slice(src.indexOf('const reconcileCapturedPayment'), src.indexOf('if (eventType === "payment.captured"'));
  assert.match(helper, /confirm_payment/);
  assert.match(helper, /latestError/);
  assert.match(helper, /expiredAfterCapture/);
  assert.match(helper, /record_late_payment_capture/);
  assert.match(helper, /recovered_after_confirm_race: true/);
  assert.match(src, /result = await reconcileCapturedPayment\(order\.id, rzpOrderId, paymentId, payment, eventType\)/);
  assert.match(src, /REFUND_PAYMENT_BIND_FAILED/);
});

test('Razorpay Checkout timeout cannot outlive the server-side stock reservation', () => {
  const create = fn('razorpay-create');
  const pay = read('js/prod/pay.js');
  assert.match(create, /reservation_expires_at: finalOrder\.reservation_expires_at/);
  assert.match(pay, /Date\.parse\(started\.reservation_expires_at/);
  assert.match(pay, /timeout: timeoutSeconds/);
  assert.match(pay, /Math\.floor\(\(expiresAtMs - Date\.now\(\)\) \/ 1000\)/);
  assert.match(pay, /Complete within /);
  assert.match(pay, /Math\.ceil\(timeoutSeconds \/ 60\)/);
});

test('checkout reservation is five minutes and cleanup runs every minute', () => {
  const migration = read('supabase/migrations/202612300001_razorpay_checkout_timeout_alignment.sql');
  assert.match(migration, /shipping\.reservation_minutes/);
  assert.match(migration, /'5'::jsonb/);
  assert.match(migration, /ON CONFLICT \(key\) DO UPDATE/);
  assert.match(migration, /cron\.schedule\([\s\S]*?'\* \* \* \* \*'/);
  assert.match(migration, /public\.release_expired_reservations\(\)/);
});

test('razorpay-verify validates ownership, Razorpay identity, fresh capture state and late-capture races', () => {
  const src = fn('razorpay-verify');
  assert.ok(src.includes('hmacHex(keySecret, rzpOrderId + "|" + rzpPaymentId)'));
  assert.match(src, /safeEqual\(expected, signature\)/);
  assert.ok(src.includes('RAZORPAY_API + "/payments/" + encodeURIComponent(rzpPaymentId)'));
  assert.match(src, /payment\.id !== rzpPaymentId/);
  assert.match(src, /payment\.amount !== order\.total_paise/);
  assert.match(src, /payment\.currency !== "INR"/);
  assert.match(src, /payment\.order_id !== rzpOrderId/);
  assert.match(src, /\.eq\("provider", "razorpay"\)/);
  assert.match(src, /PAYMENT_ID_MISMATCH/);
  assert.match(src, /payment = await getCurrentPayment\(\)/);
  assert.match(src, /PAYMENT_STATUS_UNCONFIRMED/);
  assert.match(src, /keyId\.startsWith\("rzp_live_"\)/);
  assert.match(src, /RAZORPAY_LIVE_APPROVED/);
  assert.match(src, /payment\.status === "authorized"/);
  assert.match(src, /payment\.status !== "captured"/);
  assert.match(src, /record_late_payment_capture/);
  assert.match(src, /recovered_after_confirm_race: true/);
  assert.match(src, /confirm_payment/);
  assert.match(src, /p_signature_verified:\s*true/);
  assert.doesNotMatch(src, /if \(order\.payment_status === "paid"\) return json/);
  assert.ok(!/process\.env\.RAZORPAY_KEY_SECRET/.test(src));
});

test('razorpay-webhook verifies HMAC against the RAW body before parsing and de-duplicates events', () => {
  const src = fn('razorpay-webhook');
  const rawIdx = src.indexOf('await req.text()');
  const verifyIdx = src.indexOf('hmacHex(webhookSecret, rawBody)');
  const parseIdx = src.indexOf('JSON.parse(rawBody)');
  assert.ok(rawIdx > 0 && verifyIdx > rawIdx && parseIdx > verifyIdx, 'order must be: read raw text -> verify HMAC -> parse JSON');
  assert.match(src, /x-razorpay-signature/);
  assert.match(src, /razorpayKeyId\?\.startsWith\("rzp_live_"\)/);
  assert.match(src, /RAZORPAY_LIVE_APPROVED/);
  assert.match(src, /safeEqual\(expected, signature\)/);
  assert.match(src, /x-razorpay-event-id/);
  const claimIdx = src.indexOf('admin.rpc("claim_razorpay_webhook_event"');
  const paymentIdx = src.indexOf('admin.rpc("confirm_payment"');
  assert.ok(claimIdx > 0 && paymentIdx > claimIdx, 'event must be claimed atomically before payment side effects');
  assert.match(src, /admin\.rpc\(\s*"complete_razorpay_webhook_event"/);
  assert.match(src, /admin\.rpc\(\s*"fail_razorpay_webhook_event"/);
  assert.match(src, /duplicate: true/);
  assert.match(src, /EVENT_PROCESSING/);
  assert.match(src, /return json\(\{ ok: false, error: "EVENT_PROCESSING", retry: true \}, 503\)/);
  assert.ok(!/from\("webhook_events"\)\.select\("id"\)/.test(src), 'do not use a racy read-before-write duplicate check');
  assert.ok(!/from\("webhook_events"\)\.insert\(/.test(src), 'event insertion must happen only through the atomic claim RPC');
  assert.match(src, /confirm_payment/);
  assert.match(src, /fail_payment/);
  assert.match(src, /p_source:\s*"webhook"/);
  assert.ok(!/req\.json\(\)/.test(src), 'webhook must not parse JSON via req.json() before signature verification');
});

test('Razorpay webhook event claims are atomic, leased, fenced and service-role-only', () => {
  assert.match(webhookSql, /ON CONFLICT \(id\) DO UPDATE/i);
  assert.match(webhookSql, /processing_status = 'processing'/);
  assert.match(webhookSql, /processing_status = 'failed'/);
  assert.match(webhookSql, /processing_started_at/i);
  assert.match(webhookSql, /claim_token = EXCLUDED\.claim_token/i);
  assert.match(webhookSql, /claim_token = p_claim_token/i);
  assert.match(webhookSql, /next_retry_at = clock_timestamp\(\)/i);
  assert.match(webhookSql, /GRANT EXECUTE ON FUNCTION public\.claim_razorpay_webhook_event/i);
  assert.match(webhookSql, /GRANT EXECUTE ON FUNCTION public\.complete_razorpay_webhook_event/i);
  assert.match(webhookSql, /GRANT EXECUTE ON FUNCTION public\.fail_razorpay_webhook_event/i);
});

test('active existing-project confirm_payment RPC is locked, amount-checked and service-role-only', () => {
  const start = storefrontSql.indexOf('create or replace function public.confirm_payment(');
  const end = storefrontSql.indexOf('create or replace function public.fail_payment(', start);
  const body = storefrontSql.slice(start, end);
  assert.ok(start > 0 && end > start, 'active migration must define confirm_payment');
  assert.match(body, /select \* into o from public\.orders where id = p_order_id for update/);
  assert.match(body, /p_amount_paise <> o\.total_paise/);
  assert.match(body, /o\.status <> 'Pending' or o\.payment_status <> 'pending'/);
  assert.match(body, /reservation_expires_at/);
  assert.match(body, /status = 'captured'/);
  assert.match(storefrontSql, /grant execute on function public\.confirm_payment\(uuid,text,text,integer,boolean,jsonb,text\) to service_role/);
  assert.match(storefrontSql, /revoke all on function public\.confirm_payment\(uuid,text,text,integer,boolean,jsonb,text\) from public, anon, authenticated/);
  assert.match(util, /crypto\.subtle\.sign\("HMAC"/);
  assert.match(util, /diff \|= \(a\.charCodeAt\(i\) \|\| 0\) \^ \(b\.charCodeAt\(i\) \|\| 0\)/);
  assert.match(util, /const key = Deno\.env\.get\("SUPABASE_SERVICE_ROLE_KEY"\)/);
});
test('reference HMAC math: checkout signature = HMAC_SHA256(order_id + "|" + payment_id, key_secret)', () => {
  const hmacHex = (secret, message) => crypto.createHmac('sha256', secret).update(message).digest('hex');
  const secret = 'test_key_secret_not_real';
  const expected = hmacHex(secret, 'order_TESTORDER123|pay_TESTPAY456');
  const computed = crypto.createHmac('sha256', Buffer.from(secret, 'utf8')).update(Buffer.from('order_TESTORDER123|pay_TESTPAY456', 'utf8')).digest('hex');
  assert.equal(computed, expected);
  // different secret / payment id / tampered signature must not match
  assert.notEqual(expected, hmacHex(secret, 'order_TESTORDER123|pay_OTHER'));
  assert.notEqual(expected, hmacHex('wrong_secret', 'order_TESTORDER123|pay_TESTPAY456'));
  // constant-time compare equivalent (same logic as safeEqual in _shared/util.ts)
  const safeEqual = (a, b) => {
    const len = Math.max(a.length, b.length);
    let diff = a.length ^ b.length;
    for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    return diff === 0;
  };
  assert.equal(safeEqual(expected, computed), true);
  assert.equal(safeEqual(expected, computed.slice(0, -1) + (computed.endsWith('a') ? 'b' : 'a')), false);
  assert.equal(safeEqual(expected, computed + '0'), false);
});

test('reference HMAC math: webhook signature covers the raw request body, not re-serialised JSON', () => {
  const hmacHex = (secret, message) => crypto.createHmac('sha256', secret).update(message).digest('hex');
  const raw = '{\n  "entity": "event",\n  "event": "payment.captured",\n  "payload": { "payment": { "entity": { "id": "pay_1", "order_id": "order_1", "amount": 99900 } } }\n}';
  const pretty = JSON.parse(raw);
  const reserialised = JSON.stringify(pretty);
  const secret = 'whsec_test_not_real';
  const headerSig = hmacHex(secret, raw);
  assert.equal(headerSig, crypto.createHmac('sha256', secret).update(Buffer.from(raw, 'utf8')).digest('hex'));
  assert.notEqual(headerSig, hmacHex(secret, reserialised), 'verifying a re-serialised body would break real webhooks');
  // A signature produced for a different event body must fail
  assert.notEqual(headerSig, hmacHex(secret, raw.replace('99900', '1')));
});


test('failed Razorpay sessions have a UPI safety grace period before order cancellation', () => {
  const migration = read('supabase/migrations/202612290002_razorpay_failed_session_expiry.sql');
  assert.match(migration, /failure_observed_at/);
  assert.match(migration, /make_interval\(secs => p_grace_seconds\)/);
  assert.match(migration, /private\.apply_order_status/);
  assert.match(migration, /'Cancelled'/);
  assert.match(migration, /stock_reserved = false/);
  assert.match(migration, /cron\.schedule/);
  assert.match(migration, /payment_failure_pending/);
});

test('failed-session expiry uses the inventory schema supported cancellation reason', () => {
  const original = read('supabase/migrations/202612290002_razorpay_failed_session_expiry.sql');
  const repair = read('supabase/migrations/202612290003_fix_failed_session_inventory_release.sql');
  assert.match(original, /'order_cancelled',\s*true/);
  assert.match(repair, /'order_cancelled',\s*true/);
  assert.doesNotMatch(repair, /'payment_failed'/);
  assert.match(repair, /GRANT EXECUTE ON FUNCTION public\.finalize_failed_payment_sessions\(integer\)/);
});

test('checkout keeps cart until payment is confirmed and removes only purchased quantities', () => {
  const store = read('js/prod/store.js');
  const checkout = read('js/prod/pages/checkout.js');
  const pay = read('js/prod/pay.js');
  assert.match(store, /rememberOrderCart/);
  assert.match(store, /completeOrderCart/);
  assert.match(store, /forgetOrderCart/);
  assert.match(store, /getActiveOrderCart/);
  assert.match(store, /_reconcileOrderCartSnapshots/);
  assert.match(store, /Do not sync while an order is unresolved/);
  assert.match(checkout, /Store\.rememberOrderCart\(res\.order_id, cartSnapshot, res\.guest_token\)/);
  assert.match(checkout, /Never create a second ASH order while a previous payment is unresolved/);
  assert.match(checkout, /Store\.completeOrderCart\(state\.order\.id\)/);
  assert.doesNotMatch(checkout, /Store\.cart = \[\]/);
  assert.match(pay, /retry: \{ enabled: false \}/);
  assert.match(pay, /status: 'pending', message: desc/);
  const orderPage = read('js/prod/pages/order-confirmation.js');
  assert.doesNotMatch(orderPage, /data-pay-live|payWithRazorpay/);
  assert.match(orderPage, /This order cannot be paid again from this page/);
});


test('late captures create an owner review and never trigger an automatic refund', () => {
  const src = fn('razorpay-webhook');
  const migration = read('supabase/migrations/202612310001_manual_refund_reconciliation.sql');
  assert.match(src, /eventType === "payment\.authorized"/);
  assert.match(src, /reservationExpired/);
  assert.match(src, /record_late_payment_capture/);
  assert.match(src, /late_authorization_not_captured/);
  assert.match(src, /PAYMENT_CAPTURE_NOT_CONFIRMED/);
  assert.doesNotMatch(src, /provider_auto_refund_expected/);
  assert.doesNotMatch(src, /X-Refund-Idempotency/);
  assert.doesNotMatch(src, /payments\/\$\{encodeURIComponent\(paymentId\)\}\/refund/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.late_payment_reviews/);
  assert.match(migration, /pending_review/);
  assert.match(migration, /signature_verified = coalesce\(\(p_summary -> 'signature_verified'\)/);
  assert.match(migration, /admin_resolve_late_payment_review/);
  assert.match(migration, /stock_reserved = true/);
});

test('manual Razorpay refunds reconcile provider state and cumulative partial refunds', () => {
  const src = fn('razorpay-webhook');
  const migration = read('supabase/migrations/202612310001_manual_refund_reconciliation.sql');
  assert.match(src, /eventType === "refund\.created"/);
  assert.match(src, /eventType === "refund\.processed"/);
  assert.match(src, /eventType === "refund\.failed"/);
  assert.match(src, /apiGetRefund/);
  assert.match(src, /reconcile_razorpay_refund/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.order_refunds/);
  assert.match(migration, /status IN \('approved', 'pending', 'processed', 'failed'\)/);
  assert.match(migration, /v_total_refunded/);
  assert.match(migration, /partially_refunded/);
  assert.match(migration, /REFUND_PROVIDER_CONFIRMATION_REQUIRED/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.admin_mark_refund/);
});

test('payment.failed webhooks re-fetch current Razorpay state before failing an order', () => {
  const src = fn('razorpay-webhook');
  const start = src.indexOf('eventType === "payment.failed"');
  const end = src.indexOf('eventType === "refund.created"', start);
  const branch = src.slice(start, end);
  assert.ok(start > 0 && end > start);
  assert.match(branch, /apiGetPayment\(paymentId\)/);
  assert.match(branch, /current\.status === "failed"/);
  assert.match(branch, /current\.status === "captured"/);
  assert.match(branch, /stale_failure_event_ignored/);
});


test('only the super_admin store owner can approve/link refunds or resolve late captures', () => {
  const migration = read('supabase/migrations/202612310001_manual_refund_reconciliation.sql');
  assert.match(migration, /CREATE OR REPLACE FUNCTION private\\.is_store_owner\\([\\s\\S]*?role::text = 'super_admin'/i);
  for (const name of ['admin_approve_manual_refund', 'admin_resolve_late_payment_review', 'admin_link_manual_refund']) {
    const start = migration.indexOf('CREATE OR REPLACE FUNCTION public.' + name + '(');
    const end = migration.indexOf('$function$;', start);
    assert.ok(start >= 0 && end > start, name + ' function body must exist');
    assert.match(migration.slice(start, end), /NOT private\\.is_store_owner\\(\\)/, name + ' must be owner-only');
  }
  const creationSql = read('supabase/migrations/202612310002_razorpay_order_creation_idempotency.sql');
  const resetStart = creationSql.indexOf('CREATE OR REPLACE FUNCTION public.admin_reset_razorpay_order_creation(');
  const resetEnd = creationSql.indexOf('$function$;', resetStart);
  assert.ok(resetStart >= 0 && resetEnd > resetStart, 'payment creation reset function must exist');
  assert.match(creationSql.slice(resetStart, resetEnd), /NOT private\\.is_store_owner\\(\\)/,
    'ambiguous payment lock reset must be owner-only');

  assert.match(migration, /REVOKE ALL ON FUNCTION public\.admin_approve_manual_refund\(uuid, integer, text\)[\s\S]*?FROM PUBLIC, anon, authenticated, service_role/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_approve_manual_refund\(uuid, integer, text\)[\s\S]*?TO authenticated/i);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.admin_resolve_late_payment_review\(uuid, text, integer, text\)[\s\S]*?FROM PUBLIC, anon, authenticated, service_role/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_resolve_late_payment_review\(uuid, text, integer, text\)[\s\S]*?TO authenticated/i);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.record_late_payment_capture\(uuid, text, text, integer, text, jsonb\)[\s\S]*?FROM PUBLIC, anon, authenticated, service_role/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.record_late_payment_capture\(uuid, text, text, integer, text, jsonb\)[\s\S]*?TO service_role/i);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.reconcile_razorpay_refund\(text, text, integer, text, text, jsonb\)[\s\S]*?FROM PUBLIC, anon, authenticated, service_role/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.reconcile_razorpay_refund\(text, text, integer, text, text, jsonb\)[\s\S]*?TO service_role/i);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.admin_link_manual_refund\([\s\S]*?p_refund_record_id uuid,[\s\S]*?p_provider_refund_id text/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.admin_link_manual_refund\(uuid, text\)[\s\S]*?FROM PUBLIC, anon, authenticated, service_role/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_link_manual_refund\(uuid, text\)[\s\S]*?TO authenticated/i);
  assert.match(migration, /Never infer approval from an equal amount/);
  const backend = read('js/prod/backend-live.js');
  assert.match(backend, /rpcCall\('admin_link_manual_refund'/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.confirm_payment\(/);
  assert.match(migration, /o\.payment_status IN \('paid', 'partially_refunded', 'refunded'\)/);
  assert.match(migration, /already_processed/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.confirm_payment\(uuid, text, text, integer, boolean, jsonb, text\)[\s\S]*?TO service_role/i);
  assert.match(migration, /REFUND_PROVIDER_CONFIRMATION_REQUIRED/);
  assert.match(migration, /admin_update_order_status[\s\S]*?REFUND_PROVIDER_CONFIRMATION_REQUIRED/);
});

test('pending checkout verification never falls back to retry pay after the fast polling window', () => {
  const page = read('js/prod/pages/order-confirmation.js');
  const poll = page.slice(page.indexOf('function scheduleVerificationPoll'), page.indexOf('async function load'));
  assert.match(poll, /const interval = Date\.now\(\) < verifyUntil \? 2500 : 15000/);
  assert.doesNotMatch(poll, /verifyRequested = false/);
  assert.match(page, /Do not start another payment for this order/);
});


test('refund webhook safely binds out-of-order Razorpay payment and isolates provider rows', () => {
  const src = fn('razorpay-webhook');
  const migration = read('supabase/migrations/202612310001_manual_refund_reconciliation.sql');

  assert.ok((src.match(/\.eq\("provider", "razorpay"\)/g) || []).length >= 3,
    'capture, failure and refund lookups must all be scoped to Razorpay');
  assert.match(src, /bind_razorpay_refund_payment/);
  assert.ok(src.includes('p_payment_total_paise: Number(currentPayment.amount)'));
  assert.match(src, /!\["captured", "refunded"\]\.includes\(currentPayment\.status\)/);
  assert.doesNotMatch(src, /allowProviderRefunded/);
  assert.match(src, /payment = await apiGetPayment\(paymentId\)/,
    'provider status must be re-fetched after capture instead of trusting the POST response');
  assert.match(src, /PAYMENT_CAPTURE_NOT_CONFIRMED/);
  assert.doesNotMatch(src, /provider_auto_refund_expected/);
  const helper = src.slice(src.indexOf('const reconcileCapturedPayment'), src.indexOf('if (eventType === "payment.captured"'));
  assert.match(helper, /!paymentAlreadySettled/);
  assert.match(helper, /expiredAfterCapture =\s*latest && !latestPaymentAlreadySettled/);
  assert.match(src, /PAYMENT_CAPTURE_NOT_CONFIRMED/);
  assert.doesNotMatch(src, /provider_auto_refund_expected/);
  const refundStart = src.indexOf('eventType === "refund.created"');
  const refundBranch = src.slice(refundStart);
  assert.ok(refundBranch.indexOf('bind_razorpay_refund_payment') < refundBranch.indexOf('reconcile_razorpay_refund'),
    'the payment ID must be bound before the refund ledger is reconciled');
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.bind_razorpay_refund_payment/);
  assert.ok(migration.includes('GRANT EXECUTE ON FUNCTION public.bind_razorpay_refund_payment(uuid, text, text, integer, text, text)'));
  const binderStart = migration.indexOf('CREATE OR REPLACE FUNCTION public.bind_razorpay_refund_payment(');
  const binderEnd = migration.indexOf('$function$;', binderStart) + '$function$;'.length;
  const binder = migration.slice(binderStart, binderEnd);
  assert.match(binder, /p_provider_status text/);
  assert.match(binder, /record_late_payment_capture/);
  assert.match(binder, /confirm_payment/);
  assert.match(binder, /p_provider_status IS NULL/);
  assert.match(migration, /provider = 'razorpay'/);
});

test('manual refund migration is structurally complete and transaction-safe', () => {
  const migration = read('supabase/migrations/202612310001_manual_refund_reconciliation.sql');
  assert.equal((migration.match(/^\s*BEGIN;\s*$/gim) || []).length, 1);
  assert.equal((migration.match(/^\s*COMMIT;\s*$/gim) || []).length, 1);
  assert.match(migration, /COMMIT;\s*$/);
  assert.equal((migration.match(/\$function\$/g) || []).length % 2, 0,
    'PL/pgSQL function dollar-quote delimiters must be balanced');
  assert.equal((migration.match(/CREATE OR REPLACE FUNCTION public\.admin_link_manual_refund/g) || []).length, 1);
  assert.ok(migration.includes("IF v_refund_id !~ '^rfnd_[A-Za-z0-9]+$'\n     OR char_length(v_refund_id) > 100 THEN"));
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.fail_payment\([\s\S]*?provider = 'razorpay'/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.reconcile_razorpay_refund/);
  assert.match(migration, /Razorpay confirmed a full refund before dispatch/);
  assert.match(migration, /status <> 'resolved'/);
  assert.match(migration, /Use the common lock order: order, payment, then review/);
  assert.doesNotMatch(migration.slice(migration.indexOf('COMMIT;')), /OR char_length\(v_refund_id\)/,
    'no SQL fragment may remain after transaction commit');
});

test('payment failure and capture RPCs remain provider-scoped and never overwrite captured revenue', () => {
  const migration = read('supabase/migrations/202612310001_manual_refund_reconciliation.sql');
  const webhook = fn('razorpay-webhook');
  const failStart = migration.indexOf('CREATE OR REPLACE FUNCTION public.fail_payment(');
  const failEnd = migration.indexOf('$function$;', failStart) + '$function$;'.length;
  const failBody = migration.slice(failStart, failEnd);
  assert.ok(failStart >= 0 && failEnd > failStart);
  assert.match(failBody, /provider = 'razorpay'/);
  assert.match(failBody, /status IN \('created', 'authorized', 'failed'\)/);
  assert.match(failBody, /failure_observed_at/);
  assert.match(failBody, /p\.provider_payment_id <> p_payment_id/);
  assert.match(failBody, /stale_payment_attempt_ignored/);
  const failedBranch = webhook.slice(webhook.indexOf('eventType === "payment.failed"'), webhook.indexOf('eventType === "refund.created"'));
  assert.match(failedBranch, /attempt\.provider_payment_id !== paymentId/);
  assert.match(failedBranch, /stale_payment_attempt_ignored/);
  assert.match(failBody, /provider, provider_order_id/);
  assert.ok(migration.includes('GRANT EXECUTE ON FUNCTION public.fail_payment(uuid, text, text, text)'));
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.fail_payment\(uuid, text, text, text\)[\s\S]*?TO service_role/i);

  const confirmStart = migration.indexOf('CREATE OR REPLACE FUNCTION public.confirm_payment(');
  const confirmEnd = migration.indexOf('$function$;', confirmStart) + '$function$;'.length;
  const confirmBody = migration.slice(confirmStart, confirmEnd);
  assert.match(confirmBody, /provider = 'razorpay'/);
  assert.match(confirmBody, /p\.provider_payment_id IS NOT NULL/);
  assert.match(confirmBody, /PAYMENT_ID_ALREADY_BOUND/);
  assert.match(confirmBody, /amount_paise = o\.total_paise/);
});

test('Razorpay refund webhooks only read provider refunds; ASH never auto-initiates refunds', () => {
  const src = fn('razorpay-webhook');
  const refundLookup = src.slice(src.indexOf('const apiGetRefund'), src.indexOf('const reconcileCapturedPayment'));
  assert.match(refundLookup, /\/v1\/refunds\/\$\{encodeURIComponent\(refundId\)\}/);
  assert.doesNotMatch(refundLookup, /method:\s*"POST"/);
  assert.equal((src.match(/\/v1\/refunds\//g) || []).length, 1,
    'the webhook may fetch a refund but must not create one');
});

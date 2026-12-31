# Active Supabase migrations

Only timestamped, additive migrations belong in this directory.

The old numbered files are intentionally kept in `../bootstrap-reference/`.
They describe a clean-room schema that does not match the existing ASH project and
must not be applied to it. Do not add them back here or run them through the SQL Editor.

Apply the active migrations in timestamp order after reviewing
`../EXISTING_PROJECT_PREFLIGHT.sql` and `../EXISTING_PROJECT_MIGRATION_CHECK.sql`:

1. `202612210001_existing_supabase_compat.sql`: compatibility columns, indexes,
   order notes and admin activity support.
2. `202612210002_existing_storefront_rpcs.sql`: inventory synchronization,
   checkout/order RPCs, admin reporting/inventory RPCs and reservation/payment logic.
3. `202612210003_existing_schema_repair.sql`: idempotent repair of catalogue
   aliases and admin support objects, covering partially applied/out-of-order
   manual SQL execution.
4. `202612220001_site_settings_key_compat.sql`: restores the canonical dotted
   settings-key format used by Admin (for example, `home.hero`) while preserving
   any legacy keys already stored in the live settings table.
5. `202612270001_product_departments.sql`: adds the Male, Female and Kids product
   department catalogue support.
6. `202612290001_razorpay_webhook_atomic_claim.sql`: adds atomic webhook event
   claiming, processing leases, fenced completion/failure transitions, and
   retryable failure state for Razorpay webhook deliveries.
7. `202612290002_razorpay_failed_session_expiry.sql`: records server-reported
   failures, expires failed payment sessions after a UPI safety grace period,
   restores reserved inventory/coupons, and handles late captured-payment refunds.
8. `202612290003_fix_failed_session_inventory_release.sql`: corrects failed-session
   expiry to use the supported `order_cancelled` inventory reason, recording the
   restored stock as a release movement.
9. `202612300001_razorpay_checkout_timeout_alignment.sql`: runs abandoned
   reservation cleanup every minute so unpaid sessions are marked failed promptly
   after the server-side checkout deadline.
10. `202612310001_manual_refund_reconciliation.sql`: adds owner-approved manual
    refund records, provider-confirmed partial/full refund reconciliation, and
    late-captured payment review with an explicit fulfil/refund decision.
11. `202612310002_razorpay_order_creation_idempotency.sql`: serializes Razorpay
    order creation for each ASH order, persists provider order IDs transactionally,
    and fails closed when a provider/network outcome is ambiguous; a stale claim can be
    released only by an owner after checking the Razorpay Dashboard.

The first three compatibility migrations were applied to the existing Supabase
project. The fourth migration is the homepage settings compatibility repair;
the fifth migration adds product departments; the sixth migration adds atomic
Razorpay webhook processing; the seventh migration adds failed-session expiry and
late-payment handling; the eighth migration fixes its inventory-release reason, and the ninth migration
aligns reservation cleanup frequency with the shortened checkout timeout. Apply any not-yet-applied migration to the
existing Supabase project in timestamp order. A successful Vercel build does not
apply SQL migrations or validate live PostgreSQL/RLS/RPC/payment behaviour.
The tenth and eleventh migrations add manual refund reconciliation and idempotent provider-order creation. Apply any not-yet-applied migration to the existing Supabase project in timestamp order only after review. Keep these changes isolated until the relevant live tests pass.

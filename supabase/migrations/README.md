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

These migrations have not been executed against the live project. A successful
Vercel build does not validate PostgreSQL compilation, RLS, RPC behaviour or
Razorpay. Keep the PR draft until the read-only migration check and live test-mode
checks are complete.

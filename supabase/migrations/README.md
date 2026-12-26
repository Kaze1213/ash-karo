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

The first three compatibility migrations were applied to the existing Supabase
project. The fourth migration is new and must be applied to that same project
before the homepage Hero settings can be saved. A successful Vercel build does
not apply SQL migrations or validate live PostgreSQL/RLS/RPC/payment behaviour.
Keep the PR draft until this new migration and the relevant live save test pass.

-- READ ONLY: verify the six historical migration effects before repairing
-- Supabase migration history. This query performs no DDL, DML, grants, or cron changes.
--
-- It checks the database objects and key function/permission fingerprints that
-- those migration versions were meant to install. A "repair_ready" result means
-- these semantic fingerprints were observed; it is not a byte-for-byte comparison
-- of historical SQL files. Review any failed check before using migration repair.
--
-- Run in the EXISTING ASH Production project's Supabase SQL Editor.
WITH
expected_legacy_versions(version) AS (
  VALUES
    ('202612220001'),
    ('202612270001'),
    ('202612290001'),
    ('202612290002'),
    ('202612290003'),
    ('202612300001')
),
required_webhook_columns(column_name, data_type, is_nullable, default_marker) AS (
  VALUES
    ('processing_status', 'text', 'NO', 'processed'),
    ('attempt_count', 'integer', 'NO', '0'),
    ('claim_token', 'uuid', 'YES', NULL),
    ('processing_started_at', 'timestamp with time zone', 'YES', NULL),
    ('next_retry_at', 'timestamp with time zone', 'YES', NULL),
    ('last_error', 'text', 'YES', NULL)
),
webhook_column_checks AS (
  SELECT r.column_name,
         EXISTS (
           SELECT 1
           FROM information_schema.columns c
           WHERE c.table_schema = 'public'
             AND c.table_name = 'webhook_events'
             AND c.column_name = r.column_name
             AND c.data_type = r.data_type
             AND c.is_nullable = r.is_nullable
             AND (
               r.default_marker IS NULL
               OR lower(coalesce(c.column_default, '')) LIKE '%' || lower(r.default_marker) || '%'
             )
         ) AS ok
  FROM required_webhook_columns r
),
function_inventory AS (
  SELECT p.oid,
         n.nspname,
         p.proname,
         oidvectortypes(p.proargtypes) AS arg_types,
         lower(p.prosrc) AS source,
         p.prosecdef
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'private')
),
checks(version, component, ok, observed) AS (
  SELECT
    '202612220001',
    'site_settings_key_check',
    EXISTS (
      SELECT 1
      FROM pg_constraint c
      WHERE c.conrelid = 'public.site_settings'::regclass
        AND c.conname = 'site_settings_key_check'
        AND c.contype = 'c'
        AND c.convalidated
        AND position('key ~' IN lower(pg_get_constraintdef(c.oid))) > 0
        AND position('any' IN lower(pg_get_constraintdef(c.oid))) > 0
        AND position('a-z0-9_.' IN lower(pg_get_constraintdef(c.oid))) > 0
        AND coalesce(obj_description(c.oid, 'pg_constraint'), '') ILIKE '%preserving keys%'
    ),
    jsonb_build_object(
      'constraint', (
        SELECT pg_get_constraintdef(c.oid)
        FROM pg_constraint c
        WHERE c.conrelid = 'public.site_settings'::regclass
          AND c.conname = 'site_settings_key_check'
      ),
      'comment', (
        SELECT obj_description(c.oid, 'pg_constraint')
        FROM pg_constraint c
        WHERE c.conrelid = 'public.site_settings'::regclass
          AND c.conname = 'site_settings_key_check'
      )
    )

  UNION ALL

  SELECT
    '202612270001',
    'products.department column, constraint, index and admin RPCs',
    (
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'products'
          AND column_name = 'department' AND data_type = 'text'
          AND is_nullable = 'NO'
          AND lower(coalesce(column_default, '')) LIKE '%male%'
      )
      AND EXISTS (
        SELECT 1 FROM pg_constraint c
        WHERE c.conrelid = 'public.products'::regclass
          AND c.conname = 'products_department_check'
          AND c.convalidated
          AND position('male' IN lower(pg_get_constraintdef(c.oid))) > 0
          AND position('female' IN lower(pg_get_constraintdef(c.oid))) > 0
          AND position('kids' IN lower(pg_get_constraintdef(c.oid))) > 0
      )
      AND EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'products'
          AND indexname = 'products_department_status_created_idx'
          AND position('department' IN lower(indexdef)) > 0
          AND position('status' IN lower(indexdef)) > 0
          AND position('created_at' IN lower(indexdef)) > 0
      )
      AND EXISTS (
        SELECT 1 FROM function_inventory f
        WHERE f.nspname = 'public' AND f.proname = 'admin_duplicate_product'
          AND f.arg_types = 'uuid' AND f.prosecdef
          AND position('p.department' IN f.source) > 0
          AND has_function_privilege('authenticated', f.oid, 'EXECUTE')
          AND NOT has_function_privilege('anon', f.oid, 'EXECUTE')
      )
      AND EXISTS (
        SELECT 1 FROM function_inventory f
        WHERE f.nspname = 'public' AND f.proname = 'admin_save_catalogue_product'
          AND f.arg_types = 'jsonb, jsonb, jsonb' AND f.prosecdef
          AND position('v_department' IN f.source) > 0
          AND position('male' IN f.source) > 0
          AND position('female' IN f.source) > 0
          AND position('kids' IN f.source) > 0
          AND has_function_privilege('authenticated', f.oid, 'EXECUTE')
          AND NOT has_function_privilege('anon', f.oid, 'EXECUTE')
      )
    ),
    jsonb_build_object(
      'department_column', (
        SELECT jsonb_build_object('data_type', data_type, 'is_nullable', is_nullable, 'default', column_default)
        FROM information_schema.columns
        WHERE table_schema='public' AND table_name='products' AND column_name='department'
      ),
      'department_constraint', (
        SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c
        WHERE c.conrelid='public.products'::regclass AND c.conname='products_department_check'
      ),
      'department_index', (
        SELECT indexdef FROM pg_indexes
        WHERE schemaname='public' AND tablename='products'
          AND indexname='products_department_status_created_idx'
      ),
      'admin_duplicate_product_exists', to_regprocedure('public.admin_duplicate_product(uuid)') IS NOT NULL,
      'admin_save_catalogue_product_exists', to_regprocedure('public.admin_save_catalogue_product(jsonb,jsonb,jsonb)') IS NOT NULL
    )

  UNION ALL

  SELECT
    '202612290001',
    'webhook_events lease columns, constraints, index, RPC bodies and grants',
    (
      (SELECT bool_and(ok) FROM webhook_column_checks)
      AND EXISTS (
        SELECT 1 FROM pg_constraint c
        WHERE c.conrelid='public.webhook_events'::regclass
          AND c.conname='webhook_events_processing_status_check'
          AND c.convalidated
          AND position('processing' IN lower(pg_get_constraintdef(c.oid))) > 0
          AND position('processed' IN lower(pg_get_constraintdef(c.oid))) > 0
          AND position('failed' IN lower(pg_get_constraintdef(c.oid))) > 0
      )
      AND EXISTS (
        SELECT 1 FROM pg_constraint c
        WHERE c.conrelid='public.webhook_events'::regclass
          AND c.conname='webhook_events_attempt_count_check'
          AND c.convalidated
          AND position('attempt_count' IN lower(pg_get_constraintdef(c.oid))) > 0
          AND position('0' IN pg_get_constraintdef(c.oid)) > 0
      )
      AND EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname='public' AND tablename='webhook_events'
          AND indexname='webhook_events_processing_recovery_idx'
          AND position('processing_status' IN lower(indexdef)) > 0
          AND position('processing_started_at' IN lower(indexdef)) > 0
      )
      AND EXISTS (
        SELECT 1 FROM function_inventory f
        WHERE f.nspname='public' AND f.proname='claim_razorpay_webhook_event'
          AND f.arg_types='text, text, uuid, integer' AND f.prosecdef
          AND position('on conflict (id) do update' IN f.source) > 0
          AND position('claim_token' IN f.source) > 0
          AND position('processing_started_at' IN f.source) > 0
          AND position('next_retry_at' IN f.source) > 0
          AND has_function_privilege('service_role', f.oid, 'EXECUTE')
          AND NOT has_function_privilege('anon', f.oid, 'EXECUTE')
          AND NOT has_function_privilege('authenticated', f.oid, 'EXECUTE')
      )
      AND EXISTS (
        SELECT 1 FROM function_inventory f
        WHERE f.nspname='public' AND f.proname='complete_razorpay_webhook_event'
          AND f.arg_types='text, uuid' AND f.prosecdef
          AND position('processing_status' IN f.source) > 0
          AND position('claim_token = p_claim_token' IN f.source) > 0
          AND has_function_privilege('service_role', f.oid, 'EXECUTE')
          AND NOT has_function_privilege('anon', f.oid, 'EXECUTE')
          AND NOT has_function_privilege('authenticated', f.oid, 'EXECUTE')
      )
      AND EXISTS (
        SELECT 1 FROM function_inventory f
        WHERE f.nspname='public' AND f.proname='fail_razorpay_webhook_event'
          AND f.arg_types='text, uuid, text' AND f.prosecdef
          AND position('processing_status' IN f.source) > 0
          AND position('claim_token = p_claim_token' IN f.source) > 0
          AND position('last_error' IN f.source) > 0
          AND has_function_privilege('service_role', f.oid, 'EXECUTE')
          AND NOT has_function_privilege('anon', f.oid, 'EXECUTE')
          AND NOT has_function_privilege('authenticated', f.oid, 'EXECUTE')
      )
    ),
    jsonb_build_object(
      'webhook_columns', (SELECT jsonb_agg(jsonb_build_object('column', column_name, 'ok', ok) ORDER BY column_name) FROM webhook_column_checks),
      'claim_function_exists', to_regprocedure('public.claim_razorpay_webhook_event(text,text,uuid,integer)') IS NOT NULL,
      'complete_function_exists', to_regprocedure('public.complete_razorpay_webhook_event(text,uuid)') IS NOT NULL,
      'fail_function_exists', to_regprocedure('public.fail_razorpay_webhook_event(text,uuid,text)') IS NOT NULL
    )

  UNION ALL

  SELECT
    '202612290002',
    'payment failure grace period, order projection and late-refund legacy RPC',
    (
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='payments'
          AND column_name='failure_observed_at'
          AND data_type='timestamp with time zone'
      )
      AND EXISTS (
        SELECT 1 FROM function_inventory f
        WHERE f.nspname='public' AND f.proname='fail_payment'
          AND f.arg_types='uuid, text, text, text' AND f.prosecdef
          AND position('failure_observed_at' IN f.source) > 0
          AND position('provider_order_id' IN f.source) > 0
      )
      AND EXISTS (
        SELECT 1 FROM function_inventory f
        WHERE f.nspname='public' AND f.proname='get_order'
          AND f.arg_types='uuid, uuid' AND f.prosecdef
          AND position('reservation_expires_at' IN f.source) > 0
          AND position('payment_failure_pending' IN f.source) > 0
          AND position('failure_observed_at' IN f.source) > 0
      )
      AND EXISTS (
        SELECT 1 FROM function_inventory f
        WHERE f.nspname='public' AND f.proname='record_late_payment_refund'
          AND f.arg_types='uuid, text, text, text, integer' AND f.prosecdef
          AND position('refund_reference' IN f.source) > 0
          AND position('payment_status' IN f.source) > 0
          AND has_function_privilege('service_role', f.oid, 'EXECUTE')
          AND NOT has_function_privilege('anon', f.oid, 'EXECUTE')
          AND NOT has_function_privilege('authenticated', f.oid, 'EXECUTE')
      )
      AND EXISTS (
        SELECT 1 FROM cron.job
        WHERE jobname='ash-finalize-failed-payment-sessions'
          AND active
          AND schedule='* * * * *'
          AND replace(replace(lower(command), ' ', ''), E'\n', '') LIKE '%finalize_failed_payment_sessions(120)%'
      )
    ),
    jsonb_build_object(
      'failure_observed_at', (
        SELECT jsonb_build_object('data_type',data_type,'is_nullable',is_nullable)
        FROM information_schema.columns
        WHERE table_schema='public' AND table_name='payments' AND column_name='failure_observed_at'
      ),
      'fail_payment_exists', to_regprocedure('public.fail_payment(uuid,text,text,text)') IS NOT NULL,
      'get_order_exists', to_regprocedure('public.get_order(uuid,uuid)') IS NOT NULL,
      'record_late_payment_refund_exists', to_regprocedure('public.record_late_payment_refund(uuid,text,text,text,integer)') IS NOT NULL,
      'expiry_cron', (
        SELECT jsonb_agg(jsonb_build_object('jobname',jobname,'schedule',schedule,'active',active,'command',command))
        FROM cron.job WHERE jobname='ash-finalize-failed-payment-sessions'
      )
    )

  UNION ALL

  SELECT
    '202612290003',
    'final failed-session expiry body uses supported order_cancelled inventory reason',
    EXISTS (
      SELECT 1 FROM function_inventory f
      WHERE f.nspname='public' AND f.proname='finalize_failed_payment_sessions'
        AND f.arg_types='integer' AND f.prosecdef
        AND position('order_cancelled' IN f.source) > 0
        AND position('failure_observed_at' IN f.source) > 0
        AND position('skip locked' IN f.source) > 0
        AND has_function_privilege('service_role', f.oid, 'EXECUTE')
        AND NOT has_function_privilege('anon', f.oid, 'EXECUTE')
        AND NOT has_function_privilege('authenticated', f.oid, 'EXECUTE')
    ),
    jsonb_build_object(
      'finalize_function_exists', to_regprocedure('public.finalize_failed_payment_sessions(integer)') IS NOT NULL,
      'uses_order_cancelled', EXISTS (
        SELECT 1 FROM function_inventory f
        WHERE f.nspname='public' AND f.proname='finalize_failed_payment_sessions'
          AND f.arg_types='integer' AND position('order_cancelled' IN f.source)>0
      )
    )

  UNION ALL

  SELECT
    '202612300001',
    'five-minute reservation setting and one-minute cleanup cron',
    (
      EXISTS (
        SELECT 1 FROM public.site_settings
        WHERE key='shipping.reservation_minutes'
          AND value #>> '{}' = '5'
          AND is_public = false
      )
      AND EXISTS (
        SELECT 1 FROM cron.job
        WHERE jobname='ash-cleanup-reservations'
          AND active
          AND schedule='* * * * *'
          AND replace(replace(lower(command), ' ', ''), E'\n', '') LIKE '%release_expired_reservations()%'
      )
    ),
    jsonb_build_object(
      'reservation_setting', (
        SELECT jsonb_build_object('value',value,'is_public',is_public)
        FROM public.site_settings WHERE key='shipping.reservation_minutes'
      ),
      'cleanup_cron', (
        SELECT jsonb_agg(jsonb_build_object('jobname',jobname,'schedule',schedule,'active',active,'command',command))
        FROM cron.job WHERE jobname='ash-cleanup-reservations'
      )
    )
),
ledger AS (
  SELECT version, name
  FROM supabase_migrations.schema_migrations
)
SELECT jsonb_pretty(jsonb_build_object(
  'report_type', 'READ_ONLY_MIGRATION_HISTORY_AUDIT',
  'legacy_versions', (
    SELECT jsonb_agg(jsonb_build_object(
      'version', e.version,
      'present_in_remote_ledger', EXISTS (SELECT 1 FROM ledger l WHERE l.version=e.version)
    ) ORDER BY e.version)
    FROM expected_legacy_versions e
  ),
  'checks', (
    SELECT jsonb_agg(jsonb_build_object(
      'version', version,
      'component', component,
      'ok', ok,
      'observed', observed
    ) ORDER BY version)
    FROM checks
  ),
  'all_six_historical_effects_verified', (SELECT bool_and(ok) FROM checks),
  'all_six_versions_absent_from_remote_ledger', (
    SELECT bool_and(NOT EXISTS (SELECT 1 FROM ledger l WHERE l.version=e.version))
    FROM expected_legacy_versions e
  ),
  'candidate_for_manual_history_reconciliation_review', (
    (SELECT bool_and(ok) FROM checks)
    AND (
      SELECT bool_and(NOT EXISTS (SELECT 1 FROM ledger l WHERE l.version=e.version))
      FROM expected_legacy_versions e
    )
  ),
  'new_payment_work_still_pending', jsonb_build_object(
    'order_refunds_table_missing', to_regclass('public.order_refunds') IS NULL,
    'late_payment_reviews_table_missing', to_regclass('public.late_payment_reviews') IS NULL,
    'razorpay_order_creation_claims_table_missing', to_regclass('public.razorpay_order_creation_claims') IS NULL,
    'legacy_admin_mark_refund_still_callable_by_anon', coalesce(has_function_privilege('anon','public.admin_mark_refund(uuid,integer,text,text)','EXECUTE'), false),
    'legacy_admin_mark_refund_still_callable_by_authenticated', coalesce(has_function_privilege('authenticated','public.admin_mark_refund(uuid,integer,text,text)','EXECUTE'), false)
  ),
  'warning', 'Read-only semantic fingerprints only, not byte-for-byte proof. This report never authorizes migration repair by itself; review the complete output before any history change.'
)) AS ash_migration_history_audit;

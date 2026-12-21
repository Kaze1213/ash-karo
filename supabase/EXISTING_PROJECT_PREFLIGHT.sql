-- READ ONLY. Run this once in Supabase SQL Editor for the existing ASH project.
-- It does not change tables, rows, policies, functions, buckets or migration history.
with
target_tables as (
  select unnest(array[
    'addresses','audit_log','cart_items','carts','categories','coupon_redemptions','coupons',
    'inventory','inventory_movements','order_items','order_status_history','order_notes',
    'orders','payments','product_images','product_variants','products','profiles',
    'site_settings','store_admins','store_settings','user_roles','webhook_events',
    'wishlist_items','wishlists','admin_activity_logs'
  ]) as table_name
),
column_report as (
  select c.table_name,
         jsonb_agg(jsonb_build_object(
           'column', c.column_name, 'type', c.data_type, 'udt', c.udt_name,
           'nullable', c.is_nullable, 'default', c.column_default
         ) order by c.ordinal_position) as columns
  from information_schema.columns c
  join target_tables t on t.table_name = c.table_name
  where c.table_schema = 'public'
  group by c.table_name
),
function_report as (
  select n.nspname as schema_name, p.proname as function_name,
         pg_get_function_identity_arguments(p.oid) as arguments,
         pg_get_function_result(p.oid) as returns,
         pg_get_functiondef(p.oid) as definition
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where (n.nspname = 'private' and p.proname in ('is_admin','require_admin'))
     or (n.nspname = 'public' and p.proname = any(array[
       'is_store_admin','admin_save_catalogue_product','admin_save_product',
       'quote_cart','create_order','get_order','track_order','cancel_my_order',
       'request_return','get_wishlist','merge_wishlist','get_cart','sync_cart',
       'admin_dashboard_stats','admin_update_order_status','admin_mark_refund',
       'admin_inventory_overview','admin_adjust_inventory','admin_list_customers',
       'admin_sales_report','best_seller_ids','confirm_payment','fail_payment',
       'release_expired_reservations'
     ]))
),
trigger_report as (
  select event_object_table as table_name, trigger_name, action_timing, event_manipulation, action_statement
  from information_schema.triggers
  where trigger_schema = 'public'
),
constraint_report as (
  select c.relname as table_name, con.conname as constraint_name,
         pg_get_constraintdef(con.oid) as definition
  from pg_constraint con
  join pg_class c on c.oid = con.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = any((select array_agg(table_name) from target_tables))
),
policy_report as (
  select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
  from pg_policies
  where schemaname in ('public','storage')
),
bucket_report as (
  select id, name, public, file_size_limit, allowed_mime_types
  from storage.buckets
),
migration_report as (
  select version, name
  from supabase_migrations.schema_migrations
)
select jsonb_pretty(jsonb_build_object(
  'migration_history', coalesce((select jsonb_agg(to_jsonb(m) order by m.version) from migration_report m), '[]'::jsonb),
  'enum_values', coalesce((
    select jsonb_object_agg(t.typname, labels.labels)
    from pg_type t
    join pg_namespace n on n.oid=t.typnamespace
    cross join lateral (
      select jsonb_agg(e.enumlabel order by e.enumsortorder) as labels
      from pg_enum e where e.enumtypid=t.oid
    ) labels
    where n.nspname='public' and t.typname in ('app_role','order_status','payment_status','product_status')
  ), '{}'::jsonb),
  'columns', coalesce((select jsonb_object_agg(table_name, columns) from column_report), '{}'::jsonb),
  'functions', coalesce((select jsonb_agg(to_jsonb(f) order by f.schema_name, f.function_name) from function_report f), '[]'::jsonb),
  'triggers', coalesce((select jsonb_agg(to_jsonb(t) order by t.table_name, t.trigger_name) from trigger_report t), '[]'::jsonb),
  'constraints', coalesce((select jsonb_agg(to_jsonb(c) order by c.table_name, c.constraint_name) from constraint_report c), '[]'::jsonb),
  'policies', coalesce((select jsonb_agg(to_jsonb(p) order by p.schemaname, p.tablename, p.policyname) from policy_report p), '[]'::jsonb),
  'storage_buckets', coalesce((select jsonb_agg(to_jsonb(b) order by b.id) from bucket_report b), '[]'::jsonb)
)) as existing_supabase_preflight_report;

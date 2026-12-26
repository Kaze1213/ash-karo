-- READ ONLY. Run after the migration review to see which existing-project
-- compatibility pieces are present. This script does not change database state.
with required_columns(table_name, column_name) as (
  values
    ('categories','show_in_nav'),('products','weight_grams'),
    ('product_variants','price_override_paise'),
    ('orders','guest_token'),('orders','reservation_expires_at'),
    ('orders','stock_reserved'),('orders','return_requested_at'),
    ('orders','refund_amount_paise'),('orders','refund_reference'),
    ('orders','refunded_at'),('order_items','product_slug'),
    ('order_items','mrp_paise'),('coupon_redemptions','email'),
    ('inventory_movements','movement_type')
),
column_status as (
  select r.table_name, r.column_name,
    exists (
      select 1 from information_schema.columns c
      where c.table_schema='public'
        and c.table_name=r.table_name
        and c.column_name=r.column_name
    ) as present
  from required_columns r
),
required_tables(table_name) as (
  values ('order_notes'),('admin_activity_logs'),('webhook_events')
),
table_status as (
  select t.table_name, to_regclass('public.' || t.table_name) is not null as present
  from required_tables t
),
required_functions(signature) as (
  values
    ('public.quote_cart(jsonb,text)'),
    ('public.create_order(jsonb,jsonb,jsonb,text,text)'),
    ('public.get_order(uuid,uuid)'),
    ('public.track_order(text,text)'),
    ('public.request_return(uuid,text)'),
    ('public.customer_cancel_order(uuid,text)'),
    ('public.admin_inventory_overview()'),
    ('public.admin_adjust_inventory(uuid,integer,text,text)'),
    ('public.admin_dashboard_stats()'),
    ('public.admin_sales_report(date,date,text)'),
    ('public.admin_mark_refund(uuid,integer,text,text)'),
    ('public.confirm_payment(uuid,text,text,integer,boolean,jsonb,text)'),
    ('public.fail_payment(uuid,text,text,text)'),
    ('public.release_expired_reservations()'),
    ('private.apply_order_status(uuid,public.order_status,uuid,text,text,boolean)')
),
function_status as (
  select signature, to_regprocedure(signature) is not null as present
  from required_functions
)
select jsonb_pretty(jsonb_build_object(
  'migration_history',
    coalesce((
      select jsonb_agg(jsonb_build_object('version',version,'name',name) order by version)
      from supabase_migrations.schema_migrations
      where version like '20261221%'
    ), '[]'::jsonb),
  'required_columns',
    coalesce((select jsonb_agg(to_jsonb(c) order by c.table_name,c.column_name) from column_status c), '[]'::jsonb),
  'missing_columns',
    coalesce((select jsonb_agg(jsonb_build_object('table',table_name,'column',column_name) order by table_name,column_name)
      from column_status where not present), '[]'::jsonb),
  'required_tables',
    coalesce((select jsonb_agg(to_jsonb(t) order by t.table_name) from table_status t), '[]'::jsonb),
  'missing_tables',
    coalesce((select jsonb_agg(table_name order by table_name) from table_status where not present), '[]'::jsonb),
  'required_functions',
    coalesce((select jsonb_agg(to_jsonb(f) order by f.signature) from function_status f), '[]'::jsonb),
  'missing_functions',
    coalesce((select jsonb_agg(signature order by signature) from function_status where not present), '[]'::jsonb)
)) as ash_existing_project_migration_check;

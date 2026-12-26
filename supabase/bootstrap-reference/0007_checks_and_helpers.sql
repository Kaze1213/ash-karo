-- ============================================================================
-- ASH Collection — follow-up fixes found during review (migration 0007)
-- ============================================================================

-- 1. Admin inserts into order_notes / admin_activity_logs use bigserial columns.
--    Sequence privileges were revoked in 0003, so grant exactly those two back.
grant usage, select on sequence public.order_notes_id_seq to authenticated;
grant usage, select on sequence public.admin_activity_logs_id_seq to authenticated;

-- 2. Extra data-integrity checks for coupons.
do $$ begin
  alter table public.coupons add constraint coupons_percent_range
    check (discount_type <> 'percent' or discount_value between 1 and 100);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.coupons add constraint coupons_window_valid
    check (starts_at is null or expires_at is null or expires_at > starts_at);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.coupons add constraint coupons_code_format
    check (code ~ '^[A-Z0-9_-]{3,30}$');
exception when duplicate_object then null; end $$;

-- 3. Real best sellers only: paid, non-cancelled, non-refunded orders.
--    Returns a JSON array of product ids ordered by units sold.
create or replace function public.best_seller_ids(p_limit integer default 24)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.product_id), '[]'::jsonb) from (
    select oi.product_id, sum(oi.qty) as units
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where oi.product_id is not null
      and o.payment_status = 'paid'
      and o.status not in ('cancelled', 'refunded')
    group by oi.product_id
    order by units desc
    limit greatest(1, least(coalesce(p_limit, 24), 200))
  ) x;
$$;

revoke execute on function public.best_seller_ids(integer) from public;
grant execute on function public.best_seller_ids(integer) to anon, authenticated, service_role;

-- 4. Make sure authenticated admins can read every profile / role row they need
--    (already covered by policies in 0003). Add a helpful view of low stock for
--    the admin inventory screen without exposing it to customers.
create or replace function public.admin_inventory_overview()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_threshold integer;
  v_variants jsonb;
  v_movements jsonb;
begin
  v_uid := private.require_admin();
  v_threshold := greatest(0, private.setting_int('ops.low_stock_threshold', 3));

  select coalesce(jsonb_agg(x order by x.stock asc, x.product_name asc, x.size asc), '[]'::jsonb) into v_variants from (
    select v.id, v.sku, v.size, v.color, v.color_hex, v.stock, v.is_active, v.price_override_paise, v.updated_at,
           p.id as product_id, p.name as product_name, p.slug as product_slug, p.status as product_status, p.price_paise,
           case when v.stock = 0 then 'out' when v.stock <= v_threshold then 'low' else 'ok' end as stock_state
    from public.product_variants v join public.products p on p.id = v.product_id
    limit 2000
  ) x;

  select coalesce(jsonb_agg(y order by y.created_at desc), '[]'::jsonb) into v_movements from (
    select m.id, m.variant_id, m.delta, m.movement_type, m.reason, m.note, m.created_at, m.order_id,
           v.sku as variant_sku, v.size, v.color, p.name as product_name
    from public.inventory_movements m
    join public.product_variants v on v.id = m.variant_id
    join public.products p on p.id = v.product_id
    order by m.created_at desc limit 250
  ) y;

  return jsonb_build_object('ok', true, 'threshold', v_threshold, 'variants', v_variants, 'movements', v_movements);
end;
$$;

revoke execute on function public.admin_inventory_overview() from public, anon;
grant execute on function public.admin_inventory_overview() to authenticated;

-- 5. The mock's create path allows an admin to save a product slug/sku check
--    case-insensitively for SKU. Enforce uppercase SKUs for consistency.
create or replace function private.normalize_variant_sku()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.sku := upper(btrim(new.sku));
  return new;
end;
$$;

drop trigger if exists product_variants_normalize_sku on public.product_variants;
create trigger product_variants_normalize_sku
  before insert or update of sku on public.product_variants
  for each row execute function private.normalize_variant_sku();

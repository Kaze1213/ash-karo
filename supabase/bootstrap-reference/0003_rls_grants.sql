-- ============================================================================
-- ASH Collection — Row Level Security and least-privilege grants (migration 0003)
-- Strategy: enable RLS on every table in public, revoke all default grants from
-- anon/authenticated, then grant only what each role needs. Admin access is
-- re-checked in the database via private.is_admin() on every request.
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.addresses enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_images enable row level security;
alter table public.product_variants enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.wishlists enable row level security;
alter table public.wishlist_items enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.coupons enable row level security;
alter table public.coupon_redemptions enable row level security;
alter table public.order_status_history enable row level security;
alter table public.order_notes enable row level security;
alter table public.site_settings enable row level security;
alter table public.admin_activity_logs enable row level security;
alter table public.newsletter_subscribers enable row level security;
alter table public.webhook_events enable row level security;
alter table public.rate_limits enable row level security;

-- Revoke everything from client roles on application tables and sequences.
revoke all on table
  public.profiles, public.user_roles, public.addresses, public.categories, public.products,
  public.product_images, public.product_variants, public.inventory_movements, public.wishlists,
  public.wishlist_items, public.carts, public.cart_items, public.orders, public.order_items,
  public.payments, public.coupons, public.coupon_redemptions, public.order_status_history,
  public.order_notes, public.site_settings, public.admin_activity_logs, public.newsletter_subscribers,
  public.webhook_events, public.rate_limits
from anon, authenticated;

revoke all on sequence public.order_number_seq from anon, authenticated;
revoke all on sequence public.order_items_id_seq from anon, authenticated;
revoke all on sequence public.payments_id_seq from anon, authenticated;
revoke all on sequence public.coupon_redemptions_id_seq from anon, authenticated;
revoke all on sequence public.order_status_history_id_seq from anon, authenticated;
revoke all on sequence public.order_notes_id_seq from anon, authenticated;
revoke all on sequence public.inventory_movements_id_seq from anon, authenticated;
revoke all on sequence public.cart_items_id_seq from anon, authenticated;
revoke all on sequence public.admin_activity_logs_id_seq from anon, authenticated;
revoke all on sequence public.coupon_redemptions_id_seq from anon, authenticated;

-- ----------------------------------------------------------------------------
-- profiles
-- ----------------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

create policy profiles_select_own_or_admin on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- user_roles (read-only for the user; writes only via service_role / SQL editor)
-- ----------------------------------------------------------------------------
grant select on public.user_roles to authenticated;

create policy user_roles_select_own on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- addresses (customer-owned)
-- ----------------------------------------------------------------------------
grant select, insert, update, delete on public.addresses to authenticated;

create policy addresses_select_own on public.addresses
  for select to authenticated using (user_id = (select auth.uid()));
create policy addresses_insert_own on public.addresses
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy addresses_update_own on public.addresses
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy addresses_delete_own on public.addresses
  for delete to authenticated using (user_id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- catalogue
-- ----------------------------------------------------------------------------
grant select on public.categories, public.products, public.product_images, public.product_variants to anon, authenticated;
grant insert, update, delete on public.categories, public.products, public.product_images, public.product_variants to authenticated;

create policy categories_select_public_or_admin on public.categories
  for select to anon, authenticated
  using (is_active or (select private.is_admin()));
create policy categories_insert_admin on public.categories
  for insert to authenticated with check ((select private.is_admin()));
create policy categories_update_admin on public.categories
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy categories_delete_admin on public.categories
  for delete to authenticated using ((select private.is_admin()));

create policy products_select_public_or_admin on public.products
  for select to anon, authenticated
  using (status = 'published' or (select private.is_admin()));
create policy products_insert_admin on public.products
  for insert to authenticated with check ((select private.is_admin()));
create policy products_update_admin on public.products
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy products_delete_admin on public.products
  for delete to authenticated using ((select private.is_admin()));

create policy product_images_select_public_or_admin on public.product_images
  for select to anon, authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.products p where p.id = product_id and p.status = 'published')
  );
create policy product_images_insert_admin on public.product_images
  for insert to authenticated with check ((select private.is_admin()));
create policy product_images_update_admin on public.product_images
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy product_images_delete_admin on public.product_images
  for delete to authenticated using ((select private.is_admin()));

create policy product_variants_select_public_or_admin on public.product_variants
  for select to anon, authenticated
  using (
    (select private.is_admin())
    or (is_active and exists (select 1 from public.products p where p.id = product_id and p.status = 'published'))
  );
create policy product_variants_insert_admin on public.product_variants
  for insert to authenticated with check ((select private.is_admin()));
create policy product_variants_update_admin on public.product_variants
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy product_variants_delete_admin on public.product_variants
  for delete to authenticated using ((select private.is_admin()));

-- inventory ledger: read-only for admins, writes only through SECURITY DEFINER functions
grant select on public.inventory_movements to authenticated;

create policy inventory_movements_select_admin on public.inventory_movements
  for select to authenticated using ((select private.is_admin()));

-- ----------------------------------------------------------------------------
-- wishlist (customer-owned)
-- ----------------------------------------------------------------------------
grant select, insert, update, delete on public.wishlists to authenticated;
grant select, insert, delete on public.wishlist_items to authenticated;

create policy wishlists_select_own on public.wishlists
  for select to authenticated using (user_id = (select auth.uid()));
create policy wishlists_insert_own on public.wishlists
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy wishlists_update_own on public.wishlists
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy wishlists_delete_own on public.wishlists
  for delete to authenticated using (user_id = (select auth.uid()));

create policy wishlist_items_select_own on public.wishlist_items
  for select to authenticated using (wishlist_id = (select auth.uid()));
create policy wishlist_items_insert_own on public.wishlist_items
  for insert to authenticated with check (
    wishlist_id = (select auth.uid())
    and exists (select 1 from public.products p where p.id = product_id and p.status = 'published')
  );
create policy wishlist_items_delete_own on public.wishlist_items
  for delete to authenticated using (wishlist_id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- cart (read for owner; all writes go through sync_cart / get_cart RPCs)
-- ----------------------------------------------------------------------------
grant select on public.carts, public.cart_items to authenticated;

create policy carts_select_own on public.carts
  for select to authenticated using (user_id = (select auth.uid()));
create policy cart_items_select_own on public.cart_items
  for select to authenticated using (
    exists (select 1 from public.carts c where c.id = cart_id and c.user_id = (select auth.uid()))
  );

-- ----------------------------------------------------------------------------
-- orders: customers read only their own orders; all writes go through RPCs
-- ----------------------------------------------------------------------------
grant select on public.orders, public.order_items, public.order_status_history, public.coupon_redemptions to authenticated;

create policy orders_select_own_or_admin on public.orders
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy order_items_select_own_or_admin on public.order_items
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
  );

create policy order_status_history_select_own_or_admin on public.order_status_history
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
  );

create policy coupon_redemptions_select_own_or_admin on public.coupon_redemptions
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

grant select, insert on public.order_notes to authenticated;

create policy order_notes_select_admin on public.order_notes
  for select to authenticated using ((select private.is_admin()));
create policy order_notes_insert_admin on public.order_notes
  for insert to authenticated with check ((select private.is_admin()) and admin_id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- payments (admin read-only; written only by payment Edge Functions)
-- ----------------------------------------------------------------------------
grant select on public.payments to authenticated;

create policy payments_select_admin on public.payments
  for select to authenticated using ((select private.is_admin()));

-- ----------------------------------------------------------------------------
-- coupons (admin only; validation happens inside SECURITY DEFINER RPCs)
-- ----------------------------------------------------------------------------
grant select, insert, update, delete on public.coupons to authenticated;

create policy coupons_admin_all on public.coupons
  for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- ----------------------------------------------------------------------------
-- settings, activity log
-- ----------------------------------------------------------------------------
grant select on public.site_settings to anon, authenticated;
grant insert, update on public.site_settings to authenticated;

create policy site_settings_select_public_or_admin on public.site_settings
  for select to anon, authenticated using (is_public or (select private.is_admin()));
create policy site_settings_insert_admin on public.site_settings
  for insert to authenticated with check ((select private.is_admin()));
create policy site_settings_update_admin on public.site_settings
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

grant select, insert on public.admin_activity_logs to authenticated;

create policy admin_activity_logs_select_admin on public.admin_activity_logs
  for select to authenticated using ((select private.is_admin()));
create policy admin_activity_logs_insert_admin on public.admin_activity_logs
  for insert to authenticated with check ((select private.is_admin()) and admin_id = (select auth.uid()));

-- newsletter_subscribers, webhook_events, rate_limits: RLS enabled, no client grants/policies.
-- They are only reachable through SECURITY DEFINER functions / service_role.

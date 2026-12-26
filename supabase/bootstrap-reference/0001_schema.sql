-- ============================================================================
-- ASH Collection — production schema (migration 0001)
-- Money is stored in paise (integer) to avoid floating point errors.
-- Apply order: 0001_schema -> 0002_functions -> 0003_rls_grants -> 0004_storage -> 0005_seed
-- This migration is additive and does not drop or delete existing data.
-- ============================================================================

create extension if not exists pgcrypto;

-- Internal schema for helper functions. Not exposed through the Data API.
create schema if not exists private;

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------
do $$ begin
  create type public.app_role as enum ('super_admin', 'admin', 'staff');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.product_status as enum ('draft', 'published', 'archived');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.order_status as enum (
    'pending', 'confirmed', 'processing', 'packed', 'shipped', 'delivered',
    'cancelled', 'return_requested', 'returned', 'refund_pending', 'refunded'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_status as enum ('pending', 'paid', 'failed', 'refund_pending', 'refunded');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.discount_type as enum ('percent', 'fixed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.movement_type as enum ('initial', 'adjustment', 'reservation', 'release', 'return', 'correction');
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- Shared trigger helpers
-- ----------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- profiles & roles
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text check (full_name is null or char_length(full_name) between 1 and 120),
  phone text check (phone is null or phone ~ '^[6-9][0-9]{9}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null default 'admin',
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

-- ----------------------------------------------------------------------------
-- addresses
-- ----------------------------------------------------------------------------
create table if not exists public.addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null default 'Home' check (char_length(label) between 1 and 30),
  full_name text not null check (char_length(full_name) between 2 and 120),
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  line1 text not null check (char_length(line1) between 5 and 200),
  line2 text check (line2 is null or char_length(line2) <= 200),
  city text not null check (char_length(city) between 2 and 80),
  state text not null check (char_length(state) between 2 and 80),
  pincode text not null check (pincode ~ '^[1-9][0-9]{5}$'),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists addresses_user_id_idx on public.addresses(user_id);

-- ----------------------------------------------------------------------------
-- catalogue
-- ----------------------------------------------------------------------------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (char_length(name) between 1 and 60),
  description text,
  image_url text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  show_in_nav boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  name text not null check (char_length(name) between 2 and 140),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  short_description text,
  description text,
  sku text not null unique check (char_length(sku) between 2 and 60),
  price_paise integer not null check (price_paise > 0),
  mrp_paise integer not null check (mrp_paise >= price_paise),
  fabric text,
  fit text,
  care text,
  tags text[] not null default '{}',
  weight_grams integer check (weight_grams is null or weight_grams > 0),
  status public.product_status not null default 'draft',
  is_featured boolean not null default false,
  is_new boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search_vector tsvector generated always as (
    to_tsvector('simple',
      coalesce(name, '') || ' ' || coalesce(short_description, '') || ' ' ||
      coalesce(description, '') || ' ' || coalesce(sku, '') || ' ' ||
      array_to_string(coalesce(tags, '{}'::text[]), ' ')
    )
  ) stored
);
create index if not exists products_category_idx on public.products(category_id);
create index if not exists products_status_idx on public.products(status);
create index if not exists products_created_idx on public.products(created_at desc);
create index if not exists products_search_idx on public.products using gin(search_vector);
create index if not exists products_featured_idx on public.products(is_featured) where status = 'published';

create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  url text not null check (char_length(url) between 8 and 1000),
  storage_path text,
  alt_text text not null default '' check (char_length(alt_text) <= 160),
  color text,
  sort_order integer not null default 0,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists product_images_product_idx on public.product_images(product_id, sort_order);
create unique index if not exists product_images_one_primary_idx on public.product_images(product_id) where is_primary;

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  sku text not null unique check (char_length(sku) between 2 and 80),
  size text not null check (char_length(size) between 1 and 20),
  color text not null check (char_length(color) between 1 and 40),
  color_hex text not null default '#0c0c0d' check (color_hex ~ '^#[0-9a-fA-F]{6}$'),
  price_override_paise integer check (price_override_paise is null or price_override_paise > 0),
  stock integer not null default 0 check (stock >= 0),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, size, color)
);
create index if not exists product_variants_product_idx on public.product_variants(product_id);

-- ----------------------------------------------------------------------------
-- orders & payments (created before inventory_movements because of the FK)
-- ----------------------------------------------------------------------------
create sequence if not exists public.order_number_seq;

create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code) and code ~ '^[A-Z0-9_-]{3,30}$'),
  description text,
  discount_type public.discount_type not null,
  discount_value integer not null check (discount_value > 0),
  min_order_paise integer not null default 0 check (min_order_paise >= 0),
  max_discount_paise integer check (max_discount_paise is null or max_discount_paise > 0),
  starts_at timestamptz,
  expires_at timestamptz,
  usage_limit integer check (usage_limit is null or usage_limit > 0),
  per_customer_limit integer not null default 1 check (per_customer_limit >= 0),
  used_count integer not null default 0 check (used_count >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  user_id uuid references auth.users(id) on delete set null,
  guest_token uuid not null default gen_random_uuid(),
  email text not null,
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  full_name text not null check (char_length(full_name) between 2 and 120),
  shipping_address jsonb not null,
  subtotal_paise integer not null check (subtotal_paise >= 0),
  discount_paise integer not null default 0 check (discount_paise >= 0),
  shipping_paise integer not null default 0 check (shipping_paise >= 0),
  total_paise integer not null check (total_paise >= 0),
  coupon_id uuid references public.coupons(id) on delete set null,
  coupon_code text,
  status public.order_status not null default 'pending',
  payment_status public.payment_status not null default 'pending',
  payment_method text not null default 'razorpay' check (payment_method in ('razorpay')),
  customer_note text check (customer_note is null or char_length(customer_note) <= 500),
  courier_name text,
  tracking_number text,
  tracking_url text,
  dispatched_at timestamptz,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  return_requested_at timestamptz,
  return_reason text,
  refund_amount_paise integer check (refund_amount_paise is null or refund_amount_paise >= 0),
  refund_reference text,
  refunded_at timestamptz,
  reservation_expires_at timestamptz,
  stock_reserved boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orders_user_idx on public.orders(user_id, created_at desc);
create index if not exists orders_status_idx on public.orders(status);
create index if not exists orders_payment_status_idx on public.orders(payment_status);
create index if not exists orders_created_idx on public.orders(created_at desc);
create index if not exists orders_email_idx on public.orders(lower(email));
create index if not exists orders_phone_idx on public.orders(phone);
create index if not exists orders_pending_reservation_idx on public.orders(reservation_expires_at) where status = 'pending' and payment_status = 'pending';

create table if not exists public.order_items (
  id bigserial primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  product_name text not null,
  product_slug text,
  sku text not null,
  size text not null,
  color text not null,
  image_url text,
  unit_price_paise integer not null check (unit_price_paise >= 0),
  mrp_paise integer not null check (mrp_paise >= 0),
  qty integer not null check (qty > 0),
  line_total_paise integer not null check (line_total_paise >= 0),
  created_at timestamptz not null default now()
);
create index if not exists order_items_order_idx on public.order_items(order_id);
create index if not exists order_items_product_idx on public.order_items(product_id);
create index if not exists order_items_variant_idx on public.order_items(variant_id);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  provider text not null default 'razorpay',
  provider_order_id text,
  provider_payment_id text unique,
  amount_paise integer not null check (amount_paise > 0),
  currency text not null default 'INR',
  status text not null default 'created' check (status in ('created', 'pending', 'paid', 'failed', 'refund_pending', 'refunded')),
  method text,
  signature_verified boolean not null default false,
  failure_reason text,
  refund_id text,
  refund_amount_paise integer,
  raw_summary jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payments_order_idx on public.payments(order_id);

create table if not exists public.coupon_redemptions (
  id bigserial primary key,
  coupon_id uuid not null references public.coupons(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  email text not null,
  discount_paise integer not null check (discount_paise >= 0),
  created_at timestamptz not null default now(),
  unique (coupon_id, order_id)
);
create index if not exists coupon_redemptions_coupon_idx on public.coupon_redemptions(coupon_id, email);
create index if not exists coupon_redemptions_user_idx on public.coupon_redemptions(coupon_id, user_id);

create table if not exists public.order_status_history (
  id bigserial primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  from_status public.order_status,
  to_status public.order_status not null,
  note text,
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists order_status_history_order_idx on public.order_status_history(order_id, created_at);

create table if not exists public.order_notes (
  id bigserial primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  admin_id uuid references auth.users(id) on delete set null default auth.uid(),
  note text not null check (char_length(note) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists order_notes_order_idx on public.order_notes(order_id, created_at desc);

create table if not exists public.webhook_events (
  event_id text primary key,
  provider text not null,
  event_type text,
  processed_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- inventory ledger
-- ----------------------------------------------------------------------------
create table if not exists public.inventory_movements (
  id bigserial primary key,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  order_id uuid references public.orders(id) on delete set null,
  delta integer not null check (delta <> 0),
  movement_type public.movement_type not null,
  reason text not null check (char_length(reason) between 1 and 200),
  note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists inventory_movements_variant_idx on public.inventory_movements(variant_id, created_at desc);
create index if not exists inventory_movements_order_idx on public.inventory_movements(order_id);

-- ----------------------------------------------------------------------------
-- wishlist & cart
-- ----------------------------------------------------------------------------
create table if not exists public.wishlists (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.wishlist_items (
  wishlist_id uuid not null references public.wishlists(user_id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (wishlist_id, product_id)
);
create index if not exists wishlist_items_product_idx on public.wishlist_items(product_id);

create table if not exists public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cart_items (
  id bigserial primary key,
  cart_id uuid not null references public.carts(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  qty integer not null check (qty between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cart_id, variant_id)
);
create index if not exists cart_items_cart_idx on public.cart_items(cart_id);

-- ----------------------------------------------------------------------------
-- settings, logs, marketing, rate limiting
-- ----------------------------------------------------------------------------
create table if not exists public.site_settings (
  key text primary key check (key ~ '^[a-z0-9_.]+$'),
  value jsonb not null,
  is_public boolean not null default false,
  description text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create table if not exists public.admin_activity_logs (
  id bigserial primary key,
  admin_id uuid references auth.users(id) on delete set null default auth.uid(),
  action text not null,
  entity_type text,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_activity_logs_created_idx on public.admin_activity_logs(created_at desc);

create table if not exists public.newsletter_subscribers (
  email text primary key check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, window_start)
);

-- ----------------------------------------------------------------------------
-- updated_at triggers
-- ----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','addresses','categories','products','product_variants','coupons','orders',
    'payments','carts','cart_items','site_settings'
  ] loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function private.set_updated_at()', t);
  end loop;
end $$;

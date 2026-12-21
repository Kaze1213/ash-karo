-- ============================================================================
-- ASH Collection — server-side business logic (migration 0002)
-- All prices/totals are computed here; client-supplied totals are never used.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- small helpers
-- ----------------------------------------------------------------------------
create or replace function private.err(p_code text, p_message text)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', false, 'code', p_code, 'error', p_message);
$$;

create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role in ('super_admin', 'admin')
  );
$$;

create or replace function private.require_admin()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from public.user_roles where user_id = v_uid and role in ('super_admin', 'admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create or replace function private.log_admin(p_action text, p_entity_type text, p_entity_id text, p_details jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.admin_activity_logs (admin_id, action, entity_type, entity_id, details)
  values (auth.uid(), p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb));
$$;

create or replace function private.setting_int(p_key text, p_default integer)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::integer from public.site_settings where key = p_key), p_default);
$$;

create or replace function private.setting_bool(p_key text, p_default boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::boolean from public.site_settings where key = p_key), p_default);
$$;

create or replace function private.check_rate_limit(p_bucket text, p_max integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / greatest(1, p_window_seconds)) * greatest(1, p_window_seconds));
  v_hits integer;
begin
  insert into public.rate_limits (bucket, window_start, hits)
  values (left(p_bucket, 200), v_window, 1)
  on conflict (bucket, window_start) do update set hits = public.rate_limits.hits + 1
  returning hits into v_hits;
  return v_hits <= p_max;
end;
$$;

-- ----------------------------------------------------------------------------
-- new auth user -> profile
-- ----------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name, phone)
  values (
    new.id,
    new.email,
    nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120), ''),
    case when coalesce(new.raw_user_meta_data ->> 'phone', '') ~ '^[6-9][0-9]{9}$' then new.raw_user_meta_data ->> 'phone' else null end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ----------------------------------------------------------------------------
-- publish guard triggers: an incomplete product can never be published, and a
-- published product can never lose its last image or last active variant.
-- ----------------------------------------------------------------------------
create or replace function private.validate_product_publish()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'published' then
    if tg_op = 'INSERT' then
      raise exception 'PUBLISH_REQUIREMENTS: save the product with images and variants before publishing';
    end if;
    if not exists (select 1 from public.product_images where product_id = new.id) then
      raise exception 'PUBLISH_REQUIREMENTS: add at least one product image before publishing';
    end if;
    if not exists (select 1 from public.product_variants where product_id = new.id and is_active) then
      raise exception 'PUBLISH_REQUIREMENTS: add at least one active size/colour variant before publishing';
    end if;
    if new.category_id is null then
      raise exception 'PUBLISH_REQUIREMENTS: choose a category before publishing';
    end if;
    if new.published_at is null then
      new.published_at := now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists products_publish_guard on public.products;
create trigger products_publish_guard
  before insert or update of status, category_id on public.products
  for each row execute function private.validate_product_publish();

create or replace function private.guard_published_image()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status public.product_status;
begin
  select status into v_status from public.products where id = old.product_id;
  if not found then return old; end if;
  if v_status = 'published' and not exists (
    select 1 from public.product_images where product_id = old.product_id and id <> old.id
  ) then
    raise exception 'PUBLISH_REQUIREMENTS: a published product needs at least one image';
  end if;
  return old;
end;
$$;

drop trigger if exists product_images_guard on public.product_images;
create trigger product_images_guard
  before delete on public.product_images
  for each row execute function private.guard_published_image();

create or replace function private.guard_published_variant()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status public.product_status;
begin
  select status into v_status from public.products where id = old.product_id;
  if not found then return old; end if;
  if v_status = 'published' and not exists (
    select 1 from public.product_variants
    where product_id = old.product_id and id <> old.id and is_active
  ) then
    raise exception 'PUBLISH_REQUIREMENTS: a published product needs at least one active variant';
  end if;
  return old;
end;
$$;

drop trigger if exists product_variants_delete_guard on public.product_variants;
create trigger product_variants_delete_guard
  before delete on public.product_variants
  for each row execute function private.guard_published_variant();

create or replace function private.guard_variant_deactivate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.is_active and not new.is_active then
    if not exists (
      select 1 from public.product_variants
      where product_id = old.product_id and id <> old.id and is_active
    ) then
      raise exception 'PUBLISH_REQUIREMENTS: a product needs at least one active variant';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists product_variants_active_guard on public.product_variants;
create trigger product_variants_active_guard
  before update of is_active on public.product_variants
  for each row execute function private.guard_variant_deactivate();

-- ----------------------------------------------------------------------------
-- pricing engine
-- p_items: [{ "variant_id": uuid, "qty": int }]
-- p_lock:  true locks variant rows (used by create_order to prevent oversell)
-- ----------------------------------------------------------------------------
create or replace function private.price_cart(
  p_items jsonb, p_coupon text, p_user uuid, p_email text, p_lock boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_item jsonb;
  v_variant record;
  v_items jsonb := '[]'::jsonb;
  v_seen text[] := '{}';
  v_vid uuid;
  v_qty integer;
  v_unit bigint;
  v_line bigint;
  v_subtotal bigint := 0;
  v_mrp_total bigint := 0;
  v_discount bigint := 0;
  v_shipping bigint;
  v_total bigint;
  v_fee integer;
  v_threshold integer;
  v_code text;
  v_coupon record;
  v_used integer;
  v_coupon_out jsonb := null;
  v_count integer := 0;
  v_item_count integer := 0;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return private.err('CART_EMPTY', 'Your bag is empty.');
  end if;
  if jsonb_array_length(p_items) > 30 then
    return private.err('CART_TOO_LARGE', 'Your bag has too many different items.');
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_vid := (v_item ->> 'variant_id')::uuid;
      v_qty := coalesce((v_item ->> 'qty')::integer, 0);
    exception when others then
      return private.err('INVALID_ITEM', 'Your bag contains an invalid item.');
    end;
    if v_qty < 1 or v_qty > 10 then
      return private.err('INVALID_QTY', 'Quantity must be between 1 and 10.');
    end if;
    if v_vid::text = any(v_seen) then
      return private.err('DUPLICATE_ITEM', 'Your bag contains a duplicate item.');
    end if;
    v_seen := array_append(v_seen, v_vid::text);

    if p_lock then
      select v.id, v.product_id, v.sku, v.size, v.color, v.color_hex, v.stock, v.is_active,
             v.price_override_paise, p.name, p.slug, p.price_paise, p.mrp_paise, p.status,
             (select i.url from public.product_images i
               where i.product_id = p.id
               order by (i.color is not distinct from v.color) desc, i.is_primary desc, i.sort_order asc, i.created_at asc
               limit 1) as image_url
        into v_variant
        from public.product_variants v
        join public.products p on p.id = v.product_id
       where v.id = v_vid
       for update of v;
    else
      select v.id, v.product_id, v.sku, v.size, v.color, v.color_hex, v.stock, v.is_active,
             v.price_override_paise, p.name, p.slug, p.price_paise, p.mrp_paise, p.status,
             (select i.url from public.product_images i
               where i.product_id = p.id
               order by (i.color is not distinct from v.color) desc, i.is_primary desc, i.sort_order asc, i.created_at asc
               limit 1) as image_url
        into v_variant
        from public.product_variants v
        join public.products p on p.id = v.product_id
       where v.id = v_vid;
    end if;

    if not found or v_variant.status <> 'published' or not v_variant.is_active then
      return private.err('UNAVAILABLE', 'An item in your bag is no longer available. Please remove it and try again.');
    end if;
    if v_variant.stock < v_qty then
      return jsonb_build_object(
        'ok', false, 'code', 'OUT_OF_STOCK', 'variant_id', v_variant.id,
        'error', format('%s (%s / %s) has only %s left in stock.', v_variant.name, v_variant.size, v_variant.color, v_variant.stock)
      );
    end if;

    v_unit := coalesce(v_variant.price_override_paise, v_variant.price_paise);
    v_line := v_unit * v_qty;
    v_subtotal := v_subtotal + v_line;
    v_mrp_total := v_mrp_total + (greatest(v_variant.mrp_paise, v_unit) * v_qty);
    v_count := v_count + v_qty;
    v_item_count := v_item_count + 1;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'variant_id', v_variant.id,
      'product_id', v_variant.product_id,
      'name', v_variant.name,
      'slug', v_variant.slug,
      'sku', v_variant.sku,
      'size', v_variant.size,
      'color', v_variant.color,
      'color_hex', v_variant.color_hex,
      'image_url', v_variant.image_url,
      'unit_price_paise', v_unit,
      'mrp_paise', greatest(v_variant.mrp_paise, v_unit),
      'qty', v_qty,
      'stock', v_variant.stock,
      'line_total_paise', v_line
    ));
  end loop;

  -- coupon ------------------------------------------------------------------
  v_code := nullif(upper(btrim(coalesce(p_coupon, ''))), '');
  if v_code is not null then
    select * into v_coupon from public.coupons where code = v_code;
    if not found or not v_coupon.is_active then
      return private.err('COUPON_INVALID', 'This coupon code is not valid.');
    end if;
    if v_coupon.starts_at is not null and now() < v_coupon.starts_at then
      return private.err('COUPON_INVALID', 'This coupon is not active yet.');
    end if;
    if v_coupon.expires_at is not null and now() > v_coupon.expires_at then
      return private.err('COUPON_EXPIRED', 'This coupon has expired.');
    end if;
    if v_subtotal < v_coupon.min_order_paise then
      return private.err('COUPON_MIN_ORDER', 'This coupon needs a higher order value.');
    end if;
    if v_coupon.usage_limit is not null and v_coupon.used_count >= v_coupon.usage_limit then
      return private.err('COUPON_LIMIT', 'This coupon has reached its usage limit.');
    end if;
    if v_coupon.per_customer_limit > 0 then
      if p_user is not null then
        select count(*) into v_used from public.coupon_redemptions r
         where r.coupon_id = v_coupon.id
           and (r.user_id = p_user or (p_email is not null and r.email = lower(p_email)));
      else
        select count(*) into v_used from public.coupon_redemptions r
         where r.coupon_id = v_coupon.id and r.email = lower(coalesce(p_email, ''));
      end if;
      if v_used >= v_coupon.per_customer_limit then
        return private.err('COUPON_USED', 'You have already used this coupon.');
      end if;
    end if;

    if v_coupon.discount_type = 'percent' then
      v_discount := floor(v_subtotal * v_coupon.discount_value / 100.0)::bigint;
      if v_coupon.max_discount_paise is not null then
        v_discount := least(v_discount, v_coupon.max_discount_paise::bigint);
      end if;
    else
      v_discount := v_coupon.discount_value::bigint;
    end if;
    -- never reduce a payable order below 1 paise (Razorpay minimum is higher, validated at payment time)
    v_discount := least(v_discount, greatest(0, v_subtotal - 1));
    v_coupon_out := jsonb_build_object('id', v_coupon.id, 'code', v_coupon.code, 'discount_paise', v_discount);
  end if;

  -- shipping ----------------------------------------------------------------
  v_fee := greatest(0, private.setting_int('shipping.fee_paise', 0));
  v_threshold := greatest(0, private.setting_int('shipping.free_threshold_paise', 0));
  if v_fee = 0 or (v_threshold > 0 and (v_subtotal - v_discount) >= v_threshold) then
    v_shipping := 0;
  else
    v_shipping := v_fee;
  end if;
  v_total := greatest(0, v_subtotal - v_discount) + v_shipping;

  return jsonb_build_object(
    'ok', true,
    'items', v_items,
    'item_count', v_item_count,
    'quantity', v_count,
    'subtotal_paise', v_subtotal,
    'mrp_total_paise', v_mrp_total,
    'discount_paise', v_discount,
    'shipping_paise', v_shipping,
    'total_paise', v_total,
    'coupon', v_coupon_out,
    'free_shipping_threshold_paise', v_threshold,
    'shipping_fee_paise', v_fee
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- stock / coupon release helpers
-- ----------------------------------------------------------------------------
create or replace function private.release_order_stock(p_order_id uuid, p_reason text, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_reserved boolean;
  v_item record;
begin
  select stock_reserved into v_reserved from public.orders where id = p_order_id for update;
  if not found or not coalesce(v_reserved, false) then
    return;
  end if;
  for v_item in select variant_id, qty from public.order_items where order_id = p_order_id and variant_id is not null loop
    update public.product_variants set stock = stock + v_item.qty where id = v_item.variant_id;
    insert into public.inventory_movements (variant_id, order_id, delta, movement_type, reason, created_by)
    values (v_item.variant_id, p_order_id, v_item.qty, 'release', left(p_reason, 200), p_actor);
  end loop;
  update public.orders set stock_reserved = false where id = p_order_id;
end;
$$;

create or replace function private.release_order_coupon(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_coupon uuid;
begin
  delete from public.coupon_redemptions where order_id = p_order_id returning coupon_id into v_coupon;
  if v_coupon is not null then
    update public.coupons set used_count = greatest(0, used_count - 1) where id = v_coupon;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- public RPC: quote_cart
-- ----------------------------------------------------------------------------
create or replace function public.quote_cart(p_items jsonb, p_coupon text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if auth.uid() is not null then
    select email into v_email from auth.users where id = auth.uid();
  end if;
  return private.price_cart(p_items, p_coupon, auth.uid(), v_email, false);
exception when others then
  return private.err('ERROR', sqlerrm);
end;
$$;

-- ----------------------------------------------------------------------------
-- public RPC: create_order (atomic: price + coupon + stock reservation + order)
-- ----------------------------------------------------------------------------
create or replace function public.create_order(
  p_items jsonb,
  p_contact jsonb,
  p_address jsonb,
  p_coupon text default null,
  p_note text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_auth_email text;
  v_name text;
  v_email text;
  v_phone text;
  v_line1 text;
  v_line2 text;
  v_city text;
  v_state text;
  v_pin text;
  v_note text;
  v_price jsonb;
  v_order_id uuid;
  v_number text;
  v_token uuid;
  v_item jsonb;
  v_coupon_id uuid;
  v_total integer;
  v_expires timestamptz;
  v_stock integer;
  v_states text[] := array[
    'Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana',
    'Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur',
    'Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana',
    'Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Andaman and Nicobar Islands','Chandigarh',
    'Dadra and Nagar Haveli and Daman and Diu','Delhi','Jammu and Kashmir','Ladakh','Lakshadweep','Puducherry'
  ];
begin
  if not private.setting_bool('checkout.accepting_orders', true) then
    return private.err('STORE_CLOSED', 'We are not accepting new orders right now. Please try again later.');
  end if;
  if not private.setting_bool('checkout.online_payments_enabled', false) then
    return private.err('PAYMENTS_UNAVAILABLE', 'Online payments are not enabled yet.');
  end if;

  if p_contact is null or jsonb_typeof(p_contact) <> 'object' or p_address is null or jsonb_typeof(p_address) <> 'object' then
    return private.err('INVALID_INPUT', 'Please check your contact and delivery details.');
  end if;

  v_name := btrim(coalesce(p_contact ->> 'full_name', ''));
  v_email := lower(btrim(coalesce(p_contact ->> 'email', '')));
  v_phone := regexp_replace(coalesce(p_contact ->> 'phone', ''), '\D', '', 'g');
  if v_uid is not null then
    select email into v_auth_email from auth.users where id = v_uid;
    if v_auth_email is not null then v_email := lower(v_auth_email); end if;
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    return private.err('INVALID_NAME', 'Enter your full name.');
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' or char_length(v_email) > 254 then
    return private.err('INVALID_EMAIL', 'Enter a valid email address.');
  end if;
  if v_phone !~ '^[6-9][0-9]{9}$' then
    return private.err('INVALID_PHONE', 'Enter a valid 10-digit Indian mobile number.');
  end if;

  v_line1 := btrim(coalesce(p_address ->> 'line1', ''));
  v_line2 := nullif(btrim(coalesce(p_address ->> 'line2', '')), '');
  v_city := btrim(coalesce(p_address ->> 'city', ''));
  v_state := btrim(coalesce(p_address ->> 'state', ''));
  v_pin := btrim(coalesce(p_address ->> 'pincode', ''));
  if char_length(v_line1) < 5 or char_length(v_line1) > 200 then
    return private.err('INVALID_ADDRESS', 'Enter your full street address (house / flat, building, street).');
  end if;
  if v_line2 is not null and char_length(v_line2) > 200 then
    return private.err('INVALID_ADDRESS', 'Address line 2 is too long.');
  end if;
  if char_length(v_city) < 2 or char_length(v_city) > 80 then
    return private.err('INVALID_CITY', 'Enter your city.');
  end if;
  if not (v_state = any(v_states)) then
    return private.err('INVALID_STATE', 'Select your state.');
  end if;
  if v_pin !~ '^[1-9][0-9]{5}$' then
    return private.err('INVALID_PINCODE', 'Enter a valid 6-digit PIN code.');
  end if;
  v_note := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  if p_note is not null and char_length(p_note) > 500 then
    return private.err('INVALID_NOTE', 'Order note must be 500 characters or fewer.');
  end if;

  -- authoritative pricing + row locks on variants
  v_price := private.price_cart(p_items, p_coupon, v_uid, v_email, true);
  if not coalesce((v_price ->> 'ok')::boolean, false) then
    return v_price;
  end if;

  v_total := (v_price ->> 'total_paise')::integer;
  if v_total < 100 then
    return private.err('AMOUNT_TOO_LOW', 'Order total must be at least ₹1.00.');
  end if;
  v_coupon_id := nullif(v_price -> 'coupon' ->> 'id', '')::uuid;
  v_expires := now() + make_interval(mins => greatest(5, private.setting_int('shipping.reservation_minutes', 30)));
  v_number := 'ASH-' || to_char(now() at time zone 'Asia/Kolkata', 'YYMMDD') || '-' || lpad(nextval('public.order_number_seq')::text, 4, '0');

  insert into public.orders (
    order_number, user_id, email, phone, full_name, shipping_address,
    subtotal_paise, discount_paise, shipping_paise, total_paise, coupon_id, coupon_code,
    status, payment_status, payment_method, customer_note, reservation_expires_at, stock_reserved
  ) values (
    v_number, v_uid, v_email, v_phone, v_name,
    jsonb_build_object('line1', v_line1, 'line2', v_line2, 'city', v_city, 'state', v_state, 'pincode', v_pin),
    (v_price ->> 'subtotal_paise')::integer, (v_price ->> 'discount_paise')::integer,
    (v_price ->> 'shipping_paise')::integer, v_total, v_coupon_id, v_price -> 'coupon' ->> 'code',
    'pending', 'pending', 'razorpay', v_note, v_expires, true
  ) returning id, guest_token into v_order_id, v_token;

  for v_item in select value from jsonb_array_elements(v_price -> 'items') loop
    insert into public.order_items (
      order_id, product_id, variant_id, product_name, product_slug, sku, size, color, image_url,
      unit_price_paise, mrp_paise, qty, line_total_paise
    ) values (
      v_order_id, (v_item ->> 'product_id')::uuid, (v_item ->> 'variant_id')::uuid, v_item ->> 'name',
      v_item ->> 'slug', v_item ->> 'sku', v_item ->> 'size', v_item ->> 'color', v_item ->> 'image_url',
      (v_item ->> 'unit_price_paise')::integer, (v_item ->> 'mrp_paise')::integer,
      (v_item ->> 'qty')::integer, (v_item ->> 'line_total_paise')::integer
    );
    update public.product_variants set stock = stock - (v_item ->> 'qty')::integer
     where id = (v_item ->> 'variant_id')::uuid
    returning stock into v_stock;
    if v_stock < 0 then
      raise exception 'OUT_OF_STOCK';
    end if;
    insert into public.inventory_movements (variant_id, order_id, delta, movement_type, reason, created_by)
    values ((v_item ->> 'variant_id')::uuid, v_order_id, -(v_item ->> 'qty')::integer, 'reservation',
            'Reserved for order ' || v_number, v_uid);
  end loop;

  if v_coupon_id is not null then
    insert into public.coupon_redemptions (coupon_id, order_id, user_id, email, discount_paise)
    values (v_coupon_id, v_order_id, v_uid, v_email, (v_price ->> 'discount_paise')::integer);
    update public.coupons set used_count = used_count + 1 where id = v_coupon_id;
  end if;

  insert into public.payments (order_id, amount_paise, status) values (v_order_id, v_total, 'created');
  insert into public.order_status_history (order_id, from_status, to_status, changed_by, note)
  values (v_order_id, null, 'pending', v_uid, 'Order placed');

  if v_uid is not null then
    delete from public.cart_items
     where cart_id in (select id from public.carts where user_id = v_uid)
       and variant_id in (select (value ->> 'variant_id')::uuid from jsonb_array_elements(v_price -> 'items'));
  end if;

  return jsonb_build_object(
    'ok', true,
    'order_id', v_order_id,
    'order_number', v_number,
    'guest_token', v_token,
    'total_paise', v_total,
    'status', 'pending',
    'payment_status', 'pending',
    'reservation_expires_at', v_expires
  );
exception when others then
  return private.err('ORDER_FAILED', sqlerrm);
end;
$$;

-- ----------------------------------------------------------------------------
-- order reads
-- ----------------------------------------------------------------------------
create or replace function public.get_order(p_order_id uuid, p_token uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_items jsonb;
  v_history jsonb;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    return private.err('NOT_FOUND', 'Order not found.');
  end if;
  if not (
    (auth.uid() is not null and v_order.user_id = auth.uid())
    or (p_token is not null and v_order.guest_token = p_token)
    or private.is_admin()
  ) then
    return private.err('NOT_FOUND', 'Order not found.');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_name', i.product_name, 'product_slug', i.product_slug, 'sku', i.sku, 'size', i.size, 'color', i.color,
    'image_url', i.image_url, 'unit_price_paise', i.unit_price_paise, 'mrp_paise', i.mrp_paise, 'qty', i.qty,
    'line_total_paise', i.line_total_paise
  ) order by i.id), '[]'::jsonb) into v_items
  from public.order_items i where i.order_id = v_order.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'status', h.to_status, 'note', h.note, 'created_at', h.created_at
  ) order by h.created_at, h.id), '[]'::jsonb) into v_history
  from public.order_status_history h where h.order_id = v_order.id;

  return jsonb_build_object(
    'ok', true,
    'order', jsonb_build_object(
      'id', v_order.id, 'order_number', v_order.order_number, 'status', v_order.status,
      'payment_status', v_order.payment_status, 'subtotal_paise', v_order.subtotal_paise,
      'discount_paise', v_order.discount_paise, 'shipping_paise', v_order.shipping_paise,
      'total_paise', v_order.total_paise, 'coupon_code', v_order.coupon_code,
      'full_name', v_order.full_name, 'email', v_order.email, 'phone', v_order.phone,
      'shipping_address', v_order.shipping_address, 'customer_note', v_order.customer_note,
      'courier_name', v_order.courier_name, 'tracking_number', v_order.tracking_number,
      'tracking_url', v_order.tracking_url, 'dispatched_at', v_order.dispatched_at,
      'delivered_at', v_order.delivered_at, 'cancelled_at', v_order.cancelled_at,
      'cancel_reason', v_order.cancel_reason, 'return_requested_at', v_order.return_requested_at,
      'return_reason', v_order.return_reason, 'refund_amount_paise', v_order.refund_amount_paise,
      'refunded_at', v_order.refunded_at, 'created_at', v_order.created_at,
      'reservation_expires_at', v_order.reservation_expires_at
    ),
    'items', v_items,
    'history', v_history
  );
end;
$$;

create or replace function public.track_order(p_order_number text, p_contact text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_digits text := regexp_replace(coalesce(p_contact, ''), '\D', '', 'g');
  v_contact text := lower(btrim(coalesce(p_contact, '')));
  v_items jsonb;
  v_history jsonb;
begin
  if not private.check_rate_limit('track:' || md5(v_contact || ':' || lower(coalesce(p_order_number, ''))), 15, 3600) then
    return private.err('RATE_LIMITED', 'Too many tracking attempts. Please try again later.');
  end if;
  if v_contact = '' or coalesce(btrim(p_order_number), '') = '' then
    return private.err('INVALID_INPUT', 'Enter your order number and the email or mobile used at checkout.');
  end if;
  select * into v_order from public.orders
   where order_number = upper(btrim(p_order_number))
     and (lower(email) = v_contact or (v_digits <> '' and phone = v_digits));
  if not found then
    return private.err('NOT_FOUND', 'No order matched those details. Check the order number and contact.');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_name', i.product_name, 'size', i.size, 'color', i.color, 'qty', i.qty, 'image_url', i.image_url
  ) order by i.id), '[]'::jsonb) into v_items
  from public.order_items i where i.order_id = v_order.id;

  select coalesce(jsonb_agg(jsonb_build_object('status', h.to_status, 'note', h.note, 'created_at', h.created_at) order by h.created_at, h.id), '[]'::jsonb)
    into v_history from public.order_status_history h where h.order_id = v_order.id;

  return jsonb_build_object(
    'ok', true,
    'order', jsonb_build_object(
      'order_number', v_order.order_number, 'status', v_order.status, 'payment_status', v_order.payment_status,
      'total_paise', v_order.total_paise, 'created_at', v_order.created_at, 'courier_name', v_order.courier_name,
      'tracking_number', v_order.tracking_number, 'tracking_url', v_order.tracking_url,
      'dispatched_at', v_order.dispatched_at, 'delivered_at', v_order.delivered_at,
      'cancelled_at', v_order.cancelled_at, 'return_requested_at', v_order.return_requested_at
    ),
    'items', v_items,
    'history', v_history
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- customer order actions
-- ----------------------------------------------------------------------------
create or replace function public.cancel_my_order(p_order_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders;
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 300), '');
begin
  if v_uid is null then return private.err('UNAUTHORIZED', 'Please sign in.'); end if;
  if not private.setting_bool('checkout.allow_customer_cancel', true) then
    return private.err('CANCEL_DISABLED', 'Please contact support to cancel this order.');
  end if;
  select * into v_order from public.orders where id = p_order_id and user_id = v_uid for update;
  if not found then return private.err('NOT_FOUND', 'Order not found.'); end if;
  if v_order.status not in ('pending', 'confirmed') then
    return private.err('CANNOT_CANCEL', 'This order can no longer be cancelled online. Please contact support.');
  end if;
  perform private.release_order_stock(v_order.id, 'Order ' || v_order.order_number || ' cancelled by customer', v_uid);
  perform private.release_order_coupon(v_order.id);
  update public.orders
     set status = 'cancelled', cancelled_at = now(), cancel_reason = coalesce(v_reason, 'Cancelled by customer'),
         payment_status = case when payment_status = 'paid' then 'refund_pending'::public.payment_status else payment_status end
   where id = v_order.id;
  if v_order.payment_status = 'paid' then
    update public.payments set status = 'refund_pending' where order_id = v_order.id and status = 'paid';
  end if;
  insert into public.order_status_history (order_id, from_status, to_status, changed_by, note)
  values (v_order.id, v_order.status, 'cancelled', v_uid, coalesce(v_reason, 'Cancelled by customer'));
  return jsonb_build_object('ok', true, 'status', 'cancelled', 'payment_status', case when v_order.payment_status = 'paid' then 'refund_pending' else v_order.payment_status end);
end;
$$;

create or replace function public.request_return(p_order_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_days integer := private.setting_int('shipping.return_window_days', 0);
begin
  if v_uid is null then return private.err('UNAUTHORIZED', 'Please sign in.'); end if;
  if v_days <= 0 then return private.err('RETURNS_DISABLED', 'Online return requests are not available. Please contact support.'); end if;
  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    return private.err('INVALID_REASON', 'Tell us briefly why you want to return this order (5–500 characters).');
  end if;
  select * into v_order from public.orders where id = p_order_id and user_id = v_uid for update;
  if not found then return private.err('NOT_FOUND', 'Order not found.'); end if;
  if v_order.status <> 'delivered' or v_order.delivered_at is null then
    return private.err('CANNOT_RETURN', 'Only delivered orders can be returned.');
  end if;
  if now() > v_order.delivered_at + make_interval(days => v_days) then
    return private.err('RETURN_WINDOW_CLOSED', 'The return window for this order has closed.');
  end if;
  update public.orders set status = 'return_requested', return_requested_at = now(), return_reason = v_reason where id = v_order.id;
  insert into public.order_status_history (order_id, from_status, to_status, changed_by, note)
  values (v_order.id, 'delivered', 'return_requested', v_uid, v_reason);
  return jsonb_build_object('ok', true, 'status', 'return_requested');
end;
$$;

-- ----------------------------------------------------------------------------
-- newsletter, wishlist and cart sync
-- ----------------------------------------------------------------------------
create or replace function public.subscribe_newsletter(p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' or char_length(v_email) > 254 then
    return private.err('INVALID_EMAIL', 'Enter a valid email address.');
  end if;
  if not private.check_rate_limit('newsletter:' || md5(v_email), 5, 3600) then
    return private.err('RATE_LIMITED', 'Too many attempts. Please try again later.');
  end if;
  insert into public.newsletter_subscribers (email) values (v_email) on conflict (email) do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.merge_wishlist(p_product_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_ids jsonb;
begin
  if v_uid is null then return private.err('UNAUTHORIZED', 'Please sign in.'); end if;
  insert into public.wishlists (user_id) values (v_uid) on conflict (user_id) do nothing;
  insert into public.wishlist_items (wishlist_id, product_id)
  select v_uid, p.id from unnest(coalesce(p_product_ids, '{}'::uuid[])) as g(id) join public.products p on p.id = g.id and p.status = 'published'
  on conflict (wishlist_id, product_id) do nothing;
  select coalesce(jsonb_agg(product_id), '[]'::jsonb) into v_ids from public.wishlist_items where wishlist_id = v_uid;
  return jsonb_build_object('ok', true, 'product_ids', v_ids);
end;
$$;

create or replace function public.get_wishlist()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_ids jsonb;
begin
  if v_uid is null then return private.err('UNAUTHORIZED', 'Please sign in.'); end if;
  select coalesce(jsonb_agg(wi.product_id), '[]'::jsonb) into v_ids
  from public.wishlist_items wi join public.products p on p.id = wi.product_id and p.status = 'published'
  where wi.wishlist_id = v_uid;
  return jsonb_build_object('ok', true, 'product_ids', v_ids);
end;
$$;

create or replace function public.sync_cart(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_cart uuid;
  v_item jsonb;
  v_vid uuid;
  v_qty integer;
  v_stock integer;
  v_out jsonb;
begin
  if v_uid is null then return private.err('UNAUTHORIZED', 'Please sign in.'); end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then
    return private.err('INVALID_INPUT', 'Invalid cart data.');
  end if;
  insert into public.carts (user_id) values (v_uid) on conflict (user_id) do update set updated_at = now() returning id into v_cart;
  delete from public.cart_items where cart_id = v_cart;
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_vid := (v_item ->> 'variant_id')::uuid;
      v_qty := least(10, greatest(1, coalesce((v_item ->> 'qty')::integer, 1)));
    exception when others then continue;
    end;
    select v.stock into v_stock from public.product_variants v join public.products p on p.id = v.product_id
     where v.id = v_vid and v.is_active and p.status = 'published';
    if found and v_stock > 0 then
      insert into public.cart_items (cart_id, variant_id, qty) values (v_cart, v_vid, least(v_qty, v_stock))
      on conflict (cart_id, variant_id) do update set qty = least(10, public.cart_items.qty + excluded.qty), updated_at = now();
    end if;
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('variant_id', variant_id, 'qty', qty)), '[]'::jsonb) into v_out
  from public.cart_items where cart_id = v_cart;
  return jsonb_build_object('ok', true, 'items', v_out);
end;
$$;

create or replace function public.get_cart()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_out jsonb;
begin
  if v_uid is null then return private.err('UNAUTHORIZED', 'Please sign in.'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('variant_id', ci.variant_id, 'qty', ci.qty)), '[]'::jsonb) into v_out
  from public.cart_items ci join public.carts c on c.id = ci.cart_id where c.user_id = v_uid;
  return jsonb_build_object('ok', true, 'items', v_out);
end;
$$;

-- ----------------------------------------------------------------------------
-- admin RPCs (every function re-checks the admin role server-side)
-- ----------------------------------------------------------------------------
create or replace function public.admin_adjust_inventory(
  p_variant_id uuid, p_delta integer, p_reason text, p_note text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid; v_variant public.product_variants; v_new integer; v_reason text := btrim(coalesce(p_reason, ''));
begin
  v_uid := private.require_admin();
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100000 then
    return private.err('INVALID_INPUT', 'Enter a non-zero stock adjustment.');
  end if;
  if char_length(v_reason) < 2 or char_length(v_reason) > 200 then
    return private.err('INVALID_INPUT', 'Enter a reason for the stock adjustment.');
  end if;
  select * into v_variant from public.product_variants where id = p_variant_id for update;
  if not found then return private.err('NOT_FOUND', 'Variant not found.'); end if;
  v_new := v_variant.stock + p_delta;
  if v_new < 0 then
    return private.err('INSUFFICIENT_STOCK', format('Only %s units in stock; cannot remove %s.', v_variant.stock, abs(p_delta)));
  end if;
  update public.product_variants set stock = v_new where id = p_variant_id;
  insert into public.inventory_movements (variant_id, delta, movement_type, reason, note, created_by)
  values (p_variant_id, p_delta, 'adjustment', v_reason, nullif(left(btrim(coalesce(p_note, '')), 300), ''), v_uid);
  perform private.log_admin('inventory.adjust', 'product_variant', p_variant_id::text,
    jsonb_build_object('delta', p_delta, 'stock_before', v_variant.stock, 'stock_after', v_new, 'reason', v_reason));
  return jsonb_build_object('ok', true, 'stock', v_new);
end;
$$;

create or replace function public.admin_set_primary_image(p_product_id uuid, p_image_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid;
begin
  v_uid := private.require_admin();
  if not exists (select 1 from public.product_images where id = p_image_id and product_id = p_product_id) then
    return private.err('NOT_FOUND', 'Image not found for this product.');
  end if;
  update public.product_images set is_primary = false where product_id = p_product_id and is_primary;
  update public.product_images set is_primary = true where id = p_image_id;
  perform private.log_admin('product.image.primary', 'product', p_product_id::text, jsonb_build_object('image_id', p_image_id));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_delete_product(p_product_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid; v_product public.products; v_count integer;
begin
  v_uid := private.require_admin();
  select * into v_product from public.products where id = p_product_id for update;
  if not found then return private.err('NOT_FOUND', 'Product not found.'); end if;
  select count(*) into v_count from public.order_items where product_id = p_product_id;
  if v_count > 0 then
    return private.err('PRODUCT_HAS_ORDERS', 'This product appears in existing orders and cannot be deleted. Archive it instead.');
  end if;
  delete from public.products where id = p_product_id;
  perform private.log_admin('product.delete', 'product', p_product_id::text, jsonb_build_object('name', v_product.name, 'sku', v_product.sku));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_duplicate_product(p_product_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid; v_p public.products; v_new_id uuid; v_suffix text; v_sku text; v_slug text; v_variant record; v_image record; v_first boolean := true;
begin
  v_uid := private.require_admin();
  select * into v_p from public.products where id = p_product_id;
  if not found then return private.err('NOT_FOUND', 'Product not found.'); end if;
  v_suffix := substr(md5(random()::text || clock_timestamp()::text), 1, 6);
  v_slug := left(v_p.slug, 100) || '-copy-' || v_suffix;
  v_sku := left(v_p.sku, 40) || '-C-' || upper(v_suffix);
  insert into public.products (category_id, name, slug, short_description, description, sku, price_paise, mrp_paise, fabric, fit, care, tags, weight_grams, status, is_featured, is_new)
  values (v_p.category_id, left(v_p.name, 120) || ' (Copy)', v_slug, v_p.short_description, v_p.description, v_sku, v_p.price_paise, v_p.mrp_paise, v_p.fabric, v_p.fit, v_p.care, v_p.tags, v_p.weight_grams, 'draft', false, false)
  returning id into v_new_id;

  for v_variant in select * from public.product_variants where product_id = p_product_id order by sort_order, created_at loop
    insert into public.product_variants (product_id, sku, size, color, color_hex, price_override_paise, stock, is_active, sort_order)
    values (v_new_id, left(v_variant.sku, 60) || '-C-' || upper(v_suffix) || '-' || substr(md5(v_variant.id::text), 1, 4), v_variant.size, v_variant.color, v_variant.color_hex, v_variant.price_override_paise, 0, v_variant.is_active, v_variant.sort_order);
  end loop;

  for v_image in select * from public.product_images where product_id = p_product_id order by sort_order, created_at loop
    insert into public.product_images (product_id, url, storage_path, alt_text, color, sort_order, is_primary)
    values (v_new_id, v_image.url, v_image.storage_path, v_image.alt_text, v_image.color, v_image.sort_order, v_first);
    v_first := false;
  end loop;

  perform private.log_admin('product.duplicate', 'product', v_new_id::text, jsonb_build_object('source_id', p_product_id, 'sku', v_sku));
  return jsonb_build_object('ok', true, 'product_id', v_new_id, 'slug', v_slug);
end;
$$;

create or replace function public.admin_update_order_status(
  p_order_id uuid,
  p_status public.order_status,
  p_note text default null,
  p_courier text default null,
  p_tracking text default null,
  p_tracking_url text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_order public.orders;
  v_allowed public.order_status[];
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  v_courier text := nullif(left(btrim(coalesce(p_courier, '')), 80), '');
  v_tracking text := nullif(left(btrim(coalesce(p_tracking, '')), 80), '');
  v_url text := nullif(left(btrim(coalesce(p_tracking_url, '')), 400), '');
  v_from public.order_status;
  v_pay public.payment_status;
begin
  v_uid := private.require_admin();
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then return private.err('NOT_FOUND', 'Order not found.'); end if;
  v_from := v_order.status;
  v_pay := v_order.payment_status;

  if p_status is null or p_status = v_from then
    return private.err('INVALID_TRANSITION', 'Choose a new status for this order.');
  end if;

  v_allowed := case v_from
    when 'pending' then array['confirmed', 'cancelled']::public.order_status[]
    when 'confirmed' then array['processing', 'packed', 'cancelled']::public.order_status[]
    when 'processing' then array['packed', 'cancelled']::public.order_status[]
    when 'packed' then array['shipped', 'cancelled']::public.order_status[]
    when 'shipped' then array['delivered']::public.order_status[]
    when 'delivered' then array['return_requested', 'refund_pending']::public.order_status[]
    when 'return_requested' then array['returned', 'delivered']::public.order_status[]
    when 'returned' then array['refund_pending']::public.order_status[]
    when 'refund_pending' then array['refunded']::public.order_status[]
    else array[]::public.order_status[]
  end;
  if not (p_status = any(v_allowed)) then
    return private.err('INVALID_TRANSITION', format('An order cannot move from %s to %s.', v_from, p_status));
  end if;

  if p_status = 'confirmed' and v_pay <> 'paid' then
    return private.err('PAYMENT_REQUIRED', 'Only paid orders can be confirmed. Payment is verified by the payment provider, not set manually.');
  end if;
  if p_status = 'shipped' then
    if v_courier is null or v_tracking is null then
      return private.err('TRACKING_REQUIRED', 'Enter the courier name and tracking number before marking as shipped.');
    end if;
    if v_url is not null and v_url !~* '^https?://' then
      return private.err('INVALID_URL', 'Tracking link must start with http:// or https://.');
    end if;
  end if;
  if p_status = 'refund_pending' and v_pay = 'refunded' then
    return private.err('INVALID_TRANSITION', 'This order has already been refunded.');
  end if;
  if p_status = 'refunded' then
    return private.err('USE_REFUND_ACTION', 'Record the refund with the refund action so the amount and reference are stored.');
  end if;

  if p_status = 'cancelled' then
    perform private.release_order_stock(v_order.id, 'Order ' || v_order.order_number || ' cancelled', v_uid);
    perform private.release_order_coupon(v_order.id);
  end if;

  update public.orders set
    status = p_status,
    cancelled_at = case when p_status = 'cancelled' then now() else cancelled_at end,
    cancel_reason = case when p_status = 'cancelled' then coalesce(v_note, 'Cancelled by store') else cancel_reason end,
    courier_name = case when p_status = 'shipped' then v_courier else courier_name end,
    tracking_number = case when p_status = 'shipped' then v_tracking else tracking_number end,
    tracking_url = case when p_status = 'shipped' then v_url else tracking_url end,
    dispatched_at = case when p_status = 'shipped' then now() else dispatched_at end,
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
    return_requested_at = case when p_status = 'return_requested' then now() else return_requested_at end,
    return_reason = case when p_status = 'return_requested' then coalesce(nullif(btrim(coalesce(v_note, '')), ''), return_reason) else return_reason end,
    payment_status = case when p_status in ('cancelled', 'refund_pending') and payment_status = 'paid' then 'refund_pending'::public.payment_status else payment_status end
  where id = v_order.id;

  if p_status in ('cancelled', 'refund_pending') and v_pay = 'paid' then
    update public.payments set status = 'refund_pending' where order_id = v_order.id and status = 'paid';
  end if;

  insert into public.order_status_history (order_id, from_status, to_status, changed_by, note)
  values (v_order.id, v_from, p_status, v_uid, coalesce(v_note, case when p_status = 'shipped' then format('Shipped via %s · Tracking %s', v_courier, v_tracking) else null end));

  perform private.log_admin('order.status', 'order', v_order.id::text,
    jsonb_build_object('order_number', v_order.order_number, 'from', v_from, 'to', p_status, 'note', v_note));

  return jsonb_build_object('ok', true, 'status', p_status,
    'payment_status', case when p_status in ('cancelled', 'refund_pending') and v_pay = 'paid' then 'refund_pending' else v_pay end);
end;
$$;

create or replace function public.admin_mark_refund(
  p_order_id uuid, p_amount_paise integer, p_reference text, p_note text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid; v_order public.orders; v_ref text := btrim(coalesce(p_reference, ''));
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
begin
  v_uid := private.require_admin();
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then return private.err('NOT_FOUND', 'Order not found.'); end if;
  if v_order.payment_status not in ('paid', 'refund_pending') then
    return private.err('INVALID_STATE', 'Only paid orders can be marked as refunded.');
  end if;
  if p_amount_paise is null or p_amount_paise < 1 or p_amount_paise > v_order.total_paise then
    return private.err('INVALID_AMOUNT', 'Refund amount must be between ₹0.01 and the order total.');
  end if;
  if char_length(v_ref) < 3 or char_length(v_ref) > 120 then
    return private.err('INVALID_REFERENCE', 'Enter the Razorpay refund reference (3–120 characters).');
  end if;
  update public.orders
     set payment_status = 'refunded', status = 'refunded', refund_amount_paise = p_amount_paise,
         refund_reference = v_ref, refunded_at = now()
   where id = v_order.id;
  update public.payments
     set status = 'refunded', refund_amount_paise = p_amount_paise, refund_id = v_ref
   where order_id = v_order.id and status in ('paid', 'refund_pending');
  insert into public.order_status_history (order_id, from_status, to_status, changed_by, note)
  values (v_order.id, v_order.status, 'refunded', v_uid, coalesce(v_note, 'Refund recorded · ref ' || v_ref));
  perform private.log_admin('order.refund', 'order', v_order.id::text,
    jsonb_build_object('order_number', v_order.order_number, 'amount_paise', p_amount_paise, 'reference', v_ref));
  return jsonb_build_object('ok', true, 'status', 'refunded', 'payment_status', 'refunded');
end;
$$;

-- ----------------------------------------------------------------------------
-- admin reporting
-- ----------------------------------------------------------------------------
create or replace function public.admin_dashboard_stats()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_low_threshold integer;
  v_result jsonb;
begin
  v_uid := private.require_admin();
  v_low_threshold := greatest(0, private.setting_int('ops.low_stock_threshold', 3));

  with paid_orders as (
    select * from public.orders where payment_status = 'paid' and status not in ('cancelled', 'refunded')
  ),
  status_counts as (
    select coalesce(jsonb_object_agg(status, cnt), '{}'::jsonb) as v from (
      select status::text as status, count(*)::int as cnt from public.orders group by status
    ) s
  ),
  payment_counts as (
    select coalesce(jsonb_object_agg(payment_status, cnt), '{}'::jsonb) as v from (
      select payment_status::text as payment_status, count(*)::int as cnt from public.orders group by payment_status
    ) s
  ),
  low_stock as (
    select coalesce(jsonb_agg(x), '[]'::jsonb) as v from (
      select v.id as variant_id, v.sku, v.size, v.color, v.stock, p.id as product_id, p.name as product_name, p.slug
      from public.product_variants v join public.products p on p.id = v.product_id
      where v.is_active and p.status = 'published' and v.stock > 0 and v.stock <= v_low_threshold
      order by v.stock asc, p.name limit 25
    ) x
  ),
  out_of_stock as (
    select coalesce(jsonb_agg(x), '[]'::jsonb) as v from (
      select v.id as variant_id, v.sku, v.size, v.color, v.stock, p.id as product_id, p.name as product_name, p.slug
      from public.product_variants v join public.products p on p.id = v.product_id
      where v.is_active and p.status = 'published' and v.stock = 0
      order by p.name limit 25
    ) x
  ),
  recent as (
    select coalesce(jsonb_agg(x), '[]'::jsonb) as v from (
      select id, order_number, full_name, email, total_paise, status, payment_status, created_at
      from public.orders order by created_at desc limit 8
    ) x
  ),
  best as (
    select coalesce(jsonb_agg(x), '[]'::jsonb) as v from (
      select oi.product_id, oi.product_name, sum(oi.qty)::int as units, sum(oi.line_total_paise)::int as revenue_paise
      from public.order_items oi join public.orders o on o.id = oi.order_id
      where o.payment_status = 'paid' and o.status not in ('cancelled', 'refunded')
      group by oi.product_id, oi.product_name order by units desc, revenue_paise desc limit 5
    ) x
  ),
  series as (
    select coalesce(jsonb_agg(x order by x.day), '[]'::jsonb) as v from (
      select d::date as day,
             coalesce(sum(o.total_paise) filter (where o.payment_status = 'paid' and o.status not in ('cancelled', 'refunded')), 0)::int as revenue_paise,
             count(o.id) filter (where o.payment_status = 'paid' and o.status not in ('cancelled', 'refunded'))::int as paid_orders
      from generate_series((now() at time zone 'Asia/Kolkata')::date - 29, (now() at time zone 'Asia/Kolkata')::date, interval '1 day') d
      left join public.orders o on (o.created_at at time zone 'Asia/Kolkata')::date = d::date
      group by d::date
    ) x
  ),
  activity as (
    select coalesce(jsonb_agg(x), '[]'::jsonb) as v from (
      select a.id, a.action, a.entity_type, a.entity_id, a.details, a.created_at, pr.full_name as admin_name
      from public.admin_activity_logs a left join public.profiles pr on pr.id = a.admin_id
      order by a.created_at desc limit 8
    ) x
  )
  select jsonb_build_object(
    'revenue_paid_paise', (select coalesce(sum(total_paise), 0) from paid_orders),
    'paid_orders', (select count(*) from paid_orders),
    'aov_paise', (select coalesce(round(avg(total_paise)), 0) from paid_orders),
    'refunds_paise', (select coalesce(sum(refund_amount_paise), 0) from public.orders where payment_status = 'refunded'),
    'orders_total', (select count(*) from public.orders),
    'status_counts', (select v from status_counts),
    'payment_counts', (select v from payment_counts),
    'products_total', (select count(*) from public.products),
    'products_published', (select count(*) from public.products where status = 'published'),
    'products_draft', (select count(*) from public.products where status = 'draft'),
    'products_archived', (select count(*) from public.products where status = 'archived'),
    'customers_total', (select count(*) from public.profiles),
    'low_stock_count', (select count(*) from public.product_variants v join public.products p on p.id = v.product_id where v.is_active and p.status = 'published' and v.stock > 0 and v.stock <= v_low_threshold),
    'out_of_stock_count', (select count(*) from public.product_variants v join public.products p on p.id = v.product_id where v.is_active and p.status = 'published' and v.stock = 0),
    'low_stock', (select v from low_stock),
    'out_of_stock', (select v from out_of_stock),
    'recent_orders', (select v from recent),
    'best_sellers', (select v from best),
    'sales_series', (select v from series),
    'activity', (select v from activity),
    'low_stock_threshold', v_low_threshold
  ) into v_result;
  return v_result || jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_list_customers(p_search text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid; v_search text := nullif(lower(btrim(coalesce(p_search, ''))), ''); v_rows jsonb;
begin
  v_uid := private.require_admin();
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) into v_rows from (
    select p.id as user_id, p.email, p.full_name, p.phone, p.created_at,
           (select count(*)::int from public.orders o where o.user_id = p.id) as order_count,
           (select coalesce(sum(o.total_paise), 0)::int from public.orders o where o.user_id = p.id and o.payment_status = 'paid' and o.status not in ('cancelled', 'refunded')) as total_spent_paise,
           (select max(o.created_at) from public.orders o where o.user_id = p.id) as last_order_at
    from public.profiles p
    where v_search is null or lower(coalesce(p.full_name, '') || ' ' || coalesce(p.email, '') || ' ' || coalesce(p.phone, '')) like '%' || v_search || '%'
    limit 200
  ) x;
  return jsonb_build_object('ok', true, 'customers', v_rows);
end;
$$;

create or replace function public.admin_sales_report(p_from date, p_to date, p_granularity text default 'day')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_gran text := lower(coalesce(p_granularity, 'day'));
  v_rows jsonb;
  v_best jsonb;
  v_inventory jsonb;
  v_totals jsonb;
begin
  v_uid := private.require_admin();
  if v_gran not in ('day', 'week', 'month') then
    return private.err('INVALID_INPUT', 'Granularity must be day, week or month.');
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    return private.err('INVALID_INPUT', 'Choose a valid date range.');
  end if;
  if p_to - p_from > 731 then
    return private.err('INVALID_INPUT', 'Date range cannot exceed two years.');
  end if;

  with base as (
    select date_trunc(v_gran, o.created_at at time zone 'Asia/Kolkata')::date as bucket,
           o.total_paise, o.payment_status, o.status
    from public.orders o
    where (o.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  )
  select coalesce(jsonb_agg(x order by x.bucket), '[]'::jsonb) into v_rows from (
    select bucket,
           count(*)::int as orders,
           count(*) filter (where payment_status = 'paid' and status not in ('cancelled', 'refunded'))::int as paid_orders,
           coalesce(sum(total_paise) filter (where payment_status = 'paid' and status not in ('cancelled', 'refunded')), 0)::int as revenue_paise
    from base group by bucket
  ) x;

  select coalesce(jsonb_agg(x order by x.units desc, x.revenue_paise desc), '[]'::jsonb) into v_best from (
    select oi.product_name, sum(oi.qty)::int as units, sum(oi.line_total_paise)::int as revenue_paise
    from public.order_items oi join public.orders o on o.id = oi.order_id
    where (o.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
      and o.payment_status = 'paid' and o.status not in ('cancelled', 'refunded')
    group by oi.product_name order by units desc limit 10
  ) x;

  select jsonb_build_object(
    'total_units', (select coalesce(sum(stock), 0) from public.product_variants where is_active),
    'retail_value_paise', (select coalesce(sum(v.stock * coalesce(v.price_override_paise, p.price_paise)), 0) from public.product_variants v join public.products p on p.id = v.product_id where v.is_active),
    'low_stock_count', (select count(*) from public.product_variants v join public.products p on p.id = v.product_id where v.is_active and p.status = 'published' and v.stock <= greatest(0, private.setting_int('ops.low_stock_threshold', 3)))
  ) into v_inventory;

  select jsonb_build_object(
    'orders', (select count(*) from public.orders where (created_at at time zone 'Asia/Kolkata')::date between p_from and p_to),
    'paid_orders', (select count(*) from public.orders where (created_at at time zone 'Asia/Kolkata')::date between p_from and p_to and payment_status = 'paid' and status not in ('cancelled', 'refunded')),
    'revenue_paise', (select coalesce(sum(total_paise), 0) from public.orders where (created_at at time zone 'Asia/Kolkata')::date between p_from and p_to and payment_status = 'paid' and status not in ('cancelled', 'refunded')),
    'refunds_paise', (select coalesce(sum(refund_amount_paise), 0) from public.orders where (refunded_at at time zone 'Asia/Kolkata')::date between p_from and p_to)
  ) into v_totals;

  return jsonb_build_object('ok', true, 'granularity', v_gran, 'from', p_from, 'to', p_to,
    'rows', v_rows, 'best_sellers', v_best, 'inventory', v_inventory, 'totals', v_totals);
end;
$$;

-- ----------------------------------------------------------------------------
-- payment / system functions — service_role only (called by Edge Functions)
-- ----------------------------------------------------------------------------
create or replace function public.confirm_payment(
  p_order_id uuid, p_provider_order_id text, p_payment_id text, p_amount_paise integer,
  p_signature_verified boolean, p_summary jsonb default null, p_source text default 'verify'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_attempt uuid;
  v_method text := nullif(coalesce(p_summary ->> 'method', ''), '');
begin
  if p_payment_id is null or char_length(btrim(p_payment_id)) < 4 then
    return private.err('INVALID_INPUT', 'Missing payment id.');
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then return private.err('NOT_FOUND', 'Order not found.'); end if;

  -- idempotency: same payment already recorded as paid
  if exists (select 1 from public.payments where provider_payment_id = p_payment_id and status = 'paid') then
    return jsonb_build_object('ok', true, 'already_processed', true, 'order_status', v_order.status, 'payment_status', v_order.payment_status);
  end if;

  if p_amount_paise is null or p_amount_paise <> v_order.total_paise then
    insert into public.admin_activity_logs (admin_id, action, entity_type, entity_id, details)
    values (null, 'payment.amount_mismatch', 'order', v_order.id::text,
      jsonb_build_object('expected', v_order.total_paise, 'received', p_amount_paise, 'payment_id', p_payment_id, 'source', p_source));
    return private.err('AMOUNT_MISMATCH', 'Paid amount does not match the order total.');
  end if;

  -- update the latest open payment attempt, or create one
  select id into v_attempt from public.payments
   where order_id = v_order.id and status in ('created', 'pending', 'failed')
   order by created_at desc limit 1 for update;
  if v_attempt is not null then
    update public.payments set status = 'paid', provider_payment_id = p_payment_id,
      provider_order_id = coalesce(p_provider_order_id, provider_order_id),
      signature_verified = coalesce(p_signature_verified, false), method = coalesce(v_method, method),
      failure_reason = null, raw_summary = coalesce(p_summary, raw_summary)
     where id = v_attempt;
  else
    insert into public.payments (order_id, provider_order_id, provider_payment_id, amount_paise, status, method, signature_verified, raw_summary)
    values (v_order.id, p_provider_order_id, p_payment_id, p_amount_paise, 'paid', v_method, coalesce(p_signature_verified, false), p_summary);
  end if;

  if v_order.payment_status in ('paid', 'refund_pending', 'refunded') then
    return jsonb_build_object('ok', true, 'already_processed', true, 'order_status', v_order.status, 'payment_status', v_order.payment_status);
  end if;

  if v_order.status = 'cancelled' then
    -- payment captured after cancellation/expiry: record it, flag for refund
    update public.orders set payment_status = 'paid' where id = v_order.id;
    insert into public.order_status_history (order_id, from_status, to_status, changed_by, note)
    values (v_order.id, 'cancelled', 'cancelled', null, 'Payment captured after cancellation — refund required · ' || p_payment_id);
    return jsonb_build_object('ok', true, 'late_capture', true, 'order_status', 'cancelled', 'payment_status', 'paid');
  end if;

  update public.orders
     set payment_status = 'paid',
         status = case when status = 'pending' then 'confirmed'::public.order_status else status end,
         reservation_expires_at = null
   where id = v_order.id;
  insert into public.order_status_history (order_id, from_status, to_status, changed_by, note)
  values (v_order.id, v_order.status, case when v_order.status = 'pending' then 'confirmed'::public.order_status else v_order.status end,
          null, 'Payment received · ' || p_payment_id || ' (' || coalesce(p_source, 'verify') || ')');
  return jsonb_build_object('ok', true, 'order_status', case when v_order.status = 'pending' then 'confirmed' else v_order.status end, 'payment_status', 'paid');
end;
$$;

create or replace function public.fail_payment(p_order_id uuid, p_provider_order_id text, p_payment_id text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_order public.orders; v_attempt uuid;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then return private.err('NOT_FOUND', 'Order not found.'); end if;
  if v_order.payment_status <> 'pending' then
    return jsonb_build_object('ok', true, 'ignored', true);
  end if;
  select id into v_attempt from public.payments
   where order_id = v_order.id and status in ('created', 'pending')
   order by created_at desc limit 1 for update;
  if v_attempt is not null then
    update public.payments set status = 'failed', provider_payment_id = coalesce(nullif(p_payment_id, ''), provider_payment_id),
      provider_order_id = coalesce(p_provider_order_id, provider_order_id),
      failure_reason = left(coalesce(p_reason, 'Payment failed'), 300)
     where id = v_attempt;
  else
    insert into public.payments (order_id, provider_order_id, provider_payment_id, amount_paise, status, failure_reason)
    values (v_order.id, p_provider_order_id, nullif(p_payment_id, ''), v_order.total_paise, 'failed', left(coalesce(p_reason, 'Payment failed'), 300));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.release_expired_reservations()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_order public.orders; v_count integer := 0;
begin
  for v_order in
    select * from public.orders
    where status = 'pending' and payment_status = 'pending' and reservation_expires_at is not null and reservation_expires_at < now()
    for update skip locked
  loop
    perform private.release_order_stock(v_order.id, 'Reservation expired for order ' || v_order.order_number, null);
    perform private.release_order_coupon(v_order.id);
    update public.orders set status = 'cancelled', payment_status = 'failed', cancelled_at = now(), cancel_reason = 'Payment window expired' where id = v_order.id;
    update public.payments set status = 'failed', failure_reason = 'Reservation expired' where order_id = v_order.id and status in ('created', 'pending');
    insert into public.order_status_history (order_id, from_status, to_status, changed_by, note)
    values (v_order.id, 'pending', 'cancelled', null, 'Payment window expired — reserved stock released');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ----------------------------------------------------------------------------
-- function privileges: default EXECUTE goes to PUBLIC, so lock everything down
-- ----------------------------------------------------------------------------
revoke execute on all functions in schema private from public;
revoke execute on all functions in schema public from public;
revoke execute on all functions in schema public from anon, authenticated;

-- internal helpers used inside policies
grant usage on schema private to anon, authenticated, service_role;
grant execute on function private.is_admin() to anon, authenticated;

-- storefront RPCs
grant execute on function public.quote_cart(jsonb, text) to anon, authenticated;
grant execute on function public.create_order(jsonb, jsonb, jsonb, text, text) to anon, authenticated;
grant execute on function public.get_order(uuid, uuid) to anon, authenticated;
grant execute on function public.track_order(text, text) to anon, authenticated;
grant execute on function public.subscribe_newsletter(text) to anon, authenticated;
grant execute on function public.cancel_my_order(uuid, text) to authenticated;
grant execute on function public.request_return(uuid, text) to authenticated;
grant execute on function public.merge_wishlist(uuid[]) to authenticated;
grant execute on function public.get_wishlist() to authenticated;
grant execute on function public.sync_cart(jsonb) to authenticated;
grant execute on function public.get_cart() to authenticated;

-- admin RPCs
grant execute on function public.admin_adjust_inventory(uuid, integer, text, text) to authenticated;
grant execute on function public.admin_set_primary_image(uuid, uuid) to authenticated;
grant execute on function public.admin_delete_product(uuid) to authenticated;
grant execute on function public.admin_duplicate_product(uuid) to authenticated;
grant execute on function public.admin_update_order_status(uuid, public.order_status, text, text, text, text) to authenticated;
grant execute on function public.admin_mark_refund(uuid, integer, text, text) to authenticated;
grant execute on function public.admin_dashboard_stats() to authenticated;
grant execute on function public.admin_list_customers(text) to authenticated;
grant execute on function public.admin_sales_report(date, date, text) to authenticated;

-- service-role-only RPCs (Edge Functions / scheduled jobs)
grant execute on function public.confirm_payment(uuid, text, text, integer, boolean, jsonb, text) to service_role;
grant execute on function public.fail_payment(uuid, text, text, text) to service_role;
grant execute on function public.release_expired_reservations() to service_role;

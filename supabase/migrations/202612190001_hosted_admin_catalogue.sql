-- ASH hosted administration and secure catalogue publishing.
-- Run once in Supabase SQL Editor after deploying the matching application code.

begin;

-- Extend the existing ASH catalogue schema in place. Preserve legacy columns and rows.
alter table public.categories
  add column if not exists image_url text;
update public.categories
set image_url = image_path
where image_url is null and image_path is not null;

alter table public.products
  add column if not exists sku text,
  add column if not exists care text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists status text not null default 'draft',
  add column if not exists is_new boolean not null default false,
  add column if not exists published_at timestamptz;

update public.products
set care = care_instructions
where care is null and care_instructions is not null;

update public.products
set sku = 'ASH-' || upper(left(regexp_replace(slug, '[^a-zA-Z0-9]', '', 'g'), 12)) || '-' || upper(left(id::text, 4))
where sku is null or btrim(sku) = '';

update public.products
set status = case when is_active then 'published' else 'archived' end,
    published_at = case when is_active then coalesce(published_at, created_at, now()) else published_at end
where status = 'draft';

alter table public.products alter column sku set not null;

alter table public.product_images
  add column if not exists url text;
alter table public.product_images alter column storage_path drop not null;
update public.product_images
set url = storage_path
where url is null and storage_path is not null;

alter table public.product_variants
  add column if not exists stock integer not null default 0;
-- The legacy in_stock flag is not a quantity. Existing quantities must be physically verified.

-- Reuse the existing role-based administrator system. Do not create a
-- parallel store_admins table or alter private.is_admin().
create or replace function public.is_store_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $
  select coalesce(private.is_admin(), false);
$;

revoke all on function public.is_store_admin() from public;
grant execute on function public.is_store_admin() to anon, authenticated;

-- Replace policies only on the four catalogue tables so old permissive policies
-- cannot bypass the owner-only rules below. Other commerce tables are untouched.
do $$
declare
  item record;
begin
  for item in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('categories', 'products', 'product_images', 'product_variants')
  loop
    execute format('drop policy if exists %I on public.%I', item.policyname, item.tablename);
  end loop;
end
$$;

alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_images enable row level security;
alter table public.product_variants enable row level security;

grant select on public.categories, public.products, public.product_images, public.product_variants to anon, authenticated;
grant insert, update, delete on public.categories, public.products, public.product_images, public.product_variants to authenticated;

create policy categories_public_read
  on public.categories for select to anon, authenticated
  using (is_active = true or public.is_store_admin());
create policy categories_admin_insert
  on public.categories for insert to authenticated
  with check (public.is_store_admin());
create policy categories_admin_update
  on public.categories for update to authenticated
  using (public.is_store_admin()) with check (public.is_store_admin());
create policy categories_admin_delete
  on public.categories for delete to authenticated
  using (public.is_store_admin());

create policy products_public_read
  on public.products for select to anon, authenticated
  using (status = 'published' or public.is_store_admin());
create policy products_admin_insert
  on public.products for insert to authenticated
  with check (public.is_store_admin());
create policy products_admin_update
  on public.products for update to authenticated
  using (public.is_store_admin()) with check (public.is_store_admin());
create policy products_admin_delete
  on public.products for delete to authenticated
  using (public.is_store_admin());

create policy product_images_public_read
  on public.product_images for select to anon, authenticated
  using (
    exists (
      select 1 from public.products p
      where p.id = product_images.product_id
        and (p.status = 'published' or public.is_store_admin())
    )
  );
create policy product_images_admin_insert
  on public.product_images for insert to authenticated
  with check (public.is_store_admin());
create policy product_images_admin_update
  on public.product_images for update to authenticated
  using (public.is_store_admin()) with check (public.is_store_admin());
create policy product_images_admin_delete
  on public.product_images for delete to authenticated
  using (public.is_store_admin());

create policy product_variants_public_read
  on public.product_variants for select to anon, authenticated
  using (
    exists (
      select 1 from public.products p
      where p.id = product_variants.product_id
        and (p.status = 'published' or public.is_store_admin())
    )
  );
create policy product_variants_admin_insert
  on public.product_variants for insert to authenticated
  with check (public.is_store_admin());
create policy product_variants_admin_update
  on public.product_variants for update to authenticated
  using (public.is_store_admin()) with check (public.is_store_admin());
create policy product_variants_admin_delete
  on public.product_variants for delete to authenticated
  using (public.is_store_admin());

-- The editor upserts variants by product + SKU. Existing variants are marked
-- inactive when removed, preserving their identifiers for any related history.
create unique index if not exists product_variants_product_sku_uidx
  on public.product_variants(product_id, sku);
create unique index if not exists products_slug_uidx
  on public.products(slug);

create or replace function public.admin_save_catalogue_product(
  p_product jsonb,
  p_variants jsonb,
  p_images jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_status text;
  v_skus text[];
  v_tags text[];
  v_price integer;
  v_mrp integer;
begin
  if not public.is_store_admin() then
    raise exception 'Only an authorised ASH administrator can save products.';
  end if;
  if p_product is null or jsonb_typeof(p_product) <> 'object' then
    raise exception 'Product details are missing.';
  end if;

  v_id := coalesce(nullif(p_product->>'id', '')::uuid, gen_random_uuid());
  v_status := coalesce(nullif(p_product->>'status', ''), 'draft');
  v_price := coalesce((p_product->>'price_paise')::integer, 0);
  v_mrp := coalesce((p_product->>'mrp_paise')::integer, v_price);
  v_tags := array(select jsonb_array_elements_text(coalesce(p_product->'tags', '[]'::jsonb)));
  v_skus := array(
    select item->>'sku'
    from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) as entries(item)
    where coalesce(item->>'sku', '') <> ''
  );

  if v_status not in ('draft', 'published', 'archived') then
    raise exception 'Invalid product status.';
  end if;
  if v_price <= 0 or v_mrp < v_price then
    raise exception 'Selling price and MRP are invalid.';
  end if;
  if not exists (
    select 1 from public.categories c
    where c.id = (p_product->>'category_id')::uuid and c.is_active = true
  ) then
    raise exception 'Choose an active product category.';
  end if;
  if v_status = 'published' and (
    coalesce(jsonb_array_length(p_variants), 0) = 0 or
    coalesce(jsonb_array_length(p_images), 0) = 0
  ) then
    raise exception 'Published products need at least one variant and photograph.';
  end if;

  insert into public.products (
    id, slug, name, category_id, sku, short_description, description,
    price_paise, mrp_paise, fabric, fit, care, tags, status,
    is_featured, is_new, published_at
  ) values (
    v_id,
    trim(p_product->>'slug'),
    trim(p_product->>'name'),
    (p_product->>'category_id')::uuid,
    trim(p_product->>'sku'),
    nullif(trim(coalesce(p_product->>'short_description', '')), ''),
    nullif(trim(coalesce(p_product->>'description', '')), ''),
    v_price, v_mrp,
    nullif(trim(coalesce(p_product->>'fabric', '')), ''),
    nullif(trim(coalesce(p_product->>'fit', '')), ''),
    nullif(trim(coalesce(p_product->>'care', '')), ''),
    v_tags,
    v_status,
    coalesce((p_product->>'is_featured')::boolean, false),
    coalesce((p_product->>'is_new')::boolean, false),
    case when v_status = 'published' then now() else null end
  )
  on conflict (id) do update set
    slug = excluded.slug,
    name = excluded.name,
    category_id = excluded.category_id,
    sku = excluded.sku,
    short_description = excluded.short_description,
    description = excluded.description,
    price_paise = excluded.price_paise,
    mrp_paise = excluded.mrp_paise,
    fabric = excluded.fabric,
    fit = excluded.fit,
    care = excluded.care,
    tags = excluded.tags,
    status = excluded.status,
    is_featured = excluded.is_featured,
    is_new = excluded.is_new,
    is_active = (excluded.status = 'published'),
    published_at = case
      when excluded.status = 'published' then coalesce(public.products.published_at, now())
      else null
    end;

  insert into public.product_variants (
    product_id, sku, size, color, color_hex, stock, in_stock, is_active, sort_order
  )
  select
    v_id,
    item->>'sku',
    item->>'size',
    item->>'color',
    coalesce(nullif(item->>'color_hex', ''), '#333333'),
    greatest(coalesce((item->>'stock')::integer, 0), 0),
    greatest(coalesce((item->>'stock')::integer, 0), 0) > 0,
    coalesce((item->>'is_active')::boolean, true),
    coalesce((item->>'sort_order')::integer, 0)
  from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) as entries(item)
  where coalesce(item->>'sku', '') <> ''
  on conflict (product_id, sku) do update set
    size = excluded.size,
    color = excluded.color,
    color_hex = excluded.color_hex,
    stock = excluded.stock,
    in_stock = (excluded.stock > 0),
    is_active = excluded.is_active,
    sort_order = excluded.sort_order;

  update public.product_variants
  set is_active = false
  where product_id = v_id
    and not (sku = any(v_skus));

  delete from public.product_images where product_id = v_id;
  insert into public.product_images (product_id, url, storage_path, color, sort_order, is_primary)
  select
    v_id,
    item->>'url',
    item->>'url',
    nullif(item->>'color', ''),
    coalesce((item->>'sort_order')::integer, 0),
    coalesce((item->>'is_primary')::boolean, false)
  from jsonb_array_elements(coalesce(p_images, '[]'::jsonb)) as entries(item)
  where coalesce(item->>'url', '') <> '';

  return v_id;
end;
$$;

revoke all on function public.admin_save_catalogue_product(jsonb, jsonb, jsonb) from public;
grant execute on function public.admin_save_catalogue_product(jsonb, jsonb, jsonb) to authenticated;

-- Dedicated public product-photo bucket. Admin-only writes are enforced by policies.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Remove both the migration's prior policy names and the legacy duplicate
-- policies. All writes remain restricted through the existing admin role check.
drop policy if exists ash_products_public_read on storage.objects;
drop policy if exists ash_products_admin_insert on storage.objects;
drop policy if exists ash_products_admin_update on storage.objects;
drop policy if exists ash_products_admin_delete on storage.objects;
drop policy if exists "product images admin delete" on storage.objects;
drop policy if exists "product images admin insert" on storage.objects;
drop policy if exists "product images admin update" on storage.objects;

create policy ash_products_public_read
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'product-images');
create policy ash_products_admin_insert
  on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.is_store_admin());
create policy ash_products_admin_update
  on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.is_store_admin())
  with check (bucket_id = 'product-images' and public.is_store_admin());
create policy ash_products_admin_delete
  on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.is_store_admin());

commit;

-- FIRST ADMIN SETUP (run separately after creating the owner in Authentication > Users):
-- insert into public.user_roles (user_id, role)
-- select u.id, 'super_admin'::public.app_role
-- from auth.users u
-- where lower(u.email) = lower('YOUR-ADMIN-EMAIL')
--   and not exists (
--     select 1 from public.user_roles r
--     where r.user_id = u.id and r.role = 'super_admin'::public.app_role
--   );

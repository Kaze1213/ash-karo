-- ============================================================================
-- ASH Collection — atomic admin product save (migration 0006)
-- Creates/updates a product with its images and variants in one transaction.
-- Publishing is refused unless the product has an image and an active variant.
-- ============================================================================

-- Drafts may deactivate variants freely; only published products are guarded.
create or replace function private.guard_variant_deactivate()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status public.product_status;
begin
  if old.is_active and not new.is_active then
    select status into v_status from public.products where id = new.product_id;
    if v_status = 'published' and not exists (
      select 1 from public.product_variants
      where product_id = old.product_id and id <> old.id and is_active
    ) then
      raise exception 'PUBLISH_REQUIREMENTS|a published product needs at least one active variant';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.admin_save_product(p_product jsonb, p_variants jsonb, p_images jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_id uuid;
  v_existing public.products;
  v_cat uuid;
  v_name text;
  v_slug text;
  v_sku text;
  v_short text;
  v_desc text;
  v_fabric text;
  v_fit text;
  v_care text;
  v_tags text[];
  v_weight integer;
  v_price integer;
  v_mrp integer;
  v_status public.product_status;
  v_featured boolean;
  v_is_new boolean;
  v_ord integer := 0;
  v_item jsonb;
  v_img_id uuid;
  v_keep_img uuid[] := '{}';
  v_var_id uuid;
  v_keep_var uuid[] := '{}';
  v_primary uuid;
  v_first_img uuid;
  v_stock integer;
  v_code text;
  v_msg text;
  v_is_new_product boolean := true;
begin
  v_uid := private.require_admin();

  begin
    if p_product is null or jsonb_typeof(p_product) <> 'object' then
      raise exception 'INVALID_INPUT|Missing product data.';
    end if;

    v_id := nullif(btrim(coalesce(p_product ->> 'id', '')), '')::uuid;
    if v_id is not null then
      select * into v_existing from public.products where id = v_id for update;
      if not found then raise exception 'NOT_FOUND|Product not found.'; end if;
      v_is_new_product := false;
    end if;

    v_name := btrim(coalesce(p_product ->> 'name', ''));
    v_slug := lower(btrim(coalesce(p_product ->> 'slug', '')));
    v_sku := upper(btrim(coalesce(p_product ->> 'sku', '')));
    v_short := nullif(left(btrim(coalesce(p_product ->> 'short_description', '')), 300), '');
    v_desc := nullif(left(btrim(coalesce(p_product ->> 'description', '')), 5000), '');
    v_fabric := nullif(left(btrim(coalesce(p_product ->> 'fabric', '')), 200), '');
    v_fit := nullif(left(btrim(coalesce(p_product ->> 'fit', '')), 200), '');
    v_care := nullif(left(btrim(coalesce(p_product ->> 'care', '')), 400), '');
    v_price := nullif(p_product ->> 'price_paise', '')::integer;
    v_mrp := nullif(p_product ->> 'mrp_paise', '')::integer;
    v_weight := nullif(p_product ->> 'weight_grams', '')::integer;
    v_cat := nullif(btrim(coalesce(p_product ->> 'category_id', '')), '')::uuid;
    v_status := coalesce(nullif(btrim(coalesce(p_product ->> 'status', '')), ''), 'draft')::public.product_status;
    v_featured := coalesce((p_product ->> 'is_featured')::boolean, false);
    v_is_new := coalesce((p_product ->> 'is_new')::boolean, false);
    v_tags := coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(p_product -> 'tags') = 'array' then p_product -> 'tags' else '[]'::jsonb end)), '{}'::text[]);

    if char_length(v_name) < 2 or char_length(v_name) > 140 then
      raise exception 'INVALID_INPUT|Product name must be 2–140 characters.';
    end if;
    if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) > 120 then
      raise exception 'INVALID_INPUT|URL slug must use lowercase letters, numbers and single hyphens.';
    end if;
    if v_sku !~ '^[A-Z0-9][A-Z0-9_-]{1,49}$' then
      raise exception 'INVALID_INPUT|Product SKU must be 2–50 characters (letters, numbers, hyphen, underscore).';
    end if;
    if v_price is null or v_price <= 0 then
      raise exception 'INVALID_INPUT|Enter a valid selling price.';
    end if;
    if v_mrp is null or v_mrp < v_price then
      raise exception 'INVALID_INPUT|Regular price (MRP) must be greater than or equal to the selling price.';
    end if;
    if v_price > 100000000 or v_mrp > 100000000 then
      raise exception 'INVALID_INPUT|Price is too large.';
    end if;
    if v_cat is null or not exists (select 1 from public.categories where id = v_cat) then
      raise exception 'INVALID_CATEGORY|Choose a valid category.';
    end if;
    if v_weight is not null and (v_weight <= 0 or v_weight > 100000) then
      raise exception 'INVALID_INPUT|Weight must be between 1 and 100000 grams.';
    end if;
    if exists (select 1 from public.products where slug = v_slug and (v_id is null or id <> v_id)) then
      raise exception 'SLUG_TAKEN|That URL slug is already used by another product.';
    end if;
    if exists (select 1 from public.products where sku = v_sku and (v_id is null or id <> v_id)) then
      raise exception 'SKU_TAKEN|That SKU is already used by another product.';
    end if;

    -- 1. Suspend publishing while media/variants are being changed.
    if not v_is_new_product then
      update public.products set status = 'draft' where id = v_id and status = 'published';
      update public.products set
        category_id = v_cat, name = v_name, slug = v_slug, short_description = v_short, description = v_desc,
        sku = v_sku, price_paise = v_price, mrp_paise = v_mrp, fabric = v_fabric, fit = v_fit, care = v_care,
        tags = v_tags, weight_grams = v_weight, is_featured = v_featured, is_new = v_is_new, status = 'draft'
      where id = v_id;
    else
      insert into public.products (
        category_id, name, slug, short_description, description, sku, price_paise, mrp_paise,
        fabric, fit, care, tags, weight_grams, status, is_featured, is_new
      ) values (
        v_cat, v_name, v_slug, v_short, v_desc, v_sku, v_price, v_mrp, v_fabric, v_fit, v_care,
        v_tags, v_weight, 'draft', v_featured, v_is_new
      ) returning id into v_id;
    end if;

    -- 2. Images: upsert current list, then remove images no longer present.
    if p_images is not null and jsonb_typeof(p_images) = 'array' then
      v_ord := 0;
      for v_item in select value from jsonb_array_elements(p_images) loop
        v_ord := v_ord + 1;
        if coalesce(char_length(btrim(v_item ->> 'url')), 0) < 8 then
          raise exception 'INVALID_IMAGE|Every image needs a valid uploaded file.';
        end if;
        if char_length(coalesce(v_item ->> 'alt_text', '')) > 160 then
          raise exception 'INVALID_IMAGE|Image alt text must be 160 characters or fewer.';
        end if;
        v_img_id := nullif(btrim(coalesce(v_item ->> 'id', '')), '')::uuid;
        if v_img_id is not null and exists (select 1 from public.product_images where id = v_img_id and product_id = v_id) then
          update public.product_images set
            url = btrim(v_item ->> 'url'),
            storage_path = nullif(btrim(coalesce(v_item ->> 'storage_path', '')), ''),
            alt_text = left(btrim(coalesce(v_item ->> 'alt_text', '')), 160),
            color = nullif(btrim(coalesce(v_item ->> 'color', '')), ''),
            sort_order = v_ord,
            is_primary = false
          where id = v_img_id;
        else
          insert into public.product_images (product_id, url, storage_path, alt_text, color, sort_order, is_primary)
          values (v_id, btrim(v_item ->> 'url'), nullif(btrim(coalesce(v_item ->> 'storage_path', '')), ''),
                  left(btrim(coalesce(v_item ->> 'alt_text', '')), 160), nullif(btrim(coalesce(v_item ->> 'color', '')), ''), v_ord, false)
          returning id into v_img_id;
        end if;
        v_keep_img := array_append(v_keep_img, v_img_id);
        if v_first_img is null then v_first_img := v_img_id; end if;
        if coalesce((v_item ->> 'is_primary')::boolean, false) and v_primary is null then v_primary := v_img_id; end if;
      end loop;
      delete from public.product_images where product_id = v_id and not (id = any(v_keep_img));
      if v_primary is null then
        if v_first_img is not null then
          v_primary := v_first_img;
        else
          select id into v_primary from public.product_images where product_id = v_id order by sort_order, created_at limit 1;
        end if;
      end if;
      if v_primary is not null then
        update public.product_images set is_primary = false where product_id = v_id and id <> v_primary and is_primary;
        update public.product_images set is_primary = true where id = v_primary;
      end if;
    end if;

    -- 3. Variants: update or insert; removed variants are deactivated (ledger is kept).
    if p_variants is null or jsonb_typeof(p_variants) <> 'array' then
      raise exception 'INVALID_VARIANTS|Provide at least one size/colour variant.';
    end if;
    if jsonb_array_length(p_variants) > 200 then
      raise exception 'INVALID_VARIANTS|Too many variants.';
    end if;
    v_ord := 0;
    for v_item in select value from jsonb_array_elements(p_variants) loop
      v_ord := v_ord + 1;
      if char_length(btrim(coalesce(v_item ->> 'size', ''))) not between 1 and 20 then
        raise exception 'INVALID_VARIANTS|Every variant needs a size.';
      end if;
      if char_length(btrim(coalesce(v_item ->> 'color', ''))) not between 1 and 40 then
        raise exception 'INVALID_VARIANTS|Every variant needs a colour name.';
      end if;
      if upper(btrim(coalesce(v_item ->> 'sku', ''))) !~ '^[A-Z0-9][A-Z0-9_-]{1,79}$' then
        raise exception 'INVALID_VARIANTS|Variant SKU must be 2–80 characters (A–Z, 0–9, hyphen, underscore).';
      end if;
      if coalesce(v_item ->> 'color_hex', '') !~ '^#[0-9a-fA-F]{6}$' then
        raise exception 'INVALID_VARIANTS|Colour hex must look like #0c0c0d.';
      end if;
      if nullif(v_item ->> 'price_override_paise', '') is not null and (v_item ->> 'price_override_paise')::integer <= 0 then
        raise exception 'INVALID_VARIANTS|Variant price override must be greater than zero.';
      end if;
      v_var_id := nullif(btrim(coalesce(v_item ->> 'id', '')), '')::uuid;
      if v_var_id is not null and exists (select 1 from public.product_variants where id = v_var_id and product_id = v_id) then
        update public.product_variants set
          sku = upper(btrim(v_item ->> 'sku')),
          size = btrim(v_item ->> 'size'),
          color = btrim(v_item ->> 'color'),
          color_hex = lower(v_item ->> 'color_hex'),
          price_override_paise = nullif(v_item ->> 'price_override_paise', '')::integer,
          is_active = coalesce((v_item ->> 'is_active')::boolean, true),
          sort_order = v_ord
        where id = v_var_id;
      else
        v_stock := greatest(0, coalesce(nullif(v_item ->> 'stock', '')::integer, 0));
        if v_stock > 100000 then raise exception 'INVALID_VARIANTS|Stock value is too large.'; end if;
        insert into public.product_variants (product_id, sku, size, color, color_hex, price_override_paise, stock, is_active, sort_order)
        values (v_id, upper(btrim(v_item ->> 'sku')), btrim(v_item ->> 'size'), btrim(v_item ->> 'color'),
                lower(v_item ->> 'color_hex'), nullif(v_item ->> 'price_override_paise', '')::integer, v_stock,
                coalesce((v_item ->> 'is_active')::boolean, true), v_ord)
        returning id into v_var_id;
        if v_stock > 0 then
          insert into public.inventory_movements (variant_id, delta, movement_type, reason, created_by)
          values (v_var_id, v_stock, 'initial', 'Initial stock', v_uid);
        end if;
      end if;
      v_keep_var := array_append(v_keep_var, v_var_id);
    end loop;
    update public.product_variants set is_active = false where product_id = v_id and not (id = any(v_keep_var)) and is_active;

    -- 4. Apply requested status; publishing requires a complete product.
    if v_status = 'published' then
      if not exists (select 1 from public.product_images where product_id = v_id) then
        raise exception 'PUBLISH_REQUIREMENTS|Add at least one product image before publishing.';
      end if;
      if not exists (select 1 from public.product_variants where product_id = v_id and is_active) then
        raise exception 'PUBLISH_REQUIREMENTS|Add at least one active size/colour variant before publishing.';
      end if;
    end if;
    update public.products set
      status = v_status,
      published_at = case when v_status = 'published' and published_at is null then now() else published_at end
    where id = v_id;

    perform private.log_admin(case when v_is_new_product then 'product.create' else 'product.update' end, 'product', v_id::text,
      jsonb_build_object('name', v_name, 'sku', v_sku, 'status', v_status));

    return jsonb_build_object('ok', true, 'product_id', v_id, 'slug', v_slug, 'status', v_status, 'created', v_is_new_product);
  exception when others then
    v_code := split_part(sqlerrm, '|', 1);
    v_msg := substr(sqlerrm, strpos(sqlerrm, '|') + 1);
    if strpos(sqlerrm, '|') = 0 or v_code !~ '^[A-Z_]+$' then
      v_code := 'ERROR';
      v_msg := sqlerrm;
    end if;
    return jsonb_build_object('ok', false, 'code', v_code, 'error', v_msg);
  end;
end;
$$;

revoke execute on function public.admin_save_product(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.admin_save_product(jsonb, jsonb, jsonb) to authenticated;

-- ASH product departments: Male, Female and Kids.
-- Additive migration for the existing production schema. Existing products are
-- assigned to Male so the current catalogue remains visible after deployment.
begin;
alter table public.products add column if not exists department text;
update public.products set department = 'male'
 where department is null or department not in ('male', 'female', 'kids');
alter table public.products alter column department set default 'male';
alter table public.products alter column department set not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.products'::regclass and conname = 'products_department_check') then
    alter table public.products add constraint products_department_check check (department in ('male', 'female', 'kids'));
  end if;
end;
$$;
create index if not exists products_department_status_created_idx on public.products (department, status, created_at desc);

create or replace function public.admin_duplicate_product(p_product_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  p public.products%rowtype;
  v_new_id uuid := gen_random_uuid();
  v_slug text;
  v_sku text;
  v_variant record;
  v_image record;
begin
  if not private.is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select * into p from public.products where id=p_product_id;
  if not found then return jsonb_build_object('ok',false,'code','NOT_FOUND','error','Product not found.'); end if;
  v_slug := left(p.slug, 90) || '-copy-' || substr(replace(v_new_id::text,'-',''),1,6);
  v_sku := left('COPY-' || substr(md5(v_new_id::text),1,12), 40);
  insert into public.products(
    id,slug,name,short_description,description,category_id,department,price_paise,mrp_paise,badge,
    fabric,fit,care_instructions,care,tags,status,is_active,is_featured,is_new,sku,sort_order
  ) values(
    v_new_id,v_slug,left(p.name,150) || ' (Copy)',p.short_description,p.description,p.category_id,
    p.department,p.price_paise,p.mrp_paise,p.badge,p.fabric,p.fit,p.care_instructions,p.care,p.tags,
    'draft',false,false,false,v_sku,p.sort_order
  );
  for v_variant in select * from public.product_variants where product_id=p_product_id order by sort_order loop
    insert into public.product_variants(product_id,sku,size,color,color_hex,price_paise,stock,is_active,sort_order)
    values(v_new_id,left('CP-' || substr(md5(v_variant.sku || v_new_id::text),1,16),40),
      v_variant.size,v_variant.color,v_variant.color_hex,v_variant.price_paise,0,v_variant.is_active,v_variant.sort_order);
  end loop;
  for v_image in select * from public.product_images where product_id=p_product_id order by sort_order,created_at loop
    insert into public.product_images(product_id,url,storage_path,alt_text,color,sort_order,is_primary)
    values(v_new_id,v_image.url,v_image.storage_path,v_image.alt_text,v_image.color,v_image.sort_order,v_image.is_primary);
  end loop;
  insert into public.admin_activity_logs(admin_id,action,entity_type,entity_id,details)
  values(auth.uid(),'product.duplicate','product',v_new_id::text,jsonb_build_object('source_id',p_product_id));
  return jsonb_build_object('ok',true,'product_id',v_new_id,'id',v_new_id,'slug',v_slug);
end;
$function$;

create or replace function public.admin_save_catalogue_product(p_product jsonb,p_variants jsonb,p_images jsonb)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare
  v_id uuid;
  v_status text;
  v_department text;
  v_skus text[];
  v_tags text[];
  v_price integer;
  v_mrp integer;
  v_image_count integer;
  v_variant_count integer;
begin
  if not public.is_store_admin() then raise exception 'Only an authorised ASH administrator can save products.'; end if;
  if p_product is null or jsonb_typeof(p_product) <> 'object' then raise exception 'Product details are missing.'; end if;
  v_id := coalesce(nullif(p_product->>'id','')::uuid,gen_random_uuid());
  v_status := coalesce(nullif(p_product->>'status',''),'draft');
  v_department := lower(coalesce(nullif(trim(p_product->>'department'),''),'male'));
  v_price := coalesce((p_product->>'price_paise')::integer,0);
  v_mrp := coalesce((p_product->>'mrp_paise')::integer,v_price);
  v_tags := array(select jsonb_array_elements_text(coalesce(p_product->'tags','[]'::jsonb)));
  v_skus := array(select item->>'sku' from jsonb_array_elements(coalesce(p_variants,'[]'::jsonb)) as entries(item) where coalesce(item->>'sku','') <> '');
  v_image_count := jsonb_array_length(coalesce(p_images,'[]'::jsonb));
  v_variant_count := jsonb_array_length(coalesce(p_variants,'[]'::jsonb));
  if v_status not in ('draft','published','archived') then raise exception 'Invalid product status.'; end if;
  if v_department not in ('male','female','kids') then raise exception 'Choose Male, Female or Kids for this product.'; end if;
  if v_price <= 0 or v_mrp < v_price then raise exception 'Selling price and MRP are invalid.'; end if;
  if not exists(select 1 from public.categories c where c.id=(p_product->>'category_id')::uuid and c.is_active=true) then raise exception 'Choose an active product category.'; end if;
  if v_status='published' and (v_variant_count=0 or v_image_count=0) then raise exception 'Published products need at least one variant and photograph.'; end if;

  insert into public.products(
    id,slug,name,category_id,department,sku,short_description,description,price_paise,mrp_paise,
    weight_grams,fabric,fit,care,tags,status,is_active,is_featured,is_new,published_at
  ) values(
    v_id,trim(p_product->>'slug'),trim(p_product->>'name'),(p_product->>'category_id')::uuid,
    v_department,trim(p_product->>'sku'),nullif(trim(coalesce(p_product->>'short_description','')),''),
    nullif(trim(coalesce(p_product->>'description','')),''),v_price,v_mrp,nullif(p_product->>'weight_grams','')::integer,
    nullif(trim(coalesce(p_product->>'fabric','')),''),nullif(trim(coalesce(p_product->>'fit','')),''),
    nullif(trim(coalesce(p_product->>'care','')),''),v_tags,'draft',false,
    coalesce((p_product->>'is_featured')::boolean,false),coalesce((p_product->>'is_new')::boolean,false),null
  )
  on conflict(id) do update set
    slug=excluded.slug,name=excluded.name,category_id=excluded.category_id,department=excluded.department,
    sku=excluded.sku,short_description=excluded.short_description,description=excluded.description,
    price_paise=excluded.price_paise,mrp_paise=excluded.mrp_paise,weight_grams=excluded.weight_grams,
    fabric=excluded.fabric,fit=excluded.fit,care=excluded.care,tags=excluded.tags,status='draft',
    is_active=false,is_featured=excluded.is_featured,is_new=excluded.is_new;

  insert into public.product_variants(product_id,sku,size,color,color_hex,stock,in_stock,is_low_stock,is_active,sort_order,price_override_paise)
  select v_id,item->>'sku',item->>'size',item->>'color',coalesce(nullif(item->>'color_hex',''),'#333333'),
    greatest(coalesce((item->>'stock')::integer,0),0),greatest(coalesce((item->>'stock')::integer,0),0)>0,
    false,coalesce((item->>'is_active')::boolean,true),coalesce((item->>'sort_order')::integer,0),
    nullif(item->>'price_override_paise','')::integer
  from jsonb_array_elements(coalesce(p_variants,'[]'::jsonb)) as entries(item)
  where coalesce(item->>'sku','') <> ''
  on conflict(product_id,sku) do update set
    size=excluded.size,color=excluded.color,color_hex=excluded.color_hex,stock=excluded.stock,
    is_active=excluded.is_active,sort_order=excluded.sort_order,price_override_paise=excluded.price_override_paise;
  update public.product_variants set is_active=false where product_id=v_id and not (sku=any(v_skus));
  delete from public.product_images where product_id=v_id;
  insert into public.product_images(product_id,url,storage_path,alt_text,color,sort_order,is_primary)
  select v_id,item->>'url',nullif(item->>'storage_path',''),nullif(item->>'alt_text',''),nullif(item->>'color',''),
    coalesce((item->>'sort_order')::integer,0),coalesce((item->>'is_primary')::boolean,false)
  from jsonb_array_elements(coalesce(p_images,'[]'::jsonb)) as entries(item)
  where coalesce(item->>'url','') <> '';
  update public.products set status=v_status,is_active=(v_status='published'),
    published_at=case when v_status='published' then coalesce(published_at,now()) else null end where id=v_id;
  insert into public.admin_activity_logs(admin_id,action,entity_type,entity_id,details)
  values(auth.uid(),'product.save','product',v_id::text,jsonb_build_object('name',p_product->>'name','status',v_status,'department',v_department));
  return v_id;
end;
$function$;

revoke all on function public.admin_duplicate_product(uuid) from public, anon;
grant execute on function public.admin_duplicate_product(uuid) to authenticated;
revoke all on function public.admin_save_catalogue_product(jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.admin_save_catalogue_product(jsonb,jsonb,jsonb) to authenticated;
commit;

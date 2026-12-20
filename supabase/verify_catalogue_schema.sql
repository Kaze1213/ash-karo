-- Run this read-only check before applying the ASH hosted-admin migration.
-- Every row should report PRESENT. Inspect any MISSING row before running the migration.

with expected(table_name, column_name) as (
  values
    ('categories','id'),
    ('categories','slug'),
    ('categories','name'),
    ('categories','description'),
    ('categories','image_url'),
    ('categories','sort_order'),
    ('categories','is_active'),
    ('products','id'),
    ('products','slug'),
    ('products','name'),
    ('products','category_id'),
    ('products','sku'),
    ('products','short_description'),
    ('products','description'),
    ('products','price_paise'),
    ('products','mrp_paise'),
    ('products','fabric'),
    ('products','fit'),
    ('products','care'),
    ('products','tags'),
    ('products','status'),
    ('products','is_featured'),
    ('products','is_new'),
    ('products','published_at'),
    ('product_images','product_id'),
    ('product_images','url'),
    ('product_images','color'),
    ('product_images','sort_order'),
    ('product_images','is_primary'),
    ('product_variants','product_id'),
    ('product_variants','sku'),
    ('product_variants','size'),
    ('product_variants','color'),
    ('product_variants','color_hex'),
    ('product_variants','stock'),
    ('product_variants','is_active'),
    ('product_variants','sort_order')
)
select
  e.table_name,
  e.column_name,
  coalesce(c.data_type, 'COLUMN OR TABLE MISSING') as actual_type,
  case when c.column_name is null then 'MISSING' else 'PRESENT' end as status
from expected e
left join information_schema.columns c
  on c.table_schema = 'public'
 and c.table_name = e.table_name
 and c.column_name = e.column_name
order by e.table_name, e.column_name;

-- Additional assumptions used by the migration:
-- products.id and categories.id are UUIDs.
-- products.category_id, product_images.product_id and product_variants.product_id
-- reference their parent rows.
-- products.tags is a text[] column.

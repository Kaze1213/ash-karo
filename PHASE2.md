# Phase 2 catalogue integration status

## Implemented

The storefront and dashboard preview read published products, active categories, variants and image URLs through Supabase's REST API. Prices are converted from paise to rupees. The dashboard shows published inventory and exports the displayed inventory as CSV.

## Build configuration

Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in the build environment, then run `node scripts/build.mjs`. The build writes these public connection values into `dist/js/catalogue-config.mjs`. The source configuration is intentionally empty.

The adapter expects the following existing table fields.

- `categories`: id, slug, name, description, image_url, sort_order, is_active
- `products`: id, slug, name, category_id, sku, short_description, description, price_paise, mrp_paise, fabric, fit, care, tags, status, is_featured, is_new, published_at
- `product_images`: product_id, url, color, sort_order, is_primary
- `product_variants`: product_id, sku, size, color, color_hex, stock, is_active, sort_order

Products need a photograph for each colour, or a shared image with an empty colour. The API must return the related image and variant rows.

## Verification and limitations

The automated tests use in-memory catalogue responses. No live Supabase project was connected or changed. A project URL and publishable key were unavailable in this session.

Admin authentication, protected writes, storage uploads, database migrations, inventory history, category editing and cross-device verification remain outstanding. The dashboard is read-only. The previous local editor is retained in source and excluded from the build. Do not treat this branch as a completed production administration system.

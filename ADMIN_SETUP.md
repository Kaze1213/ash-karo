# ASH hosted admin setup

This repository deploys a static storefront and a browser-based admin. Product writes are protected by Supabase Auth, the existing `public.user_roles` administrator roles, Row Level Security and a database RPC. The browser uses only the Supabase publishable key. Never add a secret/service-role key to Vercel frontend variables or source files.

## What is included

- `/admin/`: owner sign-in, product/category manager, stock by size-colour variant, photo upload, draft/publish/archive.
- `js/catalogue-source.mjs`: public read-only catalogue adapter used by the storefront.
- `js/supabase-admin.mjs`: browser-side Auth, REST and Storage client.
- `supabase/migrations/202612190001_hosted_admin_catalogue.sql`: existing-role integration, RLS, product-save RPC and image bucket.
- Product catalogue is stored in the Supabase database; uploaded photographs use the existing public `product-images` bucket.

## One-time Supabase setup

1. Open the ASH Supabase project and go to SQL Editor.
2. First run `supabase/verify_catalogue_schema.sql`. Existing installations may show missing compatibility columns; the migration adds these in place and backfills legacy category images, product care, product status and image paths. Stop if core tables or relationships are missing.
3. Only after the schema check passes, paste and run the complete file `supabase/migrations/202612190001_hosted_admin_catalogue.sql`. The migration runs in a transaction; if a statement fails, the transaction should roll back.
4. In Authentication → Users, create the owner's admin account using an email and a strong password.
5. Run the following SQL, replacing the email with the exact email used for that Auth account. This grants the existing `super_admin` role and avoids inserting a duplicate role:

   ```sql
   insert into public.user_roles (user_id, role, granted_by, created_at)
   select u.id, 'super_admin'::public.app_role, null, now()
   from auth.users u
   where lower(u.email) = lower('YOUR-ADMIN-EMAIL')
     and not exists (
       select 1 from public.user_roles r
       where r.user_id = u.id and r.role = 'super_admin'::public.app_role
     );
   ```

   Confirm exactly one matching role row exists for the owner. Do not grant this role to a customer account.
6. Confirm that Storage contains the existing public bucket named `product-images`. The migration reuses it and sets uploads to JPG, PNG and WebP, 5 MB per file. Existing `storage_path` photo references are retained and exposed through the new `url` compatibility column.

The migration replaces row-level policies only on `categories`, `products`, `product_images` and `product_variants`. It leaves carts, profiles, orders and other commerce tables untouched. Existing catalogue policies on those four tables are replaced so old permissive policies cannot override the owner-only write rules.

## Vercel setup

In the Vercel project that deploys this repository, set these Production (and Preview, if needed) Environment Variables:

- `SUPABASE_URL`: `https://YOUR_PROJECT_REF.supabase.co`
- `SUPABASE_PUBLISHABLE_KEY`: the `sb_publishable_...` value from Supabase Settings → API Keys.

Use the Supabase **publishable** key only. Do not use `sb_secret_...`, legacy `service_role`, database passwords or JWT signing secrets.

Build settings are defined in `vercel.json`:

- Build command: `npm run build`
- Output directory: `dist`

Redeploy after changing environment variables.

## Using the ASH admin

1. Open `https://YOUR-DOMAIN/admin/`.
2. Sign in with the owner email/password created in Supabase Auth and granted `admin` or `super_admin` in `public.user_roles`.
3. Select **Add product**.
4. Enter the real product name, URL slug, product SKU, category, selling price and MRP.
5. Add each colour and upload actual product photographs. JPG, PNG and WebP are accepted, up to 5 MB each.
6. Add one variant row for every size-colour combination. Each row needs a unique SKU and stock quantity.
7. Save as **Draft** to keep it off the storefront, or choose **Published** to publish it.
8. Published products appear on the storefront after the page reloads. The shop filters use active database categories.
9. Edit a product to update price, photos, variants or stock. Archive it to remove it from the public shop without destroying the record.
10. Add, edit or disable categories in the Categories section. Disabling a category hides it from the public shop; products assigned to it will not appear until it is re-enabled or reassigned.

## Before launch

- Add real product photography, verify generated product SKUs, and physically count stock. Legacy `in_stock` flags do not contain quantities, so new `stock` values start at zero and must be entered accurately. The database is deliberately not seeded with fake products.
- Confirm shipping charge, free-shipping threshold, delivery areas, dispatch time, returns/refunds, business address/contact details and GST/tax treatment before opening checkout.
- Checkout and payment processing are not enabled by this admin release. Do not accept payment for an order until a server-side order flow, Razorpay order creation, signature/webhook verification, inventory reservation and order notifications have been implemented and tested.
- Verify the admin login, product publish/unpublish, photo upload, storefront listing and mobile layout in the deployed Preview before merging to the production branch.
- Keep the previous production deployment available for instant rollback.

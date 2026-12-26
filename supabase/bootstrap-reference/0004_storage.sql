-- ============================================================================
-- ASH Collection — Storage buckets and policies (migration 0004)
-- Only admins can upload/change/delete assets; anyone can read public assets.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('product-images', 'product-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('site-assets', 'site-assets', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "ash_public_read_assets" on storage.objects;
create policy "ash_public_read_assets" on storage.objects
  for select to anon, authenticated
  using (bucket_id in ('product-images', 'site-assets'));

drop policy if exists "ash_admin_upload_assets" on storage.objects;
create policy "ash_admin_upload_assets" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('product-images', 'site-assets') and (select private.is_admin()));

drop policy if exists "ash_admin_update_assets" on storage.objects;
create policy "ash_admin_update_assets" on storage.objects
  for update to authenticated
  using (bucket_id in ('product-images', 'site-assets') and (select private.is_admin()))
  with check (bucket_id in ('product-images', 'site-assets') and (select private.is_admin()));

drop policy if exists "ash_admin_delete_assets" on storage.objects;
create policy "ash_admin_delete_assets" on storage.objects
  for delete to authenticated
  using (bucket_id in ('product-images', 'site-assets') and (select private.is_admin()));

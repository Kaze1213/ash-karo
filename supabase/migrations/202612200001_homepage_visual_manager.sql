-- ASH homepage and category visual management.
-- Apply once after deploying the matching preview code.
begin;

create table if not exists public.store_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.store_settings enable row level security;
grant select on public.store_settings to anon, authenticated;
grant insert, update, delete on public.store_settings to authenticated;

drop policy if exists store_settings_public_read on public.store_settings;
drop policy if exists store_settings_admin_insert on public.store_settings;
drop policy if exists store_settings_admin_update on public.store_settings;
drop policy if exists store_settings_admin_delete on public.store_settings;

create policy store_settings_public_read
  on public.store_settings for select to anon, authenticated
  using (true);
create policy store_settings_admin_insert
  on public.store_settings for insert to authenticated
  with check (public.is_store_admin());
create policy store_settings_admin_update
  on public.store_settings for update to authenticated
  using (public.is_store_admin()) with check (public.is_store_admin());
create policy store_settings_admin_delete
  on public.store_settings for delete to authenticated
  using (public.is_store_admin());

insert into public.store_settings (key, value)
values ('homepage', '{"image_url":""}'::jsonb)
on conflict (key) do nothing;

commit;

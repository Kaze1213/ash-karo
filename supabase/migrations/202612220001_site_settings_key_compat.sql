-- Allow the dotted setting namespaces used by the current ASH admin/storefront.
-- The original bootstrap schema permits lowercase letters, digits, underscores
-- and dots. Some pre-existing projects retained a narrower legacy constraint,
-- which rejects keys such as "home.hero" when the admin first inserts them.
--
-- Preserve any already-stored legacy keys outside the canonical pattern as
-- explicit exceptions. No site_settings rows or values are changed.
begin;

do $$
declare
  v_legacy_keys text[];
begin
  if to_regclass('public.site_settings') is null then
    raise exception 'ASH settings-key compatibility precondition failed: public.site_settings is missing.';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'site_settings'
      and column_name = 'key'
      and data_type = 'text'
  ) then
    raise exception 'ASH settings-key compatibility precondition failed: public.site_settings.key must be text.';
  end if;

  select coalesce(array_agg(key order by key), array[]::text[])
    into v_legacy_keys
  from public.site_settings
  where key !~ '^[a-z0-9_.]+$';

  alter table public.site_settings
    drop constraint if exists site_settings_key_check;

  execute format(
    'alter table public.site_settings add constraint site_settings_key_check check (key ~ %L or key = any (%L::text[]))',
    '^[a-z0-9_.]+$',
    v_legacy_keys::text
  );
end;
$$;

comment on constraint site_settings_key_check on public.site_settings is
  'Allows canonical ASH setting keys (lowercase letters, digits, underscores and dots) while preserving keys that existed before this compatibility repair.';

commit;

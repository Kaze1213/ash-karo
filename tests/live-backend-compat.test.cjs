/* Compatibility checks for the live backend against the existing, pre-migration schema. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const backend = fs.readFileSync(path.resolve(__dirname, '../js/prod/backend-live.js'), 'utf8');

test('storefront product selection does not require columns added by compatibility migrations', () => {
  const select = backend.match(/const PRODUCT_SELECT = '([^']+)';/);
  assert.ok(select, 'PRODUCT_SELECT must remain a static PostgREST select string');
  assert.ok(!select[1].includes('weight_grams'), 'weight_grams is not present before migration 001');
  assert.ok(!select[1].includes('price_override_paise'), 'price_override_paise is not present before migration 001');
  assert.match(backend, /price_override_paise: variant\.price_override_paise \?\? variant\.price_paise \?\? null/);
});

test('admin product saves support both the legacy and migrated variant price columns', () => {
  assert.match(backend, /price_paise: variant\.price_override_paise \?\? variant\.price_paise \?\? null/);
  assert.match(backend, /aliasColumnMissing/);
  assert.match(backend, /update\(\{ price_paise: variant\.price_override_paise \?\? variant\.price_paise \?\? null \}\)/);
});



test('site settings key constraint accepts dotted app namespaces and preserves legacy keys', () => {
  const migration = fs.readFileSync(path.resolve(__dirname, '../supabase/migrations/202612220001_site_settings_key_compat.sql'), 'utf8');
  const seed = fs.readFileSync(path.resolve(__dirname, '../supabase/bootstrap-reference/0005_seed.sql'), 'utf8');
  assert.match(seed, /\('home\.hero'/);
  assert.match(migration, /drop constraint if exists site_settings_key_check/);
  assert.match(migration, /key ~ %L or key = any \(%L::text\[\]\)/);
  assert.match(migration, /where key !~ '\^\[a-z0-9_\.\]\+\
  const adminOrderDetail = fs.readFileSync(path.resolve(__dirname, '../admin/views/order-detail.js'), 'utf8');
  const migration = fs.readFileSync(path.resolve(__dirname, '../supabase/migrations/202612210002_existing_storefront_rpcs.sql'), 'utf8');
  assert.match(adminOrderDetail, /confirmed: \['processing', 'cancelled'\]/);
  assert.doesNotMatch(adminOrderDetail, /confirmed: \['processing', 'packed', 'cancelled'\]/);
  assert.match(migration, /when 'Confirmed' then p_to in \('Processing','Cancelled'\)/);
});
/);
  assert.match(migration, /v_legacy_keys::text/);
  assert.match(migration, /commit;/);
});

test('admin order status choices do not offer a transition rejected by the live SQL guard', () => {
  const adminOrderDetail = fs.readFileSync(path.resolve(__dirname, '../admin/views/order-detail.js'), 'utf8');
  const migration = fs.readFileSync(path.resolve(__dirname, '../supabase/migrations/202612210002_existing_storefront_rpcs.sql'), 'utf8');
  assert.match(adminOrderDetail, /confirmed: \['processing', 'cancelled'\]/);
  assert.doesNotMatch(adminOrderDetail, /confirmed: \['processing', 'packed', 'cancelled'\]/);
  assert.match(migration, /when 'Confirmed' then p_to in \('Processing','Cancelled'\)/);
});

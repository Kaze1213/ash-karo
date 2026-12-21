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


test('admin order status choices exactly match the live Postgres transition guard', () => {
  const adminOrderDetail = fs.readFileSync(path.resolve(__dirname, '../admin/views/order-detail.js'), 'utf8');
  const migration = fs.readFileSync(path.resolve(__dirname, '../supabase/migrations/202612210002_existing_storefront_rpcs.sql'), 'utf8');
  const uiBlock = adminOrderDetail.match(/const TRANSITIONS = \\{([\\s\\S]*?)\\n\\};/);
  const sqlBlock = migration.match(/allowed := case([\\s\\S]*?)end;/);
  assert.ok(uiBlock, 'Admin transition map must exist');
  assert.ok(sqlBlock, 'Database order transition guard must exist');

  const ui = {};
  for (const match of uiBlock[1].matchAll(/([a-z_]+): \\[([^\\]]*)\\]/g)) {
    ui[match[1]] = [...match[2].matchAll(/'([a-z_]+)'/g)].map((item) => item[1]);
  }
  const db = {};
  for (const match of sqlBlock[1].matchAll(/when '([A-Za-z]+)' then p_to in \\(([^)]+)\\)/g)) {
    db[match[1].toLowerCase()] = [...match[2].matchAll(/'([A-Za-z]+)'/g)].map((item) => item[1].toLowerCase());
  }
  db.refunded = [];
  assert.deepEqual(ui, db, 'Admin must not offer transitions rejected by private.apply_order_status');
});

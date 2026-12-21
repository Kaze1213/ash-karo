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

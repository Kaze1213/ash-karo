const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { normalizeCatalogue, loadCatalogue } = require('../js/catalogue-source.mjs');

const category = {
  id: 'category-1',
  slug: 't-shirts',
  name: 'T-Shirts',
  description: 'Everyday tees',
  is_active: true,
  sort_order: 1
};

const publishedProduct = {
  id: 'product-1',
  slug: 'ash-oversized-tee',
  name: 'ASH Oversized Tee',
  category_id: 'category-1',
  sku: 'ASH-TEE-001',
  status: 'published',
  price_paise: 59900,
  mrp_paise: 79900,
  short_description: 'A real product description.',
  description: 'Cotton oversized T-shirt.',
  tags: ['cotton', 'oversized'],
  is_featured: true,
  is_new: true,
  product_images: [
    { url: 'https://images.example/black-front.webp', color: 'Black', is_primary: true, sort_order: 0 },
    { url: 'https://images.example/black-back.webp', color: 'Black', is_primary: false, sort_order: 1 }
  ],
  product_variants: [
    { sku: 'ASH-TEE-001-BLK-M', size: 'M', color: 'Black', color_hex: '#111111', stock: 4, is_active: true, sort_order: 0 },
    { sku: 'ASH-TEE-001-BLK-L', size: 'L', color: 'Black', color_hex: '#111111', stock: 2, is_active: true, sort_order: 1 },
    { sku: 'ASH-TEE-001-BLK-XL', size: 'XL', color: 'Black', color_hex: '#111111', stock: 0, is_active: false, sort_order: 2 }
  ]
};

test('the committed catalogue contains categories but no invented products', () => {
  const catalogue = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/catalogue.json'), 'utf8'));
  assert.ok(Array.isArray(catalogue.categories));
  assert.ok(catalogue.categories.length > 0);
  assert.deepEqual(catalogue.products, []);
});

test('maps published products, prices, photos and active variants into storefront format', () => {
  const data = normalizeCatalogue([category], [publishedProduct]);
  assert.equal(data.categories[0].id, 't-shirts');
  assert.equal(data.products.length, 1);
  assert.equal(data.products[0].id, 'ash-oversized-tee');
  assert.equal(data.products[0].price, 599);
  assert.equal(data.products[0].mrp, 799);
  assert.deepEqual(data.products[0].sizes, ['M', 'L']);
  assert.equal(data.products[0].colors[0].images.length, 2);
  assert.equal(data.products[0].variants.length, 2);
  assert.equal(data.products[0].featured, true);
  assert.equal(data.products[0].newArrival, true);
});

test('does not publish drafts, inactive categories, products without photos or variants', () => {
  const draft = { ...publishedProduct, id: 'draft', status: 'draft' };
  const noPhotos = { ...publishedProduct, id: 'no-photos', product_images: [] };
  const noVariants = { ...publishedProduct, id: 'no-variants', product_variants: [] };
  const data = normalizeCatalogue([category], [draft, noPhotos, noVariants]);
  assert.equal(data.products.length, 0);

  const inactive = normalizeCatalogue([{ ...category, is_active: false }], [publishedProduct]);
  assert.equal(inactive.categories.length, 0);
  assert.equal(inactive.products.length, 0);
});

test('loads category and product rows with the public key and reports HTTP errors', async () => {
  const calls = [];
  const data = await loadCatalogue(
    { url: 'https://project.example.supabase.co', publishableKey: 'sb_publishable_test' },
    async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        json: async () => url.includes('/categories?') ? [category] :
          url.includes('/products?') ? [publishedProduct] : [{ key: 'homepage', value: { image_url: 'https://images.example/hero.webp' } }]
      };
    }
  );
  assert.equal(calls.length, 3);
  assert.ok(calls.some(call => call.url.includes('/categories?')));
  assert.ok(calls.some(call => call.url.includes('/products?')));
  assert.ok(calls.some(call => call.url.includes('/store_settings?')));
  assert.equal(data.settings.homepage.image_url, 'https://images.example/hero.webp');
  for (const call of calls) {
    assert.equal(call.options.headers.apikey, 'sb_publishable_test');
    assert.equal(call.options.headers.Authorization, 'Bearer sb_publishable_test');
  }
  assert.equal(data.products.length, 1);

  await assert.rejects(
    loadCatalogue({ url: '', publishableKey: '' }),
    /not configured/
  );
  await assert.rejects(
    loadCatalogue(
      { url: 'https://project.example.supabase.co', publishableKey: 'sb_publishable_test' },
      async () => ({ ok: false, status: 401, text: async () => 'permission denied' })
    ),
    /401/
  );
});


test('hosted admin uses the existing role system and removes duplicate storage policies', () => {
  const adminSource = fs.readFileSync(path.join(__dirname, '..', 'js/supabase-admin.mjs'), 'utf8');
  const migration = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/202612190001_hosted_admin_catalogue.sql'), 'utf8');
  assert.match(adminSource, /\/rest\/v1\/rpc\/is_store_admin/);
  assert.doesNotMatch(adminSource, /store_admins/);
  assert.match(migration, /select coalesce\(private\.is_admin\(\), false\)/);
  assert.doesNotMatch(migration, /create table if not exists public\.store_admins/i);
  assert.match(migration, /drop policy if exists "product images admin insert" on storage\.objects/i);
  assert.match(migration, /drop policy if exists "product images admin update" on storage\.objects/i);
  assert.match(migration, /drop policy if exists "product images admin delete" on storage\.objects/i);
  assert.match(migration, /'super_admin'::public\.app_role/);
});

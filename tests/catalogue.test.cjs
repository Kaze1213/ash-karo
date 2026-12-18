const test = require('node:test');
const assert = require('node:assert/strict');

const category = { id: 'c1', slug: 'shirts', name: 'Shirts', is_active: true, sort_order: 1 };
const product = {
  id: 'p1', slug: 'linen-shirt', name: 'Linen shirt', category_id: 'c1', sku: 'LS',
  status: 'published', price_paise: 49900, mrp_paise: 59900, tags: ['linen'],
  product_images: [{ url: 'https://example.test/shirt.jpg', color: 'Blue', is_primary: true, sort_order: 0 }],
  product_variants: [{ sku: 'LS-B-M', size: 'M', color: 'Blue', color_hex: '#123456', stock: 3, is_active: true }]
};

test('maps published products, prices and variants to storefront format', async () => {
  const { normalizeCatalogue } = await import('../js/catalogue-source.mjs');
  const data = normalizeCatalogue([category], [product, { ...product, status: 'draft' }]);
  assert.equal(data.products.length, 1);
  assert.equal(data.products[0].price, 499);
  assert.equal(data.products[0].colors[0].name, 'Blue');
  assert.equal(data.products[0].variants[0].stock, 3);
  assert.equal(data.categories[0].id, 'shirts');
});
test('omits products without photographs or active categories', async () => {
  const { normalizeCatalogue } = await import('../js/catalogue-source.mjs');
  assert.equal(normalizeCatalogue([category], [{ ...product, product_images: [] }]).products.length, 0);
  assert.equal(normalizeCatalogue([{ ...category, is_active: false }], [product]).products.length, 0);
});
test('reports connection failures without falling back to local products', async () => {
  const { loadCatalogue } = await import('../js/catalogue-source.mjs');
  await assert.rejects(loadCatalogue({ url: '', publishableKey: '' }), /not configured/);
  await assert.rejects(loadCatalogue({ url: 'https://example.test', publishableKey: 'test' }, async () => ({ ok: false, status: 503 })), /503/);
});
test('loads both catalogue resources', async () => {
  const { loadCatalogue } = await import('../js/catalogue-source.mjs');
  const urls = [];
  const data = await loadCatalogue({ url: 'https://example.test', publishableKey: 'test' }, async url => {
    urls.push(url);
    return { ok: true, json: async () => url.includes('/categories?') ? [category] : [product] };
  });
  assert.equal(urls.length, 2);
  assert.equal(data.products.length, 1);
});

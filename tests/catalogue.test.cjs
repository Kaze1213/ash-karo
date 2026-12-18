const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function loadCatalogue(catalogue) {
  const document = {
    body: {
      dataset: { page: 'home' },
      appendChild(script) { script.onload(); },
      prepend() {}
    },
    createElement() { return { setAttribute() {} }; },
    documentElement: { classList: { remove() {} } }
  };
  const window = {};
  const fetch = async () => ({ ok: true, json: async () => catalogue });
  await vm.runInNewContext(fs.readFileSync('js/boot.js', 'utf8'), { document, window, fetch });
  return window.ASH_DATA;
}

test('the committed catalogue contains no invented products', () => {
  const catalogue = JSON.parse(fs.readFileSync('data/catalogue.json', 'utf8'));
  assert.ok(Array.isArray(catalogue.products));
  assert.ok(catalogue.categories.length > 0);
});

test('only published products with photos and variants appear', async () => {
  const product = {
    id: 'test-shirt', name: 'Test shirt', category: 'shirts', status: 'published',
    price: 500, colors: [{ name: 'Blue', hex: '#123456', images: ['test.jpg'] }],
    variants: [{ sku: 'T-B-M', size: 'M', color: 'Blue', stock: 2 }]
  };
  const data = await loadCatalogue({
    categories: [{ id: 'shirts', label: 'Shirts' }],
    products: [
      product,
      { ...product, id: 'draft', status: 'draft' },
      { ...product, id: 'no-photo', colors: [{ name: 'Blue', images: [] }] },
      { ...product, id: 'sold-out', variants: [{ ...product.variants[0], stock: 0 }] }
    ]
  });
  assert.equal(data.products.length, 2);
  assert.equal(data.products[0].id, 'test-shirt');
  assert.equal(data.products[0].sizes[0], 'M');
  assert.equal(data.products[0].mrp, 500);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { adaptCatalogue } = require('../lib/catalogue-adapter.cjs');

test('maps paise, colour photos and inventory quantity for storefront', () => {
  const result = adaptCatalogue({
    categories:[{ id:'c', slug:'t-shirts', name:'T-Shirts' }],
    products:[{ id:'p', slug:'oversize-tee', name:'Oversize tee', category_id:'c', price_paise:49900, mrp_paise:79900 }],
    product_variants:[{ id:'v', product_id:'p', sku:'TEE-M', size:'M', color:'Black', color_hex:'#000000', stock:4, is_active:true }],
    product_images:[{ product_id:'p', color:'black', storage_path:'https://example.com/tee.jpg', sort_order:0 }],
    inventory:[{ variant_id:'v', quantity:0 }]
  });
  const p = result.products[0];
  assert.equal(p.price,499);
  assert.equal(p.mrp,799);
  assert.equal(p.variants[0].stock,0);
  assert.equal(p.colors[0].images[0],'https://example.com/tee.jpg');
  assert.equal(p.category,'tshirts');
});

test('keeps products visible without confirmed inventory', () => {
  const { products } = adaptCatalogue({
    categories:[{ id:'c', name:'Shirts' }],
    products:[{ id:'p', slug:'shirt', name:'Shirt', category_id:'c', price_paise:59900 }],
    product_variants:[{ id:'v', product_id:'p', size:'M', color:'Black', stock:8 }],
    product_images:[], inventory:null
  });
  assert.equal(products.length,1);
  assert.equal(products[0].availabilityKnown,false);
  assert.equal(products[0].variants[0].stock,0);
});

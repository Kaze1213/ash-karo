const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

function preview() {
  let stored;
  const db = {
    close() {},
    transaction(_name, mode) {
      let pending = structuredClone(stored), aborted = false;
      const tx = { abort() { aborted = true; if (tx.onabort) tx.onabort(); } };
      tx.objectStore = () => ({
        get() {
          const request = {};
          queueMicrotask(() => {
            request.result = structuredClone(pending);
            if (request.onsuccess) request.onsuccess();
            if (!aborted) { if (mode === 'readwrite') stored = pending; if (tx.oncomplete) tx.oncomplete(); }
          });
          return request;
        },
        put(value) { pending = structuredClone(value); }
      });
      return tx;
    }
  };
  const indexedDB = { open() { const request = { result: db }; queueMicrotask(() => request.onsuccess()); return request; } };
  const window = {};
  vm.runInNewContext(fs.readFileSync('js/preview-data.js','utf8'), { window, indexedDB, crypto:webcrypto });
  return window.ASH_PREVIEW;
}

test('preview order reduces variant stock and records pending status', async () => {
  const p = preview();
  await p.change(s => { s.enabled = true; s.products.push({ id:'tee', name:'Tee', status:'published', price:499, variants:[{ size:'M', color:'Black', stock:3 }] }); });
  const order = await p.placeOrder([{ id:'tee', size:'M', color:'Black', qty:2 }],{ name:'Test' },79);
  assert.equal(order.total,1077);
  assert.equal(order.status,'Pending');
  const state = await p.read();
  assert.equal(state.products[0].variants[0].stock,1);
  assert.equal(state.orders.length,1);
  await assert.rejects(p.placeOrder([{ id:'tee', size:'M', color:'Black', qty:2 }],{},79));
  assert.equal((await p.read()).orders.length,1);
});

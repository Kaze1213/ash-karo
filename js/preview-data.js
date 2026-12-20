/* Browser-local preview storage. This is not a shared order database. */
(function () {
  'use strict';
  const empty = () => ({ enabled: false, products: [], orders: [] });
  function database() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('ash-store-preview', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('state');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function change(update) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('state', 'readwrite');
      const store = tx.objectStore('state');
      const request = store.get('store');
      let result;
      request.onsuccess = () => {
        try {
          const state = request.result || empty();
          result = update(state);
          store.put(state, 'store');
        } catch (error) { reject(error); tx.abort(); }
      };
      tx.oncomplete = () => { db.close(); resolve(result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || Error('Preview storage unavailable')); };
    });
  }
  async function read() {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('state', 'readonly');
      const request = tx.objectStore('state').get('store');
      request.onsuccess = () => resolve(request.result || empty());
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => db.close();
    });
  }
  function placeOrder(items, contact, shipping) {
    return change(state => {
      if (!state.enabled) throw Error('Enable the local preview in the dashboard first.');
      if (!items.length) throw Error('Your bag is empty.');
      const lines = items.map(item => {
        const product = state.products.find(p => p.id === item.id && p.status === 'published');
        const variant = product && product.variants.find(v => v.size === item.size && v.color === item.color);
        if (!variant || !Number.isInteger(item.qty) || item.qty < 1 || variant.stock < item.qty) throw Error('An item is no longer available. Update your bag.');
        variant.stock -= item.qty;
        return { id: product.id, name: product.name, size: item.size, color: item.color, qty: item.qty, price: product.price };
      });
      const subtotal = lines.reduce((sum, line) => sum + line.price * line.qty, 0);
      const createdAt = new Date().toISOString();
      const order = { id: 'ASH-' + crypto.randomUUID().slice(0, 8).toUpperCase(), createdAt, status: 'Pending', history: [{ status:'Pending', at:createdAt }], contact, lines, subtotal, shipping, total: subtotal + shipping, payment: 'COD preview' };
      state.orders.unshift(order);
      return order;
    });
  }
  window.ASH_PREVIEW = { read, change, placeOrder };
})();

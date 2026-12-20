(async function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const node = (tag, value) => { const el = document.createElement(tag); if (value != null) el.textContent = String(value); return el; };
  const row = values => { const tr = node('tr'); values.forEach(v => tr.append(node('td',v))); return tr; };
  function showLocalPreview() {
    ['localNotice','newProduct','export','orderFilterLabel','heroForm'].forEach(id => { $(id).hidden = false; });
    $('heroUnavailable').hidden = true;
    $('introDescription').textContent = 'Local preview workspace.';
    const script = document.createElement('script'); script.src = 'studio.js'; document.body.append(script);
  }
  function renderCatalogue(data) {
    $('connectionStatus').textContent = 'Connected to Supabase · read-only catalogue';
    $('introDescription').textContent = 'Store overview';
    const known = data.products.every(p => p.availabilityKnown !== false);
    const variants = data.products.flatMap(p => p.variants.map(v => ({ ...v, product:p.name, known:p.availabilityKnown !== false })));
    const metrics = [
      ['Products',data.products.length], ['Published',data.products.length],
      ['Units',known ? variants.reduce((n,v) => n+v.stock,0) : '—'],
      ['Low stock',known ? variants.filter(v => v.stock > 0 && v.stock <= 5).length : '—'],
      ['Pending orders','—'], ['Delivered value','—']
    ];
    $('metrics').replaceChildren(...metrics.map(([label,value]) => {
      const card = node('div'); card.className = 'metric'; card.append(node('strong',value),node('span',label)); return card;
    }));
    $('productRows').replaceChildren(...data.products.map(p => {
      const tr = row([p.name,'Published','₹'+p.price.toLocaleString('en-IN')]);
      const cell = node('td'), link = node('a','View'); link.href = '../product.html?id='+encodeURIComponent(p.id); cell.append(link); tr.append(cell); return tr;
    }));
    if (!data.products.length) $('productRows').append(row(['No published products.','','','']));
    $('inventoryRows').replaceChildren(...variants.map(v => row([v.product,v.sku,v.size,v.color,v.known ? v.stock : 'Unavailable'])));
    if (!variants.length) $('inventoryRows').append(row(['No variants available.','','','','']));
    $('orderRows').replaceChildren(node('p','Live order management is not connected.'));
  }
  try {
    const response = await fetch('/api/catalogue');
    if (!response.ok) throw Error('Unavailable');
    const data = await response.json();
    if (data.source !== 'supabase' || !Array.isArray(data.products)) throw Error('Unavailable');
    renderCatalogue(data);
  } catch (error) {
    $('connectionStatus').textContent = 'Live catalogue connection unavailable.';
    if (['localhost','127.0.0.1'].includes(location.hostname)) showLocalPreview();
    else {
      $('productRows').append(row(['Catalogue unavailable.','','','']));
      $('inventoryRows').append(row(['Inventory unavailable.','','','','']));
      $('orderRows').append(node('p','Live order management is not connected.'));
    }
  }
})();

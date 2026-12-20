(async function () {
  const status = document.getElementById('connectionStatus');
  const list = document.getElementById('connectedProducts');
  try {
    const response = await fetch('/api/catalogue');
    if (!response.ok) throw Error('Unavailable');
    const data = await response.json();
    if (data.source !== 'supabase') throw Error('Unavailable');
    status.textContent = 'Connected catalogue · read-only view · '+data.products.length+' products';
    for (const product of data.products) {
      const row = document.createElement('p');
      const units = product.variants.reduce((n,v) => n+v.stock,0);
      row.textContent = product.name+' · ₹'+product.price.toLocaleString('en-IN')+' · '+units+' units';
      list.append(row);
    }
  } catch (error) { status.textContent = 'Live catalogue connection unavailable. Local preview remains separate.'; }
})();

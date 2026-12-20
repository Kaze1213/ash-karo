(function () {
  'use strict';
  const P = window.ASH_PREVIEW, $ = id => document.getElementById(id);
  const form = $('productForm');
  const statuses = ['Pending','Confirmed','Packed','Shipped','Delivered','Cancelled','Returned'];
  const nextStatus = { Pending:['Confirmed','Cancelled'], Confirmed:['Packed','Cancelled'], Packed:['Shipped','Cancelled'], Shipped:['Delivered'], Delivered:['Returned'], Cancelled:[], Returned:[] };
  let state = { enabled: false, products: [], orders: [] }, categories = [], editing = null, photos = {};
  const message = text => { $('status').textContent = text; };
  function node(tag, text) { const el = document.createElement(tag); if (text != null) el.textContent = text; return el; }
  function button(text, action) { const b = node('button', text); b.type = 'button'; b.onclick = action; return b; }
  function row(values) { const r = node('tr'); values.forEach(v => r.append(node('td', v))); return r; }
  function inventory() { return state.products.flatMap(p => p.variants.map(v => ({ product: p.name, ...v }))); }
  async function refresh() { state = await P.read(); render(); }
  function render() {
    if (state.hero) ['kicker','line1','line2','caption'].forEach(k => { $('heroForm').elements[k].value = state.hero[k]; });
    $('enable').textContent = state.enabled ? 'Disable local preview' : 'Enable local preview';
    const items = inventory();
    const metrics = [['Products',state.products.length],['Published',state.products.filter(p => p.status === 'published').length],['Units',items.reduce((n,v) => n+v.stock,0)],['Low stock',items.filter(v => v.stock > 0 && v.stock <= 5).length],['Pending orders',state.orders.filter(o => o.status === 'Pending').length],['Delivered value','₹'+state.orders.filter(o => o.status === 'Delivered').reduce((n,o) => n+o.total,0)]];
    $('metrics').replaceChildren(...metrics.map(([label,value]) => { const c = node('div'); c.className = 'metric'; c.append(node('strong',value),node('span',label)); return c; }));
    $('productRows').replaceChildren();
    state.products.forEach(p => { const r = row([p.name,p.status,'₹'+p.price]); const c = node('td'); c.append(button('Edit',() => openProduct(p))); r.append(c); $('productRows').append(r); });
    if (!state.products.length) $('productRows').append(row(['No preview products yet.','','','']));
    $('inventoryRows').replaceChildren(...items.map(v => row([v.product,v.sku,v.size,v.color,v.stock])));
    $('orderRows').replaceChildren();
    const filtered = state.orders.filter(o => $('orderFilter').value === 'All' || o.status === $('orderFilter').value);
    filtered.forEach(o => {
      const card = node('article'); card.className = 'order-card';
      card.append(node('strong',o.id+' · ₹'+o.total),node('p',new Date(o.createdAt).toLocaleString('en-IN')),node('p',o.contact.name+' · '+o.contact.city+' '+o.contact.pin));
      card.append(node('p',o.contact.address+' · '+o.contact.state));
      o.lines.forEach(l => card.append(node('p',l.name+' / '+l.size+' / '+l.color+' × '+l.qty)));
      (o.history || []).forEach(h => card.append(node('p',h.status+' · '+new Date(h.at).toLocaleString('en-IN'))));
      const select = node('select'); select.setAttribute('aria-label','Status for '+o.id);
      [o.status,...(nextStatus[o.status] || [])].forEach(s => select.add(new Option(s,s))); select.value = o.status;
      select.onchange = async () => { try { await P.change(s => {
        const order = s.orders.find(x => x.id === o.id), next = select.value;
        if (!order || !(nextStatus[order.status] || []).includes(next)) throw Error('Status cannot be changed to that stage.');
        if (next === 'Cancelled' || next === 'Returned') order.lines.forEach(line => {
          const product = s.products.find(p => p.id === line.id);
          const variant = product && product.variants.find(v => v.size === line.size && v.color === line.color);
          if (variant) variant.stock += line.qty;
        });
        order.status = next; (order.history ||= []).push({ status:next, at:new Date().toISOString() });
      }); await refresh(); message('Order status updated.'); } catch (e) { message(e.message); await refresh(); } };
      card.append(select); $('orderRows').append(card);
    });
    if (!filtered.length) $('orderRows').append(node('p','No matching preview orders.'));
  }
  function openProduct(p) {
    editing = p ? p.id : null; photos = {};
    form.reset();
    if (p) {
      ['name','id','category','price','mrp','description','fabric','fit','care','status'].forEach(k => { form.elements[k].value = p[k] ?? ''; });
      form.elements.featured.checked = !!p.featured; form.elements.newArrival.checked = !!p.newArrival;
      form.elements.variants.value = p.variants.map(v => [v.size,v.color,v.sku,v.stock].join(' | ')).join('\n');
      p.colors.forEach(c => { photos[c.name] = { name:c.name, hex:c.hex, images:c.images.slice() }; });
    }
    form.elements.id.readOnly = !!p; form.hidden = false; syncPhotos();
    $('formTitle').textContent = p ? 'Edit '+p.name : 'New product'; form.scrollIntoView({ block:'start' });
  }
  function variants() {
    return form.elements.variants.value.split('\n').filter(s => s.trim()).map(line => {
      const [size,color,sku,stock] = line.split('|').map(s => s.trim());
      return { size, color, sku, stock: stock === '' || stock == null ? NaN : Number(stock) };
    });
  }
  function syncPhotos() {
    const names = [...new Set(variants().map(v => v.color).filter(Boolean))];
    $('photos').replaceChildren();
    names.forEach(name => {
      const c = photos[name] ||= { name, hex:'#777777', images:[] };
      const group = node('div'); group.className = 'photo-group'; group.append(node('strong',name));
      const color = node('input'); color.type = 'color'; color.value = c.hex; color.setAttribute('aria-label',name+' swatch'); color.oninput = () => { c.hex = color.value; }; group.append(color);
      const upload = node('input'); upload.type = 'file'; upload.accept = 'image/jpeg,image/png,image/webp'; upload.multiple = true; upload.setAttribute('aria-label',name+' photos');
      upload.onchange = async () => {
        try {
          for (const file of upload.files) {
            if (!['image/jpeg','image/png','image/webp'].includes(file.type)) continue;
            const image = await new Promise((resolve,reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });
            c.images.push(image);
          }
          syncPhotos();
        } catch (e) { message('Could not read image.'); }
      }; group.append(upload);
      c.images.forEach((src,i) => { const img = node('img'); img.src = src; img.alt = name+' photo '+(i+1); group.append(img,button('First',() => { c.images.splice(i,1); c.images.unshift(src); syncPhotos(); }),button('Remove',() => { c.images.splice(i,1); syncPhotos(); })); });
      $('photos').append(group);
    });
  }
  form.onsubmit = async event => {
    event.preventDefault();
    const f = form.elements, list = variants(), names = [...new Set(list.map(v => v.color))];
    const p = { id:f.id.value.trim(), name:f.name.value.trim(), category:f.category.value, price:Number(f.price.value), mrp:Number(f.mrp.value), description:f.description.value.trim(), fabric:f.fabric.value, fit:f.fit.value, care:f.care.value, status:f.status.value, featured:f.featured.checked, newArrival:f.newArrival.checked, variants:list, colors:names.map(n => photos[n] || { name:n, hex:'#777777', images:[] }) };
    if (!state.enabled) return message('Enable local preview before saving.');
    if (p.price > p.mrp || !list.length || list.some(v => !v.size || !v.color || !v.sku || !Number.isInteger(v.stock) || v.stock < 0) || new Set(list.map(v => v.sku)).size !== list.length || new Set(list.map(v => v.size+'|'+v.color)).size !== list.length) return message('Check prices, variants, unique SKUs and stock.');
    if (p.status === 'published' && p.colors.some(c => !c.images.length)) return message('Add a photo for each colour before publishing.');
    try {
      await P.change(s => {
        if (s.products.some(x => x.id === p.id && x.id !== editing)) throw Error('Product ID already exists.');
        const otherSkus = s.products.filter(x => x.id !== editing).flatMap(x => x.variants.map(v => v.sku));
        if (list.some(v => otherSkus.includes(v.sku))) throw Error('SKU already exists.');
        const index = s.products.findIndex(x => x.id === editing);
        if (index < 0) s.products.push(p); else s.products[index] = p;
      });
      form.hidden = true; await refresh(); message('Product saved in this browser.');
    } catch (e) { message(e.message); }
  };
  $('enable').onclick = async () => { try { await P.change(s => { s.enabled = !s.enabled; }); await refresh(); message('Preview setting updated.'); } catch (e) { message(e.message); } };
  $('heroForm').onsubmit = async event => {
    event.preventDefault();
    if (!state.enabled) return message('Enable local preview before saving.');
    const form = event.currentTarget, f = form.elements;
    const hero = { kicker:f.kicker.value, line1:f.line1.value, line2:f.line2.value, caption:f.caption.value };
    try {
      const file = f.image.files[0];
      if (file) hero.image = await new Promise((resolve,reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });
      else if (state.hero) hero.image = state.hero.image;
      await P.change(s => { s.hero = hero; }); await refresh(); f.image.value = ''; message('Hero saved in this browser.');
    } catch (e) { message(e.message); }
  };
  $('newProduct').onclick = () => openProduct(null);
  $('cancelProduct').onclick = () => { form.hidden = true; };
  $('syncColors').onclick = syncPhotos;
  $('orderFilter').onchange = render;
  $('export').onclick = () => {
    const quote = x => '"'+String(x).replaceAll('"','""')+'"';
    const csv = [['Product','SKU','Size','Colour','Stock'],...inventory().map(v => [v.product,v.sku,v.size,v.color,v.stock])].map(r => r.map(quote).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv],{ type:'text/csv' })); const a = node('a'); a.href = url; a.download = 'ash-preview-inventory.csv'; a.click(); URL.revokeObjectURL(url);
  };
  Promise.all([fetch('../data/catalogue.json').then(r => r.json()),P.read()]).then(([catalogue,s]) => {
    categories = catalogue.categories; state = s;
    categories.forEach(c => form.elements.category.add(new Option(c.label,c.id))); render();
  }).catch(e => message('Preview could not load: '+e.message));
})();

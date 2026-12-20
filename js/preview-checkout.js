(async function () {
  'use strict';
  const P = window.ASH_PREVIEW, $ = id => document.getElementById(id);
  const el = (tag,text) => { const n = document.createElement(tag); if (text != null) n.textContent = text; return n; };
  const money = n => '₹'+Number(n).toLocaleString('en-IN');
  const checkout = $('checkoutForm');
  if (checkout) {
    const states = ['Andaman and Nicobar Islands','Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chandigarh','Chhattisgarh','Dadra and Nagar Haveli and Daman and Diu','Delhi','Goa','Gujarat','Haryana','Himachal Pradesh','Jammu and Kashmir','Jharkhand','Karnataka','Kerala','Ladakh','Lakshadweep','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Puducherry','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal'];
    states.forEach(s => checkout.elements.state.add(new Option(s,s)));
    let items = [], shipping = 0;
    try {
      const state = await P.read();
      if (!state.enabled) throw Error('Enable local preview from Store Studio first.');
      const cart = JSON.parse(localStorage.getItem('ash.cart.v1') || '[]');
      items = cart.map(i => { const p = state.products.find(x => x.id === i.id && x.status === 'published'); return p ? { ...i, name:p.name, price:p.price } : null; }).filter(Boolean);
      if (!items.length) throw Error('Your bag is empty.');
      const subtotal = items.reduce((sum,i) => sum+i.price*i.qty,0); shipping = subtotal >= 999 ? 0 : 79;
      const summary = $('checkoutSummary'); summary.append(el('h2','Order summary'));
      items.forEach(i => summary.append(el('p',i.name+' · '+i.size+' / '+i.color+' × '+i.qty+' · '+money(i.price*i.qty))));
      summary.append(el('p','Shipping '+money(shipping)),el('strong','Total '+money(subtotal+shipping)));
      checkout.hidden = false;
    } catch (e) { $('checkoutStatus').textContent = e.message; }
    checkout.onsubmit = async event => {
      event.preventDefault();
      const contact = Object.fromEntries(new FormData(checkout));
      try {
        const order = await P.placeOrder(items,contact,shipping);
        localStorage.removeItem('ash.cart.v1');
        location.href = 'track.html?id='+encodeURIComponent(order.id);
      } catch (e) { $('checkoutStatus').textContent = e.message; }
    };
  }
  const track = $('trackForm');
  if (track) {
    async function show(id) {
      const result = $('trackingResult'); result.replaceChildren();
      try {
        const state = await P.read(); const order = state.orders.find(o => o.id === id.trim().toUpperCase());
        if (!order) { result.append(el('p','Preview order not found in this browser.')); return; }
        result.append(el('h2',order.id),el('p','Current status · '+order.status),el('p','Total · '+money(order.total)));
        order.lines.forEach(l => result.append(el('p',l.name+' · '+l.size+' / '+l.color+' × '+l.qty)));
        const history = order.history || [{status:'Pending',at:order.createdAt}];
        result.append(el('h2','Status history')); history.forEach(h => result.append(el('p',h.status+' · '+new Date(h.at).toLocaleString('en-IN'))));
      } catch (e) { result.append(el('p',e.message)); }
    }
    track.onsubmit = event => { event.preventDefault(); show(track.elements.id.value); };
    const id = new URLSearchParams(location.search).get('id'); if (id) { track.elements.id.value = id; show(id); }
  }
})();

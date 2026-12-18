(function(){
  'use strict';
  let catalogue = {categories:[],products:[]};
  const metrics = document.getElementById('metrics');
  const rows = document.getElementById('inventoryRows');
  const exportButton = document.getElementById('exportInventory');
  function inventory(){
    return catalogue.products.flatMap(p => (p.variants || []).map(v => ({
      product:p.name, sku:v.sku, size:v.size, color:v.color, stock:v.stock
    })));
  }
  function render(){
    const items = inventory();
    const values = [
      ['Products',catalogue.products.length],
      ['Published',catalogue.products.filter(p=>p.status==='published').length],
      ['Drafts',catalogue.products.filter(p=>p.status==='draft').length],
      ['Stock units',items.reduce((n,v)=>n+(Number(v.stock)||0),0)],
      ['Low stock variants',items.filter(v=>v.stock>0&&v.stock<=5).length],
      ['Out of stock',items.filter(v=>v.stock===0).length]
    ];
    metrics.replaceChildren();
    values.forEach(([label,value])=>{
      const card=document.createElement('div');card.className='metric';
      const number=document.createElement('strong');number.textContent=value;
      const caption=document.createElement('span');caption.textContent=label;
      card.append(number,caption);metrics.append(card);
    });
    const productRows = document.getElementById('productRows');
    productRows.replaceChildren();
    catalogue.products.forEach((product,index)=>{
      const row=document.createElement('tr');
      [product.name,product.status,'₹'+product.price].forEach(value=>{const cell=document.createElement('td');cell.textContent=value;row.append(cell);});
      const action=document.createElement('td');
      const edit=document.createElement('button');edit.type='button';edit.textContent='Edit';
      edit.onclick=()=>{
        if(document.getElementById('workspace').hidden){document.getElementById('open').focus();document.getElementById('status').textContent='Open your repository folder to edit products.';return;}
        const select=document.getElementById('products');select.value=String(index);select.dispatchEvent(new Event('change'));document.getElementById('product-editor').scrollIntoView();
      };
      action.append(edit);row.append(action);productRows.append(row);
    });
    if(!catalogue.products.length){const row=document.createElement('tr');const cell=document.createElement('td');cell.colSpan=4;cell.textContent='No products yet.';row.append(cell);productRows.append(row);}
    rows.replaceChildren();
    items.forEach(item=>{
      const row=document.createElement('tr');
      Object.values(item).forEach(value=>{const cell=document.createElement('td');cell.textContent=value;row.append(cell);});
      rows.append(row);
    });
    if(!items.length){const row=document.createElement('tr');const cell=document.createElement('td');cell.colSpan=5;cell.textContent='No inventory recorded.';row.append(cell);rows.append(row);}
    exportButton.disabled=!items.length;
  }
  document.getElementById('createProduct').onclick=()=>{
    if(document.getElementById('workspace').hidden){document.getElementById('open').focus();document.getElementById('status').textContent='Open your repository folder to create products.';return;}
    document.getElementById('new').click();document.getElementById('product-editor').scrollIntoView();
  };
  fetch('../data/catalogue.json').then(r=>{if(!r.ok)throw Error('Catalogue unavailable');return r.json();})
    .then(data=>{catalogue=data;render();})
    .catch(()=>{document.getElementById('status').textContent='Could not load the published catalogue.';});
  document.addEventListener('ash:catalogue-updated',event=>{catalogue=event.detail;render();});
  exportButton.addEventListener('click',()=>{
    const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
    const csv=[['Product','SKU','Size','Colour','Stock'],...inventory().map(Object.values)].map(row=>row.map(quote).join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='ash-inventory.csv';link.click();URL.revokeObjectURL(url);
  });
})();
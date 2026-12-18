(async function(){
  'use strict';
  const metrics = document.getElementById('metrics');
  const rows = document.getElementById('inventoryRows');
  const products = document.getElementById('productRows');
  const status = document.getElementById('status');
  const exportButton = document.getElementById('exportInventory');
  exportButton.disabled = true;
  try {
    const { loadCatalogue } = await import('../js/catalogue-source.mjs');
    const catalogue = await loadCatalogue();
    const items = catalogue.products.flatMap(p => p.variants.map(v => [p.name,v.sku,v.size,v.color,v.stock]));
    const values = [
      ['Published products',catalogue.products.length],
      ['Stock units',items.reduce((sum,row)=>sum+row[4],0)],
      ['Low stock variants',items.filter(row=>row[4]>0&&row[4]<=5).length],
      ['Out of stock',items.filter(row=>row[4]===0).length]
    ];
    metrics.replaceChildren();
    values.forEach(([label,value])=>{
      const card=document.createElement('div'); card.className='metric';
      const number=document.createElement('strong'); number.textContent=value;
      const caption=document.createElement('span'); caption.textContent=label;
      card.append(number,caption); metrics.append(card);
    });
    function appendRow(target,values){
      const row=document.createElement('tr');
      values.forEach(value=>{const cell=document.createElement('td');cell.textContent=value;row.append(cell);});
      target.append(row);
    }
    rows.replaceChildren(); products.replaceChildren();
    catalogue.products.forEach(p=>appendRow(products,[p.name,p.status,'₹'+p.price,p.category]));
    items.forEach(row=>appendRow(rows,row));
    if(!items.length) appendRow(rows,['No inventory recorded.']);
    if(!catalogue.products.length) appendRow(products,['No published products.']);
    const categoryList=document.getElementById('categoryList');
    catalogue.categories.forEach(c=>{const li=document.createElement('li');li.textContent=c.label;categoryList.append(li);});
    if(!catalogue.categories.length){const li=document.createElement('li');li.textContent='No active categories.';categoryList.append(li);}
    exportButton.disabled=!items.length;
    exportButton.onclick=()=>{
      const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
      const csv=[['Product','SKU','Size','Colour','Stock'],...items].map(row=>row.map(quote).join(',')).join('\r\n');
      const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
      const link=document.createElement('a');link.href=url;link.download='ash-inventory.csv';link.click();URL.revokeObjectURL(url);
    };
    status.textContent='Published catalogue loaded from Supabase.';
  } catch(error) {
    status.textContent='Catalogue unavailable. Check the project connection and try again.';
    metrics.textContent='Catalogue unavailable.';
  }
})();
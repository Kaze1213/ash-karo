(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const form = $('productForm');
  const fields = ['name','sku','slug','category','price','mrp','shortDescription','description','fabric','fit','care','featured','newArrival'];
  const fresh = () => ({name:'',sku:'',slug:'',category:'',price:'',mrp:'',shortDescription:'',description:'',fabric:'',fit:'',care:'',featured:false,newArrival:false,variants:[{sku:'',size:'',color:'',stock:0}],photos:[]});
  let drafts = [fresh()];
  let current = 0;
  const status = message => { $('editorStatus').textContent = message; };
  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(label, action) {
    const node = element('button', label);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }
  function selectOptions() {
    $('draftSelect').replaceChildren();
    drafts.forEach((draft, i) => {
      const option = element('option', draft.name || 'Untitled draft ' + (i + 1));
      option.value = i;
      $('draftSelect').append(option);
    });
    $('draftSelect').value = current;
    $('deleteDraft').disabled = drafts.length === 1;
  }
  function renderVariants() {
    const root = $('variants');
    root.replaceChildren();
    drafts[current].variants.forEach((variant, i) => {
      const row = element('div');
      row.className = 'row';
      [['sku','SKU','text'],['size','Size','text'],['color','Colour','text'],['stock','Stock','number']].forEach(([key,label,type]) => {
        const wrap = element('label', label);
        const input = element('input');
        input.type = type;
        if (type === 'number') { input.min = '0'; input.step = '1'; }
        input.value = variant[key] ?? '';
        input.addEventListener('input', () => { variant[key] = input.value; });
        wrap.append(input);
        row.append(wrap);
      });
      row.append(button('Remove', () => { drafts[current].variants.splice(i, 1); renderVariants(); }));
      root.append(row);
    });
  }
  function renderPhotos() {
    const root = $('photos');
    root.replaceChildren();
    const photos = drafts[current].photos;
    photos.forEach((photo, i) => {
      const card = element('div');
      card.className = 'photo';
      const img = element('img');
      img.src = photo.data;
      img.alt = photo.name || 'Product photo';
      card.append(img, element('p', i === 0 ? 'Primary photo' : 'Photo ' + (i + 1)));
      if (i > 0) card.append(button('Make primary', () => { photos.unshift(...photos.splice(i, 1)); renderPhotos(); }));
      if (i > 1) card.append(button('Move up', () => { [photos[i-1],photos[i]] = [photos[i],photos[i-1]]; renderPhotos(); }));
      card.append(button('Remove', () => { photos.splice(i, 1); renderPhotos(); }));
      root.append(card);
    });
  }
  function render() {
    selectOptions();
    fields.forEach(key => {
      const input = form.elements.namedItem(key);
      if (input.type === 'checkbox') input.checked = !!drafts[current][key];
      else input.value = drafts[current][key] ?? '';
    });
    renderVariants();
    renderPhotos();
  }
  fields.forEach(key => {
    const input = form.elements.namedItem(key);
    input.addEventListener('input', () => {
      drafts[current][key] = input.type === 'checkbox' ? input.checked : input.value;
      if (key === 'name') selectOptions();
    });
  });
  form.addEventListener('submit', event => event.preventDefault());
  $('draftSelect').onchange = event => { current = Number(event.target.value); render(); };
  $('newDraft').onclick = () => { drafts.push(fresh()); current = drafts.length - 1; render(); };
  $('deleteDraft').onclick = () => {
    if (drafts.length > 1 && window.confirm('Delete this draft?')) {
      drafts.splice(current, 1); current = Math.min(current, drafts.length - 1); render();
    }
  };
  $('addVariant').onclick = () => { drafts[current].variants.push({sku:'',size:'',color:'',stock:0}); renderVariants(); };
  $('photoInput').onchange = async event => {
    const target = drafts[current];
    const files = Array.from(event.target.files);
    event.target.value = '';
    for (const file of files) {
      if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
        status('Skipped a photo. Use JPG, PNG or WebP up to 2 MB.'); continue;
      }
      try {
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        target.photos.push({name:file.name,data});
        if (target === drafts[current]) renderPhotos();
      } catch { status('A photo could not be read.'); }
    }
  };
  $('exportDrafts').onclick = () => {
    const blob = new Blob([JSON.stringify({version:1,products:drafts},null,2)],{type:'application/json'});
    const url = URL.createObjectURL(blob);
    const link = element('a');
    link.href = url; link.download = 'ash-product-drafts.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status('Draft file exported.');
  };
  $('importDrafts').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > 50 * 1024 * 1024) throw new Error();
      const data = JSON.parse(await file.text());
      if (data.version !== 1 || !Array.isArray(data.products) || !data.products.length) throw new Error();
      const imported = data.products.map(p => {
        if (!p || !Array.isArray(p.variants) || !Array.isArray(p.photos)) throw new Error();
        const draft = fresh();
        fields.forEach(key => {
          if (key === 'featured' || key === 'newArrival') draft[key] = p[key] === true;
          else if (typeof p[key] === 'string' || typeof p[key] === 'number') draft[key] = String(p[key]);
        });
        draft.variants = p.variants.map(v => {
          if (!v || typeof v !== 'object') throw new Error();
          return Object.fromEntries(['sku','size','color','stock'].map(k => [k,String(v[k] ?? '')]));
        });
        draft.photos = p.photos.map(photo => {
          if (!photo || typeof photo.data !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo.data)) throw new Error();
          return {name:String(photo.name || ''),data:photo.data};
        });
        return draft;
      });
      if (!window.confirm('Replace current drafts with the imported file?')) return;
      drafts = imported; current = 0; render(); status('Drafts imported.');
    } catch { status('Could not import this draft file.'); }
  };
  window.addEventListener('beforeunload', event => { event.preventDefault(); event.returnValue = ''; });
  render();
})();

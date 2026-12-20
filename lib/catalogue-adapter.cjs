const fallbackImage = 'assets/home/product-placeholder.svg';
const text = value => typeof value === 'string' ? value.trim() : '';
const colorKey = value => text(value).toLowerCase();

function categoryKey(category) {
  const raw = (text(category.slug) || text(category.name) || text(category.label)).toLowerCase();
  if (/t[ -]?shirts?|tees?/.test(raw)) return /oversiz/.test(raw) ? 'oversized' : 'tshirts';
  if (/shirts?/.test(raw)) return 'shirts';
  if (/jeans?/.test(raw)) return 'jeans';
  if (/cargo/.test(raw)) return 'cargo';
  if (/bottom|pants|trousers/.test(raw)) return 'bottomwear';
  return raw.replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || category.id;
}

function adaptCatalogue(tables) {
  const categoryMap = new Map();
  const categories = [];
  for (const c of tables.categories || []) {
    const id = categoryKey(c);
    if (!id) continue;
    categoryMap.set(c.id,id);
    if (!categories.some(x => x.id === id)) categories.push({ id, label:text(c.name) || text(c.label) || id });
  }
  const inventory = new Map((tables.inventory || []).map(row => [row.variant_id,Number(row.quantity)]));
  const products = [];
  for (const p of tables.products || []) {
    if (p.is_active === false || (p.status && !['published','active'].includes(colorKey(p.status)))) continue;
    const category = categoryMap.get(p.category_id);
    const price = Number(p.price_paise) / 100;
    if (!category || !text(p.slug) || !text(p.name) || !Number.isFinite(price) || price <= 0) continue;
    const rows = (tables.product_variants || []).filter(v => v.product_id === p.id && v.is_active !== false);
    const colors = [];
    const variants = [];
    const images = (tables.product_images || []).filter(i => i.product_id === p.id).sort((a,b) => Number(a.sort_order || 0)-Number(b.sort_order || 0));
    for (const v of rows) {
      const key = colorKey(v.color), size = text(v.size);
      if (!key || !size) continue;
      let color = colors.find(c => colorKey(c.name) === key);
      if (!color) {
        const urls = images.filter(i => colorKey(i.color) === key).map(i => text(i.storage_path)).filter(url => /^https?:\/\//i.test(url));
        color = { name:text(v.color), hex:/^#[0-9a-f]{6}$/i.test(text(v.color_hex)) ? text(v.color_hex) : '#777777', images:urls.length ? urls : [fallbackImage] };
        colors.push(color);
      }
      const qty = inventory.get(v.id);
      variants.push({ sku:text(v.sku), size, color:color.name, stock:Number.isFinite(qty) ? Math.max(0,Math.floor(qty)) : 0 });
    }
    if (!colors.length) {
      for (const image of images) {
        const name = text(image.color), url = text(image.storage_path);
        if (!name || colors.some(c => colorKey(c.name) === colorKey(name))) continue;
        const urls = images.filter(i => colorKey(i.color) === colorKey(name)).map(i => text(i.storage_path)).filter(u => /^https?:\/\//i.test(u));
        colors.push({ name, hex:'#777777', images:urls.length ? urls : [fallbackImage] });
      }
      if (!colors.length) colors.push({ name:'Default', hex:'#777777', images:[fallbackImage] });
    }
    const mrp = Number(p.mrp_paise) / 100;
    products.push({ id:text(p.slug), name:text(p.name), category, price, mrp:Number.isFinite(mrp) && mrp >= price ? mrp : price,
      status:'published', short:text(p.short_description), description:text(p.description), fabric:text(p.fabric), fit:text(p.fit), care:text(p.care),
      featured:p.is_featured === true, newArrival:p.is_new_arrival === true, availabilityKnown:Array.isArray(tables.inventory), colors, variants });
  }
  return { categories, products };
}

module.exports = { adaptCatalogue };

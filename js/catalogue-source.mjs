import { catalogueConfig } from './catalogue-config.mjs';

export function normalizeCatalogue(categoryRows, productRows) {
  const categories = categoryRows.filter(c => c.is_active !== false)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(c => ({ id: c.slug, label: c.name, description: c.description || '', image: c.image_url || '' }));
  const categoryIds = new Map(categoryRows.filter(c => c.is_active !== false).map(c => [c.id, c.slug]));
  const products = productRows.filter(p => p.status === 'published' && categoryIds.has(p.category_id))
    .flatMap(p => {
      const variants = (p.product_variants || []).filter(v => v.is_active !== false)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map(v => ({ sku: v.sku, size: v.size, color: v.color, stock: Number(v.stock) || 0, hex: v.color_hex }));
      const images = (p.product_images || []).filter(i => i.url)
        .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.sort_order - b.sort_order);
      const colorNames = [...new Set(variants.map(v => v.color))];
      const colors = colorNames.map(name => ({
        name, hex: variants.find(v => v.color === name).hex || '#333333',
        images: images.filter(i => !i.color || i.color === name).map(i => i.url)
      }));
      if (!variants.length || !colors.length || colors.some(c => !c.images.length) || !(p.price_paise > 0)) return [];
      return [{
        id: p.slug, name: p.name, category: categoryIds.get(p.category_id), status: 'published',
        sku: p.sku, price: p.price_paise / 100, mrp: (p.mrp_paise || p.price_paise) / 100,
        short: p.short_description || '', description: p.description || '',
        fabric: p.fabric || '', fit: p.fit || '', care: p.care || '', keywords: p.tags || [],
        featured: !!p.is_featured, newArrival: !!p.is_new, variants, colors,
        sizes: [...new Set(variants.map(v => v.size))]
      }];
    });
  return { categories, products };
}

export async function loadCatalogue(config = catalogueConfig, fetcher = fetch) {
  if (!config.url || !config.publishableKey) throw new Error('Catalogue connection is not configured.');
  const base = config.url.replace(/\/+$/, '') + '/rest/v1/';
  async function pages(table, query) {
    const result = [];
    for (let offset = 0; ; offset += 500) {
      const response = await fetcher(base + table + '?' + query + '&limit=500&offset=' + offset, {
        headers: { apikey: config.publishableKey }
      });
      if (!response.ok) throw new Error('Catalogue request failed (' + response.status + ').');
      const batch = await response.json();
      if (!Array.isArray(batch)) throw new Error('Unexpected catalogue response.');
      result.push(...batch);
      if (batch.length < 500) return result;
    }
  }
  const categoryQuery = 'select=id,slug,name,description,image_url,sort_order,is_active&is_active=eq.true&order=sort_order.asc,id.asc';
  const productQuery = 'select=id,slug,name,category_id,sku,short_description,description,price_paise,mrp_paise,fabric,fit,care,tags,status,is_featured,is_new,product_images(url,color,sort_order,is_primary),product_variants(sku,size,color,color_hex,stock,is_active,sort_order)&status=eq.published&order=published_at.desc,id.asc';
  const [categories, products] = await Promise.all([pages('categories', categoryQuery), pages('products', productQuery)]);
  return normalizeCatalogue(categories, products);
}

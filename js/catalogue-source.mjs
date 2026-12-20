import { catalogueConfig } from './catalogue-config.mjs';

function publicImageUrl(value, config = catalogueConfig) {
  if (!value) return '';
  const raw = String(value).trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  const bucket = 'product-images';
  const path = raw.replace(/^\/+/, '').replace(/^product-images\//, '');
  return config.url.replace(/\/+$/, '') + '/storage/v1/object/public/' + bucket + '/' +
    path.split('/').map(encodeURIComponent).join('/');
}

export function normalizeCatalogue(categoryRows, productRows, config = catalogueConfig) {
  const activeCategories = (categoryRows || []).filter(c => c.is_active !== false)
    .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));
  const categories = activeCategories.map(c => ({
    id: c.slug,
    label: c.name,
    description: c.description || '',
    image: publicImageUrl(c.image_url, config)
  }));
  const categoryIds = new Map(activeCategories.map(c => [c.id, c.slug]));

  const products = (productRows || []).filter(p =>
    p.status === 'published' && categoryIds.has(p.category_id)
  ).flatMap(p => {
    const variants = (p.product_variants || [])
      .filter(v => v.is_active !== false)
      .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0))
      .map(v => ({
        sku: v.sku,
        size: v.size,
        color: v.color,
        stock: Math.max(0, Number(v.stock) || 0),
        hex: v.color_hex || '#333333'
      }));

    const images = (p.product_images || []).filter(i => i.url)
      .sort((a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)) ||
        (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));
    const colorNames = [...new Set(variants.map(v => v.color).filter(Boolean))];
    const colors = colorNames.map(name => ({
      name,
      hex: variants.find(v => v.color === name)?.hex || '#333333',
      images: images.filter(i => !i.color || i.color === name).map(i => publicImageUrl(i.url, config))
    }));

    if (!variants.length || !colors.length || colors.some(c => !c.images.length) ||
        !(Number(p.price_paise) > 0)) return [];

    return [{
      id: p.slug,
      name: p.name,
      category: categoryIds.get(p.category_id),
      status: 'published',
      sku: p.sku || '',
      price: Number(p.price_paise) / 100,
      mrp: Number(p.mrp_paise || p.price_paise) / 100,
      short: p.short_description || p.description || '',
      description: p.description || '',
      fabric: p.fabric || '',
      fit: p.fit || '',
      care: p.care || '',
      keywords: Array.isArray(p.tags) ? p.tags : [],
      featured: Boolean(p.is_featured),
      newArrival: Boolean(p.is_new),
      variants,
      colors,
      sizes: [...new Set(variants.map(v => v.size).filter(Boolean))]
    }];
  });

  return { categories, products };
}

export async function loadCatalogue(config = catalogueConfig, fetcher = fetch) {
  if (!config.url || !config.publishableKey) {
    throw new Error('Supabase catalogue connection is not configured.');
  }

  const base = config.url.replace(/\/+$/, '') + '/rest/v1/';
  async function readPages(table, query) {
    const rows = [];
    for (let offset = 0; ; offset += 500) {
      const response = await fetcher(base + table + '?' + query +
        '&limit=500&offset=' + offset, {
          headers: {
            apikey: config.publishableKey,
            Authorization: 'Bearer ' + config.publishableKey
          },
          cache: 'no-store'
        });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error('Supabase ' + table + ' request failed (' + response.status + '). ' + detail.slice(0, 180));
      }
      const batch = await response.json();
      if (!Array.isArray(batch)) throw new Error('Unexpected Supabase ' + table + ' response.');
      rows.push(...batch);
      if (batch.length < 500) return rows;
    }
  }

  const categoryQuery = 'select=id,slug,name,description,image_url,sort_order,is_active&is_active=eq.true&order=sort_order.asc,id.asc';
  const productQuery = 'select=id,slug,name,category_id,sku,short_description,description,price_paise,mrp_paise,fabric,fit,care,tags,status,is_featured,is_new,product_images(url,color,sort_order,is_primary),product_variants(sku,size,color,color_hex,stock,is_active,sort_order)&status=eq.published&order=published_at.desc,id.asc';
  const [categories, products, settingsResponse] = await Promise.all([
    readPages('categories', categoryQuery),
    readPages('products', productQuery),
    fetcher(base + 'store_settings?select=key,value&key=eq.homepage', {
      headers: { apikey: config.publishableKey, Authorization: 'Bearer ' + config.publishableKey },
      cache: 'no-store'
    })
  ]);
  let settings = {};
  if (settingsResponse.ok) {
    const rows = await settingsResponse.json();
    settings = Object.fromEntries((rows || []).map(row => [row.key, row.value]));
  } else if (settingsResponse.status !== 404) {
    const detail = await settingsResponse.text().catch(() => '');
    throw new Error('Supabase homepage settings request failed (' + settingsResponse.status + '). ' + detail.slice(0, 180));
  }
  return { ...normalizeCatalogue(categories, products, config), settings };
}

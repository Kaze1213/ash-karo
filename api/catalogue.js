const { adaptCatalogue } = require('../lib/catalogue-adapter.cjs');

module.exports = async function catalogue(req, res) {
  res.setHeader('Cache-Control','no-store');
  if (req.method !== 'GET') { res.statusCode = 405; res.end(JSON.stringify({ error:'Method not allowed' })); return; }
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  res.setHeader('Content-Type','application/json');
  if (!url || !key) { res.statusCode = 503; res.end(JSON.stringify({ error:'Catalogue connection unavailable', code:'connection_not_configured' })); return; }
  try {
    const names = ['products','categories','product_images','product_variants','inventory'];
    const entries = await Promise.all(names.map(async name => {
      const response = await fetch(url.replace(/\/$/,'')+'/rest/v1/'+name+'?select=*', { headers:{ apikey:key } });
      if (!response.ok) throw Error('Catalogue unavailable');
      return [name,await response.json()];
    }));
    res.statusCode = 200; res.end(JSON.stringify({ source:'supabase', ...adaptCatalogue(Object.fromEntries(entries)) }));
  } catch (error) { res.statusCode = 503; res.end(JSON.stringify({ error:'Catalogue connection unavailable', code:'catalogue_unavailable' })); }
};

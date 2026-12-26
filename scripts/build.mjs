/* Production build for Ashcollection.
   Usage:
     node scripts/build.mjs                 # strict production build (needs env)
     node scripts/build.mjs --allow-unconfigured  # preview build without keys (fails gracefully at runtime)
     node scripts/build.mjs --mock          # test/dev build with the mock backend (NEVER deploy)
*/
import { cp, mkdir, rm, writeFile, access, readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES, pageToHtml, notFoundPage } from './pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const MOCK = args.has('--mock');
const ALLOW_UNCONFIGURED = args.has('--allow-unconfigured');
const outArg = process.argv.find((a) => a.startsWith('--out='));
const outDir = path.resolve(root, outArg ? outArg.slice(6) : 'dist');

const env = (name) => (process.env[name] || '').trim();
const fail = (msg) => { console.error('\nBUILD FAILED: ' + msg + '\n'); process.exit(1); };

function decodeJwtRole(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return payload.role || null;
  } catch { return null; }
}

let supabaseUrl = env('SUPABASE_URL');
// Vercel currently stores Supabase's browser-safe key under SUPABASE_PUBLISHABLE_KEY.
// Keep SUPABASE_ANON_KEY as the canonical name for Cloudflare/local environments.
let supabaseAnonKey = env('SUPABASE_ANON_KEY') || env('SUPABASE_PUBLISHABLE_KEY');

// SITE_URL is an explicit override. On Vercel, derive it from system-provided
// deployment domains when the project does not define SITE_URL itself.
const vercelEnv = env('VERCEL_ENV');
const vercelHost = vercelEnv === 'production'
  ? (env('VERCEL_PROJECT_PRODUCTION_URL') || env('VERCEL_URL'))
  : (env('VERCEL_URL') || env('VERCEL_BRANCH_URL') || env('VERCEL_PROJECT_PRODUCTION_URL'));
const siteUrl = (env('SITE_URL') || (vercelHost ? `https://${vercelHost}` : '')).replace(/\/+$/, '');

if (MOCK) {
  supabaseUrl = '';
  supabaseAnonKey = '';
} else if (!ALLOW_UNCONFIGURED) {
  const missing = [];
  if (!supabaseUrl) missing.push('SUPABASE_URL');
  if (!supabaseAnonKey) missing.push('SUPABASE_ANON_KEY (or SUPABASE_PUBLISHABLE_KEY)');
  if (!siteUrl) missing.push('SITE_URL (or Vercel system URL variables)');
  if (missing.length) fail(`Missing required environment variable(s): ${missing.join(', ')}.\nConfigure SUPABASE_URL and either SUPABASE_ANON_KEY or SUPABASE_PUBLISHABLE_KEY. Set SITE_URL explicitly, or enable Vercel system environment variables (VERCEL_URL / VERCEL_PROJECT_PRODUCTION_URL).\nFor a keyless local preview run with --allow-unconfigured (the storefront will show a clear "not connected" state).`);
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(supabaseUrl)) fail('SUPABASE_URL must look like https://<project-ref>.supabase.co');
  if (!/^https?:\/\//i.test(siteUrl)) fail('SITE_URL must be an absolute URL such as https://ashcollection.in');
  if (/^sb_secret_/i.test(supabaseAnonKey) || decodeJwtRole(supabaseAnonKey) === 'service_role') fail('Refusing to build: the key provided looks like a Supabase service_role/secret key. Only the anon/publishable key may be shipped to browsers.');
  if (decodeJwtRole(supabaseAnonKey) && decodeJwtRole(supabaseAnonKey) !== 'anon') fail('Refusing to build: SUPABASE_ANON_KEY is not an anon/publishable key.');
} else if (supabaseAnonKey && (/^sb_secret_/i.test(supabaseAnonKey) || decodeJwtRole(supabaseAnonKey) === 'service_role')) {
  fail('Refusing to build: SUPABASE_ANON_KEY looks like a service_role/secret key.');
}
if (siteUrl && !/^https?:\/\//i.test(siteUrl)) fail('SITE_URL must be an absolute URL.');

/* ---------- clean output safely ---------- */
const marker = path.join(outDir, '.ash-build');
try {
  await access(outDir);
  try { await access(marker); } catch { fail(`Refusing to overwrite ${outDir}: it exists but was not created by this build script (missing .ash-build marker).`); }
  await rm(outDir, { recursive: true, force: true });
} catch (err) { if (err.code !== 'ENOENT') throw err; }
await mkdir(outDir, { recursive: true });
await writeFile(marker, 'Generated Ashcollection build — safe to delete\n');

async function copy(rel, toRel) {
  const src = path.join(root, rel);
  try { await access(src); } catch { return false; }
  const dest = path.join(outDir, toRel || rel);
  await mkdir(path.dirname(dest), { recursive: true });
  await cp(src, dest, { recursive: true });
  return true;
}

/* ---------- 1. runtime config ---------- */
await mkdir(path.join(outDir, 'js'), { recursive: true });
const config = MOCK
  ? { supabaseUrl: '', supabaseAnonKey: '', siteUrl: '', backend: 'mock', mock: true }
  : { supabaseUrl, supabaseAnonKey, siteUrl, backend: 'supabase', configured: Boolean(supabaseUrl && supabaseAnonKey) };
await writeFile(path.join(outDir, 'js/config.js'), `/* Generated by scripts/build.mjs — do not edit dist copies. Contains publishable browser config only. */\nwindow.ASH_CONFIG = ${JSON.stringify(config, null, 2)};\n`);

/* ---------- 2. pages ---------- */
const pageUtils = await import('./pages.mjs');
for (const page of PAGES) {
  const html = pageToHtml(page, { siteUrl });
  await writeFile(path.join(outDir, page.file), html);
}
await writeFile(path.join(outDir, '404.html'), notFoundPage({ siteUrl }));

/* ---------- 3. static assets ---------- */
for (const dir of ['css', 'fonts', 'assets']) {
  if (!(await copy(dir))) fail(`Missing required directory: ${dir}`);
}
await copy('admin');
await copy('vendor');
await copy('favicon.svg');
await copy('og-image.png');
await mkdir(path.join(outDir, 'js/prod/pages'), { recursive: true });
await cp(path.join(root, 'js/prod'), path.join(outDir, 'js/prod'), {
  recursive: true,
  filter: (src) => !(src.endsWith('backend-mock.js') && !MOCK)
});
if (MOCK) {
  // The mock backend is only used in tests/dev builds; make that unmistakable.
  console.warn('WARNING: --mock build includes js/prod/backend-mock.js. Never deploy this build to production.');
}

/* ---------- 4. sitemap + robots ---------- */
function xmlEscape(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
const base = siteUrl || '';
const sitemapEntries = PAGES.filter((p) => !p.noindex).map((p) => ({ loc: base + (p.file === 'index.html' ? '/' : '/' + p.file), lastmod: null }));
const SITEMAP_PATHS = [['about.html', 'about'], ['contact.html', 'contact'], ['faq.html', 'faq'], ['wishlist.html', null], ['track.html', null]];
// (kept above for clarity; non-indexable utility pages are excluded below)
let productEntries = [];
if (!MOCK && supabaseUrl && supabaseAnonKey) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${supabaseUrl}/rest/v1/products?status=eq.published&select=slug,updated_at&order=updated_at.desc&limit=5000`, {
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` }, signal: controller.signal
    });
    clearTimeout(timer);
    if (res.ok) {
      const rows = await res.json();
      productEntries = (Array.isArray(rows) ? rows : []).filter((r) => r && r.slug).map((r) => ({ loc: `${base}/product.html?slug=${encodeURIComponent(r.slug)}`, lastmod: r.updated_at ? String(r.updated_at).slice(0, 10) : null }));
    } else if (res.status !== 404) {
      console.warn(`Sitemap: product fetch returned HTTP ${res.status}; continuing with static pages.`);
    }
  } catch (err) {
    console.warn('Sitemap: could not fetch published products (' + (err.message || err) + '); continuing with static pages. Existing product pages are still indexable via internal links.');
  }
}
if (siteUrl) {
  const urls = [...sitemapEntries, ...productEntries].map((e) => `  <url>\n    <loc>${xmlEscape(e.loc)}</loc>${e.lastmod ? `\n    <lastmod>${e.lastmod}</lastmod>` : ''}\n  </url>`).join('\n');
  await writeFile(path.join(outDir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
} else {
  await writeFile(path.join(outDir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<!-- SITE_URL was not configured for this build; sitemap intentionally empty. -->\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n`);
}
await writeFile(path.join(outDir, 'robots.txt'), [
  'User-agent: *',
  'Allow: /',
  'Disallow: /admin',
  'Disallow: /admin/',
  'Disallow: /account.html',
  'Disallow: /cart.html',
  'Disallow: /checkout.html',
  'Disallow: /wishlist.html',
  'Disallow: /order-confirmation.html',
  'Disallow: /track.html',
  'Disallow: /login.html',
  'Disallow: /register.html',
  'Disallow: /forgot-password.html',
  'Disallow: /reset-password.html',
  'Disallow: /verify-email.html',
  '',
  siteUrl ? `Sitemap: ${siteUrl}/sitemap.xml` : '# Sitemap: configure SITE_URL at build time',
  ''
].join('\n'));

/* ---------- 5. Cloudflare Pages headers & redirects ---------- */
const jsonLdHash = base ? ` 'sha256-${createHash('sha256').update(JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Ashcollection', url: siteUrl + '/' })).digest('base64')}'` : '';
const csp = [
  "default-src 'self'",
  `script-src 'self'${jsonLdHash} https://checkout.razorpay.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.supabase.co",
  "font-src 'self'",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.razorpay.com",
  "frame-src https://api.razorpay.com https://checkout.razorpay.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests'
].join('; ');
const connectExtra = supabaseUrl ? ` ${supabaseUrl} ${supabaseUrl.replace(/^https:/, 'wss:')}` : '';
const headers = `/*
  Content-Security-Policy: ${csp.replace("connect-src 'self'", "connect-src 'self'" + connectExtra)}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com" "https://api.razorpay.com")
  Cross-Origin-Opener-Policy: same-origin-allow-popups
  Strict-Transport-Security: max-age=31536000; includeSubDomains

/admin/*
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store

/js/config.js
  Cache-Control: no-cache

/*.html
  Cache-Control: public, max-age=0, must-revalidate

/css/*
  Cache-Control: public, max-age=3600, must-revalidate

/js/*
  Cache-Control: public, max-age=3600, must-revalidate
`;
await writeFile(path.join(outDir, '_headers'), headers);
await writeFile(path.join(outDir, '_redirects'), [
  '/admin /admin/index.html 200',
  '/home /index.html 200',
  '/shop /shop.html 200',
  '/cart /cart.html 200',
  '/checkout /checkout.html 200',
  '/account /account.html 200',
  '/track /track.html 200',
  ''
].join('\n'));

/* ---------- 6. sanity checks ---------- */
async function walk(dir, list = []) {
  for (const name of await readdir(dir)) {
    const full = path.join(dir, name);
    const s = await stat(full);
    if (s.isDirectory()) await walk(full, list); else list.push(path.relative(outDir, full).replace(/\\/g, '/'));
  }
  return list;
}
const files = await walk(outDir);
if (!MOCK) {
  const leaked = files.filter((f) => /backend-mock|(^|\/)(app|boot|storefront-shell|data)\.js$|catalogue\.json|hero-editorial|promo-editorial/.test(f));
  if (leaked.length) fail('Test/demo files leaked into the production build: ' + leaked.join(', '));
}
const configOut = await readFile(path.join(outDir, 'js/config.js'), 'utf8');
if (!MOCK && /service_role|sb_secret_|RAZORPAY_KEY_SECRET/.test(configOut)) fail('Secret material found in dist/js/config.js');
if (!files.includes('admin/index.html')) fail('Admin dashboard (admin/index.html) is missing from the build.');
if (!files.includes('css/prod.css')) fail('css/prod.css is missing.');

console.log(`Built Ashcollection (${MOCK ? 'MOCK/TEST' : ALLOW_UNCONFIGURED && !supabaseUrl ? 'UNCONFIGURED PREVIEW' : 'PRODUCTION'}) → ${path.relative(root, outDir) || '.'}`);
console.log(`  pages: ${PAGES.length + 1}, files: ${files.length}, sitemap urls: ${siteUrl ? sitemapEntries.length + productEntries.length : 0}`);
if (!MOCK && !supabaseUrl) console.log('  NOTE: backend keys were not provided; storefront pages will show an honest "not connected" state until built with SUPABASE_URL + SUPABASE_ANON_KEY.');

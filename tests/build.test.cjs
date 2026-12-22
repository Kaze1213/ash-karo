/* Build-pipeline tests: strict config enforcement, secret refusal, output hygiene,
   CSP/headers, sitemap/canonical/OG tags and the test-only mock build.

   Run with: node --test tests/build.test.cjs
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const NODE = process.execPath;
const SCRUB = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SITE_URL', 'VERCEL_ENV', 'VERCEL_URL', 'VERCEL_BRANCH_URL', 'VERCEL_PROJECT_PRODUCTION_URL', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'RAZORPAY_LIVE_APPROVED', 'RESEND_API_KEY', 'WHATSAPP_TOKEN'];

function fakeJwt(payload) {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64(payload) + '.not-a-real-signature';
}

function runBuild(args, env = {}) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'ash-build-test-'));
  const out = path.join(parent, 'dist');
  const clean = { ...process.env };
  for (const k of SCRUB) delete clean[k];
  Object.assign(clean, env);
  const res = spawnSync(NODE, ['scripts/build.mjs', ...args, '--out=' + out], { cwd: ROOT, env: clean, encoding: 'utf8', timeout: 60000 });
  return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '', out, cleanup: () => fs.rmSync(parent, { recursive: true, force: true }) };
}

function walk(dir, list = [], base = dir) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, list, base); else list.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return list;
}

function scriptTags(html) {
  return [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
}

test('strict production build fails without required environment variables', () => {
  const b = runBuild([]);
  try {
    assert.notEqual(b.status, 0);
    assert.match(b.stderr, /Missing required environment variable\(s\): SUPABASE_URL, SUPABASE_ANON_KEY \(or SUPABASE_PUBLISHABLE_KEY\), SITE_URL \(or Vercel system URL variables\)/);
  } finally { b.cleanup(); }
});

test('strict build refuses a service_role or secret key in SUPABASE_ANON_KEY', () => {
  const base = { SUPABASE_URL: 'https://exampleproject.supabase.co', SITE_URL: 'https://shop.example.test' };
  for (const badKey of [fakeJwt({ role: 'service_role' }), 'sb_secret_abcdefghijklmnop']) {
    const b = runBuild([], { ...base, SUPABASE_ANON_KEY: badKey });
    try {
      assert.notEqual(b.status, 0);
      assert.match(b.stderr, /Refusing to build/i);
    } finally { b.cleanup(); }
  }
});

test('Vercel preview accepts the configured Supabase publishable-key name and derives its preview URL', () => {
  const b = runBuild([], {
    SUPABASE_URL: 'https://exampleproject.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key_only',
    VERCEL_ENV: 'preview',
    VERCEL_URL: 'ash-karo-git-fix-preview.vercel.app',
    VERCEL_PROJECT_PRODUCTION_URL: 'ash-karo.vercel.app'
  });
  try {
    assert.equal(b.status, 0, b.stderr + '\\n' + b.stdout);
    assert.match(b.stdout, /Built Ashcollection \(PRODUCTION\)/);
    const config = fs.readFileSync(path.join(b.out, 'js/config.js'), 'utf8');
    assert.ok(config.includes('sb_publishable_test_key_only'));
    assert.match(config, /"configured": true/);
    const sitemap = fs.readFileSync(path.join(b.out, 'sitemap.xml'), 'utf8');
    assert.match(sitemap, /ash-karo-git-fix-preview\.vercel\.app/);
  } finally { b.cleanup(); }
});

test('Vercel production uses the project production domain instead of the unique deployment URL', () => {
  const b = runBuild([], {
    SUPABASE_URL: 'https://exampleproject.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key_only',
    VERCEL_ENV: 'production',
    VERCEL_URL: 'ash-karo-random-deployment.vercel.app',
    VERCEL_PROJECT_PRODUCTION_URL: 'ash-karo.vercel.app'
  });
  try {
    assert.equal(b.status, 0, b.stderr + '\\n' + b.stdout);
    const sitemap = fs.readFileSync(path.join(b.out, 'sitemap.xml'), 'utf8');
    assert.match(sitemap, /ash-karo\.vercel\.app/);
    assert.ok(!sitemap.includes('ash-karo-random-deployment.vercel.app'));
  } finally { b.cleanup(); }
});

test('configured production build emits SEO, headers and no test/demo artefacts', () => {
  const anon = fakeJwt({ role: 'anon', iss: 'supabase', ref: 'exampleproject' });
  const b = runBuild([], {
    SUPABASE_URL: 'https://exampleproject.supabase.co',
    SUPABASE_ANON_KEY: anon,
    SITE_URL: 'https://shop.example.test'
  });
  try {
    assert.equal(b.status, 0, b.stderr + '\n' + b.stdout);
    assert.match(b.stdout, /Built Ashcollection \(PRODUCTION\)/);
    const files = walk(b.out);
    assert.ok(files.includes('index.html'));
    assert.ok(files.includes('admin/index.html'));
    assert.ok(files.includes('og-image.png'));
    assert.ok(files.includes('_headers'));
    assert.ok(files.includes('_redirects'));
    assert.ok(!files.some((f) => /backend-mock/.test(f)), 'mock backend must never ship in a production build');
    assert.ok(!files.some((f) => /^js\/(app|boot|storefront-shell|ui|cart)\.js$/.test(f)), 'legacy demo JS must not ship');
    assert.ok(!files.some((f) => /catalogue\.json|hero-editorial|promo-editorial/.test(f)), 'legacy demo assets must not ship');

    const config = fs.readFileSync(path.join(b.out, 'js/config.js'), 'utf8');
    assert.match(config, /"backend": "supabase"/);
    assert.match(config, /"configured": true/);
    assert.ok(config.includes(anon));
    assert.ok(!/service_role|sb_secret_|RAZORPAY_KEY_SECRET/.test(config));

    const sitemap = fs.readFileSync(path.join(b.out, 'sitemap.xml'), 'utf8');
    assert.match(sitemap, /<loc>https:\/\/shop\.example\.test\/<\/loc>/);
    assert.match(sitemap, /<loc>https:\/\/shop\.example\.test\/shop\.html<\/loc>/);
    assert.match(sitemap, /<loc>https:\/\/shop\.example\.test\/returns-policy\.html<\/loc>/);
    assert.ok(!/noindex/.test(sitemap));
    assert.ok(!sitemap.includes('cart.html'), 'utility pages stay out of the sitemap');

    const robots = fs.readFileSync(path.join(b.out, 'robots.txt'), 'utf8');
    assert.match(robots, /Disallow: \/admin\//);
    assert.match(robots, /Sitemap: https:\/\/shop\.example\.test\/sitemap\.xml/);

    const headers = fs.readFileSync(path.join(b.out, '_headers'), 'utf8');
    assert.match(headers, /Content-Security-Policy:/);
    const cspLine = headers.split('\n').find((l) => l.includes('Content-Security-Policy:'));
    const scriptSrc = cspLine.split(';').find((p) => p.trim().startsWith('script-src'));
    assert.match(scriptSrc, /'self'/);
    assert.match(scriptSrc, /'sha256-[A-Za-z0-9+/=]+'/);
    assert.ok(!/'unsafe-inline'/.test(scriptSrc), 'script-src must not allow unsafe-inline');
    assert.ok(!/'unsafe-eval'/.test(scriptSrc));
    assert.match(cspLine, /object-src 'none'/);
    assert.match(cspLine, /frame-ancestors 'none'/);
    assert.ok(!/service_role|RAZORPAY_KEY_SECRET/.test(headers));

    for (const page of ['index.html', 'shop.html', 'product.html', 'checkout.html', 'cart.html', 'returns-policy.html', 'admin/index.html']) {
      const html = fs.readFileSync(path.join(b.out, page), 'utf8');
      assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/, page);
      if (!page.startsWith('admin/')) {
        assert.match(html, /<meta property="og:title"/, page);
        assert.match(html, /<meta property="og:image"/, page);
        assert.match(html, /application\/ld\+json/, page);
        assert.match(html, /<link rel="canonical" href="https:\/\/shop\.example\.test\//, page);
      } else {
        assert.match(html, /<meta name="robots" content="noindex/, page);
      }
      const tags = scriptTags(html);
      assert.ok(tags.length >= (page.startsWith('admin/') ? 2 : 3), page + ' should load its scripts');
      for (const tag of tags) {
        assert.ok(/\bsrc=/.test(tag) || /type="application\/ld\+json"/.test(tag), page + ' has an inline script: ' + tag);
      }
      assert.ok(!/\son(click|error|load|submit|change|input|mouseover)\s*=/i.test(html), page + ' has an inline event handler');
      assert.ok(!/aggregateRating|ratingValue|reviewCount/.test(html), page + ' must not emit fake review structured data');
    }
    const indexHtml = fs.readFileSync(path.join(b.out, 'index.html'), 'utf8');
    assert.match(indexHtml, /<body data-page="home" data-home-hero-pending>/);
    assert.match(indexHtml, /<noscript><style>body\[data-home-hero-pending\] \.hero__actions, body\[data-home-hero-pending\] \.hero__title/);
    const ld = JSON.parse(indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.equal(ld['@type'], 'WebSite');
    assert.equal(ld.url, 'https://shop.example.test/');
  } finally { b.cleanup(); }
});

test('--allow-unconfigured preview builds honestly with an empty sitemap and no keys', () => {
  const b = runBuild(['--allow-unconfigured']);
  try {
    assert.equal(b.status, 0, b.stderr + b.stdout);
    const config = fs.readFileSync(path.join(b.out, 'js/config.js'), 'utf8');
    assert.match(config, /"configured": false/);
    assert.match(config, /"supabaseUrl": ""/);
    const sitemap = fs.readFileSync(path.join(b.out, 'sitemap.xml'), 'utf8');
    assert.match(sitemap, /SITE_URL was not configured/);
    assert.ok(!/<loc>/.test(sitemap));
    assert.ok(!fs.existsSync(path.join(b.out, 'js/prod/backend-mock.js')));
    const robots = fs.readFileSync(path.join(b.out, 'robots.txt'), 'utf8');
    assert.ok(!/^Sitemap:/m.test(robots));
  } finally { b.cleanup(); }
});

test('--mock test build includes the mock backend and is clearly marked', () => {
  const b = runBuild(['--mock']);
  try {
    assert.equal(b.status, 0, b.stderr + b.stdout);
    assert.match(b.stderr, /Never deploy this build to production/);
    const config = fs.readFileSync(path.join(b.out, 'js/config.js'), 'utf8');
    assert.match(config, /"backend": "mock"/);
    assert.ok(fs.existsSync(path.join(b.out, 'js/prod/backend-mock.js')));
    assert.ok(fs.existsSync(path.join(b.out, 'admin/index.html')));
    assert.ok(fs.existsSync(path.join(b.out, 'og-image.png')));
  } finally { b.cleanup(); }
});

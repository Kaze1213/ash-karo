/* Static security, schema and honesty audit of the source tree.
   These tests do not replace the live Supabase Security Advisor / RLS tests
   (which are BLOCKED until a project exists) — they guard the repo against
   regressions that can be checked without credentials. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

function walk(dir, filter = () => true, list = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, filter, list);
    else if (filter(full)) list.push(full);
  }
  return list;
}
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');

const schema = read('supabase/bootstrap-reference/0001_schema.sql');
const rls = read('supabase/bootstrap-reference/0003_rls_grants.sql');
const storage = read('supabase/bootstrap-reference/0004_storage.sql');
const seed = read('supabase/bootstrap-reference/0005_seed.sql');
const functionsSql = read('supabase/bootstrap-reference/0002_functions.sql');
const adminSql = read('supabase/bootstrap-reference/0006_admin_product_rpc.sql');
const extraSql = read('supabase/bootstrap-reference/0007_checks_and_helpers.sql');

test('every public table has RLS enabled and client roles start with all privileges revoked', () => {
  const tables = [...schema.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1]);
  assert.ok(tables.length >= 24, 'expected full schema, found ' + tables.length + ' tables');
  for (const t of tables) {
    assert.match(rls, new RegExp('alter table public\\.' + t + ' enable row level security;'), 'RLS missing for ' + t);
  }
  assert.match(rls, /revoke all on table[\s\S]*?from anon, authenticated;/);
  assert.ok((rls.match(/create policy /g) || []).length >= 30, 'expected row-level policies');
  // Customer-owned tables must scope policies to auth.uid()
  for (const t of ['addresses', 'orders', 'wishlists', 'carts']) {
    assert.match(rls, new RegExp('create policy \\w+ on public\\.' + t + '[\\s\\S]{0,400}?auth\\.uid\\(\\)'), 'policy for ' + t + ' should use auth.uid()');
  }
  // Admin-only tables must never be granted to anon (site_settings is intentionally world-readable for public rows only)
  assert.ok(!/grant [^;]*on (table )?public\.(admin_activity_logs|user_roles|coupons|newsletter_subscribers|webhook_events|rate_limits|orders|payments|products|product_variants|inventory_movements|coupon_redemptions)[^;]*to anon/i.test(rls));
  // Privileges: browser roles cannot directly insert/update/delete orders, payments, products, variants or redemptions (only via validated RPCs).
  // Coupons are intentionally editable by authenticated admins through admin-only RLS policies.
  const directWrite = [...rls.matchAll(/grant\s+(insert|update|delete)[^;]*on\s+(?:table\s+)?public\.(orders|payments|products|product_variants|order_items|coupon_redemptions)\b[^;]*to\s+(authenticated|anon)/gi)];
  assert.equal(directWrite.length, 0, 'orders/payments/products changes must go through validated RPCs, not direct grants: ' + JSON.stringify(directWrite.map((m) => m[0])));
  assert.match(rls, /create policy coupons[\s\S]{0,500}?private\.is_admin\(\)/, 'coupon policies must be admin-only');
});

test('admin RPCs enforce private.require_admin() and the first admin needs server-side SQL', () => {
  assert.match(functionsSql, /create or replace function private\.require_admin\(\)/);
  assert.match(functionsSql, /raise exception 'FORBIDDEN'/);
  const adminFns = ['admin_adjust_inventory', 'admin_set_primary_image', 'admin_delete_product', 'admin_duplicate_product', 'admin_update_order_status', 'admin_mark_refund', 'admin_dashboard_stats', 'admin_list_customers', 'admin_sales_report'];
  for (const name of adminFns) {
    const start = functionsSql.indexOf('create or replace function public.' + name + '(');
    assert.ok(start >= 0, 'missing RPC ' + name);
    const end = functionsSql.indexOf('\n$$;', start);
    assert.ok(end > start, 'unterminated function ' + name);
    const body = functionsSql.slice(start, end);
    assert.match(body.slice(0, 1400), /private\.require_admin\(\)/, name + ' must call private.require_admin()');
  }
  assert.match(extraSql, /admin_inventory_overview[\s\S]*private\.require_admin\(\)/);
  // No public signup as admin: user_roles has no insert policy for browser roles
  assert.ok(!/create policy[^;]*on public\.user_roles for insert/i.test(rls));
  assert.match(rls, /revoke all on table[\s\S]*?public\.user_roles[\s\S]*?from anon, authenticated;/);
  // Grants on privileged RPCs
  assert.match(functionsSql, /grant execute on function public\.confirm_payment\([^)]*\) to service_role;/);
  assert.match(functionsSql, /revoke execute on all functions in schema public from anon, authenticated;/);
});

test('storage buckets restrict uploads to admins and validate type/size', () => {
  assert.match(storage, /file_size_limit, allowed_mime_types/);
  assert.match(storage, /5242880/);
  assert.match(storage, /array\['image\/jpeg', 'image\/png', 'image\/webp'\]/);
  assert.match(storage, /create policy "ash_admin_upload_assets"[\s\S]*?private\.is_admin\(\)/);
  assert.match(storage, /create policy "ash_admin_update_assets"[\s\S]*?private\.is_admin\(\)/);
  assert.match(storage, /create policy "ash_admin_delete_assets"[\s\S]*?private\.is_admin\(\)/);
});

test('no secrets, live keys or service-role material exist in browser or repo source', () => {
  const frontend = [
    ...walk(path.join(ROOT, 'js'), (f) => f.endsWith('.js') && !f.includes(path.sep + 'prod' + path.sep)),
    ...walk(path.join(ROOT, 'js/prod'), (f) => f.endsWith('.js')),
    ...walk(path.join(ROOT, 'admin'), (f) => /\.(js|html|css)$/.test(f)),
    ...walk(path.join(ROOT, 'scripts'), (f) => /\.(js|mjs)$/.test(f))
  ];
  const patterns = [
    { name: 'JWT token literal', re: /eyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{8,}/ },
    { name: 'Razorpay key literal', re: /rzp_(live|test)_[A-Za-z0-9]{8,}/ },
    { name: 'Supabase secret key literal', re: /sb_secret_[A-Za-z0-9_-]{8,}/ },
    { name: 'hardcoded service_role password', re: /service_role[^\n]{0,40}(key|secret)\s*[:=]\s*["'][^"']{10,}/i }
  ];
  for (const f of frontend) {
    const txt = fs.readFileSync(f, 'utf8');
    for (const p of patterns) assert.ok(!p.re.test(txt), `${p.name} found in ${rel(f)}`);
    assert.ok(!/Deno\.env\.get\(/.test(txt), `server env access leaked into browser file ${rel(f)}`);
  }
  // The browser-facing payment code must never reference the Razorpay secret.
  const payClient = read('js/prod/pay.js') + read('js/prod/backend-live.js');
  assert.ok(!/RAZORPAY_KEY_SECRET|RAZORPAY_WEBHOOK_SECRET|SUPABASE_SERVICE_ROLE_KEY/.test(payClient));
  // Edge function secrets are read from Deno env only, never committed as values.
  for (const f of walk(path.join(ROOT, 'supabase/functions'), (x) => x.endsWith('.ts'))) {
    const txt = fs.readFileSync(f, 'utf8');
    for (const p of patterns) assert.ok(!p.re.test(txt), `${p.name} found in ${rel(f)}`);
  }
});

test('legacy demo files and unlicensed/AI imagery are gone; docs are the only non-shipped images', () => {
  for (const legacy of [
    'index.html', 'shop.html', 'product.html', 'cart.html', 'checkout.html', 'DELIVERY.md', 'RESEARCH.md',
    'data/catalogue.json', 'tools/catalogue-editor.html', 'tools/catalogue-editor.js',
    'js/app.js', 'js/boot.js', 'js/cart.js', 'js/store.js', 'js/storefront-shell.js', 'js/ui.js',
    'og-ashcollection.png', 'hero-editorial.jpg', 'promo-editorial.jpg', 'tests/catalogue.test.cjs'
  ]) assert.ok(!exists(legacy), 'legacy file still present: ' + legacy);
  const images = walk(ROOT, (f) => /\.(jpe?g|png|webp|gif|avif)$/i.test(f) && !f.includes(path.sep + '.git' + path.sep) && !/^dist[^\\/]*[\\/]/.test(path.relative(ROOT, f)) && !f.includes(path.sep + 'node_modules' + path.sep));
  const nonDoc = images.filter((f) => !rel(f).startsWith('docs/design/baseline/')).map(rel);
  // assets/home-hero.jpg is the owner-supplied hero photo referenced by the restyle brief.
  // Its usage rights and the owner's confirmation are tracked in docs/RESEARCH.md.
  assert.deepEqual(nonDoc.sort(), ['assets/home-hero.jpg', 'og-image.png'], 'only the generated brand OG card and the approved hero asset should be committed outside design baselines, found: ' + nonDoc.join(', '));
  // No stock-photo URLs or third-party image hotlinks in shipped source
  for (const f of [...walk(path.join(ROOT, 'css'), (x) => x.endsWith('.css')), ...walk(path.join(ROOT, 'js/prod'), (x) => x.endsWith('.js')), ...walk(path.join(ROOT, 'admin'), (x) => x.endsWith('.js'))]) {
    const txt = fs.readFileSync(f, 'utf8');
    assert.ok(!/https?:\/\/(images\.unsplash|images\.pexels|picsum\.photos|placehold|via\.placeholder|cdn\.shopify)/i.test(txt), 'hotlinked placeholder image in ' + rel(f));
    assert.ok(!/hero-editorial|promo-editorial|og-ashcollection/.test(txt), 'reference to removed legacy image in ' + rel(f));
  }
});

test('seed is honest: no demo catalogue, null business info, unpublished policies and neutral copy', () => {
  assert.ok(!/insert into public\.products/i.test(seed), 'seed must not insert demo products');
  assert.ok(!/insert into public\.coupons/i.test(seed));
  assert.ok(!/insert into public\.product_images/i.test(seed));
  assert.match(seed, /"support_email": null/);
  assert.match(seed, /"support_phone": null/);
  assert.match(seed, /"business_address": null/);
  assert.match(seed, /"legal_name": null/);
  assert.match(seed, /"published": false/);
  assert.match(seed, /"items": \[\], "published": false/);
  assert.match(seed, /'content\.size_guides', '\[\]'::jsonb/);
  assert.match(seed, /'checkout\.online_payments_enabled', 'false'::jsonb/);
  assert.match(seed, /'checkout\.test_mode', 'true'::jsonb/);
  assert.match(seed, /'shipping\.return_window_days', '0'::jsonb/);
  assert.match(seed, /"dispatch_note": null/);
  // The hero kicker reproduces the slogan in the owner-supplied reference screenshot.
  // It is allowed only as that exact kicker value in the seed until the owner confirms
  // it in writing; every other marketing claim stays banned.
  const ownerKicker = '"kicker": "PREMIUM LOOK. AFFORDABLE PRICES."';
  assert.equal(seed.split(ownerKicker).length - 1, 1, 'owner-requested hero kicker must appear exactly once in the seed');
  const seedForClaims = seed.replace(ownerKicker, '"kicker": ""');
  for (const claim of ['Premium Look', 'Secure Payments', 'Easy Returns', 'no markups', 'Quality Products', 'First access to new drops', 'New season · Drop 01', 'members-only offers']) {
    assert.ok(!seedForClaims.toLowerCase().includes(claim.toLowerCase()), 'unconfirmed marketing claim in seed: ' + claim);
  }
});

test('storefront source has no fake ratings/reviews or invented policy promises', () => {
  const sources = walk(path.join(ROOT, 'js/prod'), (f) => f.endsWith('.js') && !f.endsWith('backend-mock.js'));
  for (const f of sources) {
    const txt = fs.readFileSync(f, 'utf8');
    assert.ok(!/aggregateRating|ratingValue|reviewCount|\b\d(\.\d)?\s*★|stars?\b.{0,12}\(\d+\)/i.test(txt), 'possible fabricated rating in ' + rel(f));
  }
  const shell = read('js/prod/shell.js');
  assert.ok(!/100% secure|trusted by \d|free shipping above|24\/7 support|cash on delivery available|bank-grade|military-grade/i.test(shell), 'unverified claim in shared shell copy');
});

test('all shipped and server JavaScript passes syntax check', () => {
  const files = [
    ...walk(path.join(ROOT, 'admin'), (f) => f.endsWith('.js')),
    ...walk(path.join(ROOT, 'js/prod'), (f) => f.endsWith('.js')),
    ...walk(path.join(ROOT, 'scripts'), (f) => /\.(js|mjs)$/.test(f))
  ];
  for (const f of files) {
    const res = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
    assert.equal(res.status, 0, `syntax error in ${rel(f)}: ${res.stderr}`);
  }
});

test('existing Supabase compatibility preserves super_admin and legacy schema mapping', () => {
  const liveBackend = read('js/prod/backend-live.js');
  const compat = read('supabase/migrations/202612210001_existing_supabase_compat.sql');
  assert.match(liveBackend, /\.in\('role',\s*\['super_admin',\s*'admin'\]\)/);
  assert.match(liveBackend, /admin_save_catalogue_product/);
  assert.match(liveBackend, /price_paise/);
  assert.match(compat, /add column if not exists show_in_nav/);
  assert.match(compat, /add column if not exists weight_grams/);
  assert.match(compat, /add column if not exists price_override_paise/);
  assert.match(compat, /private\.is_admin\(\)/);
  assert.match(read('docs/DEPLOYMENT.md'), /do not run the old .*bootstrap SQL/i);
});

test('migrations are ordered, additive and contain no destructive statements', () => {
  const files = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.deepEqual(files, [
    '202612210001_existing_supabase_compat.sql',
    '202612210002_existing_storefront_rpcs.sql',
    '202612210003_existing_schema_repair.sql',
    '202612220001_site_settings_key_compat.sql',
    '202612270001_product_departments.sql',
    '202612290001_razorpay_webhook_atomic_claim.sql',
    '202612290002_razorpay_failed_session_expiry.sql',
    '202612290003_fix_failed_session_inventory_release.sql',
    '202612300001_razorpay_checkout_timeout_alignment.sql',
    '202612310001_manual_refund_reconciliation.sql',
    '202612310002_razorpay_order_creation_idempotency.sql'
  ], 'only the ordered existing-project additive migrations may be active; bootstrap SQL must remain archived');
  for (const f of files) {
    const txt = read('supabase/migrations/' + f);
    assert.ok(!/\bdrop\s+table\b/i.test(txt), 'destructive DROP TABLE in ' + f);
    assert.ok(!/\btruncate\b/i.test(txt), 'destructive TRUNCATE in ' + f);
    assert.ok(!/\bdrop\s+schema\b/i.test(txt), 'DROP SCHEMA in ' + f);
    // Migrations must never delete existing rows at migration time. (DELETE statements
    // inside SECURITY DEFINER function bodies are runtime logic and are not matched
    // here because they are indented inside `as $$ ... $$` blocks.)
    const withoutFunctionBodies = txt
      .replace(/as \$function\$[\s\S]*?\$function\$;/gi, '')
      .replace(/as \$\$[\s\S]*?\$\$;/gi, '');
    const topLevelDelete = withoutFunctionBodies.match(/^\s*delete\s+from\s+public\./im);
    assert.equal(topLevelDelete, null, 'migration-time data deletion in ' + f);
  }
  assert.match(adminSql, /private\.require_admin\(\)/);
});

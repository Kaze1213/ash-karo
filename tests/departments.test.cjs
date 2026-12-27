const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const migration = read('supabase/migrations/202612270001_product_departments.sql');
const live = read('js/prod/backend-live.js');
const mock = read('js/prod/backend-mock.js');
const home = read('js/prod/pages/home.js');
const shop = read('js/prod/pages/shop.js');
const admin = read('admin/admin.js');
const editor = read('admin/views/product-editor.js');
const products = read('admin/views/products.js');
const departments = read('admin/views/departments.js');
const util = read('js/prod/util.js');

test('department migration assigns existing products to Male without destructive schema operations', () => {
  assert.match(migration, /add column if not exists department text/i);
  assert.match(migration, /set department = 'male'/i);
  assert.match(migration, /alter column department set default 'male'/i);
  assert.match(migration, /alter column department set not null/i);
  assert.match(migration, /check \(department in \('male', 'female', 'kids'\)\)/i);
  assert.doesNotMatch(migration, /\bdrop\s+table\b|\btruncate\b|\bdrop\s+schema\b/i);
});
test('database save and duplicate functions persist department securely', () => {
  assert.match(migration, /v_department := lower/i);
  assert.match(migration, /if v_department not in \('male','female','kids'\)/i);
  assert.match(migration, /category_id,department,sku/i);
  assert.match(migration, /department=excluded\.department/i);
  assert.match(migration, /p\.department,p\.price_paise/i);
  assert.match(migration, /revoke all on function public\.admin_save_catalogue_product/i);
});
test('Admin has a dedicated Departments hub and department-specific product creation', () => {
  assert.match(admin, /renderDepartments/);
  assert.match(admin, /\['departments', 'Departments'\]/);
  assert.match(admin, /case 'departments': await renderDepartments/);
  assert.match(departments, /Male/); assert.match(departments, /Female/); assert.match(departments, /Kids/);
  assert.match(departments, /#\/products\/new\//);
});
test('product editor stores validated department and product actions retain it', () => {
  assert.match(editor, /name="department"/);
  assert.match(editor, /selectedDepartment/);
  assert.match(editor, /errors\.department/);
  assert.match(editor, /id: model\.id \|\| undefined, department, category_id/);
  assert.match(products, /department: p\.department \|\| 'male'/);
});
test('homepage and Shop use independent department URLs and Supabase filtering', () => {
  assert.match(home, /shop\.html\?department=male/);
  assert.match(home, /shop\.html\?department=female/);
  assert.match(home, /shop\.html\?department=kids/);
  assert.match(shop, /state\.department = \['male', 'female', 'kids'\]/);
  assert.match(shop, /p\.department \|\| 'male'/);
  assert.match(shop, /listProducts\(\{ department: state\.department/);
  assert.match(shop, /state\.q \|\| state\.department \|\| state\.category/);
  assert.match(shop, /state\.q = ''; state\.department = ''; state\.category = 'all'/);
  const clearStart = shop.indexOf('function clearFilters()');
  const clearEnd = shop.indexOf('\nfunction renderAll()', clearStart);
  const clearBlock = shop.slice(clearStart, clearEnd);
  assert.ok(clearBlock.includes("state.department = ''"));
  assert.ok(clearBlock.includes('load();'));
  assert.ok(!clearBlock.includes('renderAll();'));
  assert.match(live, /q = q\.eq\('department', requestedDepartment\)/);
});
test('legacy schema fallback keeps current shop readable and blocks silent Female/Kids saves', () => {
  assert.match(live, /missingDepartmentColumn/);
  assert.match(live, /PRODUCT_SELECT_LEGACY/);
  assert.match(live, /DEPARTMENT_MIGRATION_REQUIRED/);
  assert.match(util, /department: \['male', 'female', 'kids'\]/);
});
test('mock backend mirrors assignment and storefront filters', () => {
  assert.match(mock, /department: String\(p\.department \|\| 'male'\)/);
  assert.match(mock, /params\.department/);
  assert.match(mock, /department: p\.department \|\| 'male'/);
});

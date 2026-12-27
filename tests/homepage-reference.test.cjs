const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const home = read('js/prod/pages/home.js');
const shell = read('js/prod/shell.js');
const homepageAdmin = read('admin/views/homepage.js');
const categoryAdmin = read('admin/views/categories.js');
const homeCss = read('css/home.css');

test('audience cards are loaded from public dashboard settings and keep department destinations fixed', () => {
  assert.match(home, /Store\.setting\('home\.audiences'/);
  assert.match(home, /picture\(item\.image_url/);
  assert.match(home, /item\.image_alt/);
  assert.match(home, /shop\.html\?department=male/);
  assert.match(home, /shop\.html\?department=female/);
  assert.match(home, /shop\.html\?department=kids/);
  assert.match(home, /item\.badge/);
});

test('homepage dashboard exposes upload and copy controls for all three audience cards', () => {
  assert.match(homepageAdmin, /\['audiences', 'Audience cards'\]/);
  assert.match(homepageAdmin, /saveSetting\('home\.audiences'/);
  assert.match(homepageAdmin, /wireImageField\(form, prefixes\[key\]/);
  assert.match(homepageAdmin, /const labels = \{ male: 'Male', female: 'Female', kids: 'Kids' \}/);
  assert.match(homepageAdmin, /key \+ '_title'/);
  assert.match(homepageAdmin, /key \+ '_subtitle'/);
  assert.match(homepageAdmin, /key \+ '_badge'/);
  assert.match(homepageAdmin, /image_alt/);
});

test('category tiles keep per-category image, name, description, active state and order in Categories dashboard', () => {
  assert.match(home, /Store\.categories\.slice\(0, 6\)/);
  assert.match(home, /picture\(c\.image_url/);
  assert.match(home, /esc\(c\.name\)/);
  assert.match(home, /categorySubtitle\(c\)/);
  assert.match(categoryAdmin, /name/);
  assert.match(categoryAdmin, /description/);
  assert.match(categoryAdmin, /image_url/);
  assert.match(categoryAdmin, /sort_order/);
  assert.match(categoryAdmin, /is_active/);
  assert.match(categoryAdmin, /first 6 active categories/i);
});

test('category heading, tile badge and trending labels are dashboard controlled', () => {
  assert.match(home, /Store\.setting\('home\.category_display'/);
  assert.match(home, /display\.eyebrow/);
  assert.match(home, /display\.title/);
  assert.match(home, /display\.card_badge/);
  assert.match(home, /display\.trending_title/);
  assert.match(home, /display\.trending_subtitle/);
  assert.match(home, /parts\.push\(categoriesHtml\(\), trendingHtml\(\)\)/);
  assert.match(homepageAdmin, /\['category-cards', 'Category cards'\]/);
  assert.match(homepageAdmin, /saveSetting\('home\.category_display'/);
});

test('homepage section order includes independently hideable audience cards before categories', () => {
  assert.match(homepageAdmin, /const ALL = \['audiences', 'categories'/);
  assert.match(homepageAdmin, /categoryIndex >= 0 \? categoryIndex : 0/);
  assert.match(home, /defaultOrder = \['audiences', 'categories'/);
  assert.match(home, /if \(key === 'audiences'\) parts\.push\(quickBrowseHtml\(\)\)/);
});

test('homepage announcement renders between the main header and hero', () => {
  assert.match(shell, /return isHome \? headerHtml \+ announcementHtml : announcementHtml \+ headerHtml/);
});

test('mobile audience and category grids do not require horizontal swiping and use three columns', () => {
  assert.match(homeCss, /\.ash-home \.ash-audience__track\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(homeCss, /\.ash-home \.ash-category-grid\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(homeCss, /\.ash-home \.ash-audience__track\s*\{[^}]*overflow:\s*visible/s);
  assert.match(homeCss, /\.ash-home \.hero__copy\s*\{\s*transform:\s*translateY\(/);
});


test('mobile audience cards match the reference pill shape with larger circular imagery and readable labels', () => {
  assert.match(homeCss, /\.ash-home \.ash-audience-card\s*\{[^}]*border-radius:\s*9999px/s);
  assert.match(homeCss, /\.ash-home \.ash-audience-card__avatar\s*\{[^}]*width:\s*38px;[^}]*height:\s*38px;[^}]*border-radius:\s*50%/s);
  assert.match(homeCss, /\.ash-home \.ash-audience-card__copy strong\s*\{[^}]*font-size:\s*clamp\(8\.5px,\s*2\.5vw,\s*10px\)/s);
  assert.match(homeCss, /\.ash-home \.ash-audience-card__copy small\s*\{[^}]*font-size:\s*clamp\(6\.2px,\s*1\.85vw,\s*7\.2px\)/s);
  assert.match(homeCss, /\.ash-home \.ash-audience-card__badge\s*\{[^}]*font-size:\s*clamp\(5\.8px,\s*1\.7vw,\s*6\.7px\)/s);
  assert.match(homeCss, /@media \(max-width: 370px\)[\s\S]*?width:\s*34px;[\s\S]*?height:\s*34px/);
});

test('mobile category names, descriptions and Explore badges are larger while retaining three columns', () => {
  assert.match(homeCss, /\.ash-home \.ash-category-card__footer strong\s*\{[^}]*font-size:\s*clamp\(8px,\s*2\.25vw,\s*9px\)/s);
  assert.match(homeCss, /\.ash-home \.ash-category-card__footer small\s*\{[^}]*font-size:\s*clamp\(6\.4px,\s*1\.8vw,\s*7\.2px\)/s);
  assert.match(homeCss, /\.ash-home \.ash-category-card__badge\s*\{[^}]*font-size:\s*clamp\(6px,\s*1\.7vw,\s*6\.6px\)/s);
  assert.match(homeCss, /\.ash-home \.ash-category-grid\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/s);
});

test('mobile announcement copy is slightly smaller than the previous reference pass', () => {
  assert.match(homeCss, /\.ash-home \.offer-slide__text\s*\{\s*font-size:\s*6\.8px;/s);
});


test('latest audience pills use larger portraits, a soft outer shadow and rounded in-card badges', () => {
  const finalCss = homeCss.slice(homeCss.lastIndexOf('/* Final audience-pill geometry'));
  assert.match(finalCss, /\.ash-home \.ash-audience-card\s*\{[^}]*min-height:\s*72px;[^}]*box-shadow:\s*0 2px 6px/s);
  assert.match(finalCss, /\.ash-home \.ash-audience-card__avatar\s*\{[^}]*width:\s*50px;[^}]*height:\s*50px;[^}]*border-radius:\s*50%/s);
  assert.match(finalCss, /\.ash-home \.ash-audience-card__badge\s*\{[^}]*border-radius:\s*9999px;[^}]*box-shadow:/s);
  const mobile = finalCss.slice(finalCss.indexOf('@media (max-width: 639px)'), finalCss.indexOf('@media (max-width: 370px)'));
  assert.match(mobile, /\.ash-audience-card\s*\{[^}]*height:\s*68px;[^}]*border-radius:\s*9999px;[^}]*box-shadow:/s);
  assert.match(mobile, /\.ash-audience-card__avatar\s*\{[^}]*width:\s*clamp\(40px,\s*12vw,\s*46px\)/s);
  assert.match(mobile, /\.ash-audience-card__badge\s*\{[^}]*top:\s*5px;[^}]*right:\s*7px;[^}]*max-width:\s*calc\(100% - 14px\);[^}]*border-radius:\s*9999px/s);
  assert.match(finalCss, /@media \(max-width: 370px\)[\s\S]*?width:\s*clamp\(38px,\s*11\.5vw,\s*42px\)/);
});


test('audience badges sit farther inside pill edges and are clipped to the rounded card', () => {
  const finalCss = homeCss.slice(homeCss.lastIndexOf('/* Keep audience badges comfortably inset'));
  assert.match(finalCss, /\.ash-home \.ash-audience-card\s*\{\s*overflow:\s*hidden;/);
  assert.match(finalCss, /\.ash-home \.ash-audience-card__badge\s*\{\s*top:\s*9px;\s*right:\s*13px;\s*max-width:\s*calc\(100% - 26px\);/);
  const mobile = finalCss.slice(finalCss.indexOf('@media (max-width: 639px)'), finalCss.indexOf('@media (max-width: 370px)'));
  assert.match(mobile, /\.ash-audience-card__badge\s*\{\s*top:\s*10px;\s*right:\s*12px;\s*max-width:\s*calc\(100% - 24px\)/);
  const narrow = finalCss.slice(finalCss.indexOf('@media (max-width: 370px)'));
  assert.match(narrow, /\.ash-audience-card__badge\s*\{\s*top:\s*9px;\s*right:\s*10px;\s*max-width:\s*calc\(100% - 20px\)/);
});


test('homepage category media wrappers, image surfaces and placeholders use pure white backgrounds', () => {
  const finalCss = homeCss.slice(homeCss.lastIndexOf('/* Category product imagery sits'));
  assert.match(finalCss, /\.ash-home \.ash-category-card__media,\s*\.ash-home \.ash-category-card__media picture,\s*\.ash-home \.ash-category-card__media img,\s*\.ash-home \.ash-category-placeholder\s*\{\s*background:\s*#fff;/);
});

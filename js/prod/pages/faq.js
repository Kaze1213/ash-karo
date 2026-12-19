/* FAQ page. Questions and answers come from site_settings `content.faq`. */
import { Store } from '../store.js';
import { initShell } from '../shell.js';
import { $, esc, attr, ICONS, errorBlock, emptyState, renderMarkdown } from '../util.js';
import { bootPage, pageHead } from './common.js';

async function boot() {
  const { ok } = await bootPage('');
  if (!ok) return;
  const raw = Store.setting('content.faq', []);
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.items) && raw.published !== false ? raw.items : []);
  const items = list.filter((f) => f && f.published !== false && String(f.q || f.question || '').trim() && String(f.a || f.answer || '').trim())
    .map((f) => ({ ...f, q: f.q || f.question, a: f.a || f.answer }));
  const groups = new Map();
  items.forEach((f) => { const c = String(f.category || 'General').trim() || 'General'; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(f); });
  let content;
  if (!items.length) {
    content = emptyState(ICONS.search, 'FAQs are being prepared.', 'We have not published frequently asked questions yet. For anything about orders, sizing, shipping or returns, please contact customer care.', '<a class="btn btn--dark" href="contact.html">Contact us</a> <a class="btn btn--light" href="shop.html">Browse the collection</a>');
  } else {
    content = Array.from(groups, ([cat, list]) => '<section class="faq-group" aria-labelledby="faq-' + attr(cat.replace(/[^a-z0-9]+/gi, '-').toLowerCase()) + '"><h2 id="faq-' + attr(cat.replace(/[^a-z0-9]+/gi, '-').toLowerCase()) + '">' + esc(cat) + '</h2><div class="faq-list">' +
      list.map((f, i) => '<details class="faq-item"' + (i === 0 && groups.size === 1 ? ' open' : '') + '><summary>' + esc(f.q) + '<span class="faq-item__icon" aria-hidden="true">' + ICONS.plus + '</span></summary><div class="faq-item__body prose">' + renderMarkdown(f.a) + '</div></details>').join('') + '</div></section>').join('');
  }
  $('#main').innerHTML = pageHead({
    crumbs: [{ label: 'Home', href: 'index.html' }, { label: 'FAQ' }],
    eyebrow: 'Help centre', title: 'Frequently asked questions',
    aside: '<p>Answers about ordering, payments, shipping, returns and sizing. Can’t find what you need? <a class="text-link" href="contact.html">Contact us</a>.</p>'
  }) + '<section class="section faq-section"><div class="container faq-layout"><div class="faq-main">' + content + '</div><aside class="policy-aside"><h2>Still need help?</h2><p>Customer care can help with an existing order, sizing questions or returns.</p><p><a class="btn btn--light btn--sm" href="contact.html">Contact us</a></p><h2>Useful links</h2><ul><li><a href="track.html">Track an order</a></li><li><a href="shipping-policy.html">Shipping policy</a></li><li><a href="returns-policy.html">Returns &amp; refunds</a></li><li><a href="cancellation-policy.html">Cancellation policy</a></li></ul></aside></div></section>';
}

boot().catch((err) => { console.error(err); const main = $('#main'); if (main) main.innerHTML = '<div class="container section">' + errorBlock(err.message) + '</div>'; });

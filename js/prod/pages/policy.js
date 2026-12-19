/* Policy pages (Privacy, Terms, Shipping, Returns & Refunds, Cancellation).
   Content is managed in admin Site settings. If a policy has not been written
   and marked published, the page says so honestly instead of inventing terms. */
import { Store } from '../store.js';
import { initShell } from '../shell.js';
import { $, esc, ICONS, errorBlock, renderMarkdown, formatDate } from '../util.js';
import { bootPage, pageHead } from './common.js';

const META = {
  privacy: { eyebrow: 'Legal', title: 'Privacy Policy', crumb: 'Privacy Policy', key: 'content.policies.privacy' },
  terms: { eyebrow: 'Legal', title: 'Terms & Conditions', crumb: 'Terms', key: 'content.policies.terms' },
  shipping: { eyebrow: 'Help', title: 'Shipping Policy', crumb: 'Shipping', key: 'content.policies.shipping' },
  returns: { eyebrow: 'Help', title: 'Returns & Refunds', crumb: 'Returns', key: 'content.policies.returns' },
  cancellation: { eyebrow: 'Help', title: 'Cancellation Policy', crumb: 'Cancellation', key: 'content.policies.cancellation' }
};

const LINKS = [
  ['privacy.html', 'Privacy Policy'], ['terms.html', 'Terms & Conditions'], ['shipping-policy.html', 'Shipping Policy'],
  ['returns-policy.html', 'Returns & Refunds'], ['cancellation-policy.html', 'Cancellation Policy']
];

async function boot() {
  const { ok } = await bootPage('');
  if (!ok) return;
  const which = document.body.dataset.policy || 'privacy';
  const meta = META[which] || META.privacy;
  // Policies are stored in site_settings as JSON objects keyed by policy slug.
  const policies = Store.setting('content.policies', {}) || {};
  const doc = policies[which] || policyFromKeys(which);
  const published = doc && doc.published !== false && String(doc.body || '').trim().length > 0;
  const others = '<nav class="policy-links" aria-label="Policies">' + LINKS.filter(([h]) => !h.startsWith(which === 'returns' ? 'returns' : which)).map(([h, l]) => '<a class="text-link" href="' + h + '">' + esc(l) + '</a>').join('<span aria-hidden="true">·</span>') + '</nav>';
  const body = published
    ? '<article class="prose policy-prose">' + (doc.title ? '<h2>' + esc(doc.title) + '</h2>' : '') + renderMarkdown(doc.body) + '</article>' +
      (doc.updated_at || doc.effective_date ? '<p class="policy-updated">Last updated: ' + esc(formatDate(doc.updated_at || doc.effective_date)) + '</p>' : '') +
      '<p class="policy-contact">Questions about this policy? <a class="text-link" href="contact.html">Contact customer care</a>.</p>'
    : '<div class="notice notice--warn policy-unpublished" role="status"><div><strong>This policy has not been published yet.</strong><p>The store has not published its ' + esc(meta.title.toLowerCase()) + ' at this time. Please <a class="text-link" href="contact.html">contact customer care</a> for current terms before placing an order. Do not rely on any terms that are not shown here.</p></div></div>';
  document.title = meta.title + ' | Ashcollection';
  $('#main').innerHTML = pageHead({
    crumbs: [{ label: 'Home', href: 'index.html' }, { label: meta.crumb }],
    eyebrow: meta.eyebrow, title: meta.title,
    aside: '<p>Clear, plain-language information about shopping with Ashcollection.</p>'
  }) + '<section class="section policy-section"><div class="container policy-layout"><div class="policy-main">' + body + '</div><aside class="policy-aside"><h2>Policies</h2><ul>' +
    LINKS.map(([h, l]) => '<li' + (h.startsWith(which === 'shipping' ? 'shipping' : which === 'cancellation' ? 'cancellation' : which) ? ' class="is-current"' : '') + '><a href="' + h + '">' + esc(l) + '</a></li>').join('') +
    '<li><a href="faq.html">FAQs</a></li><li><a href="contact.html">Contact us</a></li></ul></aside></div></section>';
}

function policyFromKeys(which) {
  // Supports individual settings keys (content.policies.<which>) as well as a map.
  const direct = Store.setting('content.policies.' + which, null);
  if (direct && typeof direct === 'object') return direct;
  return null;
}

boot().catch((err) => { console.error(err); const main = $('#main'); if (main) main.innerHTML = '<div class="container section">' + errorBlock(err.message) + '</div>'; });

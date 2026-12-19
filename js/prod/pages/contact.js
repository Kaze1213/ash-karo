/* Contact page. Shows only real support channels configured in admin
   (site_settings `content.contact` / `store.profile`). Never shows placeholder
   email addresses or phone numbers. */
import { Store } from '../store.js';
import { initShell } from '../shell.js';
import { $, esc, attr, ICONS, errorBlock, renderMarkdown, EMAIL_RE } from '../util.js';
import { bootPage, pageHead } from './common.js';

async function boot() {
  const { ok } = await bootPage('');
  if (!ok) return;
  const c = Store.setting('content.contact', {}) || {};
  const p = Store.profileInfo();
  const email = [c.email, p.support_email, p.email].find((e) => typeof e === 'string' && EMAIL_RE.test(e.trim()));
  const phone = [c.phone, p.support_phone, p.phone].find((x) => typeof x === 'string' && x.trim());
  const hours = [c.hours, p.support_hours].find((x) => typeof x === 'string' && x.trim());
  const address = [c.address, p.business_address].find((x) => typeof x === 'string' && x.trim());
  const note = c.note || '';
  const intro = typeof c.intro === 'string' ? c.intro.trim() : '';
  const channels = [];
  if (email) channels.push('<div class="contact-card">' + ICONS.mail + '<h2>Email</h2><p><a class="text-link" href="mailto:' + attr(email.trim()) + '">' + esc(email.trim()) + '</a></p><p class="contact-card__hint">The best way to reach us about an order. Include your order number if you have one.</p></div>');
  if (phone) channels.push('<div class="contact-card">' + ICONS.user + '<h2>Phone / WhatsApp</h2><p><a class="text-link" href="tel:' + attr(phone.replace(/[^\d+]/g, '')) + '">' + esc(phone.trim()) + '</a></p><p class="contact-card__hint">Call or message during support hours.</p></div>');
  const hasAny = channels.length > 0 || Boolean(address) || Boolean(note);
  const body = (intro ? '<p class="about-lead">' + esc(intro) + '</p>' : '') + (hasAny
    ? (channels.length ? '<div class="contact-grid">' + channels.join('') + '</div>' : '') +
      ((hours || address) ? '<div class="contact-details"><h2>Customer care</h2><dl class="order-facts">' + (hours ? '<div><dt>Hours</dt><dd>' + esc(hours.trim()) + '</dd></div>' : '') + (address ? '<div><dt>Business address</dt><dd>' + esc(address.trim()).replace(/\n/g, '<br>') + '</dd></div>' : '') + '</dl></div>' : '') +
      (note ? '<div class="prose"><h2>Before you write</h2>' + renderMarkdown(note) + '</div>' : '')
    : '<div class="notice notice--warn" role="status"><div><strong>Contact details have not been published yet.</strong><p>Customer care contact information is being set up and is not available on the website yet. Please do not place an order if you need to confirm details with support first.</p></div></div>');
  $('#main').innerHTML = pageHead({
    crumbs: [{ label: 'Home', href: 'index.html' }, { label: 'Contact' }],
    eyebrow: 'Customer care', title: 'Contact us',
    aside: '<p>Questions about an order, a product, sizing or a return? Reach the store using the details below.</p>'
  }) + '<section class="section contact-section"><div class="container contact-layout"><div class="contact-main">' + body + '</div>' +
    '<aside class="policy-aside"><h2>Quick help</h2><ul><li><a href="track.html">Track an order</a></li><li><a href="faq.html">Read the FAQs</a></li><li><a href="returns-policy.html">Returns &amp; refunds</a></li><li><a href="shipping-policy.html">Shipping policy</a></li><li><a href="cancellation-policy.html">Cancellation policy</a></li></ul><p class="contact-aside-note">For order-specific questions, include your order number so we can help faster.</p></aside></div></section>';
}

boot().catch((err) => { console.error(err); const main = $('#main'); if (main) main.innerHTML = '<div class="container section">' + errorBlock(err.message) + '</div>'; });

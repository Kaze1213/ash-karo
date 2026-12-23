/* About page. Content is managed in admin (site_settings `content.about`). */
import { Store } from '../store.js';
import { initShell } from '../shell.js';
import { $, esc, attr, ICONS, errorBlock, renderMarkdown, picture } from '../util.js';
import { bootPage, pageHead } from './common.js';

async function boot() {
  const { ok } = await bootPage('');
  if (!ok) return;
  const about = Store.setting('content.about', {}) || {};
  const story = Store.setting('home.story', {}) || {};
  const profile = Store.profileInfo();
  const name = profile.name || 'Ashcollection';
  const published = about.published !== false && String(about.body || '').trim().length > 0;
  // Prefer an About-specific image, then reuse the Dashboard → Homepage → Our Story upload.
  const aboutImage = String(about.image_url || story.image_url || '').trim();
  const aboutImageAlt = about.image_url
    ? (about.image_alt || name + ' editorial photo')
    : (story.image_alt || name + ' editorial photo');
  const media = aboutImage
    ? '<div class="about-media">' + picture(aboutImage, { alt: aboutImageAlt, eager: true, fetchPriority: 'high' }) + '</div>'
    : '<div class="about-media about-media--art" aria-hidden="true"><div class="editorial-art editorial-art--story"><span>ASH<i>.</i></span></div></div>';
  const values = Array.isArray(about.values) ? about.values.filter((v) => v && (v.title || v.text)) : [];
  const copy = published
    ? '<article class="prose">' + renderMarkdown(about.body) + '</article>'
    : '<div class="about-fallback"><p class="about-lead">' + esc(profile.tagline || 'Modern menswear essentials, made to be worn every day.') + '</p>' +
      '<p>Our full brand story has not been published yet. What we can tell you today is simple: browse the live collection to see every piece currently available, with sizes, colours, prices and availability shown directly from our store.</p>' +
      '<p>Have a question about the brand, an order or a product? <a class="text-link" href="contact.html">Get in touch</a>.</p></div>';
  $('#main').innerHTML = pageHead({
    crumbs: [{ label: 'Home', href: 'index.html' }, { label: 'About' }],
    eyebrow: 'About ' + name, title: about.heading || 'Our story',
    aside: '<p>' + esc(profile.tagline || 'Modern essentials for everyday wear.') + '</p>'
  }) + '<section class="section about-section"><div class="container about-layout">' + media +
    '<div class="about-copy">' + copy +
    (values.length ? '<dl class="about-values">' + values.map((v) => '<div><dt>' + esc(v.title || '') + '</dt><dd>' + esc(v.text || '') + '</dd></div>').join('') + '</dl>' : '') +
    '<div class="about-actions"><a class="btn btn--dark" href="shop.html">Shop the collection ' + ICONS.arrow + '</a><a class="btn btn--light" href="contact.html">Contact us</a></div>' +
    '</div></div></section>';
}

boot().catch((err) => { console.error(err); const main = $('#main'); if (main) main.innerHTML = '<div class="container section">' + errorBlock(err.message) + '</div>'; });

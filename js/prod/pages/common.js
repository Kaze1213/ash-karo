/* Shared boot + page helpers for storefront pages. */
import { Store } from '../store.js';
import { initShell, openModal, closeModal } from '../shell.js';
import { $, $$, esc, attr, errorBlock, ICONS } from '../util.js';

export const SITE = 'Ashcollection';

/** Init store + shell; shows an honest unconfigured state when there is no backend. */
export async function bootPage(activeNav) {
  await Store.init();
  await initShell(activeNav || '');
  const main = $('#main');
  if (!Store.api) {
    if (main) {
      main.innerHTML = '<div class="container section">' +
        errorBlock(Store.initError || 'The store is not connected to its backend yet. If you are the store owner, configure SUPABASE_URL and SUPABASE_ANON_KEY and rebuild.', '') +
        '<p class="center-note"><a class="text-link" href="/index.html">Back to home</a></p></div>';
    }
    return { ok: false, main };
  }
  return { ok: true, main };
}

export function setMeta({ title, description, canonical, image, imageAlt, type, siteName }) {
  if (title) {
    document.title = title;
    const og = $('meta[property="og:title"]'); if (og) og.setAttribute('content', title);
    const tw = $('meta[name="twitter:title"]'); if (tw) tw.setAttribute('content', title);
  }
  if (description) {
    const d = $('meta[name="description"]'); if (d) d.setAttribute('content', description);
    const og = $('meta[property="og:description"]'); if (og) og.setAttribute('content', description);
    const tw = $('meta[name="twitter:description"]'); if (tw) tw.setAttribute('content', description);
  }
  if (canonical) {
    let link = $('link[rel="canonical"]');
    if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.appendChild(link); }
    link.setAttribute('href', canonical);
    const og = $('meta[property="og:url"]'); if (og) og.setAttribute('content', canonical);
  }
  if (type) { const og = $('meta[property="og:type"]'); if (og) og.setAttribute('content', type); }
  if (siteName) { const og = $('meta[property="og:site_name"]'); if (og) og.setAttribute('content', siteName); }
  if (image) {
    const og = $('meta[property="og:image"]'); if (og) og.setAttribute('content', image);
    const tw = $('meta[name="twitter:image"]'); if (tw) tw.setAttribute('content', image);
  }
  if (imageAlt) { const og = $('meta[property="og:image:alt"]'); if (og) og.setAttribute('content', imageAlt); }
}

/** Only allow same-site relative redirects (prevents open-redirect abuse). */
export function safeRedirect(raw, fallback = 'account.html') {
  const value = String(raw || '').trim();
  if (!value) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /[\r\n]/.test(value)) return fallback;
  return value.replace(/^\//, '') || fallback;
}

export function pageHead({ crumbs = [], eyebrow = '', title, accent = true, aside = '' }) {
  const crumbHtml = crumbs.map((c, i) => {
    const last = i === crumbs.length - 1;
    return (c.href && !last ? '<a href="' + attr(c.href) + '">' : '<span' + (last ? ' aria-current="page"' : '') + '>') + esc(c.label) + (c.href && !last ? '</a>' : '</span>') +
      (last ? '' : '<span aria-hidden="true">/</span>');
  }).join('');
  const heading = eyebrow || title || aside
    ? '<div class="page-head__row"><div>' + (eyebrow ? '<p class="eyebrow">' + esc(eyebrow) + '</p>' : '') +
      (title ? '<h1 class="page-title">' + esc(title) + (accent ? '<span class="accent">.</span>' : '') + '</h1>' : '') + '</div>' +
      (aside ? '<div class="page-head__aside">' + aside + '</div>' : '') + '</div>'
    : '';
  return '<section class="page-head"><div class="container">' +
    (crumbs.length ? '<nav class="breadcrumbs" aria-label="Breadcrumb">' + crumbHtml + '</nav>' : '') +
    heading + '</div></section>';
}

export function statusBadge(status) {
  const cls = 'badge status-badge status-badge--' + String(status || '').replace(/[^a-z_]/g, '');
  return '<span class="' + attr(cls) + '">' + esc(String(status || '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())) + '</span>';
}

/** Simple accessible prompt dialog (used for cancel/return reasons). */
export function promptModal({ title, eyebrow, label, placeholder, confirmLabel, danger, maxlength, required = true, minlength = 0, onSubmit }) {
  openModal({
    title, eyebrow,
    content: '<form class="account-form" novalidate>' +
      '<div class="field"><label for="promptInput">' + esc(label) + '</label>' +
      '<textarea id="promptInput" name="reason" rows="3" maxlength="' + (maxlength || 500) + '" placeholder="' + attr(placeholder || '') + '"' + (required ? ' required' : '') + '></textarea>' +
      '<p class="field__error" data-error-for="reason" hidden></p></div>' +
      '<p class="account-form__error" data-prompt-error role="alert" hidden></p>' +
      '<div class="modal-actions"><button type="button" class="btn btn--light" data-close-modal>Cancel</button>' +
      '<button type="submit" class="btn ' + (danger ? 'btn--danger' : 'btn--dark') + '">' + esc(confirmLabel || 'Confirm') + '</button></div></form>',
    onReady(body) {
      const form = $('form', body); const input = $('#promptInput', body); const err = $('[data-prompt-error]', body);
      setTimeout(() => input.focus(), 40);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const value = input.value.trim();
        const fieldErr = $('[data-error-for="reason"]', body);
        fieldErr.hidden = true; err.hidden = true; input.setAttribute('aria-invalid', 'false');
        if (required && !value) { fieldErr.textContent = 'Please fill this in.'; fieldErr.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
        if (minlength && value.length < minlength) { fieldErr.textContent = 'Please use at least ' + minlength + ' characters.'; fieldErr.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
        const btn = $('button[type="submit"]', form); const old = btn.textContent; btn.disabled = true; btn.textContent = 'Please wait…';
        try {
          const result = await onSubmit(value);
          if (result && result.ok === false) throw new Error(result.error || 'Something went wrong.');
          closeModal();
        } catch (ex) {
          err.textContent = ex.message || 'Something went wrong.'; err.hidden = false;
          btn.disabled = false; btn.textContent = old;
        }
      });
    }
  });
}

export function timelineHtml(history, labels) {
  const list = Array.isArray(history) ? history.slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at)) : [];
  if (!list.length) return '';
  const L = labels || ((s) => String(s || '').replace(/_/g, ' '));
  return '<ol class="timeline">' + list.map((h, i) => {
    const last = i === list.length - 1;
    const when = h.created_at ? new Date(h.created_at) : null;
    const whenText = when && !isNaN(when) ? when.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
    return '<li class="timeline__item' + (last ? ' is-current' : '') + '"><span class="timeline__dot" aria-hidden="true"></span><div><strong>' + esc(L(h.status || h.to_status)) + '</strong>' +
      (h.note ? '<p>' + esc(h.note) + '</p>' : '') + (whenText ? '<time datetime="' + attr(h.created_at) + '">' + esc(whenText) + '</time>' : '') + '</div></li>';
  }).join('') + '</ol>';
}

export { Store, $, $$, esc, attr, ICONS };

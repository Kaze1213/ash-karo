/* Shared admin helpers: session shell utilities, modals, badges, charts, CSV.
   The admin dashboard uses the same Store/backend layer as the storefront; no
   service-role key or secret ever exists in the browser. */
import { Store } from '../js/prod/store.js';
import {
  $, $$, esc, attr, money, rupees, toPaise, formatDate, formatDateTime, statusLabel,
  ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS, toast, renderMarkdown, SLUG_RE, SKU_RE,
  HEX_RE, EMAIL_RE, emptyState, slugify, discountPct, debounce, ApiError
} from '../js/prod/util.js';

export {
  Store, $, $$, esc, attr, money, rupees, toPaise, formatDate, formatDateTime, statusLabel,
  ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS, toast, renderMarkdown, SLUG_RE, SKU_RE,
  HEX_RE, EMAIL_RE, emptyState, slugify, discountPct, debounce, ApiError
};

export const ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'packed', 'shipped', 'delivered', 'cancelled', 'return_requested', 'returned', 'refund_pending', 'refunded'];
export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refund_pending', 'refunded'];
export const PAYMENT_METHOD_LABEL = { pending: 'Pending', paid: 'Paid', failed: 'Failed', refund_pending: 'Refund pending', refunded: 'Refunded' };
export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export const state = {
  shellReady: false,
  stats: null,
  leaveGuard: null,
  cleanup: null
};

let renderSeq = 0;
export function nextRenderId() { return ++renderSeq; }
export function isCurrent(id) { return id === renderSeq; }

export function admin() { return Store.api.admin; }
export function isMock() { return Boolean(Store.config && Store.config.backend === 'mock'); }
export function errMsg(err) { return (err && err.message) ? String(err.message) : 'Something went wrong. Please try again.'; }
export function errCode(err) { return err && err.code ? String(err.code) : ''; }
export function toastOk(msg) { toast(msg); }
export function toastErr(err) { toast(typeof err === 'string' ? err : errMsg(err), { error: true }); }

/* ------------------------------- view helpers ----------------------------- */
export function setTitle(title, sub) {
  const t = document.getElementById('admTopTitle');
  const s = document.getElementById('admTopSub');
  if (t) t.textContent = title || '';
  if (s) s.textContent = sub || '';
  document.title = (title ? title + ' · ' : '') + 'Admin | Ashcollection';
}

export function setActiveNav(key) {
  $$('.adm-nav a[data-nav]').forEach((a) => {
    const on = a.getAttribute('data-nav') === key;
    a.classList.toggle('is-active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

export function setView(html) {
  const v = document.getElementById('admView');
  if (v) v.innerHTML = html;
  return v;
}

export function loadingView(label) {
  return setView('<div class="adm-loading" role="status"><span class="adm-spinner" aria-hidden="true"></span><span>' + esc(label || 'Loading…') + '</span></div>');
}
export function loadingBlockInline(label) {
  return '<div class="adm-loading" role="status"><span class="adm-spinner" aria-hidden="true"></span><span>' + esc(label || 'Loading…') + '</span></div>';
}

export function showLoadError(err, retry) {
  const v = setView('<div class="adm-error" role="alert"><strong>Could not load this page.</strong><p>' + esc(errMsg(err)) + '</p><button class="adm-btn adm-btn--sm" type="button" data-retry-view>TRY AGAIN</button></div>');
  const b = v && v.querySelector('[data-retry-view]');
  if (b && retry) b.addEventListener('click', () => { retry(); });
}

export function mockNotice() {
  if (!isMock()) return '';
  return '<div class="adm-notice adm-notice--warn" role="status"><strong>Test data:</strong> this dashboard is running on the local mock backend (test build). Figures, orders and uploads here are not live store data and are never deployed to production.</div>';
}

export function notice(kind, html) {
  return '<div class="adm-notice' + (kind ? ' adm-notice--' + kind : '') + '"' + (kind === 'warn' || kind === 'error' ? ' role="status"' : '') + '>' + html + '</div>';
}

export function sectionHead(title, sub, actionsHtml) {
  return '<div class="adm-section-head"><div><h1>' + esc(title) + '</h1>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>' +
    (actionsHtml ? '<div class="adm-section-head__actions">' + actionsHtml + '</div>' : '') + '</div>';
}

/* --------------------------------- badges --------------------------------- */
export function badge(text, cls) {
  return '<span class="adm-badge' + (cls ? ' adm-badge--' + attr(cls) : '') + '">' + esc(text) + '</span>';
}
export function orderBadge(status) {
  return badge(statusLabel(status), String(status || '').replace(/[^a-z_]/g, ''));
}
export function payBadge(ps) {
  const cls = ps === 'pending' ? 'pay-pending' : ps === 'failed' ? 'pay-failed' : String(ps || '');
  return badge(PAYMENT_METHOD_LABEL[ps] || String(ps || '—'), cls);
}
export function stockBadge(stateName) {
  if (stateName === 'inactive') return badge('Inactive', 'inactive');
  if (stateName === 'out') return badge('Out of stock', 'out');
  if (stateName === 'low') return badge('Low stock', 'low');
  return badge('In stock', 'ok');
}
export function variantState(v, threshold) {
  if (v.is_active === false) return 'inactive';
  if ((Number(v.stock) || 0) <= 0) return 'out';
  if ((Number(v.stock) || 0) <= (Number(threshold) || 0)) return 'low';
  return 'ok';
}

/* ------------------------------ nav counters ------------------------------ */
export function setNavCount(key, n) {
  const el = document.querySelector('[data-nav-count="' + key + '"]');
  if (!el) return;
  const v = Number(n) || 0;
  if (v > 0) { el.textContent = String(v); el.hidden = false; } else { el.textContent = ''; el.hidden = true; }
}
export function applyStatsNav(s) {
  if (!s) return;
  const sc = s.status_counts || {};
  setNavCount('orders', (Number(sc.pending) || 0));
  setNavCount('inventory', (Number(s.low_stock_count) || 0) + (Number(s.out_of_stock_count) || 0));
}

/* --------------------------------- forms ---------------------------------- */
export function markError(form, name, message) {
  if (!form) return;
  const field = form.elements ? form.elements[name] : null;
  const node = form.querySelector('[data-err="' + name + '"]');
  if (field && field.setAttribute) field.setAttribute('aria-invalid', message ? 'true' : 'false');
  if (node) { node.textContent = message || ''; node.hidden = !message; }
}
export function clearErrors(form, names) {
  if (!form) return;
  (names || []).forEach((n) => markError(form, n, ''));
  $$('[data-err]', form).forEach((node) => { node.textContent = ''; node.hidden = true; });
  $$('[aria-invalid="true"]', form).forEach((el) => el.setAttribute('aria-invalid', 'false'));
  const noticeEl = form.querySelector('[data-form-notice]');
  if (noticeEl) { noticeEl.textContent = ''; noticeEl.hidden = true; }
}
export function showFormNotice(form, message) {
  const noticeEl = form && form.querySelector('[data-form-notice]');
  if (noticeEl) { noticeEl.textContent = message || ''; noticeEl.hidden = !message; if (message) noticeEl.scrollIntoView({ block: 'nearest' }); }
}
export function setBusy(btn, busy, label) {
  if (!btn) return;
  if (busy) {
    if (btn.dataset.busy === '1') return;
    btn.dataset.busy = '1';
    btn.dataset.idleLabel = btn.innerHTML;
    btn.disabled = true;
    if (label) btn.textContent = label;
  } else {
    if (btn.dataset.busy !== '1') return;
    btn.dataset.busy = '0';
    btn.disabled = false;
    if (btn.dataset.idleLabel != null) btn.innerHTML = btn.dataset.idleLabel;
  }
}
export function isEmail(v) { return EMAIL_RE.test(String(v || '').trim()); }
export function isSafeHref(h) {
  const s = String(h || '').trim();
  if (!s) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return /^https?:\/\//i.test(s);
  return !s.startsWith('//');
}
export function isHttpUrl(h) {
  const s = String(h || '').trim();
  return /^https?:\/\/[^\s]+$/i.test(s);
}
/** Parse a rupee string like "1,299.50" into integer paise. Returns null when invalid. */
export function parseRupees(raw, { allowZero = false } = {}) {
  const s = String(raw == null ? '' : raw).replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const paise = toPaise(s);
  if (!Number.isSafeInteger(paise)) return null;
  if (allowZero ? paise < 0 : paise <= 0) return null;
  return paise;
}
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}
export function localInputToIso(v) {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
}
export function dateInputValue(d) {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
export function todayStr() { return dateInputValue(new Date()); }
export function daysAgoStr(n) { const d = new Date(); d.setDate(d.getDate() - (Number(n) || 0)); return dateInputValue(d); }

export function uploadImageFile(file, folder) {
  return new Promise((resolve, reject) => {
    if (!file) { reject(new Error('Choose an image file first.')); return; }
    if (!UPLOAD_TYPES.includes(file.type)) { reject(new Error('Only JPG, PNG or WebP images are allowed.')); return; }
    if (file.size > MAX_UPLOAD_BYTES) { reject(new Error('Images must be 5 MB or smaller.')); return; }
    admin().uploadImage(file, folder === 'site' ? 'site' : 'products').then(resolve, reject);
  });
}

/* --------------------------------- modals --------------------------------- */
let activeModal = null;
let modalSeq = 0;

function trapFocus(event, container) {
  const focusables = $$('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', container)
    .filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (!focusables.length) { event.preventDefault(); container.focus(); return; }
  const first = focusables[0]; const last = focusables[focusables.length - 1];
  if (event.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}

export function openModal({ title, content, wide, onReady, onClose }) {
  const root = document.getElementById('adminModalRoot');
  if (!root) return null;
  if (activeModal) activeModal.destroy(undefined, true);
  const prevFocus = document.activeElement;
  const id = ++modalSeq;
  root.innerHTML = '<div class="adm-modal" role="dialog" aria-modal="true" aria-labelledby="admModalTitle' + id + '">' +
    '<div class="adm-modal__backdrop" data-modal-close></div>' +
    '<div class="adm-modal__panel' + (wide ? ' adm-modal__panel--wide' : '') + '" role="document" tabindex="-1">' +
      '<div class="adm-modal__head"><h2 id="admModalTitle' + id + '">' + esc(title || '') + '</h2>' +
      '<button class="adm-icon-btn" type="button" data-modal-close aria-label="Close dialog">&times;</button></div>' +
      '<div class="adm-modal__body" data-modal-body>' + (content || '') + '</div>' +
    '</div></div>';
  const overlay = root.firstElementChild;
  const panel = overlay.querySelector('.adm-modal__panel');
  const body = overlay.querySelector('[data-modal-body]');
  const keyHandler = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); destroy(undefined, false); }
    else if (event.key === 'Tab') trapFocus(event, panel);
  };
  function destroy(result, silent) {
    if (!activeModal || activeModal.overlay !== overlay) return;
    activeModal = null;
    document.removeEventListener('keydown', keyHandler, true);
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    if (!silent) {
      if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) { try { prevFocus.focus(); } catch { /* ignore */ } }
      if (typeof onClose === 'function') { try { onClose(result); } catch (err) { console.error(err); } }
    }
  }
  document.addEventListener('keydown', keyHandler, true);
  overlay.addEventListener('mousedown', (event) => {
    if (event.target.closest('[data-modal-close]')) { event.preventDefault(); destroy(undefined, false); }
  });
  activeModal = { overlay, destroy, close: (result) => destroy(result, false) };
  const firstField = panel.querySelector('.adm-modal__body input:not([type="hidden"]):not([disabled]), .adm-modal__body select:not([disabled]), .adm-modal__body textarea:not([disabled]), .adm-modal__body button:not([disabled])');
  setTimeout(() => {
    if (!activeModal || activeModal.overlay !== overlay) return;
    if (firstField) firstField.focus(); else panel.focus();
  }, 30);
  if (typeof onReady === 'function') onReady(body, activeModal.close, panel);
  return activeModal;
}

export function closeModal() { if (activeModal) activeModal.destroy(undefined, false); }

export function confirmModal({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    openModal({
      title,
      content: '<p class="adm-small" style="line-height:1.65;color:var(--ink-soft)">' + esc(message) + '</p>' +
        '<div class="adm-modal__foot"><button type="button" class="adm-btn" data-confirm-cancel>' + esc(cancelLabel) + '</button>' +
        '<button type="button" class="adm-btn ' + (danger ? 'adm-btn--danger' : 'adm-btn--primary') + '" data-confirm-ok>' + esc(confirmLabel) + '</button></div>',
      onReady(body, close) {
        body.querySelector('[data-confirm-ok]').addEventListener('click', () => { settled = true; close(); resolve(true); });
        body.querySelector('[data-confirm-cancel]').addEventListener('click', () => { settled = true; close(); resolve(false); });
        body.querySelector('[data-confirm-ok]').focus();
      },
      onClose() { if (!settled) { settled = true; resolve(false); } }
    });
  });
}

/* ------------------------------- charts / CSV ----------------------------- */
const SHORT_DATE = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export function shortDate(value) {
  const s = String(value || '').slice(0, 10);
  const d = new Date(s + 'T00:00:00Z');
  return isNaN(d.getTime()) ? s : SHORT_DATE.format(d);
}

export function barChart(rows, { valueKey = 'revenue_paise', labelKey = 'day', emptyTitle = 'No paid revenue yet', emptyText = 'Paid orders will appear here once payments are verified.' } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const max = Math.max(0, ...list.map((r) => Number(r[valueKey]) || 0));
  if (!list.length || max <= 0) return '<div class="adm-empty"><strong>' + esc(emptyTitle) + '</strong>' + esc(emptyText) + '</div>';
  const W = 720, H = 190, padL = 6, padR = 6, top = 18, base = 150;
  const innerW = W - padL - padR;
  const n = list.length;
  const slot = innerW / n;
  const barW = Math.max(2, Math.min(26, slot * 0.62));
  const labelEvery = Math.max(1, Math.ceil(n / 8));
  let rects = ''; let labels = '';
  list.forEach((r, i) => {
    const v = Number(r[valueKey]) || 0;
    const h = v > 0 ? Math.max(2, (v / max) * (base - top)) : 0;
    const x = padL + i * slot + (slot - barW) / 2;
    const y = base - h;
    const label = shortDate(r[labelKey]);
    const height = Math.max(h, 1);
    rects += '<rect class="' + (v > 0 ? 'bar' : 'bar-empty') + '" x="' + x.toFixed(1) + '" y="' + (v > 0 ? y : base - 1).toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + height.toFixed(1) + '"><title>' +
      esc(label + ' — ' + money(v) + ' · ' + (Number(r.paid_orders) || 0) + ' paid order' + ((Number(r.paid_orders) || 0) === 1 ? '' : 's')) + '</title></rect>';
    if (i % labelEvery === 0 || i === n - 1) {
      const cx = Math.min(Math.max(x + barW / 2, 22), W - 22);
      labels += '<text x="' + cx.toFixed(1) + '" y="' + (base + 18) + '" text-anchor="middle">' + esc(label) + '</text>';
    }
  });
  return '<svg class="adm-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Bar chart of paid revenue by period. Peak ' + attr(money(max)) + '." preserveAspectRatio="xMidYMid meet">' +
    '<text x="' + padL + '" y="10">' + esc('Peak ' + money(max)) + '</text>' + rects +
    '<line class="axis" x1="' + padL + '" y1="' + base + '" x2="' + (W - padR) + '" y2="' + base + '"></line>' + labels + '</svg>';
}

/** items: [{label, value, sub}] — horizontal bars for ranked lists. */
export function hBars(items, unit = '') {
  const list = (items || []).filter((it) => it && Number(it.value) > 0);
  if (!list.length) return '';
  const max = Math.max(...list.map((it) => Number(it.value) || 0));
  return '<div class="adm-bars">' + list.map((it) => {
    const pct = Math.max(2, Math.round(((Number(it.value) || 0) / max) * 100));
    return '<div class="adm-bar-row"><span>' + esc(it.label) + (it.sub ? ' <span class="adm-muted">· ' + esc(it.sub) + '</span>' : '') + '</span>' +
      '<strong>' + esc(String(it.display != null ? it.display : (it.value + (unit ? ' ' + unit : '')))) + '</strong>' +
      '<div class="adm-bar-row__track"><div class="adm-bar-row__fill" style="width:' + pct + '%"></div></div></div>';
  }).join('') + '</div>';
}

function csvCell(value) {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export function downloadCsv(filename, rows) {
  const csv = (rows || []).map((r) => (r || []).map(csvCell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ------------------------------- tiny helpers ----------------------------- */
export function emptyBlock(title, text, actionHtml) {
  return '<div class="adm-empty"><strong>' + esc(title) + '</strong>' + (text ? '<p>' + text + '</p>' : '') + (actionHtml || '') + '</div>';
}

/** Delegated row navigation for tables: <tr class="is-clickable" data-href="#/..."> with a real <a> inside for keyboard users. */
export function wireRowLinks(root) {
  if (!root) return;
  root.addEventListener('click', (event) => {
    if (event.target.closest('a, button, input, select, textarea, label')) return;
    const row = event.target.closest('[data-href]');
    if (row) location.hash = row.getAttribute('data-href');
  });
}

export function statusCountsRow(counts) {
  const entries = ORDER_STATUSES.filter((s) => Number((counts || {})[s]) > 0);
  if (!entries.length) return '';
  return '<div class="adm-pill-row" style="margin-top:12px">' + entries.map((s) => badge(statusLabel(s) + ' · ' + counts[s], String(s).replace(/[^a-z_]/g, ''))).join('') + '</div>';
}

export function textPreview(text, max) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  return s.slice(0, Math.max(0, max - 1)) + '…';
}

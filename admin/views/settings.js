/* Admin views: settings — store profile, shipping & returns, checkout & payments, operations. */
import * as c from '../core.js';
import { loadSettings, getSetting, saveSetting, validLink } from './settings-util.js';
const { esc, attr, toast } = c;

const TABS = [['store', 'Store profile'], ['shipping', 'Shipping & returns'], ['checkout', 'Checkout & payments'], ['ops', 'Operations']];
const rupeesStr = (paise) => String((Number(paise) || 0) / 100);

export async function renderSettings(tab) {
  const rid = c.nextRenderId();
  const active = TABS.some((t) => t[0] === tab) ? tab : 'store';
  c.setTitle('Settings', 'Store profile, shipping, checkout and operations');
  c.setActiveNav('settings');
  c.loadingView('Loading settings…');
  try { await loadSettings(true); } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, () => renderSettings(tab)); return; }
  if (!c.isCurrent(rid)) return;
  const tabsHtml = '<nav class="adm-tabs" aria-label="Settings">' + TABS.map(([key, label]) => '<a href="#/settings/' + key + '"' + (key === active ? ' class="is-active" aria-current="page"' : '') + '>' + esc(label) + '</a>').join('') + '</nav>';
  const v = c.setView(c.sectionHead('Settings', 'Central configuration for the storefront: brand and contact details, shipping charges and return window, checkout switches and operations.') + c.mockNotice() + tabsHtml + '<div id="setTab"></div>');
  const host = v.querySelector('#setTab');
  if (active === 'store') storeTab(host);
  else if (active === 'shipping') shippingTab(host);
  else if (active === 'checkout') checkoutTab(host);
  else opsTab(host);
}

/* ------------------------------ store profile ------------------------------ */
function storeTab(host) {
  const p = getSetting('store.profile', {}) || {};
  const so = p.socials || {};
  const missing = [];
  if (!p.support_email) missing.push('support email');
  if (!p.support_phone) missing.push('support phone');
  if (!p.business_address) missing.push('business address');
  if (!p.legal_name) missing.push('legal / registered business name');
  const blockers = missing.length
    ? c.notice('warn', '<strong>Launch blockers:</strong> ' + esc(missing.join(', ')) + ' not set. The footer, contact page and policy pages stay honest about missing details, and these are required before launch. Only enter real, confirmed business information — never placeholders.')
    : c.notice('ok', '<strong>Core business details are set.</strong> They appear in the footer and on the contact page.');

  host.innerHTML =
    '<div class="adm-settings-grid">' +
      '<section class="adm-card"><div class="adm-card__head"><div><h2 style="font-size:15px">Store profile</h2><p>Brand name, support channels and business details shown in the header/footer and trust pages.</p></div></div>' +
      '<form id="profileForm" novalidate autocomplete="off"><div class="adm-form-grid">' +
        '<div class="adm-field"><label for="pfName">Brand / store name</label><input class="adm-input" id="pfName" name="name" maxlength="80" value="' + attr(p.name || '') + '" required><p class="adm-field__error" data-err="name" hidden></p></div>' +
        '<div class="adm-field"><label for="pfLegal">Legal / registered business name <span class="adm-muted">(optional until confirmed)</span></label><input class="adm-input" id="pfLegal" name="legal_name" maxlength="120" value="' + attr(p.legal_name || '') + '" placeholder="As registered — leave blank if not applicable yet"><p class="adm-field__error" data-err="legal_name" hidden></p></div>' +
        '<div class="adm-field adm-field--full"><label for="pfTagline">Tagline</label><input class="adm-input" id="pfTagline" name="tagline" maxlength="240" value="' + attr(p.tagline || '') + '"><p class="adm-field__hint">Shown on the About page and footer.</p><p class="adm-field__error" data-err="tagline" hidden></p></div>' +
        '<div class="adm-field"><label for="pfEmail">Support email</label><input class="adm-input" id="pfEmail" name="support_email" type="email" maxlength="254" value="' + attr(p.support_email || '') + '" placeholder="A real, monitored inbox"><p class="adm-field__hint">Customers reply to order emails and see this on Contact. Never a placeholder address.</p><p class="adm-field__error" data-err="support_email" hidden></p></div>' +
        '<div class="adm-field"><label for="pfPhone">Support phone / WhatsApp</label><input class="adm-input" id="pfPhone" name="support_phone" maxlength="40" value="' + attr(p.support_phone || '') + '" placeholder="e.g. +91 98XXXXXXXX"><p class="adm-field__error" data-err="support_phone" hidden></p></div>' +
        '<div class="adm-field"><label for="pfHours">Support hours</label><input class="adm-input" id="pfHours" name="support_hours" maxlength="120" value="' + attr(p.support_hours || '') + '" placeholder="e.g. Mon–Sat, 10 am – 6 pm IST"><p class="adm-field__error" data-err="support_hours" hidden></p></div>' +
        '<div class="adm-field"><label for="pfGstin">GSTIN <span class="adm-muted">(optional — only if registered)</span></label><input class="adm-input" id="pfGstin" name="gstin" maxlength="15" value="' + attr(p.gstin || '') + '" placeholder="15-character GSTIN, leave blank if not registered" spellcheck="false"><p class="adm-field__hint">Never invent a GSTIN or registration number. Shown in the footer only when set.</p><p class="adm-field__error" data-err="gstin" hidden></p></div>' +
        '<div class="adm-field adm-field--full"><label for="pfAddress">Business address</label><textarea class="adm-textarea" id="pfAddress" name="business_address" rows="3" maxlength="400" placeholder="Real operating / registered address with PIN code">' + esc(p.business_address || '') + '</textarea><p class="adm-field__error" data-err="business_address" hidden></p></div>' +
      '</div>' +
      '<hr class="adm-divider"><p class="adm-subhead">Social links</p>' +
      '<div class="adm-form-grid adm-form-grid--3">' +
        '<div class="adm-field"><label for="pfIg">Instagram URL</label><input class="adm-input" id="pfIg" name="instagram" maxlength="300" value="' + attr(so.instagram || '') + '" placeholder="https://instagram.com/…"><p class="adm-field__error" data-err="instagram" hidden></p></div>' +
        '<div class="adm-field"><label for="pfPin">Pinterest URL</label><input class="adm-input" id="pfPin" name="pinterest" maxlength="300" value="' + attr(so.pinterest || '') + '" placeholder="https://pinterest.com/…"><p class="adm-field__error" data-err="pinterest" hidden></p></div>' +
        '<div class="adm-field"><label for="pfWa">WhatsApp link</label><input class="adm-input" id="pfWa" name="whatsapp" maxlength="300" value="' + attr(so.whatsapp || '') + '" placeholder="https://wa.me/91…"><p class="adm-field__error" data-err="whatsapp" hidden></p></div>' +
      '</div>' +
      '<p class="adm-small adm-muted" style="margin-bottom:10px">Only real, active profiles/links. Leave blank to hide the icon.</p>' +
      '<p class="adm-field__error" data-err="form" hidden style="margin-bottom:8px"></p>' +
      '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="pfSave">SAVE STORE PROFILE</button></div></form></section>' +
      '<aside class="adm-stack">' + blockers +
        '<div class="adm-card" style="padding:16px"><p class="adm-subhead">Where these appear</p><ul class="adm-small adm-muted" style="display:flex;flex-direction:column;gap:6px;line-height:1.5"><li><strong>Brand name / tagline</strong> — footer, About, page titles fallbacks.</li><li><strong>Support email &amp; phone</strong> — Contact page, footer, policy contact lines.</li><li><strong>Business address</strong> — Contact page and footer.</li><li><strong>Legal name &amp; GSTIN</strong> — footer meta line and policies.</li></ul></div>' +
      '</aside></div>';

  const form = host.querySelector('#profileForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    ['name', 'legal_name', 'tagline', 'support_email', 'support_phone', 'support_hours', 'gstin', 'business_address', 'instagram', 'pinterest', 'whatsapp', 'form'].forEach((f) => c.markError(form, f, ''));
    const g = (n) => form.elements[n].value.trim();
    const name = g('name'), legal_name = g('legal_name'), tagline = g('tagline'), support_email = g('support_email'), support_phone = g('support_phone');
    const support_hours = g('support_hours'), gstin = g('gstin').toUpperCase(), business_address = g('business_address');
    const instagram = g('instagram'), pinterest = g('pinterest'), whatsapp = g('whatsapp');
    const errs = {};
    if (name.length < 2 || name.length > 80) errs.name = 'Store name must be 2–80 characters.';
    if (legal_name.length > 120) errs.legal_name = 'Legal name must be 120 characters or fewer.';
    if (tagline.length > 240) errs.tagline = 'Tagline must be 240 characters or fewer.';
    if (support_email && !c.isEmail(support_email)) errs.support_email = 'Enter a valid support email address, or leave it blank.';
    if (support_phone && !/^[0-9+()\-\s]{5,40}$/.test(support_phone)) errs.support_phone = 'Enter a valid phone number (digits, spaces, +, -, brackets), or leave it blank.';
    if (support_hours.length > 120) errs.support_hours = 'Support hours must be 120 characters or fewer.';
    if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) errs.gstin = 'A GSTIN is exactly 15 letters/digits. Leave blank if the business is not registered.';
    if (business_address.length > 400) errs.business_address = 'Address must be 400 characters or fewer.';
    [['instagram', instagram], ['pinterest', pinterest], ['whatsapp', whatsapp]].forEach(([f, v]) => {
      if (v && !c.isHttpUrl(v)) errs[f] = 'Enter a full https:// link, or leave blank.';
    });
    Object.entries(errs).forEach(([f, m]) => c.markError(form, f, m));
    if (Object.keys(errs).length) {
      c.markError(form, 'form', 'Fix the highlighted fields before saving.');
      const first = form.elements[Object.keys(errs)[0]]; if (first && first.focus) first.focus();
      return;
    }
    const btn = host.querySelector('#pfSave'); c.setBusy(btn, true, 'SAVING…');
    try {
      await saveSetting('store.profile', {
        name, tagline, support_email: support_email || null, support_phone: support_phone || null,
        support_hours: support_hours || null, business_address: business_address || null,
        legal_name: legal_name || null, gstin: gstin || null,
        socials: { instagram: instagram || null, pinterest: pinterest || null, whatsapp: whatsapp || null }
      }, { is_public: true });
      toast('Store profile saved. Storefront updates on next page load.');
      renderSettings('store');
    } catch (err) {
      c.setBusy(btn, false); c.markError(form, 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true });
    }
  });
}

/* --------------------------- shipping & returns --------------------------- */
function shippingTab(host) {
  const fee = Number(getSetting('shipping.fee_paise', 0)) || 0;
  const threshold = Number(getSetting('shipping.free_threshold_paise', 0)) || 0;
  const days = Number(getSetting('shipping.return_window_days', 0)) || 0;
  const reserve = Number(getSetting('shipping.reservation_minutes', 30)) || 30;
  const notes = getSetting('shipping.notes', {}) || {};

  host.innerHTML = '<div class="adm-settings-grid">' +
    '<section class="adm-card"><div class="adm-card__head"><div><h2 style="font-size:15px">Shipping &amp; returns</h2><p>These values feed the cart, checkout totals, product page shipping copy and customer return requests. All amounts are in Indian rupees.</p></div></div>' +
    '<form id="shipForm" novalidate autocomplete="off"><div class="adm-form-grid">' +
      '<div class="adm-field"><label for="shFee">Standard shipping fee per order (₹)</label><input class="adm-input" id="shFee" name="fee" inputmode="decimal" value="' + attr(rupeesStr(fee)) + '"><p class="adm-field__hint">0 = free shipping. Charged once per order on the cart subtotal after discount.</p><p class="adm-field__error" data-err="fee" hidden></p></div>' +
      '<div class="adm-field"><label for="shThreshold">Free-shipping threshold (₹)</label><input class="adm-input" id="shThreshold" name="threshold" inputmode="decimal" value="' + attr(rupeesStr(threshold)) + '"><p class="adm-field__hint">Orders at or above this subtotal pay no shipping. 0 = no threshold (fee always applies when set).</p><p class="adm-field__error" data-err="threshold" hidden></p></div>' +
      '<div class="adm-field"><label for="shDays">Return window (days after delivery)</label><input class="adm-input" id="shDays" name="return_days" type="number" min="0" max="365" step="1" value="' + attr(String(days)) + '"><p class="adm-field__hint">0 = online return requests are disabled until the business confirms its returns policy. Maximum 365.</p><p class="adm-field__error" data-err="return_days" hidden></p></div>' +
      '<div class="adm-field"><label for="shReserve">Stock reservation window (minutes)</label><input class="adm-input" id="shReserve" name="reservation_minutes" type="number" min="5" max="240" step="1" value="' + attr(String(reserve)) + '"><p class="adm-field__hint">How long a pending order holds stock while payment is completed (5–240, default 30). Expired reservations are released by the scheduled cleanup job.</p><p class="adm-field__error" data-err="reservation_minutes" hidden></p></div>' +
    '</div>' +
    '<hr class="adm-divider"><p class="adm-subhead">Shipping notes</p><p class="adm-small adm-muted" style="margin-bottom:10px">Stored for reference and policy drafting. They are not currently rendered on the storefront — customer-facing shipping and return commitments live in the published policy pages.</p>' +
    '<div class="adm-form-grid">' +
      '<div class="adm-field adm-field--full"><label for="shDispatch">Dispatch note</label><textarea class="adm-textarea" id="shDispatch" name="dispatch_note" rows="2" maxlength="400">' + esc(notes.dispatch_note || '') + '</textarea><p class="adm-field__error" data-err="dispatch_note" hidden></p></div>' +
      '<div class="adm-field adm-field--full"><label for="shDelivery">Delivery note</label><textarea class="adm-textarea" id="shDelivery" name="delivery_note" rows="2" maxlength="400">' + esc(notes.delivery_note || '') + '</textarea><p class="adm-field__error" data-err="delivery_note" hidden></p></div>' +
      '<div class="adm-field adm-field--full"><label for="shCourier">Courier note</label><textarea class="adm-textarea" id="shCourier" name="courier_note" rows="2" maxlength="400">' + esc(notes.courier_note || '') + '</textarea><p class="adm-field__error" data-err="courier_note" hidden></p></div>' +
    '</div>' +
    '<p class="adm-field__error" data-err="form" hidden style="margin-bottom:8px"></p>' +
    '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="shSave">SAVE SHIPPING SETTINGS</button></div></form></section>' +
    '<aside class="adm-stack">' + c.notice('warn', '<strong>Keep policies in sync.</strong> Changing fees, thresholds or the return window does not rewrite your published Shipping Policy, Returns &amp; Refunds or Cancellation pages. Update them in <a href="#/pages/policies/shipping">Pages &amp; policies</a> so the storefront never contradicts itself.') +
      c.notice('', '<strong>No courier integration.</strong> Shipping is fulfilled manually: add the courier name and tracking number when you mark an order Shipped. Never promise delivery dates the store cannot guarantee.') +
    '</aside></div>';

  const form = host.querySelector('#shipForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    ['fee', 'threshold', 'return_days', 'reservation_minutes', 'dispatch_note', 'delivery_note', 'courier_note', 'form'].forEach((f) => c.markError(form, f, ''));
    const errs = {};
    const feePaise = c.parseRupees(form.elements.fee.value, { allowZero: true });
    if (feePaise == null) errs.fee = 'Enter a valid shipping fee (0 or more, up to 2 decimals).';
    else if (feePaise > 100000000) errs.fee = 'Shipping fee is too large.';
    const thrPaise = c.parseRupees(form.elements.threshold.value, { allowZero: true });
    if (thrPaise == null) errs.threshold = 'Enter a valid threshold (0 or more, up to 2 decimals).';
    else if (thrPaise > 100000000) errs.threshold = 'Threshold is too large.';
    const daysRaw = form.elements.return_days.value.trim();
    const daysN = daysRaw === '' ? 0 : Number(daysRaw);
    if (!Number.isInteger(daysN) || daysN < 0 || daysN > 365) errs.return_days = 'Return window must be a whole number of days between 0 and 365.';
    const resRaw = form.elements.reservation_minutes.value.trim();
    const resN = Number(resRaw);
    if (!Number.isInteger(resN) || resN < 5 || resN > 240) errs.reservation_minutes = 'Reservation window must be a whole number between 5 and 240 minutes.';
    const notesOut = {
      dispatch_note: form.elements.dispatch_note.value.trim() || null,
      delivery_note: form.elements.delivery_note.value.trim() || null,
      courier_note: form.elements.courier_note.value.trim() || null
    };
    Object.entries(notesOut).forEach(([k, v]) => { if (v && v.length > 400) errs[k] = 'Keep each note to 400 characters or fewer.'; });
    Object.entries(errs).forEach(([f, m]) => c.markError(form, f, m));
    if (Object.keys(errs).length) { c.markError(form, 'form', 'Fix the highlighted fields before saving.'); return; }
    const btn = host.querySelector('#shSave'); c.setBusy(btn, true, 'SAVING…');
    try {
      await Promise.all([
        saveSetting('shipping.fee_paise', feePaise, { is_public: true }),
        saveSetting('shipping.free_threshold_paise', thrPaise, { is_public: true }),
        saveSetting('shipping.return_window_days', daysN, { is_public: true }),
        saveSetting('shipping.reservation_minutes', resN, { is_public: false }),
        saveSetting('shipping.notes', notesOut, { is_public: true })
      ]);
      toast('Shipping settings saved. New totals apply to orders created from now on.');
      renderSettings('shipping');
    } catch (err) {
      c.setBusy(btn, false); c.markError(form, 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true });
    }
  });
}

/* ---------------------------- checkout / payments -------------------------- */
function checkoutTab(host) {
  const online = getSetting('checkout.online_payments_enabled', false) === true;
  const testMode = getSetting('checkout.test_mode', true) !== false;
  const accepting = getSetting('checkout.accepting_orders', true) !== false;
  const allowCancel = getSetting('checkout.allow_customer_cancel', true) !== false;

  const stateNotice = !online
    ? c.notice('warn', '<strong>Online payments are OFF.</strong> The storefront tells customers that online checkout is not enabled yet; no paid orders can be completed. Switch this on only once Razorpay keys, webhook and Edge Functions are configured and a test-mode order has been verified end to end.')
    : (testMode
      ? c.notice('info', '<strong>Online payments are ON in test mode.</strong> The top bar shows “Payments in test mode”. Only Razorpay test keys should be deployed while this stays on.')
      : c.notice('warn', '<strong>Online payments are ON and test mode is OFF.</strong> Live payments must only be active after the store owner has explicitly approved going live, live keys are configured server-side and the webhook has been verified.'));

  host.innerHTML = '<div class="adm-settings-grid">' +
    '<section class="adm-card"><div class="adm-card__head"><div><h2 style="font-size:15px">Checkout &amp; payments</h2><p>These switches change how the storefront behaves immediately. Payment status itself is only ever set by server-side Razorpay verification and webhooks.</p></div></div>' + stateNotice +
    '<form id="coForm" novalidate><div class="adm-stack" style="gap:0">' +
      toggleRow('coOnline', 'online_payments_enabled', 'Accept online payments (Razorpay)', 'Master switch for paid checkout. When off, customers cannot place orders and the storefront says online checkout is coming soon.', online) +
      toggleRow('coTest', 'test_mode', 'Test mode label', 'When on, the top bar honestly says “Payments in test mode”. Turn off only after live activation is approved.', testMode) +
      toggleRow('coAccept', 'accepting_orders', 'Accepting new orders', 'When off, checkout refuses new orders with a clear “not accepting orders right now” message. Useful during stocktakes.', accepting) +
      toggleRow('coCancel', 'allow_customer_cancel', 'Allow signed-in customers to cancel pending / confirmed orders', 'Customers can cancel from their account before dispatch. Stock and coupon usage are released automatically; paid orders move to Refund pending for manual refund.', allowCancel) +
    '</div>' +
    '<p class="adm-field__error" data-err="form" hidden style="margin:10px 0 0"></p>' +
    '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="coSave">SAVE CHECKOUT SETTINGS</button></div></form></section>' +
    '<aside class="adm-stack">' +
      c.notice('', '<strong>How payment security works.</strong><ul style="margin-top:6px;padding-left:18px;list-style:disc;display:flex;flex-direction:column;gap:4px"><li>Order totals, coupons, shipping and stock are calculated on the server.</li><li>Razorpay checkout opens from a server-created order; the browser callback is never trusted.</li><li>Signature verification and the Razorpay webhook both run server-side; duplicate webhooks are ignored.</li><li>The admin dashboard can never set a payment to Paid manually — only verified payments do that.</li></ul>') +
      c.notice('warn', '<strong>Before enabling online payments:</strong> deploy the Edge Functions, set Razorpay + webhook secrets in Supabase, order a test-mode payment and confirm the order turns Paid. Never put Razorpay secrets in this dashboard or the frontend.') +
    '</aside></div>';

  const form = host.querySelector('#coForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    c.markError(form, 'form', '');
    const next = { online: form.elements.online_payments_enabled.checked, test: form.elements.test_mode.checked, accept: form.elements.accepting_orders.checked, cancel: form.elements.allow_customer_cancel.checked };
    if (next.online && !online) {
      const ok = await c.confirmModal({
        title: 'Enable online payments?', confirmLabel: 'ENABLE ONLINE PAYMENTS',
        message: 'Only enable this after the Razorpay keys, webhook secret and Edge Functions are deployed and a test-mode payment has been verified. The storefront will start sending customers to Razorpay checkout.'
      });
      if (!ok) return;
    }
    if (!next.test && testMode) {
      const ok = await c.confirmModal({
        title: 'Turn off test mode?', danger: true, confirmLabel: 'TURN OFF TEST MODE',
        message: 'This removes the “Payments in test mode” label. Only do this if live Razorpay keys are configured, the store owner has approved activating live payments, and you have completed a live verification.'
      });
      if (!ok) return;
    }
    const btn = host.querySelector('#coSave'); c.setBusy(btn, true, 'SAVING…');
    try {
      await Promise.all([
        saveSetting('checkout.online_payments_enabled', next.online, { is_public: true }),
        saveSetting('checkout.test_mode', next.test, { is_public: true }),
        saveSetting('checkout.accepting_orders', next.accept, { is_public: true }),
        saveSetting('checkout.allow_customer_cancel', next.cancel, { is_public: true })
      ]);
      toast('Checkout settings saved.');
      renderSettings('checkout');
    } catch (err) {
      c.setBusy(btn, false); c.markError(form, 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true });
    }
  });
}

function toggleRow(id, name, title, hint, checked) {
  return '<div style="padding:12px 0;border-bottom:1px solid #f0efec"><label class="adm-check" for="' + id + '"><input type="checkbox" id="' + id + '" name="' + attr(name) + '"' + (checked ? ' checked' : '') + '><span style="font-weight:800;color:var(--ink)">' + esc(title) + '</span></label>' +
    '<p class="adm-small adm-muted" style="margin:4px 0 0 24px">' + esc(hint) + '</p></div>';
}

/* -------------------------------- operations ------------------------------- */
function opsTab(host) {
  const threshold = Number(getSetting('ops.low_stock_threshold', 3));
  host.innerHTML = '<div class="adm-settings-grid adm-settings-grid--wide-side">' +
    '<section class="adm-card"><div class="adm-card__head"><div><h2 style="font-size:15px">Operations</h2><p>Internal thresholds used by the dashboard, inventory alerts and reports. These values are not exposed to the storefront.</p></div></div>' +
    '<form id="opsForm" novalidate autocomplete="off"><div class="adm-form-grid">' +
      '<div class="adm-field"><label for="opsLow">Low-stock threshold (units)</label><input class="adm-input" id="opsLow" name="low_stock_threshold" type="number" min="0" max="1000" step="1" value="' + attr(String(Number.isFinite(threshold) ? threshold : 3)) + '"><p class="adm-field__hint">Active variants with stock at or below this number are flagged “Low stock” and counted in dashboard alerts and inventory. 0 = only out-of-stock is flagged.</p><p class="adm-field__error" data-err="low_stock_threshold" hidden></p></div>' +
    '</div><p class="adm-field__error" data-err="form" hidden style="margin-bottom:8px"></p>' +
    '<div class="adm-form-actions"><button type="submit" class="adm-btn adm-btn--primary" id="opsSave">SAVE OPERATIONS</button></div></form>' +
    '<hr class="adm-divider"><p class="adm-subhead">Scheduled stock cleanup</p>' +
    '<p class="adm-small adm-muted" style="line-height:1.65;margin:0">Pending orders reserve stock for the number of minutes set in <a class="adm-link" href="#/settings/shipping">Shipping &amp; returns</a>. When a payment is abandoned the reservation must be released by the <code>cleanup-reservations</code> Edge Function, scheduled (for example every 10 minutes with pg_cron + pg_net, documented in <code>docs/DEPLOYMENT.md</code>). Until it is scheduled, abandoned orders keep stock reserved until released manually via order cancellation.</p>' +
    '</section>' +
    '<aside class="adm-stack">' +
      c.notice('', '<strong>Notifications need provider credentials.</strong> The <code>notify-order</code> Edge Function sends email through Resend when <code>RESEND_API_KEY</code> and <code>NOTIFY_FROM_EMAIL</code> are set, and WhatsApp via the Cloud API when <code>WHATSAPP_TOKEN</code>, <code>WHATSAPP_PHONE_NUMBER_ID</code>, <code>WHATSAPP_TEMPLATE_NAME</code> (and optional <code>WHATSAPP_TEMPLATE_LANG</code>) are set. <code>STORE_URL</code> is used for tracking links. Until then, “Send notification” returns an honest “not configured” result.') +
      c.notice('warn', '<strong>Never claim a message was sent</strong> unless the channel reports “sent”. Notification delivery is confirmed only by the provider’s API response.') +
    '</aside></div>';

  const form = host.querySelector('#opsForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    c.markError(form, 'low_stock_threshold', ''); c.markError(form, 'form', '');
    const raw = form.elements.low_stock_threshold.value.trim();
    const n = Number(raw);
    if (raw === '' || !Number.isInteger(n) || n < 0 || n > 1000) { c.markError(form, 'low_stock_threshold', 'Enter a whole number between 0 and 1000.'); return; }
    const btn = host.querySelector('#opsSave'); c.setBusy(btn, true, 'SAVING…');
    try {
      await saveSetting('ops.low_stock_threshold', n, { is_public: false });
      toast('Operations settings saved.');
      renderSettings('ops');
    } catch (err) {
      c.setBusy(btn, false); c.markError(form, 'form', c.errMsg(err)); toast(c.errMsg(err), { error: true });
    }
  });
}

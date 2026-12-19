/* Admin view: coupons — percentage or fixed discounts with limits and scheduling. */
import * as c from '../core.js';
const { esc, attr, money, rupees, toast, formatDateTime } = c;
const CODE_RE = /^[A-Z0-9_-]{3,30}$/;

function discountText(cp) {
  if (cp.discount_type === 'percent') {
    return esc(String(cp.discount_value)) + '% off' + (Number(cp.max_discount_paise) > 0 ? ' <span class="adm-muted">· max ' + esc(money(cp.max_discount_paise)) + '</span>' : '');
  }
  return esc(money(cp.discount_value)) + ' off';
}
function couponState(cp) {
  const now = Date.now();
  if (cp.is_active === false) return { label: 'Disabled', cls: 'inactive' };
  if (cp.starts_at && new Date(cp.starts_at).getTime() > now) return { label: 'Scheduled', cls: 'draft' };
  if (cp.expires_at && new Date(cp.expires_at).getTime() <= now) return { label: 'Expired', cls: 'cancelled' };
  if (cp.usage_limit != null && Number(cp.used_count) >= Number(cp.usage_limit)) return { label: 'Used up', cls: 'archived' };
  return { label: 'Active', cls: 'active' };
}

export async function renderCoupons() {
  const rid = c.nextRenderId();
  c.setTitle('Coupons', 'Discount codes, limits and scheduling');
  c.setActiveNav('coupons');
  c.loadingView('Loading coupons…');
  let coupons;
  try { coupons = await c.admin().listCoupons(); } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, renderCoupons); return; }
  if (!c.isCurrent(rid)) return;
  coupons = Array.isArray(coupons) ? coupons : [];

  function couponModal(existing) {
    const cp = existing || { code: '', description: '', discount_type: 'percent', discount_value: '', min_order_paise: 0, max_discount_paise: null, starts_at: null, expires_at: null, usage_limit: null, per_customer_limit: 1, is_active: true };
    let saving = false;
    const valueLabel = (type) => type === 'fixed' ? 'Discount amount (₹)' : 'Discount percentage (%)';
    c.openModal({
      title: existing ? 'Edit coupon ' + cp.code : 'New coupon', wide: true,
      content: '<form id="cpForm" novalidate autocomplete="off">' +
        '<div class="adm-form-grid adm-form-grid--3">' +
          '<div class="adm-field"><label for="cpCode">Coupon code</label><input class="adm-input" id="cpCode" name="code" maxlength="30" value="' + attr(cp.code) + '" placeholder="e.g. WELCOME10" spellcheck="false" style="text-transform:uppercase" required><p class="adm-field__hint">3–30 characters: A–Z, 0–9, hyphen, underscore. Customers type this at checkout.</p><p class="adm-field__error" data-err="code" hidden></p></div>' +
          '<div class="adm-field"><label for="cpType">Discount type</label><select class="adm-select" id="cpType" name="discount_type"><option value="percent"' + (cp.discount_type !== 'fixed' ? ' selected' : '') + '>Percentage off</option><option value="fixed"' + (cp.discount_type === 'fixed' ? ' selected' : '') + '>Fixed amount off</option></select></div>' +
          '<div class="adm-field"><label for="cpValue" id="cpValueLabel">' + valueLabel(cp.discount_type) + '</label><input class="adm-input" id="cpValue" name="discount_value" inputmode="decimal" value="' + attr(cp.discount_type === 'fixed' ? String((Number(cp.discount_value) || 0) / 100) : String(cp.discount_value == null ? '' : cp.discount_value)) + '" placeholder="' + (cp.discount_type === 'fixed' ? 'e.g. 200' : 'e.g. 10') + '"><p class="adm-field__hint" id="cpValueHint"></p><p class="adm-field__error" data-err="discount_value" hidden></p></div>' +
          '<div class="adm-field adm-field--full"><label for="cpDesc">Description <span class="adm-muted">(optional, internal)</span></label><input class="adm-input" id="cpDesc" name="description" maxlength="200" value="' + attr(cp.description || '') + '" placeholder="e.g. Launch offer shared on Instagram"></div>' +
          '<div class="adm-field"><label for="cpMin">Minimum order value (₹)</label><input class="adm-input" id="cpMin" name="min_order" inputmode="decimal" value="' + attr(String((Number(cp.min_order_paise) || 0) / 100)) + '" placeholder="0"><p class="adm-field__hint">0 = no minimum.</p><p class="adm-field__error" data-err="min_order" hidden></p></div>' +
          '<div class="adm-field"><label for="cpMax">Maximum discount (₹)</label><input class="adm-input" id="cpMax" name="max_discount" inputmode="decimal" value="' + attr(cp.max_discount_paise ? String(cp.max_discount_paise / 100) : '') + '" placeholder="Optional"><p class="adm-field__hint">Caps the rupee value for percentage coupons. Leave blank for no cap.</p><p class="adm-field__error" data-err="max_discount" hidden></p></div>' +
          '<div class="adm-field"><label for="cpPerCust">Uses per customer</label><input class="adm-input" id="cpPerCust" name="per_customer_limit" type="number" min="0" step="1" value="' + attr(String(cp.per_customer_limit == null ? 1 : cp.per_customer_limit)) + '"><p class="adm-field__hint">0 = unlimited per customer.</p><p class="adm-field__error" data-err="per_customer_limit" hidden></p></div>' +
          '<div class="adm-field"><label for="cpStarts">Starts at <span class="adm-muted">(optional)</span></label><input class="adm-input" id="cpStarts" name="starts_at" type="datetime-local" value="' + attr(c.toLocalInput(cp.starts_at)) + '"><p class="adm-field__hint">Blank = valid immediately.</p><p class="adm-field__error" data-err="starts_at" hidden></p></div>' +
          '<div class="adm-field"><label for="cpExpires">Expires at <span class="adm-muted">(optional)</span></label><input class="adm-input" id="cpExpires" name="expires_at" type="datetime-local" value="' + attr(c.toLocalInput(cp.expires_at)) + '"><p class="adm-field__hint">Blank = no expiry. Local time.</p><p class="adm-field__error" data-err="expires_at" hidden></p></div>' +
          '<div class="adm-field"><label for="cpUsage">Total usage limit <span class="adm-muted">(optional)</span></label><input class="adm-input" id="cpUsage" name="usage_limit" type="number" min="1" step="1" value="' + attr(cp.usage_limit == null ? '' : String(cp.usage_limit)) + '" placeholder="Unlimited">' + (Number(cp.used_count) > 0 ? '<p class="adm-field__hint">Already used ' + Number(cp.used_count) + ' time' + (Number(cp.used_count) === 1 ? '' : 's') + '.</p>' : '') + '<p class="adm-field__error" data-err="usage_limit" hidden></p></div>' +
          '<div class="adm-field adm-field--full"><label class="adm-check"><input type="checkbox" id="cpActive" name="is_active"' + (cp.is_active !== false ? ' checked' : '') + '><span>Active — customers can apply this coupon at checkout<small class="adm-muted" style="display:block">Disable instead of deleting once a coupon has been used on orders.</small></span></label></div>' +
        '</div>' +
        '<p class="adm-field__error" data-err="form" hidden style="margin-top:8px"></p>' +
        '<div class="adm-modal__foot"><button type="button" class="adm-btn" data-modal-cancel>CANCEL</button><button type="submit" class="adm-btn adm-btn--primary" id="cpSave">' + (existing ? 'SAVE CHANGES' : 'CREATE COUPON') + '</button></div>' +
      '</form>',
      onReady(body, close) {
        const form = body.querySelector('#cpForm');
        const saveBtn = body.querySelector('#cpSave');
        const typeEl = form.elements.discount_type; const valueEl = form.elements.discount_value;
        function syncType() {
          const fixed = typeEl.value === 'fixed';
          body.querySelector('#cpValueLabel').textContent = valueLabel(typeEl.value);
          valueEl.placeholder = fixed ? 'e.g. 200' : 'e.g. 10';
          body.querySelector('#cpValueHint').textContent = fixed ? 'Amount in rupees, e.g. 200 for ₹200 off.' : 'Whole number between 1 and 100. The discount is applied to the cart subtotal after validation.';
        }
        typeEl.addEventListener('change', () => { syncType(); c.markError(form, 'discount_value', ''); });
        syncType();
        body.addEventListener('click', (e) => { if (e.target.closest('[data-modal-cancel]')) close(); });
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (saving) return;
          ['code', 'discount_value', 'min_order', 'max_discount', 'per_customer_limit', 'starts_at', 'expires_at', 'usage_limit', 'form'].forEach((f) => c.markError(form, f, ''));
          const errors = {};
          const code = form.elements.code.value.trim().toUpperCase();
          if (!CODE_RE.test(code)) errors.code = 'Coupon code must be 3–30 characters: A–Z, 0–9, hyphen or underscore.';
          const type = typeEl.value === 'fixed' ? 'fixed' : 'percent';
          let value;
          if (type === 'percent') {
            const raw = valueEl.value.trim();
            if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 100) errors.discount_value = 'Percentage must be a whole number between 1 and 100.';
            else value = Number(raw);
          } else {
            value = c.parseRupees(valueEl.value);
            if (value == null) errors.discount_value = 'Enter a valid discount amount greater than zero.';
          }
          const minRaw = form.elements.min_order.value.trim();
          const min = minRaw === '' ? 0 : c.parseRupees(minRaw, { allowZero: true });
          if (min == null) errors.min_order = 'Enter a valid minimum order value (0 or more).';
          const maxRaw = form.elements.max_discount.value.trim();
          let max = null;
          if (maxRaw !== '') { max = c.parseRupees(maxRaw); if (max == null) errors.max_discount = 'Enter a valid maximum discount greater than zero, or leave blank.'; }
          const perRaw = form.elements.per_customer_limit.value.trim();
          const perCust = perRaw === '' ? 1 : Number(perRaw);
          if (!Number.isInteger(perCust) || perCust < 0 || perCust > 100000) errors.per_customer_limit = 'Uses per customer must be a whole number (0 = unlimited).';
          const usageRaw = form.elements.usage_limit.value.trim();
          let usage = null;
          if (usageRaw !== '') { const n = Number(usageRaw); if (!Number.isInteger(n) || n < 1 || n > 1000000) errors.usage_limit = 'Total usage limit must be a whole number of 1 or more, or blank for unlimited.'; else usage = n; }
          const startsIso = c.localInputToIso(form.elements.starts_at.value);
          const expiresIso = c.localInputToIso(form.elements.expires_at.value);
          if (form.elements.starts_at.value && !startsIso) errors.starts_at = 'Enter a valid start date and time.';
          if (form.elements.expires_at.value && !expiresIso) errors.expires_at = 'Enter a valid expiry date and time.';
          if (startsIso && expiresIso && new Date(expiresIso) <= new Date(startsIso)) errors.expires_at = 'Expiry must be after the start date and time.';
          if (usage != null && existing && usage < (Number(cp.used_count) || 0)) errors.usage_limit = 'Usage limit cannot be lower than the ' + cp.used_count + ' times this coupon has already been used.';
          Object.entries(errors).forEach(([f, m]) => c.markError(form, f, m));
          if (Object.keys(errors).length) {
            const first = form.elements[Object.keys(errors)[0]]; if (first && first.focus) first.focus();
            return;
          }
          saving = true; c.setBusy(saveBtn, true, 'SAVING…');
          try {
            const res = await c.admin().saveCoupon({
              id: existing ? existing.id : undefined, code, description: form.elements.description.value.trim() || null,
              discount_type: type, discount_value: value, min_order_paise: min, max_discount_paise: max,
              starts_at: startsIso, expires_at: expiresIso, usage_limit: usage, per_customer_limit: perCust, is_active: form.elements.is_active.checked
            });
            if (res && res.ok === false) throw new c.ApiError(res.error || 'Could not save the coupon.', res.code || 'ERROR');
            toast(existing ? 'Coupon updated.' : 'Coupon created.');
            close(); renderCoupons();
          } catch (err) {
            saving = false; c.setBusy(saveBtn, false);
            if (c.errCode(err) === 'CODE_TAKEN' || c.errCode(err) === '23505') c.markError(form, 'code', c.errMsg(err));
            else c.markError(form, 'form', c.errMsg(err));
            toast(c.errMsg(err), { error: true });
          }
        });
        form.elements.code.focus();
      }
    });
  }

  async function toggle(cp, btn) {
    c.setBusy(btn, true, '…');
    try {
      const res = await c.admin().saveCoupon({ ...cp, is_active: !(cp.is_active !== false) });
      if (res && res.ok === false) throw new c.ApiError(res.error || 'Could not update the coupon.', res.code || 'ERROR');
      toast(cp.is_active !== false ? 'Coupon disabled.' : 'Coupon enabled.');
      renderCoupons();
    } catch (err) { c.setBusy(btn, false); c.toastErr(err); }
  }
  async function remove(cp, btn) {
    const ok = await c.confirmModal({ title: 'Delete coupon', danger: true, confirmLabel: 'DELETE COUPON', message: 'Delete the coupon code ' + cp.code + '? Coupons that were already redeemed on orders cannot be deleted — disable them instead so order records stay intact.' });
    if (!ok) return;
    c.setBusy(btn, true, '…');
    try {
      await c.admin().deleteCoupon(cp.id);
      toast('Coupon deleted.'); renderCoupons();
    } catch (err) {
      c.setBusy(btn, false);
      c.toast(c.errCode(err) === 'COUPON_IN_USE' ? 'This coupon has been used on orders and cannot be deleted. Disable it instead.' : c.errMsg(err), { error: true });
    }
  }

  const html = c.sectionHead('Coupons', 'Discount codes are validated on the server at checkout. Only one coupon can be applied per order; usage limits and per-customer limits are enforced there, not in the browser.',
      '<button type="button" class="adm-btn adm-btn--primary" id="cpNew">NEW COUPON</button>') +
    c.mockNotice() +
    '<div class="adm-card"><div id="cpTable"></div></div>';
  const v = c.setView(html);
  const host = v.querySelector('#cpTable');
  v.querySelector('#cpNew').addEventListener('click', () => couponModal(null));

  function paint() {
    if (!coupons.length) {
      host.innerHTML = c.emptyBlock('No coupons yet', 'Create a discount code with an optional minimum order, maximum discount, schedule and usage limits. Customers apply it in the bag or at checkout.', '<button type="button" class="adm-btn adm-btn--primary" data-new-empty>NEW COUPON</button>');
      const b = host.querySelector('[data-new-empty]'); if (b) b.addEventListener('click', () => couponModal(null));
      return;
    }
    host.innerHTML = '<div class="adm-table-wrap" style="border:0"><table class="adm-table"><thead><tr>' +
      '<th scope="col">Code</th><th scope="col">Discount</th><th scope="col" class="num">Min. order</th><th scope="col">Limits</th><th scope="col">Schedule</th><th scope="col">Status</th><th scope="col" class="actions">Actions</th>' +
      '</tr></thead><tbody>' + coupons.map((cp) => {
        const st = couponState(cp);
        return '<tr data-id="' + attr(cp.id) + '">' +
          '<td><strong><code>' + esc(cp.code) + '</code></strong>' + (cp.description ? '<span class="sub">' + esc(c.textPreview(cp.description, 60)) + '</span>' : '') + '</td>' +
          '<td>' + discountText(cp) + '</td>' +
          '<td class="num">' + (Number(cp.min_order_paise) > 0 ? esc(money(cp.min_order_paise)) : '<span class="adm-muted">None</span>') + '</td>' +
          '<td>' + Number(cp.used_count || 0) + ' used' + (cp.usage_limit != null ? ' of ' + Number(cp.usage_limit) : '') + '<span class="sub">' + (Number(cp.per_customer_limit) === 0 ? 'Unlimited per customer' : Number(cp.per_customer_limit) + ' per customer') + '</span></td>' +
          '<td>' + (cp.starts_at ? esc(formatDateTime(cp.starts_at)) : 'Now') + '<span class="sub">' + (cp.expires_at ? 'until ' + esc(formatDateTime(cp.expires_at)) : 'No expiry') + '</span></td>' +
          '<td>' + c.badge(st.label, st.cls) + '</td>' +
          '<td class="actions"><button type="button" class="adm-btn adm-btn--sm" data-act="edit">EDIT</button>' +
            '<button type="button" class="adm-btn adm-btn--sm" data-act="toggle">' + (cp.is_active !== false ? 'DISABLE' : 'ENABLE') + '</button>' +
            '<button type="button" class="adm-btn adm-btn--sm adm-btn--ghost" data-act="delete" style="color:var(--danger)">DELETE</button></td>' +
        '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  host.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const tr = btn.closest('tr[data-id]');
    const cp = tr && coupons.find((x) => x.id === tr.getAttribute('data-id'));
    if (!cp) return;
    const act = btn.getAttribute('data-act');
    if (act === 'edit') couponModal(cp);
    else if (act === 'toggle') toggle(cp, btn);
    else if (act === 'delete') remove(cp, btn);
  });
  paint();
}

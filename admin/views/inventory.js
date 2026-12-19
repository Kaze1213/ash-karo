/* Admin view: inventory — per-variant stock, alerts, adjustments and movement ledger. */
import * as c from '../core.js';
const { esc, attr, money, toast, formatDateTime, debounce } = c;

const MOVE_LABELS = { initial: 'Initial stock', adjustment: 'Manual adjustment', reservation: 'Reserved for order', release: 'Released (cancel / expiry)', return: 'Customer return', correction: 'Correction' };
const MOVE_BADGE = { initial: 'ok', adjustment: 'processing', reservation: 'pending', release: 'cancelled', return: 'returned', correction: 'draft' };

export async function renderInventory() {
  const rid = c.nextRenderId();
  c.setTitle('Inventory', 'Stock by variant, alerts and movement history');
  c.setActiveNav('inventory');
  c.loadingView('Loading inventory…');
  let data;
  try { data = await c.admin().inventoryOverview(); } catch (err) { if (c.isCurrent(rid)) c.showLoadError(err, renderInventory); return; }
  if (!c.isCurrent(rid)) return;
  const threshold = Number(data && data.threshold != null ? data.threshold : 3) || 0;
  const variants = Array.isArray(data && data.variants) ? data.variants : [];
  const movements = Array.isArray(data && data.movements) ? data.movements : [];
  const filter = { q: '', state: '', type: '' };

  const active = variants.filter((v) => v.is_active !== false);
  const totalUnits = active.reduce((s, v) => s + (Number(v.stock) || 0), 0);
  const outCount = active.filter((v) => (Number(v.stock) || 0) <= 0).length;
  const lowCount = active.filter((v) => (Number(v.stock) || 0) > 0 && (Number(v.stock) || 0) <= threshold).length;

  const html = c.sectionHead('Inventory', 'Stock is held per variant and changed only through recorded adjustments or verified orders. Every change is written to the movement ledger.',
      '<span class="adm-small adm-muted">Low-stock threshold: <strong>' + esc(String(threshold)) + '</strong> units · change in <a class="adm-link" href="#/settings/ops">Settings → Operations</a></span>') +
    c.mockNotice() +
    '<div class="adm-kpis">' +
      '<div class="adm-kpi adm-kpi--accent"><div class="adm-kpi__label">Units on hand</div><strong>' + totalUnits + '</strong><small>Across ' + active.length + ' active variant' + (active.length === 1 ? '' : 's') + '</small></div>' +
      '<div class="adm-kpi"><div class="adm-kpi__label">Active variants</div><strong>' + active.length + '</strong><small>' + (variants.length - active.length) + ' inactive kept for history</small></div>' +
      '<div class="adm-kpi' + (lowCount ? ' adm-kpi--warn' : ' adm-kpi--ok') + '"><div class="adm-kpi__label">Low stock</div><strong>' + lowCount + '</strong><small>1–' + esc(String(threshold)) + ' units left</small></div>' +
      '<div class="adm-kpi' + (outCount ? ' adm-kpi--danger' : ' adm-kpi--ok') + '"><div class="adm-kpi__label">Out of stock</div><strong>' + outCount + '</strong><small>At 0 units</small></div>' +
    '</div>' +
    '<section class="adm-card" aria-labelledby="invListHead"><div class="adm-card__head"><div><h2 id="invListHead">Stock by variant</h2><p>Use Adjust to add received stock, remove damaged units or correct a count. Changes are applied atomically on the server, so stock can never go below zero.</p></div></div>' +
      '<div class="adm-toolbar">' +
        '<label class="sr-only" for="invSearch">Search inventory</label><input class="adm-input" id="invSearch" type="search" placeholder="Search product, SKU, size or colour…">' +
        '<label class="sr-only" for="invState">Stock state</label><select class="adm-select" id="invState"><option value="">All stock levels</option><option value="out">Out of stock</option><option value="low">Low stock</option><option value="ok">In stock</option><option value="inactive">Inactive variants</option></select>' +
        '<span class="adm-toolbar__spacer"></span><span class="adm-small adm-muted" id="invCount" role="status"></span>' +
      '</div><div id="invTable"></div></section>' +
    '<section class="adm-card" aria-labelledby="invMoveHead" style="margin-top:16px"><div class="adm-card__head"><div><h2 id="invMoveHead">Movement history</h2><p>The latest ' + movements.length + ' stock movements: openings, adjustments, order reservations, cancellations and returns.</p></div></div>' +
      '<div class="adm-toolbar"><label class="sr-only" for="invMoveType">Movement type</label><select class="adm-select" id="invMoveType"><option value="">All movement types</option>' +
        Object.keys(MOVE_LABELS).map((t) => '<option value="' + attr(t) + '">' + esc(MOVE_LABELS[t]) + '</option>').join('') + '</select><span class="adm-toolbar__spacer"></span><span class="adm-small adm-muted" id="invMoveCount"></span></div>' +
      '<div id="invMoves"></div></section>';

  const v = c.setView(html);
  const invHost = v.querySelector('#invTable');
  const invCount = v.querySelector('#invCount');
  const moveHost = v.querySelector('#invMoves');
  const moveCount = v.querySelector('#invMoveCount');

  function stateOf(x) { return x.is_active === false ? 'inactive' : (x.stock_state || ((Number(x.stock) || 0) <= 0 ? 'out' : (Number(x.stock) || 0) <= threshold ? 'low' : 'ok')); }
  function variantLabel(x) { return [x.size, x.color].filter(Boolean).join(' / '); }

  function openAdjust(x) {
    c.openModal({
      title: 'Adjust stock',
      content: '<div class="adm-stat-strip"><span><strong>' + esc(x.product_name || 'Product') + '</strong><br><span class="adm-muted adm-small">' + esc(variantLabel(x)) + ' · <code>' + esc(x.sku) + '</code></span></span><span>Current stock<br><strong id="adjCurrent">' + (Number(x.stock) || 0) + '</strong> units</span></div>' +
        '<form id="adjForm" novalidate autocomplete="off">' +
          '<div class="adm-form-grid adm-form-grid--3">' +
            '<div class="adm-field"><label for="adjMode">Adjustment type</label><select class="adm-select" id="adjMode" name="mode"><option value="add">Add stock (received)</option><option value="remove">Remove stock (damaged / correction)</option><option value="set">Set exact stock count</option></select></div>' +
            '<div class="adm-field"><label for="adjQty" id="adjQtyLabel">Quantity</label><input class="adm-input" id="adjQty" name="qty" type="number" min="1" max="100000" step="1" inputmode="numeric" placeholder="e.g. 10"><p class="adm-field__error" data-err="qty" hidden></p></div>' +
            '<div class="adm-field"><label>Resulting stock</label><div class="adm-stat-strip" style="margin:0;min-height:38px;align-items:center"><strong id="adjPreview">' + (Number(x.stock) || 0) + '</strong></div></div>' +
            '<div class="adm-field adm-field--full"><label for="adjReason">Reason</label><input class="adm-input" id="adjReason" name="reason" maxlength="200" list="adjReasons" placeholder="e.g. New stock received, Stocktake correction, Damaged in transit"><datalist id="adjReasons"><option value="New stock received"></option><option value="Stocktake correction"></option><option value="Damaged / defective"></option><option value="Returned good put back in stock"></option><option value="Sample / internal use"></option><option value="Opening stock correction"></option></datalist><p class="adm-field__hint">Recorded in the movement history (2–200 characters).</p><p class="adm-field__error" data-err="reason" hidden></p></div>' +
            '<div class="adm-field adm-field--full"><label for="adjNote">Note <span class="adm-muted">(optional)</span></label><input class="adm-input" id="adjNote" name="note" maxlength="300" placeholder="e.g. Invoice / lot number, supplier, inspection details"></div>' +
          '</div>' +
          '<p class="adm-field__error" data-err="form" hidden style="margin-top:8px"></p>' +
          '<div class="adm-modal__foot"><button type="button" class="adm-btn" data-modal-cancel>CANCEL</button><button type="submit" class="adm-btn adm-btn--primary" id="adjSave">APPLY ADJUSTMENT</button></div>' +
        '</form>',
      onReady(body, close) {
        const form = body.querySelector('#adjForm');
        const modeEl = form.elements.mode; const qtyEl = form.elements.qty; const preview = body.querySelector('#adjPreview'); const qtyLabel = body.querySelector('#adjQtyLabel'); const saveBtn = body.querySelector('#adjSave');
        const current = Number(x.stock) || 0;
        let saving = false;
        function compute() {
          const mode = modeEl.value;
          const raw = qtyEl.value.trim();
          const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
          if (!Number.isFinite(n)) return { delta: null, after: null };
          if (mode === 'add') return { delta: n, after: current + n };
          if (mode === 'remove') return { delta: -n, after: current - n };
          return { delta: n - current, after: n };
        }
        function refresh() {
          const mode = modeEl.value;
          qtyLabel.textContent = mode === 'set' ? 'New exact stock count' : 'Quantity';
          qtyEl.min = mode === 'set' ? '0' : '1';
          qtyEl.placeholder = mode === 'set' ? 'e.g. 25' : 'e.g. 10';
          const r = compute();
          preview.textContent = r.after == null ? '—' : String(r.after) + (r.after < 0 ? ' (not possible)' : '');
          preview.style.color = r.after != null && r.after < 0 ? 'var(--danger)' : '';
        }
        modeEl.addEventListener('change', refresh); qtyEl.addEventListener('input', refresh);
        body.addEventListener('click', (e) => { if (e.target.closest('[data-modal-cancel]')) close(); });
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (saving) return;
          ['qty', 'reason', 'form'].forEach((f) => c.markError(form, f, ''));
          const mode = modeEl.value; const raw = qtyEl.value.trim();
          const reason = form.elements.reason.value.trim();
          const note = form.elements.note.value.trim();
          let bad = false;
          if (mode !== 'set' && raw === '') { c.markError(form, 'qty', 'Enter how many units to ' + (mode === 'add' ? 'add' : 'remove') + '.'); bad = true; }
          else if (!/^\d+$/.test(raw)) { c.markError(form, 'qty', mode === 'set' ? 'Enter the new stock count as a whole number.' : 'Enter a whole number greater than zero.'); bad = true; }
          else {
            const n = Number(raw);
            if (mode === 'set' && n > 100000) { c.markError(form, 'qty', 'Stock cannot exceed 100000 units.'); bad = true; }
            if (mode !== 'set' && (n < 1 || n > 100000)) { c.markError(form, 'qty', 'Enter a whole number between 1 and 100000.'); bad = true; }
            if (mode === 'remove' && n > current) { c.markError(form, 'qty', 'Only ' + current + ' unit' + (current === 1 ? '' : 's') + ' in stock — cannot remove ' + n + '.'); bad = true; }
          }
          if (reason.length < 2) { c.markError(form, 'reason', 'Enter a reason (at least 2 characters).'); bad = true; }
          const r = compute();
          if (bad || r.delta == null) return;
          if (r.delta === 0) { c.markError(form, 'qty', 'The stock count is already ' + current + ' — enter a different quantity to record an adjustment.'); return; }
          saving = true; c.setBusy(saveBtn, true, 'APPLYING…');
          try {
            const res = await c.admin().adjustInventory(x.id, r.delta, reason, note || null);
            if (res && res.ok === false) throw new c.ApiError(res.error || 'Could not adjust stock.', res.code || 'ERROR');
            toast('Stock updated: ' + current + ' → ' + (res && res.stock != null ? res.stock : r.after) + '.');
            close();
            renderInventory();
          } catch (err) {
            saving = false; c.setBusy(saveBtn, false);
            c.markError(form, 'form', c.errMsg(err));
            toast(c.errMsg(err), { error: true });
          }
        });
        refresh(); qtyEl.focus();
      }
    });
  }

  function paintVariants() {
    const q = filter.q.trim().toLowerCase();
    const rows = variants.filter((x) => {
      if (q && ![x.product_name, x.sku, x.size, x.color].filter(Boolean).join(' ').toLowerCase().includes(q)) return false;
      if (filter.state && stateOf(x) !== filter.state) return false;
      return true;
    });
    invCount.textContent = rows.length + ' of ' + variants.length + ' variant' + (variants.length === 1 ? '' : 's');
    if (!variants.length) {
      invHost.innerHTML = c.emptyBlock('No variants to track yet', 'Create a product with at least one size/colour variant. Its stock appears here as soon as the product is saved.', '<a class="adm-btn adm-btn--primary" href="#/products/new">ADD PRODUCT</a>');
      return;
    }
    if (!rows.length) { invHost.innerHTML = c.emptyBlock('No matching variants', 'Try a different search term or clear the stock filter.'); return; }
    invHost.innerHTML = '<div class="adm-table-wrap" style="border:0"><table class="adm-table"><thead><tr>' +
      '<th scope="col">Product</th><th scope="col">Variant</th><th scope="col">SKU</th><th scope="col" class="num">Stock</th><th scope="col">State</th><th scope="col" class="num">Selling price</th><th scope="col" class="actions">Action</th>' +
      '</tr></thead><tbody>' + rows.map((x) => {
        const st = stateOf(x);
        const price = Number(x.price_override_paise) > 0 ? Number(x.price_override_paise) : Number(x.price_paise) || 0;
        return '<tr data-vid="' + attr(x.id) + '">' +
          '<td><strong>' + esc(x.product_name || 'Product') + '</strong>' + (x.product_status && x.product_status !== 'published' ? ' ' + c.badge(x.product_status === 'archived' ? 'Archived' : 'Draft', x.product_status === 'archived' ? 'archived' : 'draft') : '') + '</td>' +
          '<td>' + (x.color_hex ? '<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:' + attr(/^#[0-9a-fA-F]{6}$/.test(x.color_hex) ? x.color_hex : '#0c0c0d') + ';border:1px solid rgba(0,0,0,.25);margin-right:5px" aria-hidden="true"></span>' : '') + esc(variantLabel(x) || '—') + '</td>' +
          '<td><code>' + esc(x.sku || '—') + '</code></td>' +
          '<td class="num"><strong>' + (Number(x.stock) || 0) + '</strong></td>' +
          '<td>' + c.stockBadge(st) + '</td>' +
          '<td class="num">' + money(price) + (Number(x.price_override_paise) > 0 ? '<span class="sub">override</span>' : '') + '</td>' +
          '<td class="actions"><button type="button" class="adm-btn adm-btn--sm" data-adjust' + (x.is_active === false ? ' disabled title="Inactive variants cannot be adjusted"' : '') + '>ADJUST</button></td>' +
        '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function paintMovements() {
    const rows = movements.filter((m) => !filter.type || m.movement_type === filter.type);
    moveCount.textContent = rows.length + ' of ' + movements.length + ' movements';
    if (!movements.length) { moveHost.innerHTML = c.emptyBlock('No stock movements yet', 'Opening stock, manual adjustments, order reservations and cancellations will be listed here.'); return; }
    if (!rows.length) { moveHost.innerHTML = c.emptyBlock('No movements of this type', 'Choose a different movement type to see more history.'); return; }
    moveHost.innerHTML = '<div class="adm-table-wrap" style="border:0"><table class="adm-table"><thead><tr>' +
      '<th scope="col">When</th><th scope="col">Variant</th><th scope="col">Type</th><th scope="col" class="num">Change</th><th scope="col">Reason / note</th>' +
      '</tr></thead><tbody>' + rows.map((m) => {
        const delta = Number(m.delta) || 0;
        return '<tr><td style="white-space:nowrap">' + esc(formatDateTime(m.created_at)) + '</td>' +
          '<td><strong>' + esc(m.product_name || 'Product') + '</strong><span class="sub">' + esc([m.size, m.color].filter(Boolean).join(' / ')) + ' · <code>' + esc(m.variant_sku || m.sku || '—') + '</code></span></td>' +
          '<td>' + c.badge(MOVE_LABELS[m.movement_type] || m.movement_type || '—', MOVE_BADGE[m.movement_type] || 'draft') + (m.order_id ? ' <span class="adm-small adm-muted">order</span>' : '') + '</td>' +
          '<td class="num" style="color:' + (delta < 0 ? 'var(--danger)' : 'var(--success)') + '"><strong>' + (delta > 0 ? '+' : delta < 0 ? '−' : '') + Math.abs(delta) + '</strong></td>' +
          '<td>' + esc(m.reason || '—') + (m.note ? '<span class="sub">' + esc(m.note) + '</span>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  invHost.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-adjust]');
    if (!btn || btn.disabled) return;
    const tr = btn.closest('tr[data-vid]');
    const item = tr && variants.find((x) => x.id === tr.getAttribute('data-vid'));
    if (item) openAdjust(item);
  });
  v.querySelector('#invSearch').addEventListener('input', debounce((e) => { filter.q = e.target.value; paintVariants(); }, 160));
  v.querySelector('#invState').addEventListener('change', (e) => { filter.state = e.target.value; paintVariants(); });
  v.querySelector('#invMoveType').addEventListener('change', (e) => { filter.type = e.target.value; paintMovements(); });
  paintVariants(); paintMovements();
}

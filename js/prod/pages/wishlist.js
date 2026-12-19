/* Wishlist page: saved pieces for guests (this browser) and signed-in
   customers (account-synced via Supabase). */
import { Store } from '../store.js';
import { initShell } from '../shell.js';
import { $, esc, attr, ICONS, normalizeProduct, productCard, skeletonCards, emptyState, errorBlock } from '../util.js';
import { bootPage, pageHead } from './common.js';

let items = []; let loading = true; let error = '';

function render() {
  const root = $('#wishlistRoot'); if (!root) return;
  if (loading) { root.innerHTML = '<div class="product-grid product-grid--balanced">' + skeletonCards(4) + '</div>'; return; }
  if (error) { root.innerHTML = errorBlock(error, 'data-retry-wishlist'); return; }
  if (!items.length) {
    root.innerHTML = emptyState(ICONS.heart, 'Your wishlist is empty.', 'Tap the heart on any piece to save it here. Signed-in customers keep their wishlist across devices.', '<a class="btn btn--dark" href="shop.html">Shop the collection</a>');
    return;
  }
  root.innerHTML = '<div class="product-grid product-grid--balanced" id="wishlistGrid">' + items.map(productCard).join('') + '</div>';
  Store.markWishlistButtons(root);
}

async function load() {
  loading = true; error = ''; render();
  const ids = Store.wishlist.slice(0, 100);
  if (!Store.api) { loading = false; error = 'The store is not connected.'; render(); return; }
  const results = await Promise.all(ids.map((id) => Store.api.getProduct(id).catch(() => null)));
  // If products were unpublished or removed, keep ids only if still resolvable; don't mutate server state silently.
  items = results.filter(Boolean).map((r) => normalizeProduct(r)).filter((p) => p && p.status === 'published');
  loading = false; render();
}

async function boot() {
  const { ok } = await bootPage('');
  if (!ok) return;
  $('#main').innerHTML = pageHead({
    crumbs: [{ label: 'Home', href: 'index.html' }, { label: 'Wishlist' }],
    eyebrow: 'Saved pieces', title: 'Your wishlist',
    aside: '<p>Pieces you have saved. Tap the heart again to remove something.</p><p class="page-head__count" id="wishlistCount" aria-live="polite"></p>'
  }) + '<section class="section"><div class="container"><div id="wishlistRoot"></div>' +
    '<p class="wishlist-note" data-wishlist-note></p></div></section>';
  const note = $('[data-wishlist-note]');
  const updateNote = () => { if (note) note.innerHTML = Store.user ? 'Your wishlist is saved to your account and synced across devices.' : 'Your wishlist is saved in this browser. <a class="text-link" href="login.html">Sign in</a> to keep it across devices.'; };
  updateNote();
  Store.on('auth', updateNote);
  Store.on('wishlist', async () => { await load(); const c = $('#wishlistCount'); if (c) c.textContent = items.length ? items.length + (items.length === 1 ? ' saved piece' : ' saved pieces') : ''; });
  const root = $('#wishlistRoot');
  root.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (t && t.closest('[data-retry-wishlist]')) load();
  });
  await load();
  const c = $('#wishlistCount'); if (c) c.textContent = items.length ? items.length + (items.length === 1 ? ' saved piece' : ' saved pieces') : '';
}

boot().catch((err) => { console.error(err); const root = $('#wishlistRoot'); if (root) root.innerHTML = errorBlock(err.message, 'data-retry-wishlist'); });

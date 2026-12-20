# ASH India preview

The original revision remains on `main`. This branch contains a local-only prototype. No live services have been changed.

## Try it

Run `node scripts/preview-server.cjs` from the repository directory. Open `http://127.0.0.1:4173/admin/` in the same browser as the storefront. Enable local preview, create a product with a photo for each colour, and publish it. Enter variants one per line as `M | Black | TEE-B-M | 12`. Visit `http://127.0.0.1:4173/` to browse and add the product to the bag. Preview checkout creates a fictional COD order. Update its status in Store Studio and open the tracking page to see the history.

Use fictional contact details. Preview data lives in the browser's IndexedDB and is not shared with other devices. The bag and wishlist use browser storage. Disabling preview restores the published catalogue view and retains preview data locally.

## Scope and remaining work

The homepage uses a crop of the supplied reference image with live HTML text and controls. The original reference has text and navigation baked in, so the crop and CSS approximate the composition. The other storefront page designs are preserved.

Store Studio currently covers local product, variant, stock, hero and order previews. The checkout is a simulation. Hosted administration, customer accounts, actual payments, shipping, notifications, reviews and coupons remain unconnected. The three-day return request window is shown from delivery as an assumption. Return eligibility and shipping costs still need business confirmation.

The storefront now attempts a read-only catalogue connection through `/api/catalogue`. The Vercel function uses the project's `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` or `SUPABASE_ANON_KEY` environment values when available. The dashboard includes a read-only connected catalogue view. The adapter assumes the columns visible in the supplied screenshots and uses `inventory.quantity` for availability. It has not been verified against the live project. Local preview remains available when the connection is unavailable.

Run `node --test tests/*.test.cjs` and `node scripts/build.mjs` to verify the existing tests and build. Do not use this preview to accept real orders.

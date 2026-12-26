# Existing ASH Supabase: compatibility status

## Confirmed existing database shape

The owner-provided read-only snapshot confirms that the live project already contains
the catalogue, customer, order, payment, inventory, cart, wishlist, profile, settings
and role tables. It also confirms that the `app_role` enum contains
`super_admin/admin/staff`, `order_status` uses title-case labels, and
`private.is_admin()` already authorizes both `super_admin` and `admin`.
That helper must not be replaced by the archived bootstrap implementation.

## Code changes in this branch

- Browser admin recognition accepts `super_admin` and `admin`.
- Catalogue reads use legacy `product_variants.price_paise` and map it to the
  editor's `price_override_paise` field.
- Product saves call the existing `admin_save_catalogue_product` RPC.
- Wishlist writes resolve the actual `wishlists.id`, not the user's UUID.
- Coupon persistence maps `per_customer_limit` to the database's `per_user_limit`.
- Order reads normalize the legacy customer/shipping columns and title-case enum values.
- The additive migration supplies missing `show_in_nav`, `weight_grams`,
  `price_override_paise`, `order_notes`, and `admin_activity_logs` support.

## Still gated; not safe to call production-ready yet

The earlier live snapshot did not include complete definitions/signatures for checkout,
cart, inventory, refunds, order-status and reporting RPCs, nor all triggers and
constraints. Razorpay Edge Functions in this branch expect newer order columns such
as `guest_token`, `reservation_expires_at`, and `full_name`; the live order schema
uses legacy customer/shipping columns and title-case statuses. No payment or checkout
migration is included until those function definitions are verified.

Run `supabase/EXISTING_PROJECT_PREFLIGHT.sql` once in the Supabase SQL Editor and
save the single JSON result. The report contains schema metadata only, no customer
rows or credentials. Do not deploy Edge Functions, run checkout, enable Razorpay, or
take real orders until the remaining RPC contracts and payment schema are confirmed.

-- ============================================================================
-- Baseline seed data (migration 0005)
-- Seeds categories, neutral non-claim storefront copy and safe defaults only.
-- No demo products, no fake reviews/ratings, no invented business details,
-- no fabricated brand history or policy text, and no shipping/returns promises.
-- Business info, policies, story and trust copy must be reviewed and confirmed
-- by the store owner in Admin before launch.
-- Safe to re-run: existing rows are never overwritten.
-- ============================================================================

insert into public.categories (slug, name, description, sort_order, is_active, show_in_nav) values
  ('tshirts', 'T-Shirts', 'Tees and everyday tops.', 1, true, true),
  ('shirts', 'Shirts', 'Casual and formal shirts.', 2, true, true),
  ('jeans', 'Jeans', 'Denim jeans in the fits we list.', 3, true, true),
  ('cargo', 'Cargo', 'Cargo trousers and utility bottoms.', 4, true, true)
on conflict (slug) do nothing;

insert into public.site_settings (key, value, is_public, description) values
  ('store.profile', $j${
    "name": "Ashcollection",
    "tagline": "Menswear essentials — tees, shirts, jeans and cargo.",
    "support_email": null,
    "support_phone": null,
    "support_hours": null,
    "business_address": null,
    "legal_name": null,
    "gstin": null,
    "socials": { "instagram": null, "pinterest": null, "whatsapp": null }
  }$j$::jsonb, true, 'Brand name, contact details, business address and social links'),

  ('home.announcements', $j$[
    { "text": "WELCOME TO ASHCOLLECTION.", "link_label": "SHOP ALL", "link_href": "shop.html" },
    { "text": "SIGN IN TO SAVE YOUR WISHLIST TO YOUR ACCOUNT.", "link_label": "SIGN IN", "link_href": "login.html" }
  ]$j$::jsonb, true, 'Announcement bar slides (shown on the homepage)'),

  ('home.hero', $j${
    "kicker": "Ashcollection",
    "title_line1": "STYLE THAT",
    "title_line2": "DEFINES YOU",
    "subtitle": "Tees, shirts, jeans and cargo — in one place.",
    "text": "Browse menswear essentials with clear prices, sizes, colours and availability shown on every product page.",
    "image_url": null,
    "image_alt": "",
    "tag": "Menswear essentials",
    "primary_cta": { "label": "SHOP ALL", "href": "shop.html" },
    "secondary_cta": { "label": "NEW ARRIVALS", "href": "shop.html?sort=newest" }
  }$j$::jsonb, true, 'Homepage hero copy and image'),

  ('home.sections', $j${
    "order": ["categories", "featured", "new", "story", "trust", "newsletter"],
    "enabled": { "categories": true, "featured": true, "new": true, "story": true, "trust": true, "newsletter": true }
  }$j$::jsonb, true, 'Homepage section order and visibility'),

  ('home.story', $j${
    "eyebrow": "04 / Our story",
    "title": "THE ASHCOLLECTION EDIT",
    "lead": "Ashcollection is an online menswear store for tees, shirts, jeans and cargo trousers.",
    "body": "Each listed product shows its price, available sizes and colours, and current stock. Orders are confirmed after payment is verified, and order updates appear on the Track Order page.",
    "image_url": null,
    "image_alt": "",
    "values": [
      { "title": "Clear pricing", "text": "Prices and MRP are shown in Indian rupees on each listed product." },
      { "title": "Size and colour stock", "text": "Availability is tracked per size and colour variant." },
      { "title": "Verified payments", "text": "Payments are verified on our server before an order is confirmed." },
      { "title": "Order updates", "text": "Order status and any courier tracking are shown on the Track Order page." }
    ],
    "cta_label": "EXPLORE THE COLLECTION",
    "cta_href": "shop.html"
  }$j$::jsonb, true, 'Homepage story section'),

  ('home.trust', $j$[
    { "title": "Verified payments", "text": "Payments are verified on our server before an order is confirmed." },
    { "title": "Returns & refunds", "text": "Check our Returns & Refunds page for the policy that applies to your order." },
    { "title": "Product details", "text": "Each listed product page shows its price, sizes, colours and stock." },
    { "title": "Order tracking", "text": "Follow your order status and courier tracking on the Track Order page." }
  ]$j$::jsonb, true, 'Homepage trust strip items'),

  ('home.newsletter', $j${
    "eyebrow": "Ashcollection mailing list",
    "title": "STAY IN STYLE",
    "copy": "Occasional store news and product updates by email.",
    "button": "JOIN THE LIST"
  }$j$::jsonb, true, 'Homepage newsletter section copy'),

  ('shipping.fee_paise', '0'::jsonb, true, 'Standard shipping fee per order in paise (0 = free)'),
  ('shipping.free_threshold_paise', '0'::jsonb, true, 'Order value (paise) above which shipping is free (0 = always free)'),
  ('shipping.return_window_days', '0'::jsonb, true, 'Return window in days after delivery (0 = online returns disabled until configured)'),
  ('shipping.reservation_minutes', '30'::jsonb, false, 'Minutes stock is reserved while an order awaits payment'),
  ('shipping.notes', $j${
    "dispatch_note": null,
    "delivery_note": null,
    "courier_note": null
  }$j$::jsonb, true, 'Shipping copy shown on product and policy pages (publish only confirmed info)'),

  ('checkout.online_payments_enabled', 'false'::jsonb, true, 'Master switch for online payments (enable only after Razorpay is configured and tested)'),
  ('checkout.test_mode', 'true'::jsonb, true, 'True until live payments are approved by the store owner'),
  ('checkout.accepting_orders', 'true'::jsonb, true, 'When false, new orders are blocked'),
  ('checkout.allow_customer_cancel', 'true'::jsonb, true, 'Allow signed-in customers to cancel pending/confirmed orders'),
  ('ops.low_stock_threshold', '3'::jsonb, false, 'Stock at or below this level is flagged as low stock'),

  ('content.policies', $j${
    "privacy": { "title": "Privacy Policy", "body": "", "published": false, "updated_at": null },
    "terms": { "title": "Terms & Conditions", "body": "", "published": false, "updated_at": null },
    "shipping": { "title": "Shipping Policy", "body": "", "published": false, "updated_at": null },
    "returns": { "title": "Returns & Refunds", "body": "", "published": false, "updated_at": null },
    "cancellation": { "title": "Cancellation Policy", "body": "", "published": false, "updated_at": null }
  }$j$::jsonb, true, 'Policy pages — unpublished until the business confirms the text'),

  ('content.about', $j${
    "title": "About Ashcollection",
    "body": "",
    "published": false,
    "image_url": null,
    "image_alt": ""
  }$j$::jsonb, true, 'About page content'),

  ('content.faq', '{ "items": [], "published": false }'::jsonb, true, 'Frequently asked questions'),
  ('content.size_guides', '[]'::jsonb, true, 'Size charts per category (columns + rows); empty until measured and confirmed'),
  ('content.contact', '{ "intro": "", "published": false }'::jsonb, true, 'Contact page introduction')
on conflict (key) do nothing;

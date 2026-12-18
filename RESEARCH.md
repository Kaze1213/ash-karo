# ASH shopping workflow research

## Findings

* [Shopify products](https://help.shopify.com/en/manual/products) and [inventory](https://help.shopify.com/en/manual/inventory-and-locations/adjusting-inventory/viewing-inventory) organize inventory by variant. ASH should use size and colour combinations with individual SKUs and quantities.
* [WooCommerce product management](https://woocommerce.com/document/managing-products/) separates product editing from variation details. [Order management](https://woocommerce.com/document/managing-orders/) provides a list and individual order views. ASH needs a product editor and an order queue with status history.
* [Amazon India variation guidance](https://sell.amazon.in/seller-blog/how-to-create-product-variations) groups sizes and colours on one listing. Use one ASH product page with selectable variants.
* [Myntra](https://www.myntra.com/mens) exposes category, price, colour and size filters and price sorting. [AJIO](https://www.ajio.com/) groups menswear into familiar clothing categories. [Zara India](https://www.zara.com/in/) gives prominent access to new collections and garment categories. ASH can retain its existing visual style while using these discovery patterns.
* [Baymard checkout research](https://baymard.com/research/checkout-usability) and [product page research](https://baymard.com/research-articles/current-state-ecommerce-product-page-ux) inform clear order summaries, concise forms, useful product information and recovery from errors.

## Launch priorities

Prioritize accurate photographs, available size and colour combinations, clear pricing, searchable categories, accessible mobile controls and a short guest checkout. The owner needs product and inventory editing, order handling, basic discounts and reports derived from actual orders.

Multiple warehouses, marketplace seller management, recommendation models and elaborate loyalty programmes can wait. Popularity sorting should follow genuine sales data.

## Implementation in this branch

The existing HTML, CSS, typography and page structure remain the basis of the storefront. The catalogue now loads a published data file, and a local editor writes product details and uploaded photos into the repository. The editor is a local authoring tool. It does not provide a hosted administration service. Checkout, accounts and order processing remain unavailable.

Amazon India's storefront could not be opened through the research tool. Its seller documentation was used for variation guidance. No private administration interfaces were inspected.

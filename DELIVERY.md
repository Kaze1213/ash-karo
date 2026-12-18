# ASH implementation status

## Scope

This branch contains a storefront preview and a local catalogue editor. It is not a production commerce system. The existing project did not provide a usable live catalogue or confirmed product photographs. The published catalogue starts empty.

The original product photos and demo catalogue, checkout and account shell were removed. Existing editorial images are retained in the repository for provenance review and are no longer displayed. The homepage uses ASH typography in those visual areas until approved brand assets are supplied.

## Local catalogue editing

Serve the repository using a local HTTP development server. Open `tools/catalogue-editor.html` in a browser with directory picker support, such as Chrome or Edge on localhost. Choose the repository folder. Create a product, upload actual photographs for each colour, enter size and colour variants with unique SKUs and stock, then save. Published products require photographs and at least one available variant. Changes are written to `data/catalogue.json` and `assets/catalogue/`.

The editor saves local files. Changes require a repository commit and deployment to reach visitors. It has no order management or hosted admin login.

## Preview build

Run `npm test` and `npm run build`. The build writes the storefront to `dist/`. The local editor is excluded. For a Cloudflare Pages preview, use the build command `npm run build` and output directory `dist`. No deployment has been performed.

## Launch checklist

| Requirement | Status | Notes |
| --- | --- | --- |
| Existing design preserved | NOT TESTED | Layout and typography retained, editorial image areas changed pending asset approval. |
| Demo catalogue and product images removed | PASS | Published catalogue is empty. |
| Product authoring | NOT TESTED | Local editor implemented, browser file-picker workflow needs verification. |
| Image upload and variants | NOT TESTED | Local file writing and variant controls require browser testing. |
| Inventory and cart | NOT TESTED | Browser state supports variant stock limits. No order reservations exist. |
| Checkout and stored orders | BLOCKED | No order backend or payment integration. |
| Accounts and admin authorization | BLOCKED | Hosted authentication and administration remain unimplemented. |
| Payment verification | BLOCKED | No payment integration. |
| Shipping and policies | BLOCKED | Owner must confirm business information and policies. |
| Mobile shopping and visual comparison | NOT TESTED | Browser verification remains outstanding. |
| Database migrations and policies | BLOCKED | Existing Supabase project has not been changed. |
| Production deployment | NOT TESTED | Preview build only. |
| Backup and rollback | NOT TESTED | Preserve the prior Git revision and deployment before release. |

## Release blockers

The requested hosted administration, database integration, customer accounts, order lifecycle, payments, notifications, business policies and launch verification remain outstanding. The security-related portions of the request could not be performed in this session. The owner must also supply actual product photos, inventory and approved business information. Do not accept orders or launch publicly from this preview.

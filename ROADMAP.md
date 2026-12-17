# Gatewise roadmap

Gatewise is an access-control app for Shopify. A merchant puts a **gate** on products,
collections, pages, blogs or the whole store. Each gate has **access rules**: any one
rule opens the gate (OR), and every **condition** inside a rule must pass (AND). Any
condition can be inverted.

## Architecture

- **Admin:** React Router app embedded in Shopify admin, built with Polaris web components and App Bridge. Uses Prisma with Postgres.
- **Compiler:** on every save, gates are compiled to JSON and written to metafields, so the storefront and checkout never call our server on a page view.
  - Storefront config goes in an app-data metafield, `app.metafields.gatewise.config`.
  - Checkout config goes in `$app:config` and `$app:vars` metafields on the checkout Validation.
- **Storefront:** a theme app embed (`extensions/gatewise-theme`).
  - Evaluates gates in Liquid and hides the page, or just the price and buy buttons.
  - Shows sign-in and denied prompts, and hides gated links from lists and menus.
- **Checkout:** a Cart and Checkout Validation Function (`extensions/checkout-gate`) enforces the same gates when buying. This is the hard enforcement point.
- **Remote conditions** (passcodes, secret links, IP): the app proxy checks them and issues HMAC-signed tokens. The tokens are stored in the `_gw` cart attribute and verified in Liquid and in the Function.

## Phases

### Phase 0: Foundation ✅
- [x] React Router app shell, App Bridge, Polaris nav
- [x] Prisma + Postgres (docker-compose), session storage, OAuth
- [x] Uninstall, scopes-update and GDPR compliance webhooks
- [x] Landing and privacy pages, Dockerfile

### Phase 1: MVP gate engine ✅ (code complete; verify on a dev store)
- [x] Data model: Gate → AccessRule → Condition
- [x] Gate list and gate editor: resource picker, rule builder (AND/OR, invert)
- [x] Conditions: signed in, has tag, email in list, email contains, always permit
- [x] Compiler → app-data metafield + Validation metafields; sync status on home
- [x] Theme app embed: Liquid evaluator, denied view, sign-in prompt, hide from lists and menus
- [x] Store-wide gate with exceptions (home, pages, policies, search)
- [x] Checkout Validation Function with tests
- [x] Onboarding checklist (app embed on, first gate created)

### Phase 2: Visitor and remote conditions ✅ (code complete; verify on a dev store)
- [x] App proxy (`/apps/gatewise`): `/unlock` (passcode, confirm), `/s/:code` (secret links), `/ip`
- [x] Signed tokens (`uid.exp.hmac`) in the `_gw` cart attribute, verified in Liquid (`hmac_sha256`)
      and in the checkout function (SHA-256 with server-precomputed keyed midstates)
- [x] Conditions: passcode, secret link, confirm prompt, domain, country, market, IP/CIDR
- [x] Per-condition unlock duration; passcode redirects (`CODE -> /path`); passcode rate limiting
- [x] Input lists (bulk passcodes or emails, paste or CSV upload)
- [x] Unlock log with 30-day summary; GDPR redact of customer ids
- [x] Customizable passcode/confirm messages with per-locale translations

### Phase 3: Commerce and wholesale
- [x] Protect modes: whole page, price + add to cart only, CSS sections, manual
- [x] App blocks: protected price, protected add to cart, protected content
- [x] Gate by variant, vendor or product tag
- [x] Cart conditions (product, variant, subtotal); history conditions (orders count, purchased)
- [x] Time conditions: after/before a date, weekly schedule (store timezone)
- [x] Payment Customization Function: hide payment methods by customer tag
- [x] Customer registration approval queue
- [x] Automatic `seo.hidden` for gated resources

### Phase 4: Secure mode (needs Shopify's theme-write exemption)
- [x] Inject the evaluator into the theme so gated HTML is never sent
- [x] Idempotent install/uninstall; re-apply on `themes/publish`
- [x] Custom Liquid gates and the custom Liquid condition

### Phase 5: Integrations and developer surface
- [x] Klaviyo / Mailchimp: subscribe-to-unlock, list or segment membership
- [x] Public REST API with per-shop API keys
- [x] Storefront JS API (`window.Gatewise.accessGranted(gateId)`)

### Phase 6: Billing and launch
- [x] Plans (Free / Basic / Pro) with limits; Shopify Billing
- [x] Access debugger ("why can't this customer see it?")
- [x] App Store listing assets, review checklist

### Phase 7: After launch
- [x] Analytics (denied views per gate)
- [x] Bulk customer import with tags
- [x] B2B and customer-account extension (the extension waits in `extensions-pending/` for network access)

## Removed for the first App Store review

These shipped in the phases above and were then cut to keep the review small. Their code, routes,
extensions, scopes and webhooks are gone; the Prisma tables and columns stay until a migration
drops them after approval.

- Secure mode and custom Liquid (Phase 4): theme writes, `themes/publish`, the `write_themes` scope.
- Klaviyo and Mailchimp, newsletter and membership conditions, the Integrations page (Phase 5).
- REST API, API keys, the storefront JavaScript API and the `/subscribe` and `/member` proxy routes (Phase 5).
- Customer import (Phase 7).
- Payment rules and the payment-rules function (Phase 3).
- Customer registration approval and the `orders/paid` and `customers/create` webhooks (Phase 3).
- Purchase history and the "Customer has bought a product" condition (Phase 3).

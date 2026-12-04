# Gatewise

Access control for Shopify stores: members-only products, wholesale catalogs, private
pages and store-wide gates, enforced on the storefront and at checkout.

See [ROADMAP.md](ROADMAP.md) for the architecture and build phases.

## Stack

React Router 7 · `@shopify/shopify-app-react-router` · Polaris web components · Prisma ·
PostgreSQL · Theme app extension · Shopify Functions (JavaScript).

## Local development

Prerequisites: Node.js 22.12+, the [Shopify CLI](https://shopify.dev/docs/apps/tools/cli),
Docker (for Postgres), a Partner account and a development store.

```sh
npm install
cp .env.example .env        # already done once; edit DATABASE_URL if needed
npm run db:up               # starts Postgres on localhost:5432
npm run config:link         # connect to (or create) the Gatewise app in your Partner org
npm run dev                 # runs migrations, starts the app and a tunnel
```

Press `p` in the CLI to open the app in your dev store.

## Tests

`npm test` runs the compiler tests (`app/lib/compile.test.ts`, including an end-to-end
compile → checkout function run) and the tests of both functions
(`extensions/checkout-gate/tests`, `extensions/payment-rules/tests`).

## Plans and launch

- Free / Basic / Pro plans (`app/lib/plans.ts`) through Shopify App Pricing. Set
  `BILLING_ENABLED=true` once the plans exist; until then every shop gets Pro.
- Admin > Access debugger simulates a visitor (or looks up a real customer) on a page and
  explains every gate and condition.
- Listing copy, assets, screencast script and the submission checklist:
  [docs/APP_STORE.md](docs/APP_STORE.md).

## Analytics, import and B2B

- **Analytics**: the app embed sends one beacon per gate per browsing session when a
  visitor is denied (`/apps/gatewise/event`, gate ids only). Admin > Analytics shows
  denied visits, unlocks and the unlock rate per gate.
- **Import customers** (Basic and up): a CSV of emails, tags and names becomes Shopify
  customers with those tags. Runs in the background and resumes after a restart.
- **B2B**: the "Customer buys for a B2B company" condition (any company, or listed names or
  IDs) works on the storefront, at checkout and in the debugger.
- **Customer account block** "Your members access": in `extensions-pending/members-access`
  until Shopify grants network access; see [extensions-pending/README.md](extensions-pending/README.md).

## Integrations and developer surface

- Klaviyo and Mailchimp (admin > Integrations): newsletter signup unlocks a gate; Klaviyo list or
  segment membership for signed-in customers. API keys are encrypted with `ENCRYPTION_KEY`
  (see `.env.example`). Membership lookups read the customer's email, so they also need
  protected customer data access.
- REST API, storefront JS API and the Liquid access snippet: see [docs/DEVELOPERS.md](docs/DEVELOPERS.md).

## Secure mode

By default gates work in the browser (the theme app embed hides content) with checkout
protection. Secure mode (admin > Secure mode) writes Gatewise into the published theme so
gated pages and gated items in product, search and menu loops are never rendered. It needs
the `write_themes` scope plus Shopify's theme-write exemption; until that is granted the
page reports it and nothing changes.

- Every edit sits between `gatewise:begin`/`gatewise:item` markers; turning it off strips
  them and deletes `snippets/gatewise*.liquid`, restoring the files exactly.
- The `themes/publish` webhook re-applies it when another theme is published.
- Custom Liquid gates and the custom Liquid condition only run in secure mode (the theme
  app embed can't execute merchant Liquid).
- Not covered: `/products/<handle>.js` and `.json`, other sales channels, and loops
  written inside `{% liquid %}` tags. Checkout protection still blocks purchases.

## Protected customer data

Purchase history ("Customer has bought a product") and registration approval use the
`orders/paid` and `customers/create` webhooks and read customer names and emails. Shopify
only allows them once the app is approved for protected customer data (Partner Dashboard >
API access). After approval, uncomment the two subscriptions in `shopify.app.toml`.

## Windows: Smart App Control

Windows Smart App Control blocks unsigned native binaries. This project already swaps Rollup
for `@rollup/wasm-node` (see `overrides` in package.json). The Shopify CLI's `javy` compiler,
which turns the checkout function into WebAssembly, is also blocked (`spawn UNKNOWN` during
`shopify app function build`, `dev` or `deploy`). Either turn Smart App Control off, or run
the CLI from WSL, a dev container or CI.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Start the app with the Shopify CLI |
| `npm run db:up` | Start local Postgres in Docker |
| `npm run setup` | `prisma generate` + `prisma migrate deploy` |
| `npm test` | Compiler and checkout function unit tests |
| `npm run typecheck` | Generate route types and run `tsc` |
| `npm run lint` | ESLint |
| `npm run deploy` | Deploy app config and extensions |

## Project layout

```
app/
  routes/        admin pages (app.*), webhooks, landing, privacy
  lib/           shared logic (gate types, compiler, ...)
  models/        Prisma data access
prisma/          schema and migrations
extensions/      theme app extension and Shopify Functions
```

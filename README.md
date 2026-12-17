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

`npm test` runs the compiler and access-debugger tests (`app/lib/*.test.ts`, including an
end-to-end compile → checkout function run) and the checkout function tests
(`extensions/checkout-gate/tests`).

## Plans and launch

- Free / Basic / Pro plans (`app/lib/plans.ts`) through Shopify App Pricing. Set
  `BILLING_ENABLED=true` once the plans exist; until then every shop gets Pro.
- Admin > Access debugger simulates a visitor (or looks up a real customer) on a page and
  explains every gate and condition.
- Listing copy, assets, screencast script and the submission checklist:
  [docs/APP_STORE.md](docs/APP_STORE.md).

## Analytics, input lists and B2B

- **Analytics**: the app embed sends one beacon per gate per browsing session when a
  visitor is denied (`/apps/gatewise/event`, gate ids only). Admin > Analytics shows
  denied visits, unlocks and the unlock rate per gate.
- **Input lists** (Basic and up): passcodes and email lists, pasted or uploaded as CSV.
- **B2B**: the "Customer buys for a B2B company" condition (any company, or listed names or
  IDs) works on the storefront, at checkout and in the debugger.
- **Customer account block** "Your members access": in `extensions-pending/members-access`
  until Shopify grants network access; see [extensions-pending/README.md](extensions-pending/README.md).

## Scope for the first review

The first submission covers the gate engine, storefront and checkout enforcement, passcode
and secret-link unlocks, input lists, the access debugger, analytics and B2B conditions.
Secure mode, Klaviyo and Mailchimp, the REST and JavaScript APIs, customer import, payment
rules, customer approval and purchase history were removed for this review. The Prisma
schema still has their tables and columns; a migration will drop them after approval.

Gates saved before the removal that use a removed condition don't open until edited
(their rule fails closed). Gates on the removed custom Liquid resource are left out of
the storefront and checkout. The sync warns about both on Home.

## Protected customer data

The access debugger's customer lookup reads customer emails, so it needs protected customer
data access (Partner Dashboard > API access). The rest of the app works without it.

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

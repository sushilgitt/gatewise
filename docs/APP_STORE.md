# Gatewise: App Store launch kit

Everything needed to submit Gatewise to the Shopify App Store. Work through the sections in
order; the checklist in section 5 is what to tick off before pressing Submit.

## 1. Partner Dashboard setup

### Pricing (Shopify App Pricing)

Create these plans under **Apps > Gatewise > Distribution > Manage listing > Pricing** (managed
pricing). Gatewise matches the active subscription by **plan name**, so each paid plan's name
must contain "Basic" or "Pro". Limits live in `app/lib/plans.ts`.

| Plan name | Price | Trial | Welcome link |
| --- | --- | --- | --- |
| Free | $0 | none | `/app/plans` |
| Basic | $9.99 / month | none | `/app/plans` |
| Pro | $24.99 / month | none | `/app/plans` |

Leave **Free trial** empty (0 days) on the paid plans: Gatewise has no trial. The Free plan is
how merchants try the app.

Copy each plan's feature bullets from `highlights` in `app/lib/plans.ts`. If you change a
price, update `price` there too (display only).

Then set on the server:

| Env var | Value |
| --- | --- |
| `BILLING_ENABLED` | `true` |
| `APP_HANDLE` | The app handle in the plan selection URL (default `gatewise`) |
| `SUPPORT_EMAIL` | Support address, shown on `/privacy` |
| `ENCRYPTION_KEY` | 64 hex chars (Klaviyo / Mailchimp credentials) |

With `BILLING_ENABLED` unset every shop gets Pro, so development stores stay fully usable.
Downgrades never remove protection: existing gates keep working, only new gates and
higher-plan conditions are blocked.

### Approvals to request

1. **Protected customer data**, level 2 (name and email) for customers and orders. Needed for
   purchase history, customer approval, Klaviyo membership and the debugger's customer
   lookup, customer import and the customer account block. After approval, uncomment the `orders/paid` and `customers/create` webhooks in
   `shopify.app.toml` and deploy.
2. **Theme file write exemption** (`themeFilesUpsert`), for secure mode. Suggested request:

   > Gatewise is an access-control app. Merchants gate products, collections, pages or their
   > whole store to customers with a tag, passcode, secret link, location and similar
   > conditions. Our theme app extension can only hide gated content in the browser, which
   > leaves it in the page source, so it isn't suitable for paid or confidential content.
   > Secure mode uses themeFilesUpsert to wrap `content_for_layout` and product, search and
   > menu loops in our own clearly marked snippets, so gated content is never rendered.
   > Merchants turn it on explicitly after a preview, can exclude files, and turning it off
   > restores the original files exactly. We re-apply it when a new theme is published.
3. **Network access for customer account UI extensions**, for the "Your members access"
   block. After approval follow `extensions-pending/README.md`.

## 2. Listing copy

**App name:** Gatewise

**Tagline (62 characters max):** Members-only products, wholesale pricing and private pages

**Introduction:**
Decide who can see and buy every part of your store. Gate products, collections, pages, blogs
or the whole store, and choose who gets in: tagged customers, passcode holders, secret-link
visitors, shoppers in certain countries, repeat buyers and more. Checkout protection makes
sure gated products can't be bought by anyone without access.

**Feature list:**

- Gate products, variants, collections, pages, blog posts, vendors, product tags or the entire store
- 24 conditions: B2B companies, customer tags, emails, passcodes, secret links, country, market, IP, cart, order history, dates and schedules
- Hide prices and add to cart for wholesale, with theme blocks for custom layouts
- Checkout protection, plus payment methods by customer tag
- Customer registration approval, passcode and email lists, unlock log
- Klaviyo and Mailchimp: unlock by subscribing (Pro)
- Secure mode keeps gated content out of the page entirely (Pro)
- REST and JavaScript APIs for developers (Pro)
- Access debugger: see exactly why a customer can or can't get in
- Analytics: denied visits and unlocks per gate
- B2B company conditions and bulk customer import with tags

**Privacy policy URL:** `https://<app domain>/privacy`

**Search terms:** wholesale, members only, password protect, private store, B2B, hide price,
customer tags, lock pages

## 3. Visual assets

| Asset | Size | Source |
| --- | --- | --- |
| App icon | 1200 x 1200 PNG | Export `docs/assets/icon.svg` |
| Screenshots (3 to 6) | 1600 x 900 | See the shot list below |
| Feature image (optional) | 1600 x 900 | Gate editor with the wholesale example |

Shot list, taken on a dev store with the Dawn theme:

1. Gate editor: a wholesale collection gated to the `wholesale` tag, protection "Hide price and add to cart only".
2. Storefront: the same product as a guest (no price, sign-in prompt) next to a signed-in wholesale customer.
3. Passcode prompt on a gated page.
4. Access debugger result for a customer, with rules explained.
5. Plans page.
6. Secure mode preview (Pro).

## 4. Screencast script (3 minutes max, English or subtitled)

1. Install on a dev store and open Gatewise. Home shows the setup steps.
2. Turn on the app embed from the onboarding link.
3. Create a gate: collection "Wholesale", rule "Customer has a tag: wholesale", protection "Hide price and add to cart only". Save.
4. Storefront as a guest: price hidden and sign-in prompt. Sign in as a tagged customer: price and add to cart appear.
5. As a guest, add the product to the cart through a direct link: checkout blocks it with the error message.
6. Add a passcode rule to a page gate and unlock it on the storefront.
7. Access debugger: look up the tagged customer and show why they pass.
8. Plans page: upgrade to Pro on Shopify's plan page.

## 5. Submission checklist

- [ ] Plans created in the Partner Dashboard (section 1), `BILLING_ENABLED=true` on the server, upgrade and downgrade tested on a dev store
- [ ] `ENCRYPTION_KEY`, `SUPPORT_EMAIL` and `APP_HANDLE` set in production
- [ ] Protected customer data requested; webhooks enabled after approval
- [ ] Theme write exemption requested (secure mode stays off until granted)
- [ ] `npm run deploy` run from a machine where the Function build works (see the README's Windows notes)
- [ ] App icon and 3 to 6 screenshots uploaded
- [ ] Screencast recorded (section 4)
- [ ] Test store, staff login and a customer tagged `wholesale` given to the reviewer
- [ ] Emergency developer contact and support email filled in
- [ ] Privacy policy reviewed against what the app actually stores (`/privacy`)
- [ ] App runs on a production domain over HTTPS, not a tunnel

## 6. Self-review notes

Things a reviewer is likely to look at, and where the answer is in the code:

- **Billing goes through Shopify.** Plans use managed pricing; the app reads
  `currentAppInstallation.activeSubscriptions` and sends merchants to Shopify's hosted plan
  page (`app/lib/billing.server.ts`, `app/routes/app.plans.tsx`). No off-platform payments.
- **Theme changes use a theme app extension.** Storefront features run in
  `extensions/gatewise-theme`. Secure mode is the only theme file writer: opt-in, previewed,
  reversible, and it fails safely without the exemption (`app/lib/secure`).
- **Mandatory compliance webhooks** are handled in `app/routes/webhooks.compliance.tsx`;
  `app/uninstalled` clears sessions.
- **Data collected on the storefront goes back to the merchant.** Unlocks are listed on the
  Unlock log page; newsletter emails go straight to the merchant's Klaviyo or Mailchimp.
- **Session tokens and embedded UI.** The admin is embedded, uses App Bridge and Polaris web
  components, and authenticates with session tokens.
- **Performance.** The app embed is one small deferred script; Liquid does the gating, so no
  storefront request waits on Gatewise's server.

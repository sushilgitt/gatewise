# Gatewise test plan

Manual end-to-end tests on a development store, in the same phases as `ROADMAP.md`.
Each test lists **Setup**, **Steps** and **Expected**. Tick the box when it passes; when it
fails, log it in the table at the end.

Conventions:

- **Admin** = Shopify admin → Apps → Gatewise.
- **Store** = your online store, `https://<store>.myshopify.com`.
- **Guest window** = a private/incognito window, not signed in, with an empty cart.
- **Customer window** = a separate browser profile, signed in as the named test customer.
- After every gate save, wait ~10 seconds, then **hard-refresh** the storefront (Ctrl+Shift+R).
  The storefront reads compiled metafields, not our server, so a save must sync first.
- If a result looks wrong, check **Admin → Home → Status** first: a "Last sync had problems"
  banner means the gate never reached the store.

---

## Phase 0: Setup and installation

### 0.1 Deploy the extensions (one time)

The theme embed, checkout function and payment function only exist on the store after
`shopify app deploy`. On this Windows machine Smart App Control blocks the function build
(javy), so deploy from WSL, CI or the VPS.

- [ ] From WSL (or the VPS) in the repo: `npm ci`, then `npm run deploy`, and confirm the release.
- [ ] **Expected:** the CLI lists three extensions: `gatewise-theme`, `checkout-gate`, `payment-rules`,
      and a new app version is released.

### 0.2 Prepare the dev store

- [ ] **Settings → Payments**: activate **(for testing) Bogus Gateway**. Pay with card number `1`,
      any future expiry and any CVV, to make a successful payment.
- [ ] **Online Store → Preferences**: note the storefront password (dev stores are locked).
      Enter it once in every browser window you use.
- [ ] **Settings → Customer accounts**: note which kind is on. With new customer accounts,
      customers sign in with an emailed code, so use email addresses you can receive mail at,
      e.g. `you+vip@gmail.com`.
- [ ] Create test data:

| Kind | Name | Details |
| --- | --- | --- |
| Product | GW VIP Tee | price 20, vendor `VipCo`, tag `vip-only` |
| Product | GW Wholesale Mug | price 15, 2 variants (Small, Large) |
| Product | GW Open Hat | price 10, never gated (control) |
| Collection | GW Wholesale | manual, contains GW Wholesale Mug |
| Page | GW Members | any text, handle `gw-members` |
| Blog post | any post in the News blog | |
| Customer A | `you+vip@…` | tag `vip` |
| Customer B | `you+trade@…` | tag `wholesale` |
| Customer C | `you+plain@…` | no tags |

### 0.3 Install and open the app

- [ ] Open **Admin**.
- [ ] **Expected:** the Home page loads with **Status** and **Get started** sections. No 401 and no blank page.
- [ ] Click through every item in the left nav (Gates … Plans).
- [ ] **Expected:** every page loads without an error. Plans shows **Billing is off**, and you are on Pro.

### 0.4 Turn on the app embed

- [ ] On **Home**, the **App embed is off** banner shows. Click its button.
- [ ] **Expected:** the theme editor opens at App embeds with **Gatewise** listed. Turn it on and save.
- [ ] Back in **Admin → Home**, reload.
- [ ] **Expected:** the checklist ticks "Turn on the Gatewise app embed in your theme."

### 0.5 Webhooks and uninstall (do this last, after every other phase)

- [ ] Uninstall Gatewise from the store, then reinstall it.
- [ ] **Expected:** reinstall goes through OAuth and lands on Home. Gates you created before uninstalling
      are still listed (the shop row is reused). On the VPS, `journalctl -u gatewise` shows
      `app/uninstalled` received.

---

## Phase 1: Core gate engine

### 1.1 Product gate: signed-in only

- **Setup:** **Gates → Create gate**. Name `T1 signed in`. **Protects:** Products → choose GW VIP Tee.
  **Protection:** Hide the whole page. **Who gets in:** Rule 1 → *Customer is signed in*.
  **When access is denied:** *Ask guests to sign in…*. Save.
- [ ] Guest window → open GW VIP Tee.
  **Expected:** page content is hidden and a sign-in prompt shows.
- [ ] Click the sign-in button and sign in as Customer C.
  **Expected:** you return to GW VIP Tee and it is fully visible.
- [ ] Guest window → open GW Open Hat. **Expected:** visible (not gated).
- [ ] **Admin → Home** checklist ticks "Create your first gate", and Status shows a recent sync with no problems.

### 1.2 Customer tag condition

- **Setup:** edit `T1`: replace the condition with *Customer has a tag* → `vip`. Save.
- [ ] Customer A (tag vip) → GW VIP Tee. **Expected:** visible.
- [ ] Customer C (no tag) → GW VIP Tee. **Expected:** denied message (signed in, so no sign-in prompt).
- [ ] Change the value to `VIP` (upper case) and save. **Expected:** Customer A still gets in (case-insensitive).

### 1.3 Email in list / email contains

- [ ] Condition *Customer email is in a list* → Customer C's email. **Expected:** C gets in, A doesn't.
- [ ] Condition *Customer email contains* → `+trade`. **Expected:** only Customer B gets in.

### 1.4 OR between rules, AND inside a rule, Invert

- **Setup:** `T1` with Rule 1 = tag `vip`, **Add rule** → Rule 2 = tag `wholesale`.
- [ ] A gets in, B gets in, C is denied (rules are ORed).
- **Setup:** one rule: *signed in* AND tag `vip` (add both conditions to the same rule).
- [ ] A gets in, C is denied, a guest is denied (conditions are ANDed).
- **Setup:** one rule: *Customer has a tag* `vip` with **Invert** ticked.
- [ ] C and a guest get in; A is denied.
- **Setup:** *Always permit* with **Invert** ticked.
- [ ] Everybody is denied.

### 1.5 Denied actions

- [ ] **Show the access-denied message** with a custom **Message**. **Expected:** the custom text shows to guests and customers.
- [ ] **Redirect to** `/pages/gw-members`. **Expected:** a denied visitor lands on GW Members.
- [ ] Redirect to the gated page itself. **Expected:** no redirect loop: the message shows instead.

### 1.6 Collection gate

- **Setup:** new gate `T2 wholesale`, Collections → GW Wholesale, tag `wholesale`.
- [ ] Guest → `/collections/gw-wholesale`. **Expected:** denied.
- [ ] Guest → GW Wholesale Mug's product page. **Expected:** denied (products in a gated collection are covered).
- [ ] Customer B → both. **Expected:** visible.

### 1.7 Page, blog and blog post gates

- [ ] Gate the page GW Members (signed in). Guest denied, customer allowed.
- [ ] Gate the News **blog**. Guest is denied on the blog *and* on its posts.
- [ ] Gate a single **blog post**. Only that post is denied, not the blog list.

### 1.8 Store-wide gate with exceptions

- **Setup:** gate `T3 store`, **Entire store**, *signed in*. Exceptions: Home page, Policy pages.
- [ ] Guest → home page. **Expected:** visible.
- [ ] Guest → any product or collection. **Expected:** denied.
- [ ] Guest → `/policies/privacy-policy`. **Expected:** visible.
- [ ] Guest → `/account/login`. **Expected:** always open (never gated).
- [ ] Turn **Gate is active** off and save. **Expected:** everything is visible again.
- [ ] **Disable `T3` before moving on.**

### 1.9 Hide from lists and menus

- **Setup:** `T1` (tag vip) with **Hide from collections and search results** and **Hide menu links** on.
  Add GW VIP Tee to a collection and to the main menu.
- [ ] Guest → that collection, the search page for "VIP", and the menu.
  **Expected:** GW VIP Tee's card and its menu link are hidden.
- [ ] Customer A. **Expected:** the card and link show.

### 1.10 Checkout enforcement (the hard gate)

- **Setup:** `T1` = tag `vip` on GW VIP Tee.
- [ ] Customer A: add GW VIP Tee to the cart and pay with the Bogus Gateway. **Expected:** the order is placed.
- [ ] Bypass the storefront: as Customer C, open `https://<store>/cart/<variantId>:1`
      (the variant id is in the product admin URL → variant), then go to checkout.
      **Expected:** checkout blocks with "GW VIP Tee isn't available for your account."
- [ ] Same as a guest. **Expected:** blocked.
- [ ] Turn the **app embed off** and repeat as Customer C. **Expected:** still blocked at checkout.
      Turn the embed back on.
- [ ] **Settings → Checkout → Checkout rules.** **Expected:** "Gatewise checkout protection" is listed and on.

---

## Phase 2: Visitor and remote conditions

### 2.1 Passcode

- **Setup:** gate GW Members (page): *Visitor enters a passcode* → `OPEN123, VIP2 -> /products/gw-open-hat`.
- [ ] Guest → GW Members. **Expected:** a passcode form shows.
- [ ] Enter `wrong`. **Expected:** error message; page stays hidden.
- [ ] Enter `open123` (lower case). **Expected:** page unlocks.
- [ ] New guest window, enter `VIP2`. **Expected:** unlocks and redirects to GW Open Hat.
- [ ] **Admin → Unlock log.** **Expected:** both unlocks are listed with the code entered.

### 2.2 Passcode rate limit

- [ ] In a guest window, enter a wrong passcode 11 times.
- [ ] **Expected:** after 10 failures even the right code is rejected with the same passcode error
      (DevTools → Network shows `/apps/gatewise/unlock` returning 429 `rate_limited`).
      It clears after 10 minutes. (It also clears on a server restart: known limitation.)

### 2.3 Unlock duration

- [ ] Set **Unlock lasts (minutes)** to `2` on the passcode condition and save. Unlock in a guest window.
- [ ] **Expected:** open now; after 2+ minutes and a refresh, the passcode form is back.

### 2.4 Secret link

- **Setup:** condition *Visitor opens a secret link*. Save, then use **Copy link**
  (`https://<store>/apps/gatewise/s/<code>`).
- [ ] Guest → open the link with `?to=/pages/gw-members` appended.
  **Expected:** "Unlocking…" then you land on GW Members, unlocked.
- [ ] Open `…/apps/gatewise/s/badcode`. **Expected:** "This link is no longer valid."
- [ ] Try `?to=https://evil.com`. **Expected:** you go to `/`, never off-site.

### 2.5 Confirm prompt (age check)

- [ ] Condition *Visitor confirms a prompt*, **Prompt**: "I confirm I am 18 or older." Guest → the gated page.
- [ ] **Expected:** the prompt shows with a button; clicking it unlocks the page.

### 2.6 Country, market and domain

- [ ] *Visitor's country is* `US`. In a guest window use the store's country selector:
      US is allowed, another country is denied.
- [ ] *Visitor is in a Shopify Market* with the handle of a market you have. Same check.
- [ ] *Visitor is on a domain* `<store>.myshopify.com`. **Expected:** allowed on that host.

### 2.7 IP address

- [ ] Find your public IP (search "what is my ip"). Condition *Visitor's IP address is* → that IP. Guest → page.
- [ ] **Expected:** it unlocks automatically after a moment (the proxy checks the IP).
- [ ] Change it to `10.0.0.0/8`. **Expected:** denied.

### 2.8 Remote unlock at checkout

- **Setup:** gate GW VIP Tee (product) with a passcode only.
- [ ] Guest: unlock with the passcode, add to cart, check out. **Expected:** checkout allowed.
- [ ] New guest window: add the item with a `/cart/<variantId>:1` link without unlocking. **Expected:** checkout blocked.

### 2.9 Input lists

- [ ] **Input lists → create**, Kind *passcode*, entries `LISTA`, `LISTB -> /pages/gw-members`. Save.
- [ ] Attach the list to a passcode condition. `LISTB` unlocks and redirects.
- [ ] Email list with Customer C's email, attached to *Customer email is in a list*. C gets in.
- [ ] The list page shows "Used by 1 condition."
- [ ] Upload a CSV of emails. **Expected:** invalid emails are dropped and duplicates removed.

### 2.10 Messages and translations

- [ ] **Settings → Storefront messages**: change the passcode prompt text and save. **Expected:** the storefront shows the new text.
- [ ] **Translations**: pick a second published language and translate one message.
      Switch the storefront language. **Expected:** the translated text shows.

---

## Phase 3: Commerce and wholesale

### 3.1 Protect modes

- [ ] **Hide price and add to cart only** on GW Wholesale Mug (tag wholesale). Guest: product
      title and images show; price and buy buttons are hidden, with a prompt. Customer B sees everything.
- [ ] **Hide specific sections or blocks**: enter a CSS selector from your theme (e.g. `.product__description`).
      **Expected:** only that element is hidden for the guest.
- [ ] **Manual**: nothing changes on the page until you add the app blocks (3.2).

### 3.2 App blocks

- [ ] In the theme editor, on the product template, add **Protected price**, **Protected add to cart** and
      **Protected content** (Apps section).
- [ ] With the Manual gate: guest sees the blocks' locked state, Customer B sees the price, button and content.

### 3.3 Variant, vendor and product-tag gates

- [ ] **Product variants** → GW Wholesale Mug / Large. Guest: Large is hidden or unavailable, Small is buyable.
      Checkout with Large via a `/cart/<largeVariantId>:1` link is blocked.
- [ ] **Products by vendor** → `vipco`. GW VIP Tee is gated, GW Open Hat isn't.
- [ ] **Products by tag** → `vip-only`. GW VIP Tee is gated, also at checkout.

### 3.4 Cart conditions

- [ ] *Cart contains a product* → GW Open Hat, gating GW VIP Tee. Empty cart: denied. Add GW Open Hat: GW VIP Tee opens.
- [ ] *Cart subtotal is at least* `30`. Below 30: denied at storefront and checkout; above 30: allowed.

### 3.5 History conditions

- [ ] *Customer has placed at least N orders* = 1. Customer A (placed an order in 1.10) gets in; Customer C doesn't.
- [ ] *Customer has bought a product* → GW VIP Tee. First run **Settings → Purchase history** import.
      Customer A gets in afterwards.
      (Automatic updates for new orders need the `orders/paid` webhook, which is disabled until protected
      customer data is approved. Until then, re-run the import after test orders.)

### 3.6 Time conditions

- [ ] *It's after a date* = 5 minutes from now (store timezone). Denied now, open after 5 minutes.
- [ ] *It's before a date* = 5 minutes from now. Open now, denied after.
- [ ] *It's within a weekly schedule*: today, a window that contains the current time. Open. Move the window
      past the current time: denied. Overnight window (From 22:00, To 06:00) behaves correctly.
- [ ] Repeat one date test at checkout. (Only one date and one schedule are checked at checkout: known limitation.)

### 3.7 Payment rules

- [ ] **Payment rules**: hide methods whose name contains `bogus` when the customer has tag `wholesale`.
- [ ] Customer B at checkout: Bogus Gateway is hidden. Customer C: it shows.

### 3.8 Customer approval

- [ ] **Customer approval → Settings**: turn on **Hold new customer accounts for approval**, keep the default tags.
- [ ] Because `customers/create` is not subscribed yet, simulate a signup: in Shopify admin add the tag
      `pending-approval` to Customer C.
- [ ] **Expected:** C is listed under **Pending customers**. Approve: the tag changes to `approved`.
      Reject another customer: the tag changes to `rejected`.

### 3.9 SEO hidden

- [ ] Turn on **Hide from search engines** on the GW VIP Tee gate and save.
- [ ] **Expected:** view source of the product shows a `noindex` robots meta, and the product disappears
      from `/sitemap.xml` (may take a few minutes). Turn it off: noindex goes away.

---

## Phase 4: Secure mode

Needs Shopify's write_themes exemption.

- [ ] **Secure mode → Preview.** **Expected:** a report of the theme files it would change, or
      **Waiting for Shopify approval** if the exemption isn't granted. Either is a pass for now.
- [ ] If granted: **Install**. Guest → gated product → **view page source**. **Expected:** the gated content
      is not in the HTML at all.
- [ ] Uninstall. **Expected:** theme files are restored to the originals.
- [ ] *Custom Liquid* gate and *Custom Liquid passes* condition only work after install.

---

## Phase 5: Integrations and developer surface

### 5.1 Klaviyo / Mailchimp (needs an account)

- [ ] **Integrations**: connect with a private API key. **Expected:** your lists load.
- [ ] Condition *Visitor subscribes to a newsletter* → a list. Guest enters an email: page unlocks and the
      profile appears in the list.
- [ ] *Customer is on a Klaviyo list or segment*: a signed-in customer on the list gets in.

### 5.2 REST API

- [ ] **Developers → REST API keys**: create a key named `test` and copy it.
- [ ] Run (bash):

```bash
BASE=https://gatewise.77.216.167.172.sslip.io/api/v1
KEY=gw_live_...
curl -s -H "Authorization: Bearer $KEY" $BASE/gates
curl -s -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"name":"API test","resourceType":"store","enabled":false,"rules":[{"conditions":[{"type":"signed_in"}]}]}' \
  $BASE/gates
curl -s -H "Authorization: Bearer wrong" $BASE/gates
```

- [ ] **Expected:** a JSON list of gates; the POST returns the new gate with `syncError: null`, and it
      appears in **Gates**; the wrong key returns 401. PATCH and DELETE `/gates/<id>` work.
- [ ] Delete the key in the admin. **Expected:** it now returns 401.

### 5.3 Storefront JavaScript API

- [ ] On a storefront page, browser console: `Gatewise.accessGranted("<gate id>")`
      (the gate id is shown under the gate name in the editor).
- [ ] **Expected:** `false` as a guest on a signed-in gate, `true` as a customer.

---

## Phase 6: Billing and debugger

### 6.1 Access debugger

- [ ] **Access debugger**: page type Product → GW VIP Tee; visitor: signed in, tags `vip`.
      **Expected:** the result says the visitor gets in, through `T1`.
- [ ] Remove the tag. **Expected:** denied, with the reason (missing tag).
- [ ] **Look up a real customer by email** with Customer A. **Expected:** the tags fill in.

### 6.2 Plans (only when billing is turned on)

- [ ] On the VPS set `BILLING_ENABLED=true` in `.env` and restart (needs the plans to exist in the Partner Dashboard).
- [ ] As Free: creating a 2nd gate shows "The Free plan includes 1 gate." A passcode condition asks for Basic.
- [ ] **Change plan** opens Shopify's plan page; after choosing Basic, the limits lift.
- [ ] Set `BILLING_ENABLED=false` again afterwards.

---

## Phase 7: After launch features

- [ ] **Analytics**: as a guest, open 2 different gated pages. **Expected:** after a refresh, denied views
      show per gate and per day; reopening the same page in the same session doesn't count again.
      The unlocks from Phase 2 show under **Unlocks by method**.
- [ ] **Import customers**: upload this CSV with "Also add these tags to everyone" = `imported`:

```csv
email,tags,first_name,last_name
you+imp1@gmail.com,vip,Imp,One
you+imp2@gmail.com,"wholesale;vip",Imp,Two
not-an-email,,,
```

- [ ] **Expected:** 2 imported, 1 invalid. In Shopify Customers, both have their tags plus `imported`.
      Re-importing updates them instead of duplicating.
- [ ] **B2B** (Plus / B2B dev stores only): *Customer buys for a B2B company* with a company name.
      A customer buying for that company gets in.

---

## Known limitations (not bugs)

- Without secure mode, gated content is hidden with CSS and is still in the page source. Checkout blocks the purchase.
- Unlock tokens at checkout last to the end of their expiry day (functions can't read the clock).
- Checkout checks one date and one weekly schedule, up to 100 customer tags, product tags and collections.
- Domain, market and custom Liquid conditions are checked on the storefront only.
- Approval and automatic purchase history need protected customer data approval (webhooks commented out in `shopify.app.toml`).
- The members-access customer account block is in `extensions-pending/` and isn't deployed.

## Bug log

| # | Test | What happened | Expected | Browser / customer | Screenshot |
| --- | --- | --- | --- | --- | --- |
| 1 | | | | | |

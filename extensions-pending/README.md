# Extensions waiting on Shopify approval

Shopify won't release an app version whose extensions ask for capabilities the
app hasn't been granted, so these live outside `extensions/` (which
`shopify app deploy` publishes) until approved.

## members-access

Customer account block: "Your members access" lists the members-only areas a
signed-in customer can open (gates they pass by tag, email, company, order
history or purchases). Backend: `app/routes/customer.access.tsx`.

Needs:

1. **Network access** for customer account UI extensions (Partner Dashboard > the
   app > API access > Allow network access in checkout and account UI extensions).
2. **Protected customer data** (the route reads the customer's tags, email and
   companies), already requested for other features.

Then:

1. Set `APP_URL` in `src/MembersAccess.jsx` to the production app URL
   (`application_url` in `shopify.app.toml`).
2. `git mv extensions-pending/members-access extensions/members-access`
3. `npm install`, then `npm run deploy`.
4. Merchants add the block to the Profile page in the customer accounts editor.

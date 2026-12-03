# Gatewise for developers

## REST API

Create a key under **Developers** in the app. Send it on every request:

```
Authorization: Bearer gw_live_...
```

Base URL: `https://<your Gatewise app URL>/api/v1`. Limit: 120 requests per minute per key.
Errors are JSON: `{ "error": "...", "details"?: [...] }` with status 400 (bad JSON), 401 (bad key),
404, 405, 422 (validation, `details` lists the problems) or 429 (rate limit).

Every write recompiles the shop's gates and pushes them to the storefront and checkout; the
response includes `syncError` (null when the sync worked).

### Gates

| Method | Path | |
| --- | --- | --- |
| GET | `/gates` | All gates |
| POST | `/gates` | Create a gate |
| GET | `/gates/:id` | One gate |
| PUT | `/gates/:id` | Replace a gate (missing fields reset to defaults) |
| PATCH | `/gates/:id` | Change only the fields you send |
| DELETE | `/gates/:id` | Delete a gate |

A gate has the same shape the admin editor saves (`app/lib/gates.ts`, `GateInput`):

```json
{
  "name": "Wholesale",
  "resourceType": "collection",
  "resources": [{ "id": "gid://shopify/Collection/123", "handle": "wholesale", "title": "Wholesale" }],
  "enabled": true,
  "protect": "commerce",
  "deniedAction": "login",
  "rules": [
    { "conditions": [{ "type": "tag", "values": ["wholesale"], "inverted": false }] }
  ]
}
```

Rules are OR-ed; conditions inside a rule are AND-ed. Fields you leave out of a POST use the
defaults of a new gate in the admin.

### Input lists

| Method | Path | |
| --- | --- | --- |
| GET | `/lists` | List summaries (no entries) |
| POST | `/lists` | Create: `{ "name", "kind": "email" \| "passcode", "entries": [...] }` |
| GET | `/lists/:id` | One list with its entries |
| PUT | `/lists/:id` | Replace name and entries (the kind can't change) |
| DELETE | `/lists/:id` | Delete a list |

Entries are strings, parsed like text pasted into the admin: emails are lowercased and invalid
ones dropped; passcodes may redirect with `"CODE -> /pages/welcome"`. At most 50,000 entries.

## Storefront JavaScript API

With the Gatewise app embed turned on, every storefront page has `window.Gatewise`:

```js
window.Gatewise.onReady(function (gw) {
  if (!gw.accessGranted("clx123")) {
    document.querySelector(".members-banner").hidden = true;
  }
});
```

- `accessGranted(gateId)`: `true` when the visitor passes the gate's rules, or when the gate is
  turned off or deleted. Evaluated on the server for this page view.
- `onReady(callback)`: runs after Gatewise has applied the page's gates (immediately if it
  already has). The `gatewise:ready` DOM event fires at the same moment.

Gate IDs are shown under the gate name in the editor.

## Liquid (secure mode)

With secure mode on, themes can check a gate in Liquid:

```liquid
{%- capture access -%}{%- render 'gatewise-access', gate_id: 'clx123' -%}{%- endcapture -%}
{%- if access == '1' -%}Members-only content{%- endif -%}
```

Without secure mode, use the **Protected content** app block instead.

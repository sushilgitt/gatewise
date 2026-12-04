import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ensureShop } from "../models/shop.server";
import { listInputLists } from "../models/inputList.server";
import { adminWithFeature } from "../lib/billing.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await adminWithFeature(request, "lists");
  const shop = await ensureShop(session.shop);
  return { lists: await listInputLists(shop.id) };
};

export default function InputLists() {
  const { lists } = useLoaderData<typeof loader>();

  return (
    <s-page heading="Input lists">
      <s-button slot="primary-action" variant="primary" href="/app/lists/new">
        Create list
      </s-button>

      {lists.length === 0 ? (
        <s-section>
          <s-stack gap="base" alignItems="center" padding="large">
            <s-heading>Manage passcodes and emails in bulk</s-heading>
            <s-paragraph>
              Paste or upload thousands of passcodes or customer emails, then use the list in a
              &quot;Visitor enters a passcode&quot; or &quot;Customer email is in a list&quot; condition.
            </s-paragraph>
            <s-button variant="primary" href="/app/lists/new">
              Create list
            </s-button>
          </s-stack>
        </s-section>
      ) : (
        <s-section padding="none">
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">Name</s-table-header>
              <s-table-header>Kind</s-table-header>
              <s-table-header format="numeric">Entries</s-table-header>
              <s-table-header listSlot="secondary">Updated</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {lists.map((l) => (
                <s-table-row key={l.id}>
                  <s-table-cell>
                    <s-link href={`/app/lists/${l.id}`}>{l.name}</s-link>
                  </s-table-cell>
                  <s-table-cell>{l.kind === "email" ? "Emails" : "Passcodes"}</s-table-cell>
                  <s-table-cell>{l.count.toLocaleString()}</s-table-cell>
                  <s-table-cell>{new Date(l.updatedAt).toLocaleDateString()}</s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        </s-section>
      )}
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

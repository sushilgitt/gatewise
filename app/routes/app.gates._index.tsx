import { useEffect } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { authenticate } from "../shopify.server";
import { ensureShop } from "../models/shop.server";
import { listGates, setGateEnabled } from "../models/gate.server";
import { syncShop } from "../lib/compile.server";
import { RESOURCE_TYPES, type GateResource } from "../lib/gates";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShop(session.shop);
  const gates = await listGates(shop.id);

  return {
    gates: gates.map((gate) => {
      const resources = (gate.resources ?? []) as unknown as GateResource[];
      return {
        id: gate.id,
        name: gate.name,
        enabled: gate.enabled,
        type: RESOURCE_TYPES.find((r) => r.value === gate.resourceType)?.label ?? gate.resourceType,
        target:
          gate.resourceType === "store"
            ? "Entire store"
            : gate.resourceType === "liquid"
              ? "Pages matching custom Liquid"
              : resources.length === 1
              ? resources[0].title
              : `${resources.length} items`,
        rules: gate.rules.length,
      };
    }),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = await ensureShop(session.shop);
  const form = await request.formData();
  await setGateEnabled(shop.id, String(form.get("id")), form.get("enabled") === "true");
  return syncShop(admin.graphql, session.shop);
};

function ToggleButton({ id, enabled }: { id: string; enabled: boolean }) {
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();

  useEffect(() => {
    if (fetcher.data?.syncError) shopify.toast.show("Saved, but sync had problems. See Home.", { isError: true });
  }, [fetcher.data, shopify]);

  return (
    <s-button
      variant="tertiary"
      loading={fetcher.state !== "idle"}
      onClick={() => fetcher.submit({ id, enabled: String(!enabled) }, { method: "post" })}
    >
      {enabled ? "Turn off" : "Turn on"}
    </s-button>
  );
}

export default function Gates() {
  const { gates } = useLoaderData<typeof loader>();

  return (
    <s-page heading="Gates">
      <s-button slot="primary-action" variant="primary" href="/app/gates/new">
        Create gate
      </s-button>

      {gates.length === 0 ? (
        <s-section>
          <s-stack gap="base" alignItems="center" padding="large">
            <s-heading>Protect your first product, collection or page</s-heading>
            <s-paragraph>
              Choose who gets in: signed-in customers, customers with a tag, or a list of emails.
            </s-paragraph>
            <s-button variant="primary" href="/app/gates/new">
              Create gate
            </s-button>
          </s-stack>
        </s-section>
      ) : (
        <s-section padding="none">
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">Name</s-table-header>
              <s-table-header>Protects</s-table-header>
              <s-table-header>Access rules</s-table-header>
              <s-table-header listSlot="secondary">Status</s-table-header>
              <s-table-header>
                <s-text accessibilityVisibility="exclusive">Actions</s-text>
              </s-table-header>
            </s-table-header-row>
            <s-table-body>
              {gates.map((gate) => (
                <s-table-row key={gate.id}>
                  <s-table-cell>
                    <s-link href={`/app/gates/${gate.id}`}>{gate.name}</s-link>
                  </s-table-cell>
                  <s-table-cell>
                    {gate.type}: {gate.target}
                  </s-table-cell>
                  <s-table-cell>{gate.rules === 0 ? "None (nobody gets in)" : gate.rules}</s-table-cell>
                  <s-table-cell>
                    {gate.enabled ? <s-badge tone="success">Active</s-badge> : <s-badge>Off</s-badge>}
                  </s-table-cell>
                  <s-table-cell>
                    <ToggleButton id={gate.id} enabled={gate.enabled} />
                  </s-table-cell>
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

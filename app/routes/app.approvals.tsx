import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ensureShop } from "../models/shop.server";
import { getSettings, type ApprovalSettings } from "../lib/settings";
import { retagCustomer, updateSettings } from "../lib/customers.server";
import { adminWithFeature } from "../lib/billing.server";

type Pending = { id: string; name: string; email: string; createdAt: string };
type CustomerNode = {
  id: string;
  displayName: string;
  defaultEmailAddress?: { emailAddress?: string } | null;
  createdAt: string;
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await adminWithFeature(request, "approval");
  const shop = await ensureShop(session.shop);
  const { approval } = getSettings(shop.settings);

  let pending: Pending[] = [];
  let error: string | null = null;
  try {
    const res = await admin.graphql(
      `#graphql
      query GatewisePending($query: String!) {
        customers(first: 50, query: $query, sortKey: CREATED_AT, reverse: true) {
          nodes { id displayName defaultEmailAddress { emailAddress } createdAt }
        }
      }`,
      { variables: { query: `tag:'${approval.pendingTag.replace(/'/g, "")}'` } },
    );
    const json = (await res.json()) as { data?: { customers?: { nodes: CustomerNode[] } }; errors?: unknown };
    if (json.errors) throw new Error(JSON.stringify(json.errors));
    pending = (json.data?.customers?.nodes ?? []).map((c) => ({
      id: c.id,
      name: c.displayName,
      email: c.defaultEmailAddress?.emailAddress ?? "",
      createdAt: c.createdAt,
    }));
  } catch (e) {
    console.error(e);
    error =
      "Gatewise couldn't read customers. The app needs protected customer data access (name and email) in the Partner Dashboard.";
  }

  return { approval, pending, error };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await adminWithFeature(request, "approval");
  const shop = await ensureShop(session.shop);
  const body = (await request.json()) as { intent: "settings" | "approve" | "reject"; approval?: ApprovalSettings; ids?: string[] };

  if (body.intent === "settings") {
    const next = await updateSettings(session.shop, { approval: body.approval });
    return { ok: true, message: next.approval.enabled ? "Approval is on" : "Settings saved" };
  }

  const { approval } = getSettings(shop.settings);
  const ids = Array.isArray(body.ids) ? body.ids.map(String).filter((id) => id.startsWith("gid://shopify/Customer/")) : [];
  const approve = body.intent === "approve";
  for (const id of ids) {
    await retagCustomer(admin.graphql, id, [approve ? approval.approvedTag : approval.rejectedTag], [approval.pendingTag]);
  }
  return {
    ok: true,
    message: `${ids.length} customer${ids.length === 1 ? "" : "s"} ${approve ? "approved" : "rejected"}`,
  };
};

export default function Approvals() {
  const { approval: initial, pending, error } = useLoaderData<typeof loader>();
  const [approval, setApproval] = useState<ApprovalSettings>(initial);
  const [selected, setSelected] = useState<string[]>([]);
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.data?.ok) {
      shopify.toast.show(fetcher.data.message);
      setSelected([]);
    }
  }, [fetcher.data, shopify]);

  const submit = (payload: object) =>
    fetcher.submit(payload as never, { method: "post", encType: "application/json" });
  const setTag = (key: keyof ApprovalSettings, value: string) => setApproval((a) => ({ ...a, [key]: value }));

  return (
    <s-page heading="Customer approval">
      <s-section heading="Pending customers">
        {error ? (
          <s-banner tone="warning">{error}</s-banner>
        ) : pending.length === 0 ? (
          <s-paragraph color="subdued">No customers are waiting for approval.</s-paragraph>
        ) : (
          <s-stack gap="base">
            <s-choice-list
              label="Select customers"
              labelAccessibilityVisibility="exclusive"
              name="pending"
              multiple
              values={selected}
              onChange={(e) => setSelected([...e.currentTarget.values])}
            >
              {pending.map((c) => (
                <s-choice key={c.id} value={c.id}>
                  {c.name} {c.email && `<${c.email}>`} · signed up {new Date(c.createdAt).toLocaleDateString()}
                </s-choice>
              ))}
            </s-choice-list>
            <s-stack direction="inline" gap="small">
              <s-button
                variant="primary"
                disabled={!selected.length}
                loading={busy}
                onClick={() => submit({ intent: "approve", ids: selected })}
              >
                Approve
              </s-button>
              <s-button
                tone="critical"
                disabled={!selected.length}
                loading={busy}
                onClick={() => submit({ intent: "reject", ids: selected })}
              >
                Reject
              </s-button>
            </s-stack>
          </s-stack>
        )}
      </s-section>

      <s-section heading="Settings">
        <s-stack gap="base">
          <s-checkbox
            label="Hold new customer accounts for approval"
            details="New sign-ups get the pending tag. Gate content with a rule like &quot;Customer has a tag: approved&quot;."
            checked={approval.enabled}
            onChange={(e) => setApproval((a) => ({ ...a, enabled: e.currentTarget.checked }))}
          />
          <s-text-field label="Pending tag" value={approval.pendingTag} onInput={(e) => setTag("pendingTag", e.currentTarget.value)} />
          <s-text-field label="Approved tag" value={approval.approvedTag} onInput={(e) => setTag("approvedTag", e.currentTarget.value)} />
          <s-text-field label="Rejected tag" value={approval.rejectedTag} onInput={(e) => setTag("rejectedTag", e.currentTarget.value)} />
          <s-stack direction="inline">
            <s-button loading={busy} onClick={() => submit({ intent: "settings", approval })}>
              Save settings
            </s-button>
          </s-stack>
        </s-stack>
      </s-section>

      <s-section slot="aside" heading="How approval works">
        <s-paragraph>
          When a customer signs up, Gatewise adds the pending tag. Approving swaps it for the approved
          tag; rejecting swaps it for the rejected tag.
        </s-paragraph>
        <s-paragraph color="subdued">
          This needs the customers/create webhook, which Shopify enables once the app is approved for
          protected customer data.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

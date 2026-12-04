import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ensureShop } from "../models/shop.server";
import { createApiKey, listApiKeys, revokeApiKey } from "../lib/api.server";
import { RATE_PER_MINUTE } from "../lib/api";
import { adminWithFeature } from "../lib/billing.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await adminWithFeature(request, "api");
  const shop = await ensureShop(session.shop);
  return { keys: await listApiKeys(shop.id), apiBase: `${process.env.SHOPIFY_APP_URL ?? ""}/api/v1` };
};

type Body = { intent: "create"; name: string } | { intent: "revoke"; id: string };

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await adminWithFeature(request, "api");
  const shop = await ensureShop(session.shop);
  const body = (await request.json()) as Body;
  if (body.intent === "create") {
    return { ok: true, message: "API key created", key: await createApiKey(shop.id, body.name) };
  }
  await revokeApiKey(shop.id, body.id);
  return { ok: true, message: "API key revoked", key: null };
};

export default function Developers() {
  const { keys, apiBase } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();
  const [name, setName] = useState("");
  const [newKey, setNewKey] = useState<string | null>(null);
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    if (!fetcher.data) return;
    shopify.toast.show(fetcher.data.message);
    if (fetcher.data.key) {
      setNewKey(fetcher.data.key);
      setName("");
    }
  }, [fetcher.data, shopify]);

  const submit = (body: Body) => fetcher.submit(body as never, { method: "post", encType: "application/json" });

  return (
    <s-page heading="Developers" inlineSize="base">
      {newKey && (
        <s-banner tone="success" heading="Copy your API key now" onDismiss={() => setNewKey(null)}>
          <s-stack gap="small">
            <s-paragraph>It won&apos;t be shown again. Anyone with it can change your gates.</s-paragraph>
            <s-text-field label="API key" labelAccessibilityVisibility="exclusive" value={newKey} readOnly />
            <s-stack direction="inline">
              <s-button
                onClick={() => {
                  navigator.clipboard?.writeText(newKey);
                  shopify.toast.show("Copied");
                }}
              >
                Copy
              </s-button>
            </s-stack>
          </s-stack>
        </s-banner>
      )}

      <s-section heading="REST API keys">
        <s-stack gap="base">
          <s-paragraph color="subdued">
            Manage gates and input lists from your own systems. Send the key as{" "}
            <s-text type="strong">Authorization: Bearer &lt;key&gt;</s-text> to {apiBase}. Limit:{" "}
            {RATE_PER_MINUTE} requests per minute per key.
          </s-paragraph>
          {keys.length === 0 ? (
            <s-paragraph color="subdued">No API keys yet.</s-paragraph>
          ) : (
            <s-table>
              <s-table-header-row>
                <s-table-header>Name</s-table-header>
                <s-table-header>Key</s-table-header>
                <s-table-header>Last used</s-table-header>
                <s-table-header></s-table-header>
              </s-table-header-row>
              <s-table-body>
                {keys.map((k) => (
                  <s-table-row key={k.id}>
                    <s-table-cell>{k.name}</s-table-cell>
                    <s-table-cell>{k.prefix}…</s-table-cell>
                    <s-table-cell>{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : "Never"}</s-table-cell>
                    <s-table-cell>
                      <s-button
                        variant="tertiary"
                        tone="critical"
                        disabled={busy}
                        onClick={() => submit({ intent: "revoke", id: k.id })}
                      >
                        Revoke
                      </s-button>
                    </s-table-cell>
                  </s-table-row>
                ))}
              </s-table-body>
            </s-table>
          )}
          <s-stack direction="inline" gap="small">
            <s-text-field
              label="Key name"
              placeholder="ERP sync"
              value={name}
              onInput={(e) => setName(e.currentTarget.value)}
            />
          </s-stack>
          <s-stack direction="inline">
            <s-button loading={busy} onClick={() => submit({ intent: "create", name })}>
              Create API key
            </s-button>
          </s-stack>
        </s-stack>
      </s-section>

      <s-section heading="Storefront JavaScript API">
        <s-stack gap="small">
          <s-paragraph>With the Gatewise app embed on, theme code can ask about any gate:</s-paragraph>
          <s-paragraph>
            <s-text type="strong">window.Gatewise.accessGranted(&quot;gate-id&quot;)</s-text> returns true when
            the visitor passes the gate (or the gate is off).
          </s-paragraph>
          <s-paragraph>
            <s-text type="strong">window.Gatewise.onReady(callback)</s-text> runs once Gatewise has applied
            the page&apos;s gates. Gate IDs are shown on each gate&apos;s page.
          </s-paragraph>
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

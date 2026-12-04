import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ensureShop } from "../models/shop.server";
import { connect, disconnect, IntegrationError, listIntegrations } from "../lib/integrations.server";
import { PROVIDERS, type Provider } from "../lib/gates";
import { adminWithFeature } from "../lib/billing.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await adminWithFeature(request, "integrations");
  const shop = await ensureShop(session.shop);
  return { integrations: await listIntegrations(shop.id) };
};

type Body = { intent: "connect" | "disconnect"; provider: Provider; apiKey?: string; doubleOptIn?: boolean };

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await adminWithFeature(request, "integrations");
  const shop = await ensureShop(session.shop);
  const body = (await request.json()) as Body;
  if (!PROVIDERS.some((p) => p.value === body.provider)) return { ok: false, message: "Unknown provider" };
  const name = PROVIDERS.find((p) => p.value === body.provider)!.label;

  if (body.intent === "disconnect") {
    await disconnect(shop.id, body.provider);
    return { ok: true, message: `${name} disconnected` };
  }
  if (!body.apiKey?.trim()) return { ok: false, message: "Enter an API key." };
  try {
    const audiences = await connect(shop.id, body.provider, body.apiKey, { doubleOptIn: Boolean(body.doubleOptIn) });
    return { ok: true, message: `${name} connected (${audiences.length} lists found)` };
  } catch (e) {
    console.error(e);
    const detail = e instanceof IntegrationError ? e.message : "";
    return { ok: false, message: `Couldn't connect ${name}. Check the API key. ${detail}`.trim() };
  }
};

const HELP: Record<Provider, string> = {
  klaviyo:
    "A private API key (Settings > API keys) with read access to lists, segments and profiles, and write access to subscriptions.",
  mailchimp: "An API key from Account > Extras > API keys. It ends with your data center, like -us21.",
};

function ProviderCard({
  provider,
  label,
  connected,
}: {
  provider: Provider;
  label: string;
  connected?: { connectedAt: string; settings: { doubleOptIn?: boolean } };
}) {
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();
  const [apiKey, setApiKey] = useState("");
  const [doubleOptIn, setDoubleOptIn] = useState(Boolean(connected?.settings.doubleOptIn));
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    if (!fetcher.data) return;
    shopify.toast.show(fetcher.data.message, { isError: !fetcher.data.ok });
    if (fetcher.data.ok) setApiKey("");
  }, [fetcher.data, shopify]);

  const submit = (body: Body) => fetcher.submit(body as never, { method: "post", encType: "application/json" });

  return (
    <s-section heading={label}>
      <s-stack gap="base">
        {connected ? (
          <s-paragraph>
            <s-badge tone="success">Connected</s-badge> since {new Date(connected.connectedAt).toLocaleDateString()}
          </s-paragraph>
        ) : (
          <s-paragraph color="subdued">Not connected.</s-paragraph>
        )}
        <s-password-field
          label={connected ? "Replace API key" : "API key"}
          value={apiKey}
          details={HELP[provider]}
          onInput={(e) => setApiKey(e.currentTarget.value)}
        />
        {provider === "mailchimp" && (
          <s-checkbox
            label="Double opt-in"
            details="New subscribers confirm by email first. The gate still unlocks right away."
            checked={doubleOptIn}
            onChange={(e) => setDoubleOptIn(e.currentTarget.checked)}
          />
        )}
        <s-stack direction="inline" gap="small">
          <s-button
            variant="primary"
            loading={busy}
            disabled={!apiKey.trim()}
            onClick={() => submit({ intent: "connect", provider, apiKey, doubleOptIn })}
          >
            {connected ? "Save" : "Connect"}
          </s-button>
          {connected && (
            <s-button tone="critical" disabled={busy} onClick={() => submit({ intent: "disconnect", provider })}>
              Disconnect
            </s-button>
          )}
        </s-stack>
      </s-stack>
    </s-section>
  );
}

export default function Integrations() {
  const { integrations } = useLoaderData<typeof loader>();
  return (
    <s-page heading="Integrations" inlineSize="base">
      <s-section>
        <s-paragraph>
          Connect your email marketing tool to use the &quot;Visitor subscribes to a newsletter&quot; and
          &quot;Customer is on a Klaviyo list or segment&quot; conditions. API keys are encrypted and only
          used from Gatewise&apos;s server.
        </s-paragraph>
      </s-section>
      {PROVIDERS.map((p) => (
        <ProviderCard
          key={p.value}
          provider={p.value}
          label={p.label}
          connected={integrations.find((i) => i.provider === p.value)}
        />
      ))}
      <s-section heading="Subscription apps">
        <s-paragraph>
          ReCharge, Seal, Appstle and most subscription apps tag customers with an active
          subscription. Gate members-only content with a &quot;Customer has a tag&quot; condition using
          that tag; no integration is needed.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

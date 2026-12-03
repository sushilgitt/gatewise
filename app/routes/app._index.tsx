import { useEffect } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { ensureShop } from "../models/shop.server";
import { syncShop } from "../lib/compile.server";
import { embedActivationUrl, isEmbedEnabled } from "../lib/theme.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = await ensureShop(session.shop);
  const [gateCount, activeCount, embedEnabled] = await Promise.all([
    prisma.gate.count({ where: { shopId: shop.id } }),
    prisma.gate.count({ where: { shopId: shop.id, enabled: true } }),
    isEmbedEnabled(admin.graphql).catch(() => null),
  ]);

  return {
    gateCount,
    activeCount,
    embedEnabled,
    embedUrl: embedActivationUrl(session.shop, process.env.SHOPIFY_API_KEY || ""),
    lastSyncedAt: shop.lastSyncedAt?.toISOString() ?? null,
    syncError: shop.syncError,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  return syncShop(admin.graphql, session.shop);
};

function Step({ done, label, children }: { done: boolean; label: string; children: React.ReactNode }) {
  return (
    <s-list-item>
      <s-stack direction="inline" gap="small" alignItems="center">
        <s-text type="strong">{label}</s-text>
        {done ? <s-badge tone="success">Done</s-badge> : children}
      </s-stack>
    </s-list-item>
  );
}

export default function Home() {
  const { gateCount, activeCount, embedEnabled, embedUrl, lastSyncedAt, syncError } =
    useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();

  useEffect(() => {
    if (fetcher.data?.ok) shopify.toast.show("Gates synced to your store");
    else if (fetcher.data) shopify.toast.show("Sync finished with problems", { isError: true });
  }, [fetcher.data, shopify]);

  const setupDone = embedEnabled === true && gateCount > 0;

  return (
    <s-page heading="Gatewise">
      <s-button slot="primary-action" variant="primary" href="/app/gates/new">
        Create gate
      </s-button>

      {!setupDone && (
        <s-section heading="Get started">
          <s-ordered-list>
            <Step done={embedEnabled === true} label="Turn on the Gatewise app embed in your theme.">
              <s-link href={embedUrl} target="_blank">
                Open theme editor
              </s-link>
            </Step>
            <Step done={gateCount > 0} label="Create your first gate.">
              <s-link href="/app/gates/new">Create gate</s-link>
            </Step>
          </s-ordered-list>
        </s-section>
      )}

      <s-section heading="Status">
        <s-stack gap="base">
          <s-paragraph>
            {activeCount} of {gateCount} gates active. <s-link href="/app/gates">Manage gates</s-link>
          </s-paragraph>
          {embedEnabled === false && (
            <s-banner tone="warning" heading="App embed is off">
              Gates won&apos;t apply to your storefront until you turn on the Gatewise app embed.
              Checkout protection still stops gated products from being bought.
            </s-banner>
          )}
          {syncError ? (
            <s-banner tone="critical" heading="Last sync had problems">
              {syncError.split("\n").map((line) => (
                <s-paragraph key={line}>{line}</s-paragraph>
              ))}
            </s-banner>
          ) : (
            <s-paragraph color="subdued">
              {lastSyncedAt ? `Last synced ${new Date(lastSyncedAt).toLocaleString()}.` : "Not synced yet."}
            </s-paragraph>
          )}
          <s-stack direction="inline">
            <s-button
              onClick={() => fetcher.submit({}, { method: "post" })}
              loading={fetcher.state !== "idle"}
            >
              Sync now
            </s-button>
          </s-stack>
        </s-stack>
      </s-section>

      <s-section slot="aside" heading="How Gatewise works">
        <s-paragraph>
          A gate protects products, collections, pages or your whole store. Access rules decide
          who gets in: any rule opens the gate, and every condition inside a rule must pass.
        </s-paragraph>
        <s-paragraph>
          Gates run in your theme, and checkout protection stops gated products from being bought
          by anyone without access.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

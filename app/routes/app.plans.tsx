import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { ensureShop } from "../models/shop.server";
import { billingEnabled, currentPlan, planSelectionUrl } from "../lib/billing.server";
import { allowsFeature, FEATURE_LABELS, planNeededFor, PLANS, type Feature } from "../lib/plans";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = await ensureShop(session.shop);
  const url = new URL(request.url);
  // Shopify appends plan_handle when the merchant comes back from the plan selection page.
  const returning = url.searchParams.has("plan_handle");
  const plan = await currentPlan(admin.graphql, session.shop, returning);
  const fresh = await prisma.shop.findUnique({ where: { id: shop.id } });
  const feature = url.searchParams.get("feature") as Feature | null;
  return {
    billing: billingEnabled(),
    pricingUrl: planSelectionUrl(session.shop),
    current: plan.handle,
    trialEndsAt: fresh?.trialEndsAt?.toISOString() ?? null,
    gateCount: await prisma.gate.count({ where: { shopId: shop.id } }),
    plans: PLANS,
    welcome: returning,
    needed:
      feature && feature in FEATURE_LABELS && !allowsFeature(plan, feature)
        ? { label: FEATURE_LABELS[feature], plan: planNeededFor((p) => allowsFeature(p, feature)).name }
        : null,
  };
};

// Plan changes happen on Shopify's hosted plan selection page. It must open in the
// top window (the admin), not inside the app iframe; App Bridge handles open(url, "_top").
// A server-side redirect from a form post comes back as a 401 + reauthorize header,
// which App Bridge doesn't follow for React Router data requests.
function openPlanSelection(url: string) {
  window.open(url, "_top");
}

export default function Plans() {
  const { billing, pricingUrl, current, trialEndsAt, gateCount, plans, welcome, needed } =
    useLoaderData<typeof loader>();
  const active = plans.find((p) => p.handle === current)!;
  const rank = (handle: string) => plans.findIndex((p) => p.handle === handle);
  const trialDays = trialEndsAt
    ? Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / 86_400_000))
    : 0;

  return (
    <s-page heading="Plans">
      {welcome && (
        <s-banner tone="success" heading={`You're on ${active.name}`}>
          Thanks! Your plan is active and its features are unlocked.
        </s-banner>
      )}
      {needed && (
        <s-banner tone="info" heading={`${needed.label} is on the ${needed.plan} plan`}>
          Upgrade to use it. Your gates keep working while you decide.
        </s-banner>
      )}
      {!billing && (
        <s-banner tone="info" heading="Billing is off">
          Every feature is available because BILLING_ENABLED isn&apos;t set on this server. Turn it on
          once the plans exist under Shopify App Pricing in the Partner Dashboard.
        </s-banner>
      )}

      <s-section heading="Current plan">
        <s-stack gap="small">
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-heading>{active.name}</s-heading>
            {trialDays > 0 && <s-badge tone="info">Trial: {trialDays} days left</s-badge>}
          </s-stack>
          <s-paragraph>
            {gateCount} gate{gateCount === 1 ? "" : "s"}
            {active.maxGates !== null ? ` of ${active.maxGates}` : ""} used.
            {active.maxGates !== null && gateCount > active.maxGates
              ? " Existing gates keep protecting your store, but you can't add more."
              : ""}
          </s-paragraph>
          {billing && (
            <s-button onClick={() => openPlanSelection(pricingUrl)}>Change plan</s-button>
          )}
        </s-stack>
      </s-section>

      <s-grid gridTemplateColumns="repeat(auto-fit, minmax(14rem, 1fr))" gap="base">
        {plans.map((p) => (
          <s-section key={p.handle} heading={p.name}>
            <s-stack gap="base">
              <s-text type="strong">{p.price}</s-text>
              <s-unordered-list>
                {p.highlights.map((h) => (
                  <s-list-item key={h}>{h}</s-list-item>
                ))}
              </s-unordered-list>
              {p.handle === current ? (
                <s-badge tone="success">Current plan</s-badge>
              ) : (
                billing && (
                  <s-button
                    variant={p.handle === "pro" ? "primary" : "secondary"}
                    onClick={() => openPlanSelection(pricingUrl)}
                  >
                    {rank(p.handle) > rank(current) ? `Upgrade to ${p.name}` : `Switch to ${p.name}`}
                  </s-button>
                )
              )}
            </s-stack>
          </s-section>
        ))}
      </s-grid>

      <s-section>
        <s-paragraph color="subdued">
          Paid plans are billed from the day you subscribe. Charges appear on your Shopify bill, and you can upgrade,
          downgrade or cancel any time. Downgrading never removes protection from existing gates.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

import { useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { ensureShop } from "../models/shop.server";
import { listGates } from "../models/gate.server";
import { loadListEntries } from "../models/inputList.server";
import { gql } from "../lib/compile.server";
import { compile } from "../lib/compile";
import { getSettings } from "../lib/settings";
import { legacyId, splitList } from "../lib/gates";
import { localToEpoch } from "../lib/time";
import { simulate, type PageContext, type Visitor } from "../lib/debug";
import { embedActivationUrl, isEmbedEnabled } from "../lib/theme.server";
import { currentPlan } from "../lib/billing.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = await ensureShop(session.shop);
  const [gates, embed, plan] = await Promise.all([
    listGates(shop.id),
    isEmbedEnabled(admin.graphql).catch(() => null),
    currentPlan(admin.graphql, session.shop),
  ]);
  const enabled = gates.filter((g) => g.enabled).length;
  return {
    checks: [
      {
        ok: embed === true,
        label: "The Gatewise app embed is on in your published theme",
        fix: embed === true ? null : embedActivationUrl(session.shop, process.env.SHOPIFY_API_KEY || ""),
      },
      {
        ok: !shop.syncError && Boolean(shop.lastSyncedAt),
        label: "Gates are synced to your store",
        fix: shop.syncError,
      },
      {
        ok: enabled > 0,
        label: `${enabled} gate${enabled === 1 ? " is" : "s are"} turned on`,
        fix: enabled > 0 ? null : "Turn a gate on under Gates.",
      },
      {
        ok: plan.maxGates === null || gates.length <= plan.maxGates,
        label: `Gates fit the ${plan.name} plan`,
        fix: null,
      },
    ],
  };
};

type Body = {
  signedIn?: boolean;
  email?: string;
  tags?: string;
  orders?: string;
  customerEmail?: string;
  country?: string;
  company?: string;
  market?: string;
  host?: string;
  subtotal?: string;
  at?: string;
  unlockedRemote?: boolean;
  customLiquid?: boolean;
  template?: PageContext["template"];
  resourceId?: string;
};

type CustomerData = {
  email: string;
  tags: string[];
  numberOfOrders: string;
  purchased: { jsonValue: unknown } | null;
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = await ensureShop(session.shop);
  const b = (await request.json()) as Body;

  const data = await gql(
    admin.graphql,
    `#graphql
    query GatewiseDebugShop { shop { ianaTimezone } }`,
  );
  const timeZone = data.shop.ianaTimezone || "UTC";
  const [gates, lists] = await Promise.all([listGates(shop.id), loadListEntries(shop.id)]);
  const { storefront } = compile(gates, getSettings(shop.settings), { lists, timeZone });

  // A real customer: their tags, order count and purchase history, as the storefront sees them.
  let customer: (CustomerData & { found: boolean }) | null = null;
  let notice: string | null = null;
  const lookup = String(b.customerEmail ?? "").trim();
  if (lookup) {
    try {
      const res = await gql(
        admin.graphql,
        `#graphql
        query GatewiseDebugCustomer($query: String!) {
          customers(first: 1, query: $query) {
            nodes {
              defaultEmailAddress { emailAddress }
              tags
              numberOfOrders
              purchased: metafield(namespace: "$app:gatewise", key: "purchased") { jsonValue }
            }
          }
        }`,
        { query: `email:"${lookup.replace(/["\\]/g, "")}"` },
      );
      const node = res.customers.nodes[0];
      customer = node
        ? {
            found: true,
            email: node.defaultEmailAddress?.emailAddress ?? lookup,
            tags: node.tags,
            numberOfOrders: node.numberOfOrders,
            purchased: node.purchased,
          }
        : null;
      if (!node) notice = `No customer found with ${lookup}.`;
    } catch (e) {
      console.error(e);
      notice = "Couldn't look up customers. That needs protected customer data access.";
    }
  }

  let page: PageContext = { template: b.template ?? "other" };
  const id = b.resourceId ?? "";
  if (b.template === "product" && id) {
    const p = await gql(
      admin.graphql,
      `#graphql
      query GatewiseDebugProduct($id: ID!) {
        product(id: $id) {
          id title vendor tags
          collections(first: 100) { nodes { id } }
          variants(first: 100) { nodes { id } }
        }
      }`,
      { id },
    );
    if (p.product) {
      page = {
        template: "product",
        id: legacyId(p.product.id),
        title: p.product.title,
        vendor: p.product.vendor,
        tags: p.product.tags,
        collections: p.product.collections.nodes.map((c: { id: string }) => legacyId(c.id)),
        variants: p.product.variants.nodes.map((v: { id: string }) => legacyId(v.id)),
      };
    }
  } else if (id) {
    page = { template: page.template, id: legacyId(id) };
  }

  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(b.at ?? "") ? b.at! : null;
  const local =
    at ??
    new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" })
      .format(new Date())
      .replace(" ", "T");
  const now = at ? (localToEpoch(at, timeZone) ?? Math.floor(Date.now() / 1000)) : Math.floor(Date.now() / 1000);
  const day = new Date(`${local.slice(0, 10)}T12:00:00Z`).getUTCDay();
  const purchased = customer?.purchased?.jsonValue;

  const visitor: Visitor = {
    signedIn: Boolean(customer) || Boolean(b.signedIn),
    email: customer?.email ?? String(b.email ?? ""),
    tags: customer?.tags ?? splitList(String(b.tags ?? "")),
    orders: customer ? Number(customer.numberOfOrders) || 0 : Number(b.orders) || 0,
    purchased: Array.isArray(purchased) ? purchased.map(String) : [],
    country: String(b.country ?? ""),
    company: String(b.company ?? ""),
    market: String(b.market ?? ""),
    host: String(b.host ?? ""),
    subtotalCents: Math.round((Number(b.subtotal) || 0) * 100),
    cartProducts: [],
    cartVariants: [],
    now,
    weekday: ((day + 6) % 7) + 1,
    hhmm: Number(local.slice(11, 16).replace(":", "")),
    unlockedRemote: Boolean(b.unlockedRemote),
    customLiquid: Boolean(b.customLiquid),
  };

  const names = Object.fromEntries(gates.map((g) => [g.id, g.name]));
  return {
    notice,
    visitor: { signedIn: visitor.signedIn, email: visitor.email, tags: visitor.tags, orders: visitor.orders },
    page,
    results: simulate(storefront, visitor, page).map((r) => ({ ...r, name: names[r.id] ?? r.id })),
    disabled: await prisma.gate.count({ where: { shopId: shop.id, enabled: false } }),
  };
};

const TEMPLATES: { value: PageContext["template"]; label: string; picker?: "product" | "collection" }[] = [
  { value: "product", label: "Product page", picker: "product" },
  { value: "collection", label: "Collection page", picker: "collection" },
  { value: "index", label: "Home page" },
  { value: "page", label: "Page" },
  { value: "search", label: "Search" },
  { value: "other", label: "Any other page" },
];

export default function Debugger() {
  const { checks } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();
  const [v, setV] = useState({
    customerEmail: "",
    signedIn: false,
    email: "",
    tags: "",
    orders: "0",
    country: "US",
    company: "",
    market: "",
    host: "",
    subtotal: "0",
    at: "",
    unlockedRemote: false,
    customLiquid: false,
    template: "product" as PageContext["template"],
    resourceId: "",
    resourceTitle: "",
  });
  const set = (k: keyof typeof v, value: string | boolean) => setV((x) => ({ ...x, [k]: value }));
  const template = TEMPLATES.find((t) => t.value === v.template)!;
  const data = fetcher.data;
  const results = data?.results ?? [];
  const covering = results.filter((r) => r.applies);
  const blocking = covering.filter((r) => !r.open);

  const pick = async () => {
    if (!template.picker) return;
    const selected = await shopify.resourcePicker({ type: template.picker, multiple: false, action: "select" });
    if (selected?.[0]) {
      setV((x) => ({ ...x, resourceId: selected[0].id, resourceTitle: (selected[0] as { title?: string }).title ?? "" }));
    }
  };

  const run = () => fetcher.submit(v as never, { method: "post", encType: "application/json" });

  return (
    <s-page heading="Access debugger">
      <s-section heading="Setup">
        <s-stack gap="small">
          {checks.map((c) => (
            <s-stack key={c.label} direction="inline" gap="small" alignItems="center">
              <s-badge tone={c.ok ? "success" : "critical"}>{c.ok ? "OK" : "Check"}</s-badge>
              <s-text>{c.label}</s-text>
              {!c.ok && c.fix?.startsWith("https://") && (
                <s-link href={c.fix} target="_blank">
                  Fix
                </s-link>
              )}
              {!c.ok && c.fix && !c.fix.startsWith("https://") && <s-text color="subdued">{c.fix}</s-text>}
            </s-stack>
          ))}
        </s-stack>
      </s-section>

      <s-section heading="Who is visiting?">
        <s-stack gap="base">
          <s-email-field
            label="Look up a real customer by email (optional)"
            value={v.customerEmail}
            details="Uses their tags, order count and purchase history. Leave empty to describe a visitor below."
            onInput={(e) => set("customerEmail", e.currentTarget.value)}
          />
          {!v.customerEmail && (
            <>
              <s-checkbox
                label="Signed in"
                checked={v.signedIn}
                onChange={(e) => set("signedIn", e.currentTarget.checked)}
              />
              <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                <s-email-field
                  label="Email"
                  value={v.email}
                  disabled={!v.signedIn}
                  onInput={(e) => set("email", e.currentTarget.value)}
                />
                <s-text-field
                  label="Customer tags"
                  value={v.tags}
                  placeholder="wholesale, vip"
                  disabled={!v.signedIn}
                  onInput={(e) => set("tags", e.currentTarget.value)}
                />
                <s-number-field
                  label="Orders placed"
                  value={v.orders}
                  min={0}
                  disabled={!v.signedIn}
                  onInput={(e) => set("orders", e.currentTarget.value)}
                />
              </s-grid>
              <s-text-field
                label="B2B company (name or ID)"
                value={v.company}
                details="Leave empty for a retail customer."
                disabled={!v.signedIn}
                onInput={(e) => set("company", e.currentTarget.value)}
              />
            </>
          )}
          <s-grid gridTemplateColumns="1fr 1fr 1fr 1fr" gap="base">
            <s-text-field label="Country" value={v.country} placeholder="US" onInput={(e) => set("country", e.currentTarget.value)} />
            <s-text-field label="Market handle" value={v.market} onInput={(e) => set("market", e.currentTarget.value)} />
            <s-text-field label="Domain" value={v.host} placeholder="shop.example.com" onInput={(e) => set("host", e.currentTarget.value)} />
            <s-number-field
              label="Cart subtotal"
              value={v.subtotal}
              min={0}
              step={0.01}
              onInput={(e) => set("subtotal", e.currentTarget.value)}
            />
          </s-grid>
          <s-text-field
            label="Date and time (store time, optional)"
            value={v.at}
            placeholder="2026-12-24T09:00"
            details="Leave empty for now."
            onInput={(e) => set("at", e.currentTarget.value)}
          />
          <s-checkbox
            label="Has unlocked passcodes, secret links, prompts, newsletters and IP or membership checks"
            checked={v.unlockedRemote}
            onChange={(e) => set("unlockedRemote", e.currentTarget.checked)}
          />
          <s-checkbox
            label="Custom Liquid conditions pass"
            checked={v.customLiquid}
            onChange={(e) => set("customLiquid", e.currentTarget.checked)}
          />
        </s-stack>
      </s-section>

      <s-section heading="Which page?">
        <s-stack gap="base">
          <s-select
            label="Page type"
            value={v.template}
            onChange={(e) =>
              setV((x) => ({ ...x, template: e.currentTarget.value as PageContext["template"], resourceId: "", resourceTitle: "" }))
            }
          >
            {TEMPLATES.map((t) => (
              <s-option key={t.value} value={t.value}>
                {t.label}
              </s-option>
            ))}
          </s-select>
          {template.picker && (
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-button onClick={pick}>{v.resourceId ? "Change" : `Choose a ${template.picker}`}</s-button>
              {v.resourceTitle && <s-text>{v.resourceTitle}</s-text>}
            </s-stack>
          )}
          <s-stack direction="inline">
            <s-button variant="primary" loading={fetcher.state !== "idle"} onClick={run}>
              Check access
            </s-button>
          </s-stack>
        </s-stack>
      </s-section>

      {data && (
        <s-section heading="Result">
          <s-stack gap="base">
            {data.notice && <s-banner tone="warning">{data.notice}</s-banner>}
            <s-banner tone={blocking.length ? "critical" : "success"}>
              {covering.length === 0
                ? "No gate covers this page, so everyone can see it."
                : blocking.length
                  ? `Blocked by ${blocking.map((r) => r.name).join(", ")}: ${blocking[0].effect.toLowerCase()}.`
                  : "Gates cover this page, and this visitor passes all of them."}
            </s-banner>
            {data.visitor.signedIn && (
              <s-paragraph color="subdued">
                Visitor: {data.visitor.email || "signed-in customer"} · tags {data.visitor.tags.join(", ") || "none"} ·{" "}
                {data.visitor.orders} orders
              </s-paragraph>
            )}
            {results.map((r) => (
              <s-box key={r.id} padding="base" border="base" borderRadius="base">
                <s-stack gap="small">
                  <s-stack direction="inline" gap="small" alignItems="center">
                    <s-heading>{r.name}</s-heading>
                    <s-badge tone={!r.applies ? "neutral" : r.open ? "success" : "critical"}>
                      {!r.applies ? "Doesn't cover this page" : r.open ? "Access granted" : "Access denied"}
                    </s-badge>
                  </s-stack>
                  <s-paragraph color="subdued">{r.appliesWhy}</s-paragraph>
                  {r.rules.map((rule, i) => (
                    <s-stack key={i} gap="small-200">
                      <s-text type="strong">
                        Rule {i + 1}: {rule.pass ? "passes" : "fails"}
                      </s-text>
                      <s-unordered-list>
                        {rule.conditions.map((c, j) => (
                          <s-list-item key={j}>
                            {c.pass ? "✓" : "✗"} {c.label}: {c.why}
                          </s-list-item>
                        ))}
                      </s-unordered-list>
                    </s-stack>
                  ))}
                </s-stack>
              </s-box>
            ))}
            {data.disabled > 0 && (
              <s-paragraph color="subdued">
                {data.disabled} turned-off gate{data.disabled === 1 ? " isn't" : "s aren't"} checked.
              </s-paragraph>
            )}
          </s-stack>
        </s-section>
      )}
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

import prisma from "../db.server";
import { assertNoUserErrors, gql, setMetafields, type GraphQL } from "./compile.server";
import { getSettings, type ShopSettings } from "./settings";
import { legacyId } from "./gates";

/*
 * Customer-side data for Phase 3:
 *  - "Customer has bought a product": numeric product ids a customer bought,
 *    kept in the app-owned customer metafield `$app:gatewise.purchased` (read by
 *    snippets/gw_open.liquid and the checkout function). Updated by the
 *    orders/paid webhook and backfilled with a bulk operation from Settings.
 *  - Registration approval: customers/create tags new customers as pending.
 */

export const PURCHASED_NAMESPACE = "$app:gatewise";
export const PURCHASED_KEY = "purchased";
// Keeps the metafield small; the oldest purchases drop off first.
export const MAX_PURCHASED = 500;

export async function updateSettings(domain: string, patch: Partial<ShopSettings>) {
  const shop = await prisma.shop.findUniqueOrThrow({ where: { domain } });
  const settings = getSettings({ ...getSettings(shop.settings), ...patch });
  await prisma.shop.update({ where: { id: shop.id }, data: { settings: settings as object } });
  return settings;
}

/** Merges product ids into a customer's purchase history, newest last. */
export function mergePurchases(existing: unknown, productIds: string[]) {
  const before = Array.isArray(existing) ? existing.map(String) : [];
  const merged = [...new Set([...before, ...productIds.map(legacyId)])].slice(-MAX_PURCHASED);
  const changed = merged.length !== before.length || merged.some((id, i) => id !== before[i]);
  return { merged, changed };
}

export async function addPurchases(graphql: GraphQL, customerGid: string, productIds: string[]) {
  const data = await gql(
    graphql,
    `#graphql
    query GatewisePurchased($id: ID!) {
      customer(id: $id) {
        purchased: metafield(namespace: "$app:gatewise", key: "purchased") { jsonValue }
      }
    }`,
    { id: customerGid },
  );
  const { merged, changed } = mergePurchases(data.customer?.purchased?.jsonValue, productIds);
  if (!changed) return;
  const errors = await setMetafields(graphql, [
    { ownerId: customerGid, namespace: PURCHASED_NAMESPACE, key: PURCHASED_KEY, value: JSON.stringify(merged) },
  ]);
  assertNoUserErrors(errors, "Purchase history");
}

export const BACKFILL_UNAVAILABLE =
  "Importing past orders isn't available for Gatewise yet. Try again later, or contact support.";

/**
 * Shopify refuses bulkOperationRunQuery until bulk operations are enabled for the
 * app. The merchant can't fix that, so show a neutral message and keep Shopify's
 * text in the server log (the caller logs it).
 */
export function explainBackfillError(message: string) {
  return /access denied/i.test(message) ? BACKFILL_UNAVAILABLE : message;
}

export async function startPurchaseBackfill(graphql: GraphQL) {
  let data: { bulkOperationRunQuery: { bulkOperation: { id: string; status: string } | null; userErrors: { message: string }[] } };
  try {
    data = await gql(
      graphql,
      `#graphql
      mutation GatewiseBackfill($query: String!) {
        bulkOperationRunQuery(query: $query) {
          bulkOperation { id status }
          userErrors { field message }
        }
      }`,
      {
        query: `{
          orders(query: "financial_status:paid OR financial_status:partially_refunded") {
            edges { node { id customer { id } lineItems { edges { node { product { id } } } } } }
          }
        }`,
      },
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("Purchase history sync failed:", message);
    throw new Error(explainBackfillError(message));
  }
  assertNoUserErrors(data.bulkOperationRunQuery.userErrors, "Purchase history sync");
  return data.bulkOperationRunQuery.bulkOperation as { id: string; status: string };
}

export type BulkOperation = {
  id: string;
  status: string;
  objectCount: string;
  url: string | null;
  errorCode: string | null;
  completedAt: string | null;
};

export async function currentBackfill(graphql: GraphQL) {
  const data = await gql(
    graphql,
    `#graphql
    query GatewiseBackfillStatus {
      # Gatewise only runs bulk queries for this, so the newest one is ours.
      bulkOperations(first: 1, sortKey: CREATED_AT, reverse: true) {
        nodes { id status objectCount url errorCode completedAt }
      }
    }`,
  );
  return (data.bulkOperations.nodes[0] ?? null) as BulkOperation | null;
}

/** Groups a bulk-operation JSONL export into customer gid -> numeric product ids. */
export function purchasesFromJsonl(text: string) {
  const orderCustomer = new Map<string, string>();
  const byCustomer = new Map<string, Set<string>>();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as {
      id?: string;
      __parentId?: string;
      customer?: { id?: string } | null;
      product?: { id?: string } | null;
    };
    if (row.id?.includes("/Order/")) {
      if (row.customer?.id) orderCustomer.set(row.id, row.customer.id);
    } else if (row.__parentId && row.product?.id) {
      const customer = orderCustomer.get(row.__parentId);
      if (!customer) continue;
      if (!byCustomer.has(customer)) byCustomer.set(customer, new Set());
      byCustomer.get(customer)!.add(legacyId(row.product.id));
    }
  }
  return byCustomer;
}

/** Downloads a finished bulk operation and writes every customer's purchase history. */
export async function applyBackfill(graphql: GraphQL, url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't download purchase history (${res.status})`);
  const entries = [...purchasesFromJsonl(await res.text()).entries()];
  for (let i = 0; i < entries.length; i += 25) {
    const errors = await setMetafields(
      graphql,
      entries.slice(i, i + 25).map(([ownerId, ids]) => ({
        ownerId,
        namespace: PURCHASED_NAMESPACE,
        key: PURCHASED_KEY,
        value: JSON.stringify([...ids].slice(-MAX_PURCHASED)),
      })),
    );
    assertNoUserErrors(errors, "Purchase history");
  }
  return entries.length;
}

export async function retagCustomer(graphql: GraphQL, customerGid: string, add: string[], remove: string[]) {
  const data = await gql(
    graphql,
    `#graphql
    mutation GatewiseRetag($id: ID!, $add: [String!]!, $remove: [String!]!) {
      tagsAdd(id: $id, tags: $add) { userErrors { message } }
      tagsRemove(id: $id, tags: $remove) { userErrors { message } }
    }`,
    { id: customerGid, add, remove },
  );
  assertNoUserErrors([...data.tagsAdd.userErrors, ...data.tagsRemove.userErrors], "Customer tags");
}

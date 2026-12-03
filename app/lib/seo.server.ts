import prisma from "../db.server";
import type { GateWithRules } from "../models/gate.server";
import { SEO_TYPES, type GateResource, type ResourceType } from "./gates";
import { assertNoUserErrors, gql, type GraphQL } from "./compile.server";

const BATCH = 25;

/**
 * Keeps `seo.hidden = 1` (noindex, left out of the sitemap) on resources of
 * enabled gates that ask for it, and removes it where we set it before but no
 * longer should. Only values we set ourselves are ever removed: they are tracked
 * in Shop.seoHiddenIds, so a merchant's own hidden products are left alone.
 */
export async function syncSeo(
  graphql: GraphQL,
  shop: { id: string; seoHiddenIds: unknown },
  gates: GateWithRules[],
) {
  const desired = new Set<string>();
  for (const gate of gates) {
    if (!gate.enabled || !gate.seoHidden || !SEO_TYPES.includes(gate.resourceType as ResourceType)) continue;
    for (const r of (gate.resources ?? []) as unknown as GateResource[]) desired.add(r.id);
  }
  const current = new Set(((shop.seoHiddenIds ?? []) as unknown[]).map(String));
  const add = [...desired].filter((id) => !current.has(id));
  const remove = [...current].filter((id) => !desired.has(id));
  if (!add.length && !remove.length) return;

  for (let i = 0; i < add.length; i += BATCH) {
    const data = await gql(
      graphql,
      `#graphql
      mutation GatewiseSeoHide($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) { userErrors { field message } }
      }`,
      {
        metafields: add.slice(i, i + BATCH).map((ownerId) => ({
          ownerId,
          namespace: "seo",
          key: "hidden",
          type: "number_integer",
          value: "1",
        })),
      },
    );
    assertNoUserErrors(data.metafieldsSet.userErrors, "Hide from search engines");
  }

  for (let i = 0; i < remove.length; i += BATCH) {
    const data = await gql(
      graphql,
      `#graphql
      mutation GatewiseSeoShow($metafields: [MetafieldIdentifierInput!]!) {
        metafieldsDelete(metafields: $metafields) { userErrors { field message } }
      }`,
      { metafields: remove.slice(i, i + BATCH).map((ownerId) => ({ ownerId, namespace: "seo", key: "hidden" })) },
    );
    assertNoUserErrors(data.metafieldsDelete.userErrors, "Show in search engines");
  }

  await prisma.shop.update({ where: { id: shop.id }, data: { seoHiddenIds: [...desired] } });
}

import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { listGates } from "../models/gate.server";
import { followPublishedTheme } from "../lib/secure/install.server";
import { syncShop } from "../lib/compile.server";

// Secure mode lives in the published theme. When the merchant publishes another
// theme (theme updates also arrive as a new theme), re-apply it there.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, admin, payload } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);

  const theme = payload as { id?: number; role?: string };
  const record = await prisma.shop.findUnique({ where: { domain: shop } });
  if (admin && record?.secureEnabled && !record.uninstalledAt && theme.role === "main" && theme.id) {
    // Theme file APIs take OnlineStoreTheme gids.
    const report = await followPublishedTheme(
      admin.graphql,
      record,
      `gid://shopify/OnlineStoreTheme/${theme.id}`,
      await listGates(record.id),
    );
    if (report?.error) console.error(`Secure mode on ${shop}: ${report.error}`);
    else if (report) await syncShop(admin.graphql, shop);
  }
  return new Response();
};

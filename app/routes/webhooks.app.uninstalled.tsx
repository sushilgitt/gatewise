import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, session, topic } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);

  // Webhooks can repeat, and can arrive after the session is already gone.
  if (session) await db.session.deleteMany({ where: { shop } });
  // Keep the shop's rules in case they reinstall; shop/redact deletes them for good.
  // Secure mode's theme code stays, but Shopify deletes our metafields, so it
  // finds no config and hides nothing. Reinstalling and turning it on cleans up.
  await db.shop.updateMany({ where: { domain: shop }, data: { uninstalledAt: new Date(), secureEnabled: false } });

  return new Response();
};

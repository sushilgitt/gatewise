import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, session, topic } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);

  // Webhooks can repeat, and can arrive after the session is already gone.
  if (session) await db.session.deleteMany({ where: { shop } });
  // Keep the shop's rules in case they reinstall; shop/redact deletes them for good.
  await db.shop.updateMany({ where: { domain: shop }, data: { uninstalledAt: new Date() } });

  return new Response();
};

import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

// Mandatory privacy webhooks. The only customer data Gatewise keeps is the
// customer id on UnlockEvent rows (who unlocked what). Customer conditions are
// evaluated by Shopify in Liquid and in the checkout function.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);

  switch (topic) {
    case "SHOP_REDACT":
      await db.shop.deleteMany({ where: { domain: shop } });
      await db.session.deleteMany({ where: { shop } });
      break;
    case "CUSTOMERS_REDACT": {
      const customerId = String((payload as { customer?: { id?: number } }).customer?.id ?? "");
      if (customerId) {
        await db.unlockEvent.deleteMany({ where: { customerId, shop: { domain: shop } } });
      }
      break;
    }
    case "CUSTOMERS_DATA_REQUEST":
      // Unlock events are visible to the merchant on the Unlock log page; nothing else to export.
      break;
  }
  return new Response();
};

import type { LoaderFunctionArgs } from "react-router";
import { authenticate, unauthenticated } from "../shopify.server";
import prisma from "../db.server";
import { listGates } from "../models/gate.server";
import { loadListEntries } from "../models/inputList.server";
import { gql } from "../lib/compile.server";
import { compile } from "../lib/compile";
import { getSettings } from "../lib/settings";
import { legacyId, type GateResource } from "../lib/gates";
import { storeClock } from "../lib/time";
import { memberAreas } from "../lib/members";

// GET /customer/access (customer account block, extensions-pending/members-access)
// -> { areas: [{ name, items: [{ title, url }] }] }: the members-only areas the
// signed-in customer can open. URLs are storefront paths.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { sessionToken, cors } = await authenticate.public.customerAccount(request);
  const domain = sessionToken.dest.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const customerId = sessionToken.sub;
  const shop = await prisma.shop.findUnique({ where: { domain } });
  if (!shop || shop.uninstalledAt || !customerId) return cors(Response.json({ areas: [] }));

  const { admin } = await unauthenticated.admin(domain);
  const data = await gql(
    admin.graphql,
    `#graphql
    query GatewiseMemberCustomer($id: ID!) {
      shop { ianaTimezone }
      customer(id: $id) {
        defaultEmailAddress { emailAddress }
        tags
        numberOfOrders
        purchased: metafield(namespace: "$app:gatewise", key: "purchased") { jsonValue }
        companyContactProfiles { company { id name } }
      }
    }`,
    { id: customerId.startsWith("gid://") ? customerId : `gid://shopify/Customer/${customerId}` },
  );
  const customer = data.customer;
  if (!customer) return cors(Response.json({ areas: [] }));

  const timeZone = data.shop.ianaTimezone || "UTC";
  const [gates, lists] = await Promise.all([listGates(shop.id), loadListEntries(shop.id)]);
  const { storefront } = compile(gates, getSettings(shop.settings), { lists, timeZone });
  const purchased = customer.purchased?.jsonValue;

  const areas = memberAreas(
    storefront,
    gates.map((g) => ({
      id: g.id,
      name: g.name,
      resourceType: g.resourceType,
      resources: (g.resources ?? []) as unknown as GateResource[],
    })),
    {
      email: customer.defaultEmailAddress?.emailAddress ?? "",
      tags: customer.tags,
      orders: Number(customer.numberOfOrders) || 0,
      purchased: Array.isArray(purchased) ? purchased.map(String) : [],
      companies: customer.companyContactProfiles.map((p: { company: { id: string; name: string } }) => ({
        id: legacyId(p.company.id),
        name: p.company.name.toLowerCase(),
      })),
    },
    storeClock(timeZone),
  );
  return cors(Response.json({ areas }));
};

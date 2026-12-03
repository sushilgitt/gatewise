import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { clientIp, findCondition, ipMatches, issueToken, json, recordUnlock, shopForProxy } from "../lib/proxy.server";

// IP unlocks are short-lived by default, so access ends soon after leaving the network.
const IP_DEFAULT_MINUTES = 24 * 60;

// POST /apps/gatewise/ip  { uids: [...] } -> { ok, tokens: [...] }
// Issues a token for each IP condition the shopper's address satisfies.
export const action = async ({ request }: ActionFunctionArgs) => {
  await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  const shop = await shopForProxy(url.searchParams.get("shop"));
  if (!shop) return json({ ok: false, error: "unavailable" }, 404);

  const body = (await request.json().catch(() => ({}))) as { uids?: unknown };
  const uids = Array.isArray(body.uids) ? [...new Set(body.uids.map(String))].slice(0, 20) : [];
  const ip = clientIp(request);
  const tokens: string[] = [];

  for (const uid of ip ? uids : []) {
    const condition = await findCondition(shop.id, { uid });
    if (condition?.type !== "ip" || !condition.p.values.some((rule) => ipMatches(ip, rule))) continue;
    tokens.push(issueToken(shop.hmacSecret!, condition, IP_DEFAULT_MINUTES));
    await recordUnlock({
      shopId: shop.id,
      gateId: condition.gateId,
      conditionUid: condition.p.uid,
      kind: "ip",
      value: ip,
      customerId: url.searchParams.get("logged_in_customer_id"),
    });
  }

  return json({ ok: true, tokens });
};

export const loader = () => json({ ok: false }, 405);

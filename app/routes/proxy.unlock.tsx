import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import {
  clientIp,
  findCondition,
  isRateLimited,
  issueToken,
  json,
  matchPasscode,
  recordFailure,
  recordUnlock,
  shopForProxy,
} from "../lib/proxy.server";

// POST /apps/gatewise/unlock  { uid, value? } -> { ok, token?, redirect?, error? }
// Unlocks passcode and confirm conditions.
export const action = async ({ request }: ActionFunctionArgs) => {
  await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  const shop = await shopForProxy(url.searchParams.get("shop"));
  if (!shop) return json({ ok: false, error: "unavailable" }, 404);

  const body = (await request.json().catch(() => ({}))) as { uid?: unknown; value?: unknown };
  const condition = typeof body.uid === "string" ? await findCondition(shop.id, { uid: body.uid }) : null;
  if (!condition || !["passcode", "confirm"].includes(condition.type)) {
    return json({ ok: false, error: "unknown" }, 404);
  }

  let redirect: string | null = null;
  let value: string | null = null;

  if (condition.type === "passcode") {
    const limitKey = `${shop.id}:${clientIp(request)}`;
    if (isRateLimited(limitKey)) return json({ ok: false, error: "rate_limited" }, 429);
    const entered = String(body.value ?? "").slice(0, 200);
    const match = await matchPasscode(shop.id, condition, entered);
    if (!match) {
      recordFailure(limitKey);
      return json({ ok: false, error: "wrong" });
    }
    redirect = match.redirect;
    value = entered.trim();
  }

  await recordUnlock({
    shopId: shop.id,
    gateId: condition.gateId,
    conditionUid: condition.p.uid,
    kind: condition.type,
    value,
    customerId: url.searchParams.get("logged_in_customer_id"),
  });

  return json({ ok: true, token: issueToken(shop.hmacSecret!, condition), redirect });
};

export const loader = () => json({ ok: false }, 405);

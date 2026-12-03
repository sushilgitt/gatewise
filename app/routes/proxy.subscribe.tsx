import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import {
  clientIp,
  findCondition,
  isRateLimited,
  issueToken,
  json,
  recordFailure,
  recordUnlock,
  shopForProxy,
} from "../lib/proxy.server";
import { subscribe } from "../lib/integrations.server";
import { EMAIL } from "../lib/gates";

// POST /apps/gatewise/subscribe  { uid, email } -> { ok, token? }
// Newsletter conditions: subscribe the visitor to the merchant's list, then unlock.
export const action = async ({ request }: ActionFunctionArgs) => {
  await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  const shop = await shopForProxy(url.searchParams.get("shop"));
  if (!shop) return json({ ok: false, error: "unavailable" }, 404);

  const body = (await request.json().catch(() => ({}))) as { uid?: string; email?: string };
  const condition = body.uid ? await findCondition(shop.id, { uid: String(body.uid) }) : null;
  if (condition?.type !== "newsletter" || !condition.p.audience || !condition.p.provider) {
    return json({ ok: false, error: "unknown" }, 404);
  }

  const email = String(body.email ?? "").trim().toLowerCase().slice(0, 254);
  if (!EMAIL.test(email)) return json({ ok: false, error: "invalid_email" });

  // Keeps one address from flooding the merchant's list: every attempt counts.
  const limitKey = `subscribe:${shop.id}:${clientIp(request)}`;
  if (isRateLimited(limitKey)) return json({ ok: false, error: "rate_limited" }, 429);
  recordFailure(limitKey);

  try {
    await subscribe(shop.id, condition.p.provider, condition.p.audience, email);
  } catch (e) {
    console.error(`Newsletter subscribe failed for ${shop.domain}:`, e);
    return json({ ok: false, error: "provider" }, 502);
  }

  // The email lives with the merchant's email provider; the unlock log only records that it happened.
  await recordUnlock({
    shopId: shop.id,
    gateId: condition.gateId,
    conditionUid: condition.p.uid,
    kind: "newsletter",
    customerId: url.searchParams.get("logged_in_customer_id"),
  });
  return json({ ok: true, token: issueToken(shop.hmacSecret!, condition) });
};

export const loader = () => json({ ok: false }, 405);

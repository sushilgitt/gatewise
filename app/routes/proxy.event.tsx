import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { clientIp, isRateLimited, json, recordFailure, shopForProxy } from "../lib/proxy.server";
import { parseBeacon } from "../lib/analytics";

// POST /apps/gatewise/event  { ids: [gateId, ...] }
// Counts denied browsing sessions per gate per day for Analytics. The storefront
// sends at most one beacon per gate per session; no visitor data is stored.
export const action = async ({ request }: ActionFunctionArgs) => {
  await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  const shop = await shopForProxy(url.searchParams.get("shop"));
  if (!shop) return json({ ok: false }, 404);

  // Caps one visitor at 10 beacons per 10 minutes.
  const limitKey = `event:${shop.id}:${clientIp(request)}`;
  if (isRateLimited(limitKey)) return json({ ok: false }, 429);
  recordFailure(limitKey);

  // sendBeacon posts text/plain, so parse the body ourselves.
  const ids = parseBeacon(await request.text());
  if (!ids) return json({ ok: false }, 400);

  const owned = await prisma.gate.findMany({ where: { shopId: shop.id, id: { in: ids } }, select: { id: true } });
  const day = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  for (const { id } of owned) {
    await prisma.gateStat.upsert({
      where: { shopId_gateId_day: { shopId: shop.id, gateId: id, day } },
      update: { denied: { increment: 1 } },
      create: { shopId: shop.id, gateId: id, day, denied: 1 },
    });
  }
  return json({ ok: true });
};

export const loader = () => json({ ok: false }, 405);

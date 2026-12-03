import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { ensureShop } from "../models/shop.server";

const PAGE_SIZE = 50;
const KIND_LABELS: Record<string, string> = {
  passcode: "Passcode",
  secret_link: "Secret link",
  confirm: "Confirmed prompt",
  ip: "IP address",
  newsletter: "Newsletter signup",
  klaviyo_member: "Klaviyo membership",
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShop(session.shop);
  const url = new URL(request.url);
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [events, total, byKind, gates] = await Promise.all([
    prisma.unlockEvent.findMany({
      where: { shopId: shop.id },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.unlockEvent.count({ where: { shopId: shop.id } }),
    prisma.unlockEvent.groupBy({
      by: ["kind"],
      where: { shopId: shop.id, createdAt: { gte: since } },
      _count: { _all: true },
    }),
    prisma.gate.findMany({ where: { shopId: shop.id }, select: { id: true, name: true } }),
  ]);
  const gateNames = new Map(gates.map((g) => [g.id, g.name]));
  const store = session.shop.replace(".myshopify.com", "");

  return {
    page,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    summary: byKind.map((k) => ({ kind: KIND_LABELS[k.kind] ?? k.kind, count: k._count._all })),
    events: events.map((e) => ({
      id: e.id,
      at: e.createdAt.toISOString(),
      gate: (e.gateId && gateNames.get(e.gateId)) || "Deleted gate",
      gateId: e.gateId && gateNames.has(e.gateId) ? e.gateId : null,
      kind: KIND_LABELS[e.kind] ?? e.kind,
      value: e.value,
      customerUrl: e.customerId ? `https://admin.shopify.com/store/${store}/customers/${e.customerId}` : null,
    })),
  };
};

export default function Unlocks() {
  const { page, pages, summary, events } = useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();

  return (
    <s-page heading="Unlock log">
      <s-section heading="Last 30 days">
        {summary.length === 0 ? (
          <s-paragraph color="subdued">No unlocks yet.</s-paragraph>
        ) : (
          <s-stack direction="inline" gap="large">
            {summary.map((s) => (
              <s-stack key={s.kind} gap="small-200">
                <s-text color="subdued">{s.kind}</s-text>
                <s-heading>{s.count.toLocaleString()}</s-heading>
              </s-stack>
            ))}
          </s-stack>
        )}
      </s-section>

      {events.length > 0 && (
        <s-section padding="none">
          <s-table
            paginate={pages > 1}
            hasPreviousPage={page > 1}
            hasNextPage={page < pages}
            onPreviousPage={() => setSearchParams({ page: String(page - 1) })}
            onNextPage={() => setSearchParams({ page: String(page + 1) })}
          >
            <s-table-header-row>
              <s-table-header listSlot="primary">Gate</s-table-header>
              <s-table-header>How</s-table-header>
              <s-table-header>Value</s-table-header>
              <s-table-header>Customer</s-table-header>
              <s-table-header listSlot="secondary">When</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {events.map((e) => (
                <s-table-row key={e.id}>
                  <s-table-cell>
                    {e.gateId ? <s-link href={`/app/gates/${e.gateId}`}>{e.gate}</s-link> : e.gate}
                  </s-table-cell>
                  <s-table-cell>{e.kind}</s-table-cell>
                  <s-table-cell>{e.value ?? "—"}</s-table-cell>
                  <s-table-cell>
                    {e.customerUrl ? (
                      <s-link href={e.customerUrl} target="_blank">
                        View customer
                      </s-link>
                    ) : (
                      "Guest"
                    )}
                  </s-table-cell>
                  <s-table-cell>{new Date(e.at).toLocaleString()}</s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        </s-section>
      )}
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

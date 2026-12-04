import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { ensureShop } from "../models/shop.server";
import { parseRange, rangeStart, RANGES, summarize, UNLOCK_KIND_LABELS } from "../lib/analytics";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShop(session.shop);
  const days = parseRange(new URL(request.url).searchParams.get("days"));
  const since = rangeStart(days);

  const [stats, unlocks, gates] = await Promise.all([
    prisma.gateStat.findMany({
      where: { shopId: shop.id, day: { gte: since } },
      select: { gateId: true, day: true, denied: true },
    }),
    prisma.unlockEvent.findMany({
      where: { shopId: shop.id, createdAt: { gte: since } },
      select: { gateId: true, kind: true, createdAt: true },
    }),
    prisma.gate.findMany({ where: { shopId: shop.id }, select: { id: true, name: true } }),
  ]);
  return { days, summary: summarize({ stats, unlocks, gates, days }) };
};

const percent = (rate: number | null) => (rate === null ? "—" : `${Math.round(rate * 100)}%`);

export default function Analytics() {
  const { days, summary } = useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();
  const active = summary.daily.filter((d) => d.denied || d.unlocks).reverse();

  return (
    <s-page heading="Analytics">
      <s-section>
        <s-stack gap="base">
          <s-select
            label="Period"
            value={String(days)}
            onChange={(e) => setSearchParams({ days: e.currentTarget.value })}
          >
            {RANGES.map((r) => (
              <s-option key={r} value={String(r)}>
                Last {r} days
              </s-option>
            ))}
          </s-select>
          <s-grid gridTemplateColumns="repeat(3, 1fr)" gap="base">
            <s-stack gap="small-200">
              <s-text color="subdued">Denied visits</s-text>
              <s-heading>{summary.totals.denied.toLocaleString()}</s-heading>
            </s-stack>
            <s-stack gap="small-200">
              <s-text color="subdued">Unlocks</s-text>
              <s-heading>{summary.totals.unlocks.toLocaleString()}</s-heading>
            </s-stack>
            <s-stack gap="small-200">
              <s-text color="subdued">Unlock rate</s-text>
              <s-heading>{percent(summary.totals.rate)}</s-heading>
            </s-stack>
          </s-grid>
          <s-paragraph color="subdued">
            A denied visit is one browsing session that reached a gated page without access, counted
            once per gate. Unlocks are passcodes, secret links, prompts, IP, newsletter and membership
            checks that let a visitor in. Days are in UTC.
          </s-paragraph>
        </s-stack>
      </s-section>

      {summary.byGate.length === 0 ? (
        <s-section>
          <s-paragraph color="subdued">
            No activity in this period yet. Denied visits are counted once the app embed is on.
          </s-paragraph>
        </s-section>
      ) : (
        <>
          <s-section heading="By gate" padding="none">
            <s-table>
              <s-table-header-row>
                <s-table-header listSlot="primary">Gate</s-table-header>
                <s-table-header format="numeric">Denied visits</s-table-header>
                <s-table-header format="numeric">Unlocks</s-table-header>
                <s-table-header format="numeric" listSlot="secondary">Unlock rate</s-table-header>
              </s-table-header-row>
              <s-table-body>
                {summary.byGate.map((g) => (
                  <s-table-row key={g.id}>
                    <s-table-cell>
                      {g.name === "Deleted gate" ? g.name : <s-link href={`/app/gates/${g.id}`}>{g.name}</s-link>}
                    </s-table-cell>
                    <s-table-cell>{g.denied.toLocaleString()}</s-table-cell>
                    <s-table-cell>{g.unlocks.toLocaleString()}</s-table-cell>
                    <s-table-cell>{percent(g.rate)}</s-table-cell>
                  </s-table-row>
                ))}
              </s-table-body>
            </s-table>
          </s-section>

          {summary.byKind.length > 0 && (
            <s-section heading="Unlocks by method">
              <s-stack direction="inline" gap="large">
                {summary.byKind.map((k) => (
                  <s-stack key={k.kind} gap="small-200">
                    <s-text color="subdued">{UNLOCK_KIND_LABELS[k.kind] ?? k.kind}</s-text>
                    <s-heading>{k.count.toLocaleString()}</s-heading>
                  </s-stack>
                ))}
              </s-stack>
            </s-section>
          )}

          <s-section heading="By day" padding="none">
            <s-table>
              <s-table-header-row>
                <s-table-header listSlot="primary">Day</s-table-header>
                <s-table-header format="numeric">Denied visits</s-table-header>
                <s-table-header format="numeric" listSlot="secondary">Unlocks</s-table-header>
              </s-table-header-row>
              <s-table-body>
                {active.map((d) => (
                  <s-table-row key={d.day}>
                    <s-table-cell>{d.day}</s-table-cell>
                    <s-table-cell>{d.denied.toLocaleString()}</s-table-cell>
                    <s-table-cell>{d.unlocks.toLocaleString()}</s-table-cell>
                  </s-table-row>
                ))}
              </s-table-body>
            </s-table>
          </s-section>
        </>
      )}
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

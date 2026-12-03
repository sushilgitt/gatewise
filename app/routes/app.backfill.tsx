import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { applyBackfill, currentBackfill, startPurchaseBackfill } from "../lib/customers.server";

// Resource route behind Settings > Purchase history: start, poll and apply the bulk backfill.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  try {
    return { operation: await currentBackfill(admin.graphql), error: null };
  } catch (e) {
    return { operation: null, error: e instanceof Error ? e.message : String(e) };
  }
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const { intent } = (await request.json()) as { intent: "start" | "apply" };
  try {
    if (intent === "start") {
      await startPurchaseBackfill(admin.graphql);
      return { ok: true, message: "Purchase history sync started" };
    }
    const op = await currentBackfill(admin.graphql);
    if (op?.status !== "COMPLETED") return { ok: false, message: "The sync hasn't finished yet." };
    const customers = op.url ? await applyBackfill(admin.graphql, op.url) : 0;
    return { ok: true, message: `Purchase history saved for ${customers} customer${customers === 1 ? "" : "s"}` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
};

import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ensureShop } from "../models/shop.server";
import { syncShop } from "../lib/compile.server";
import { updateSettings } from "../lib/customers.server";
import { getSettings, type PaymentRule } from "../lib/settings";
import { splitList } from "../lib/gates";
import { adminWithFeature } from "../lib/billing.server";

type Draft = { methods: string; when: PaymentRule["when"]; tags: string };

const toDraft = (r: PaymentRule): Draft => ({ methods: r.methods.join(", "), when: r.when, tags: r.tags.join(", ") });
const fromDraft = (d: Draft): PaymentRule => ({ methods: splitList(d.methods), when: d.when, tags: splitList(d.tags) });

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await adminWithFeature(request, "payments");
  const shop = await ensureShop(session.shop);
  return { rules: getSettings(shop.settings).paymentRules };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await adminWithFeature(request, "payments");
  const body = (await request.json()) as { rules: PaymentRule[] };
  const incomplete = body.rules.filter((r) => !r.methods.length || !r.tags.length).length;
  if (incomplete) {
    return { ok: false as const, error: "Every rule needs at least one payment method and one tag." };
  }
  await updateSettings(session.shop, { paymentRules: body.rules });
  const sync = await syncShop(admin.graphql, session.shop);
  return { ok: true as const, syncError: sync.syncError };
};

export default function PaymentRules() {
  const { rules } = useLoaderData<typeof loader>();
  const [drafts, setDrafts] = useState<Draft[]>(rules.map(toDraft));
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();

  useEffect(() => {
    if (fetcher.data?.ok) {
      shopify.toast.show(fetcher.data.syncError ? "Saved, but sync had problems. See Home." : "Payment rules saved", {
        isError: Boolean(fetcher.data.syncError),
      });
    }
  }, [fetcher.data, shopify]);

  const update = (i: number, patch: Partial<Draft>) =>
    setDrafts((list) => list.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  return (
    <s-page heading="Payment rules" inlineSize="base">
      <s-button
        slot="primary-action"
        variant="primary"
        loading={fetcher.state !== "idle"}
        onClick={() =>
          fetcher.submit({ rules: drafts.map(fromDraft) } as never, { method: "post", encType: "application/json" })
        }
      >
        Save
      </s-button>

      {fetcher.data && !fetcher.data.ok && (
        <s-banner tone="critical" heading="Couldn't save">
          {fetcher.data.error}
        </s-banner>
      )}

      <s-section>
        <s-stack gap="base">
          <s-paragraph color="subdued">
            Hide payment methods at checkout based on customer tags. For example, offer &quot;Pay by
            invoice&quot; only to customers tagged wholesale. Guests have no tags.
          </s-paragraph>

          {drafts.map((d, i) => (
            <s-box key={i} padding="base" border="base" borderRadius="base">
              <s-stack gap="small">
                <s-text-field
                  label="Hide payment methods whose name contains"
                  value={d.methods}
                  placeholder="invoice, cash on delivery"
                  details="Comma-separated, not case-sensitive. Matches the names shown at checkout."
                  onInput={(e) => update(i, { methods: e.currentTarget.value })}
                />
                <s-select
                  label="When the customer"
                  value={d.when}
                  onChange={(e) => update(i, { when: e.currentTarget.value as PaymentRule["when"] })}
                >
                  <s-option value="missing_tag">does not have any of these tags</s-option>
                  <s-option value="has_tag">has any of these tags</s-option>
                </s-select>
                <s-text-field
                  label="Tags"
                  value={d.tags}
                  placeholder="wholesale"
                  onInput={(e) => update(i, { tags: e.currentTarget.value })}
                />
                <s-stack direction="inline">
                  <s-button
                    variant="tertiary"
                    tone="critical"
                    onClick={() => setDrafts((list) => list.filter((_, j) => j !== i))}
                  >
                    Remove rule
                  </s-button>
                </s-stack>
              </s-stack>
            </s-box>
          ))}

          <s-stack direction="inline">
            <s-button onClick={() => setDrafts((list) => [...list, { methods: "", when: "missing_tag", tags: "" }])}>
              Add rule
            </s-button>
          </s-stack>
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

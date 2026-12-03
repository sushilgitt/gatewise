import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { ensureShop } from "../models/shop.server";
import { syncShop } from "../lib/compile.server";
import type { loader as backfillLoader, action as backfillAction } from "./app.backfill";
import { DEFAULT_SETTINGS, MESSAGE_FIELDS, getSettings, type Messages, type ShopSettings } from "../lib/settings";

type Locale = { locale: string; name: string; primary: boolean };

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = await ensureShop(session.shop);
  const locales = await admin
    .graphql(`#graphql
      query GatewiseLocales { shopLocales(published: true) { locale name primary } }`)
    .then((r) => r.json())
    .then((j) => (j.data?.shopLocales ?? []) as Locale[])
    .catch(() => [] as Locale[]);
  return { settings: getSettings(shop.settings), locales };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = await ensureShop(session.shop);
  const body = (await request.json()) as Pick<ShopSettings, "messages" | "translations">;
  const settings = getSettings({ ...getSettings(shop.settings), ...body });
  await prisma.shop.update({ where: { id: shop.id }, data: { settings: settings as object } });
  return syncShop(admin.graphql, session.shop);
};

function MessageFields({
  values,
  placeholders,
  onChange,
}: {
  values: Partial<Messages>;
  placeholders: Messages;
  onChange: (key: keyof Messages, value: string) => void;
}) {
  return (
    <s-stack gap="base">
      {MESSAGE_FIELDS.map((f) =>
        f.multiline ? (
          <s-text-area
            key={f.key}
            label={f.label}
            rows={2}
            value={values[f.key] ?? ""}
            placeholder={placeholders[f.key]}
            details={f.help}
            onInput={(e) => onChange(f.key, e.currentTarget.value)}
          />
        ) : (
          <s-text-field
            key={f.key}
            label={f.label}
            value={values[f.key] ?? ""}
            placeholder={placeholders[f.key]}
            details={f.help}
            onInput={(e) => onChange(f.key, e.currentTarget.value)}
          />
        ),
      )}
    </s-stack>
  );
}

function PurchaseHistory() {
  const status = useFetcher<typeof backfillLoader>();
  const run = useFetcher<typeof backfillAction>();
  const shopify = useAppBridge();
  const op = status.data?.operation;
  const running = op?.status === "CREATED" || op?.status === "RUNNING";

  useEffect(() => {
    if (status.state === "idle" && !status.data) status.load("/app/backfill");
  }, [status]);
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => status.load("/app/backfill"), 3000);
    return () => clearTimeout(timer);
  }, [running, status]);
  useEffect(() => {
    if (!run.data) return;
    shopify.toast.show(run.data.message, { isError: !run.data.ok });
    status.load("/app/backfill");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.data, shopify]);

  const submit = (intent: "start" | "apply") =>
    run.submit({ intent } as never, { method: "post", action: "/app/backfill", encType: "application/json" });

  return (
    <s-section heading="Purchase history">
      <s-stack gap="base">
        <s-paragraph color="subdued">
          &quot;Customer has bought a product&quot; uses each customer&apos;s purchase history. New orders
          are added automatically; import past orders once after installing.
        </s-paragraph>
        {status.data?.error && <s-banner tone="warning">{status.data.error}</s-banner>}
        {op && (
          <s-paragraph>
            Last sync: {op.status.toLowerCase()}
            {op.completedAt ? ` on ${new Date(op.completedAt).toLocaleString()}` : ""} ({op.objectCount} records)
            {op.errorCode ? ` - ${op.errorCode}` : ""}
          </s-paragraph>
        )}
        <s-stack direction="inline" gap="small">
          <s-button loading={run.state !== "idle" || running} onClick={() => submit("start")}>
            Import past orders
          </s-button>
          {op?.status === "COMPLETED" && op.url && (
            <s-button variant="primary" loading={run.state !== "idle"} onClick={() => submit("apply")}>
              Save imported history
            </s-button>
          )}
        </s-stack>
      </s-stack>
    </s-section>
  );
}

export default function Settings() {
  const { settings, locales } = useLoaderData<typeof loader>();
  const [messages, setMessages] = useState<Messages>(settings.messages);
  const [translations, setTranslations] = useState(settings.translations);
  const others = locales.filter((l) => !l.primary);
  const [locale, setLocale] = useState(others[0]?.locale.toLowerCase() ?? "");
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();

  useEffect(() => {
    if (fetcher.data?.ok) shopify.toast.show("Settings saved");
    else if (fetcher.data) shopify.toast.show("Saved, but sync had problems. See Home.", { isError: true });
  }, [fetcher.data, shopify]);

  const save = () =>
    fetcher.submit({ messages, translations } as never, { method: "post", encType: "application/json" });

  return (
    <s-page heading="Settings" inlineSize="base">
      <s-button slot="primary-action" variant="primary" loading={fetcher.state !== "idle"} onClick={save}>
        Save
      </s-button>

      <s-section heading="Storefront messages">
        <MessageFields
          values={messages}
          placeholders={DEFAULT_SETTINGS.messages}
          onChange={(key, value) => setMessages((m) => ({ ...m, [key]: value }))}
        />
      </s-section>

      <s-section heading="Translations">
        {others.length === 0 ? (
          <s-paragraph color="subdued">
            Your store publishes one language. Add languages under Settings › Languages to translate
            these messages.
          </s-paragraph>
        ) : (
          <s-stack gap="base">
            <s-select label="Language" value={locale} onChange={(e) => setLocale(e.currentTarget.value)}>
              {others.map((l) => (
                <s-option key={l.locale} value={l.locale.toLowerCase()}>
                  {l.name}
                  {translations[l.locale.toLowerCase()] ? " (translated)" : ""}
                </s-option>
              ))}
            </s-select>
            <s-paragraph color="subdued">Leave a field empty to show the default message.</s-paragraph>
            <MessageFields
              key={locale}
              values={translations[locale] ?? {}}
              placeholders={messages}
              onChange={(key, value) =>
                setTranslations((t) => ({ ...t, [locale]: { ...(t[locale] ?? {}), [key]: value } }))
              }
            />
          </s-stack>
        )}
      </s-section>
      <PurchaseHistory />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

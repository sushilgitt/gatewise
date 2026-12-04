import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import prisma from "../db.server";
import { ensureShop } from "../models/shop.server";
import { listGates } from "../models/gate.server";
import { syncShop } from "../lib/compile.server";
import { splitList } from "../lib/gates";
import { installSecure, previewSecure, uninstallSecure, type SecureReport } from "../lib/secure/install.server";
import { adminWithFeature } from "../lib/billing.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await adminWithFeature(request, "secure");
  const shop = await ensureShop(session.shop);
  return {
    enabled: shop.secureEnabled,
    excluded: (shop.secureExcluded ?? []) as string[],
    report: (shop.secureReport ?? {}) as SecureReport,
  };
};

type Body = { intent: "exclude" | "preview" | "install" | "uninstall"; files?: string };

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await adminWithFeature(request, "secure");
  const shop = await ensureShop(session.shop);
  const body = (await request.json()) as Body;

  switch (body.intent) {
    case "exclude": {
      const files = splitList(String(body.files ?? "")).filter((f) => /^[\w./-]+\.liquid$/.test(f));
      await prisma.shop.update({ where: { id: shop.id }, data: { secureExcluded: files } });
      return { ok: true, message: shop.secureEnabled ? "Saved. Reinstall to apply." : "Excluded files saved" };
    }
    case "preview": {
      const report = await previewSecure(admin.graphql, shop, await listGates(shop.id));
      return { ok: !report.error, message: report.error ?? "Preview ready" };
    }
    case "install": {
      const report = await installSecure(admin.graphql, shop, await listGates(shop.id));
      if (report.error) return { ok: false, message: report.error };
      // Writes the shop-metafield copy of the config that theme code reads.
      await syncShop(admin.graphql, session.shop);
      return { ok: true, message: `Secure mode is on for ${report.themeName ?? "your theme"}` };
    }
    case "uninstall": {
      const result = await uninstallSecure(admin.graphql, shop);
      return result.ok
        ? { ok: true, message: "Secure mode removed and theme files restored" }
        : { ok: false, message: result.error };
    }
  }
  return { ok: false, message: "Unknown action" };
};

export default function SecureMode() {
  const { enabled, excluded, report } = useLoaderData<typeof loader>();
  const [excludedText, setExcludedText] = useState(excluded.join("\n"));
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.data) shopify.toast.show(fetcher.data.message, { isError: !fetcher.data.ok });
  }, [fetcher.data, shopify]);

  const submit = (body: Body) => fetcher.submit(body as never, { method: "post", encType: "application/json" });

  return (
    <s-page heading="Secure mode" inlineSize="base">
      <s-badge slot="title-metadata" tone={enabled ? "success" : "neutral"}>
        {enabled ? "On" : "Off"}
      </s-badge>

      <s-section>
        <s-stack gap="base">
          <s-paragraph>
            By default Gatewise hides gated content in the browser: the page still contains it, and
            checkout protection stops anyone buying what they can&apos;t access. Secure mode adds Gatewise
            to your published theme so gated pages, and gated items in product lists, search and menus,
            are never sent to visitors without access. It also runs custom Liquid gates and conditions.
          </s-paragraph>
          <s-unordered-list>
            <s-list-item>
              Only Gatewise&apos;s own marked code is added; turning secure mode off restores your files exactly.
            </s-list-item>
            <s-list-item>Publishing another theme moves secure mode to it automatically.</s-list-item>
            <s-list-item>
              Product data stays readable at /products/handle.js and .json and through other sales
              channels. Checkout protection still blocks purchases.
            </s-list-item>
          </s-unordered-list>
        </s-stack>
      </s-section>

      {report.needsExemption && (
        <s-banner tone="warning" heading="Waiting for Shopify approval">
          Shopify only lets approved apps edit theme files. Until Gatewise has that permission, secure
          mode can&apos;t be turned on. Your gates keep working in the browser, with checkout protection.
        </s-banner>
      )}
      {report.error && !report.needsExemption && (
        <s-banner tone="critical" heading="Last attempt failed">
          {report.error}
        </s-banner>
      )}

      <s-section heading={report.dryRun ? "Preview" : "Theme changes"}>
        <s-stack gap="base">
          {report.edited?.length ? (
            <s-stack gap="small">
              <s-paragraph>
                {report.dryRun ? "Turning on secure mode would change" : "Secure mode changed"}{" "}
                {report.edited.length} files in {report.themeName ?? "your theme"} and filter{" "}
                {report.loops ?? 0} product, search and menu loops.
              </s-paragraph>
              <s-unordered-list>
                {report.edited.map((f) => (
                  <s-list-item key={f}>{f}</s-list-item>
                ))}
              </s-unordered-list>
              {report.at && <s-paragraph color="subdued">{new Date(report.at).toLocaleString()}</s-paragraph>}
            </s-stack>
          ) : (
            <s-paragraph color="subdued">Preview the changes to see what secure mode would do to your theme.</s-paragraph>
          )}
          {!!report.warnings?.length && (
            <s-banner tone="warning" heading="Check these">
              <s-unordered-list>
                {report.warnings.map((w) => (
                  <s-list-item key={w}>{w}</s-list-item>
                ))}
              </s-unordered-list>
            </s-banner>
          )}
          <s-stack direction="inline" gap="small">
            <s-button disabled={busy} onClick={() => submit({ intent: "preview" })}>
              Preview changes
            </s-button>
            <s-button variant="primary" loading={busy} onClick={() => submit({ intent: "install" })}>
              {enabled ? "Repair / reinstall" : "Turn on secure mode"}
            </s-button>
            {enabled && (
              <s-button
                tone="critical"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Remove Gatewise from your theme? Gates fall back to browser mode.")) {
                    submit({ intent: "uninstall" });
                  }
                }}
              >
                Turn off and restore theme
              </s-button>
            )}
          </s-stack>
        </s-stack>
      </s-section>

      <s-section heading="Excluded theme files">
        <s-stack gap="base">
          <s-text-area
            label="Don't modify these files"
            rows={4}
            value={excludedText}
            placeholder="sections/main-collection-product-grid.liquid"
            details="One per line. Use this if a section breaks after secure mode is installed."
            onInput={(e) => setExcludedText(e.currentTarget.value)}
          />
          <s-stack direction="inline">
            <s-button disabled={busy} onClick={() => submit({ intent: "exclude", files: excludedText })}>
              Save excluded files
            </s-button>
          </s-stack>
        </s-stack>
      </s-section>

      <s-section slot="aside" heading="For theme developers">
        <s-paragraph>
          With secure mode on, render <s-text type="strong">gatewise-access</s-text> with a gate ID to
          check access in your own Liquid. It outputs 1 when the visitor passes the gate.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

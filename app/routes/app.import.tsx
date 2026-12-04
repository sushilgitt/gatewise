import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData, useRevalidator } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import prisma from "../db.server";
import { ensureShop } from "../models/shop.server";
import { adminWithFeature } from "../lib/billing.server";
import { MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, parseCustomerCsv } from "../lib/import";
import { resumeStalled, startImport } from "../lib/import.server";
import { splitList } from "../lib/gates";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await adminWithFeature(request, "import");
  const shop = await ensureShop(session.shop);
  await resumeStalled(shop.id);
  const jobs = await prisma.importJob.findMany({
    where: { shopId: shop.id },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { id: true, status: true, total: true, processed: true, imported: true, errors: true, createdAt: true },
  });
  return {
    jobs: jobs.map((j) => ({ ...j, errors: (j.errors ?? []) as string[], createdAt: j.createdAt.toISOString() })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await adminWithFeature(request, "import");
  const shop = await ensureShop(session.shop);
  const body = (await request.json()) as { csv?: string; tags?: string };
  const csv = String(body.csv ?? "");
  if (!csv.trim()) return { ok: false as const, message: "Choose a CSV file." };
  if (csv.length > MAX_IMPORT_BYTES) return { ok: false as const, message: "The file is larger than 2 MB." };

  const running = await prisma.importJob.count({ where: { shopId: shop.id, status: { in: ["queued", "running"] } } });
  if (running) return { ok: false as const, message: "An import is already running. Wait for it to finish." };

  const parsed = parseCustomerCsv(csv, splitList(String(body.tags ?? "")));
  if (parsed.error) return { ok: false as const, message: parsed.error };
  if (!parsed.rows.length) return { ok: false as const, message: "No valid email addresses found." };

  await startImport(shop.id, parsed.rows);
  const notes = [
    parsed.invalid.length && `${parsed.invalid.length} invalid email${parsed.invalid.length === 1 ? "" : "s"} skipped`,
    parsed.duplicates && `${parsed.duplicates} duplicate${parsed.duplicates === 1 ? "" : "s"} skipped`,
    parsed.truncated && `only the first ${MAX_IMPORT_ROWS.toLocaleString()} rows are imported`,
  ].filter(Boolean);
  return {
    ok: true as const,
    message: `Importing ${parsed.rows.length.toLocaleString()} customers${notes.length ? ` (${notes.join(", ")})` : ""}.`,
  };
};

const TONES = { done: "success", failed: "critical", running: "info", queued: "info" } as const;

export default function Import() {
  const { jobs } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();
  const revalidator = useRevalidator();
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [tags, setTags] = useState("");
  const active = jobs.some((j) => j.status === "queued" || j.status === "running");

  useEffect(() => {
    if (!fetcher.data) return;
    shopify.toast.show(fetcher.data.message, { isError: !fetcher.data.ok });
    if (fetcher.data.ok) {
      setCsv("");
      setFileName("");
    }
  }, [fetcher.data, shopify]);

  // Refresh progress while an import runs.
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => revalidator.revalidate(), 3000);
    return () => clearInterval(timer);
  }, [active, revalidator]);

  return (
    <s-page heading="Import customers">
      <s-section>
        <s-stack gap="base">
          <s-paragraph>
            Upload a CSV with an <s-text type="strong">email</s-text> column and optional{" "}
            <s-text type="strong">tags</s-text>, <s-text type="strong">first_name</s-text> and{" "}
            <s-text type="strong">last_name</s-text> columns. Shopify&apos;s own customer export works.
            New customers are created; existing customers keep their details and other tags, and get
            yours added, so &quot;Customer has a tag&quot; conditions work for them right away.
          </s-paragraph>
          <s-drop-zone
            label="Customer CSV"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0];
              if (!file) return;
              setCsv(await file.text());
              setFileName(file.name);
            }}
          />
          {fileName && <s-text>Ready to import: {fileName}</s-text>}
          <s-text-field
            label="Also add these tags to everyone"
            value={tags}
            placeholder="wholesale"
            details="Comma-separated."
            onInput={(e) => setTags(e.currentTarget.value)}
          />
          <s-stack direction="inline">
            <s-button
              variant="primary"
              disabled={!csv || active}
              loading={fetcher.state !== "idle"}
              onClick={() => fetcher.submit({ csv, tags }, { method: "post", encType: "application/json" })}
            >
              Import
            </s-button>
          </s-stack>
          <s-paragraph color="subdued">
            Up to {MAX_IMPORT_ROWS.toLocaleString()} customers per file. Creating customers needs
            Gatewise&apos;s protected customer data access. Emails are deleted from Gatewise once the
            import finishes.
          </s-paragraph>
        </s-stack>
      </s-section>

      {jobs.length > 0 && (
        <s-section heading="Recent imports" padding="none">
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">Started</s-table-header>
              <s-table-header>Status</s-table-header>
              <s-table-header format="numeric">Progress</s-table-header>
              <s-table-header format="numeric">Created or tagged</s-table-header>
              <s-table-header listSlot="secondary">Problems</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {jobs.map((j) => (
                <s-table-row key={j.id}>
                  <s-table-cell>{new Date(j.createdAt).toLocaleString()}</s-table-cell>
                  <s-table-cell>
                    <s-badge tone={TONES[j.status as keyof typeof TONES] ?? "neutral"}>{j.status}</s-badge>
                  </s-table-cell>
                  <s-table-cell>
                    {j.processed.toLocaleString()} / {j.total.toLocaleString()}
                  </s-table-cell>
                  <s-table-cell>{j.imported.toLocaleString()}</s-table-cell>
                  <s-table-cell>
                    {j.errors.length === 0
                      ? "None"
                      : `${j.errors.length}${j.errors.length >= 100 ? "+" : ""}: ${j.errors[0]}`}
                  </s-table-cell>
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

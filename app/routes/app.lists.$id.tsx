import { useEffect, useMemo, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { redirect, useFetcher, useLoaderData, useNavigate } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import prisma from "../db.server";
import { ensureShop } from "../models/shop.server";
import { deleteInputList, getInputList, saveInputList } from "../models/inputList.server";
import { MAX_LIST_ENTRIES, parseEntries, type ListEntry, type ListKind } from "../lib/lists";
import { syncShop } from "../lib/compile.server";
import { adminWithFeature } from "../lib/billing.server";

const toText = (entries: ListEntry[]) => entries.map((e) => (e.r ? `${e.v} -> ${e.r}` : e.v)).join("\n");

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await adminWithFeature(request, "lists");
  const shop = await ensureShop(session.shop);
  if (params.id === "new") {
    return { isNew: true, listId: null, name: "", kind: "passcode" as ListKind, text: "", usedBy: 0 };
  }
  const list = await getInputList(shop.id, params.id!);
  if (!list) throw new Response("List not found", { status: 404 });
  const usedBy = await prisma.condition.count({
    where: { params: { path: ["listId"], equals: list.id }, rule: { gate: { shopId: shop.id } } },
  });
  return {
    isNew: false,
    listId: list.id,
    name: list.name,
    kind: list.kind as ListKind,
    text: toText((list.entries ?? []) as ListEntry[]),
    usedBy,
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { admin, session } = await adminWithFeature(request, "lists");
  const shop = await ensureShop(session.shop);
  const body = (await request.json()) as { intent: "save" | "delete"; name?: string; kind?: ListKind; text?: string };
  const isNew = params.id === "new";

  if (body.intent === "delete") {
    await deleteInputList(shop.id, params.id!);
    await syncShop(admin.graphql, session.shop);
    return redirect("/app/lists");
  }

  const kind: ListKind = body.kind === "email" ? "email" : "passcode";
  const name = (body.name ?? "").trim();
  if (!name) return { ok: false as const, error: "Give the list a name." };
  const entries = parseEntries(kind, body.text ?? "");

  // A list's kind can't change once conditions use it.
  if (!isNew) {
    const existing = await getInputList(shop.id, params.id!);
    if (!existing) throw new Response("List not found", { status: 404 });
    if (existing.kind !== kind) return { ok: false as const, error: "A list's kind can't be changed." };
  }

  const saved = await saveInputList(shop.id, isNew ? null : params.id!, { name, kind, entries });
  // Email lists are compiled into the storefront config; passcode lists stay on our server.
  const sync = kind === "email" ? await syncShop(admin.graphql, session.shop) : { syncError: null };
  return { ok: true as const, id: saved.id, created: isNew, count: entries.length, syncError: sync.syncError };
};

export default function InputListEditor() {
  const data = useLoaderData<typeof loader>();
  const [name, setName] = useState(data.name);
  const [kind, setKind] = useState<ListKind>(data.kind);
  const [text, setText] = useState(data.text);
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();
  const navigate = useNavigate();

  useEffect(() => {
    setName(data.name);
    setKind(data.kind);
    setText(data.text);
  }, [data.listId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const res = fetcher.data;
    if (!res?.ok) return;
    if (res.syncError) shopify.toast.show("Saved, but sync had problems. See Home.", { isError: true });
    else shopify.toast.show(`Saved ${res.count.toLocaleString()} entries`);
    if (res.created) navigate(`/app/lists/${res.id}`, { replace: true });
  }, [fetcher.data, shopify, navigate]);

  // Rough live count; the server does the real parsing and de-duplication.
  const count = useMemo(() => text.split(/\r?\n/).filter((l) => l.trim()).length, [text]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    const content = await file.text();
    setText((current) => (current.trim() ? `${current.trim()}\n${content}` : content));
  };

  const submit = (intent: "save" | "delete") =>
    fetcher.submit({ intent, name, kind, text } as never, { method: "post", encType: "application/json" });

  return (
    <s-page heading={data.isNew ? "New input list" : data.name} inlineSize="base">
      <s-link slot="breadcrumb-actions" href="/app/lists">
        Input lists
      </s-link>
      <s-button slot="primary-action" variant="primary" loading={fetcher.state !== "idle"} onClick={() => submit("save")}>
        Save
      </s-button>
      {!data.isNew && (
        <s-button
          slot="secondary-actions"
          tone="critical"
          onClick={() => {
            const warning = data.usedBy ? ` ${data.usedBy} condition(s) use it and will lose these values.` : "";
            if (confirm(`Delete "${data.name}"?${warning}`)) submit("delete");
          }}
        >
          Delete
        </s-button>
      )}

      {fetcher.data && !fetcher.data.ok && (
        <s-banner tone="critical" heading="Couldn't save">
          {fetcher.data.error}
        </s-banner>
      )}

      <s-section>
        <s-stack gap="base">
          <s-text-field label="Name" value={name} onInput={(e) => setName(e.currentTarget.value)} />
          <s-select
            label="Kind"
            value={kind}
            disabled={!data.isNew}
            onChange={(e) => setKind(e.currentTarget.value as ListKind)}
          >
            <s-option value="passcode">Passcodes</s-option>
            <s-option value="email">Customer emails</s-option>
          </s-select>
          <s-text-area
            label={kind === "email" ? "Emails" : "Passcodes"}
            rows={12}
            value={text}
            details={
              kind === "email"
                ? `One email per line, up to ${MAX_LIST_ENTRIES.toLocaleString()}. Invalid addresses and duplicates are skipped.`
                : `One passcode per line, up to ${MAX_LIST_ENTRIES.toLocaleString()}. Add " -> /pages/welcome" (or a second CSV column) to redirect after unlocking.`
            }
            onInput={(e) => setText(e.currentTarget.value)}
          />
          <s-stack direction="inline" gap="base" alignItems="center">
            <label>
              <s-text>Add from a CSV or text file: </s-text>
              <input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => upload(e.currentTarget.files?.[0])} />
            </label>
            <s-text color="subdued">{count.toLocaleString()} lines</s-text>
          </s-stack>
        </s-stack>
      </s-section>

      <s-section slot="aside" heading="Using lists">
        <s-paragraph>
          Choose this list in a gate condition under &quot;Also accept a {kind} list&quot;.
        </s-paragraph>
        {kind === "email" ? (
          <s-paragraph color="subdued">
            Email lists are published with your gates so the storefront and checkout can check
            them. Very long lists are only enforced on the storefront; prefer customer tags.
          </s-paragraph>
        ) : (
          <s-paragraph color="subdued">
            Passcodes never leave Gatewise&apos;s servers; visitors&apos; entries are checked
            through your store&apos;s app proxy.
          </s-paragraph>
        )}
        {!data.isNew && (
          <s-paragraph>Used by {data.usedBy} condition{data.usedBy === 1 ? "" : "s"}.</s-paragraph>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

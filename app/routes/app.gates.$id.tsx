import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { redirect, useFetcher, useLoaderData, useNavigate } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { authenticate } from "../shopify.server";
import { ensureShop } from "../models/shop.server";
import { createGate, deleteGate, getGate, toGateInput, updateGate } from "../models/gate.server";
import { listInputLists } from "../models/inputList.server";
import { allAudiences, type Audience } from "../lib/integrations.server";
import { syncShop } from "../lib/compile.server";
import { currentPlan } from "../lib/billing.server";
import { planProblems } from "../lib/plans";
import prisma from "../db.server";
import {
  CONDITION_TYPES,
  CONTENT_TYPES,
  DENIED_ACTIONS,
  NAMED_TYPES,
  PROVIDERS,
  PICKER_TYPES,
  PRODUCT_TYPES,
  PROTECT_MODES,
  SEO_TYPES,
  WEEKDAYS,
  RESOURCE_TYPES,
  STORE_EXCEPTIONS,
  conditionMeta,
  emptyGate,
  newCondition,
  newUid,
  splitList,
  validateGate,
  type ConditionInput,
  type ConditionType,
  type DeniedAction,
  type GateInput,
  type GateResource,
  type Provider,
  type ProtectMode,
  type ResourceType,
} from "../lib/gates";

/** Display title for a resource picker selection ("Product - Variant" for variants). */
function pickedTitle(r: unknown) {
  const item = r as { id: string; title?: string; displayName?: string; product?: { title?: string } };
  if (item.product?.title) return `${item.product.title} - ${item.title ?? ""}`;
  return item.title ?? item.displayName ?? item.id;
}

type ContentOption = { id: string; title: string; handle: string };
type ListOption = { id: string; name: string; kind: "passcode" | "email"; count: number };

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = await ensureShop(session.shop);
  const isNew = params.id === "new";

  let gate: GateInput = emptyGate();
  if (!isNew) {
    const existing = await getGate(shop.id, params.id!);
    if (!existing) throw new Response("Gate not found", { status: 404 });
    gate = toGateInput(existing);
  }

  // Pages, blogs and articles have no App Bridge resource picker, so list them here.
  const res = await admin.graphql(`#graphql
    query GatewiseContent {
      pages(first: 100, sortKey: TITLE) { nodes { id title handle } }
      blogs(first: 50) { nodes { id title handle } }
      articles(first: 100, sortKey: TITLE) { nodes { id title handle } }
      shop { primaryDomain { url } }
    }`);
  const { data } = await res.json();

  return {
    isNew,
    gateId: isNew ? null : params.id!,
    gate,
    secureEnabled: shop.secureEnabled,
    storeUrl: (data?.shop?.primaryDomain?.url as string | undefined) ?? `https://${session.shop}`,
    inputLists: (await listInputLists(shop.id)) as ListOption[],
    audiences: await allAudiences(shop.id),
    content: {
      page: (data?.pages?.nodes ?? []) as ContentOption[],
      blog: (data?.blogs?.nodes ?? []) as ContentOption[],
      article: (data?.articles?.nodes ?? []) as ContentOption[],
    } as Record<string, ContentOption[]>,
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = await ensureShop(session.shop);
  const body = (await request.json()) as { intent: "save" | "delete"; gate?: GateInput };

  if (body.intent === "delete") {
    await deleteGate(shop.id, params.id!);
    await syncShop(admin.graphql, session.shop);
    return redirect("/app/gates");
  }

  const gate = body.gate!;
  const isNew = params.id === "new";
  const plan = await currentPlan(admin.graphql, session.shop);
  const errors = [
    ...validateGate(gate),
    ...planProblems(plan, gate, await prisma.gate.count({ where: { shopId: shop.id } }), isNew),
  ];
  if (errors.length) return { ok: false as const, errors };

  const saved = isNew ? await createGate(shop.id, gate) : await updateGate(shop.id, params.id!, gate);
  const sync = await syncShop(admin.graphql, session.shop);
  return { ok: true as const, id: saved.id, created: isNew, syncError: sync.syncError };
};

/** List picker for newsletter (Klaviyo or Mailchimp lists) and Klaviyo membership (lists and segments). */
function AudienceSelect({
  condition,
  audiences,
  onChange,
}: {
  condition: ConditionInput;
  audiences: Record<Provider, Audience[]>;
  onChange: (c: ConditionInput) => void;
}) {
  const providers: Provider[] = condition.type === "klaviyo_member" ? ["klaviyo"] : ["klaviyo", "mailchimp"];
  const options = providers.flatMap((provider) =>
    audiences[provider]
      .filter((a) => condition.type === "klaviyo_member" || a.kind === "list")
      .map((a) => ({ ...a, provider, value: `${provider}:${a.kind}:${a.id}` })),
  );
  const current = condition.audience ? `${condition.provider}:${condition.audienceKind ?? "list"}:${condition.audience}` : "";
  const missing = condition.audience && !options.some((o) => o.value === current);

  if (!options.length && !condition.audience) {
    return (
      <s-paragraph color="subdued">
        Connect {condition.type === "klaviyo_member" ? "Klaviyo" : "Klaviyo or Mailchimp"} under{" "}
        <s-link href="/app/integrations">Integrations</s-link> to choose a list.
      </s-paragraph>
    );
  }
  return (
    <s-select
      label={condition.type === "klaviyo_member" ? "List or segment" : "Subscribe to list"}
      value={current}
      onChange={(e) => {
        const picked = options.find((o) => o.value === e.currentTarget.value);
        onChange({
          ...condition,
          provider: picked?.provider,
          audience: picked?.id,
          audienceKind: picked?.kind,
          audienceName: picked ? `${picked.name}` : undefined,
        });
      }}
    >
      <s-option value="">Choose…</s-option>
      {missing && <s-option value={current}>{condition.audienceName ?? condition.audience}</s-option>}
      {options.map((o) => (
        <s-option key={o.value} value={o.value}>
          {PROVIDERS.find((p) => p.value === o.provider)?.label}: {o.name}
          {o.kind === "segment" ? " (segment)" : ""}
        </s-option>
      ))}
    </s-select>
  );
}

function ConditionRow({
  condition,
  canRemove,
  inputLists,
  audiences,
  storeUrl,
  onChange,
  onRemove,
}: {
  condition: ConditionInput;
  canRemove: boolean;
  inputLists: ListOption[];
  audiences: Record<Provider, Audience[]>;
  storeUrl: string;
  onChange: (c: ConditionInput) => void;
  onRemove: () => void;
}) {
  const meta = conditionMeta(condition.type);
  const shopify = useAppBridge();
  const lists = meta?.list ? inputLists.filter((l) => l.kind === meta.list) : [];
  const secretUrl = `${storeUrl.replace(/\/$/, "")}/apps/gatewise/s/${condition.code ?? ""}`;
  // Keep the raw text so typing a trailing comma doesn't get eaten.
  const [raw, setRaw] = useState(condition.values.join(", "));
  const groups = [...new Set(CONDITION_TYPES.map((c) => c.group))];

  return (
    <s-box padding="base" border="base" borderRadius="base">
      <s-stack gap="small">
        <s-stack direction="inline" gap="small" alignItems="end">
          <s-box inlineSize="100%">
            <s-select
              label="Condition"
              value={condition.type}
              onChange={(e) => {
                setRaw("");
                const type = e.currentTarget.value as ConditionType;
                onChange({ ...newCondition(type), uid: condition.uid, inverted: condition.inverted });
              }}
            >
              {groups.map((group) => (
                <s-option-group key={group} label={group}>
                  {CONDITION_TYPES.filter((c) => c.group === group).map((c) => (
                    <s-option key={c.value} value={c.value}>
                      {c.label}
                    </s-option>
                  ))}
                </s-option-group>
              ))}
            </s-select>
          </s-box>
          {canRemove && (
            <s-button variant="tertiary" tone="critical" onClick={onRemove}>
              Remove
            </s-button>
          )}
        </s-stack>

        {meta?.input === "list" && (
          <s-text-area
            label="Values"
            rows={2}
            value={raw}
            details={meta.help}
            onInput={(e) => {
              setRaw(e.currentTarget.value);
              onChange({ ...condition, values: splitList(e.currentTarget.value) });
            }}
          />
        )}
        {meta?.input === "none" && meta.help && <s-paragraph color="subdued">{meta.help}</s-paragraph>}

        {meta?.input === "audience" && (
          <AudienceSelect condition={condition} audiences={audiences} onChange={onChange} />
        )}

        {meta?.input === "liquid" && (
          <s-text-area
            label="Liquid"
            rows={4}
            value={condition.liquid ?? ""}
            placeholder={"{%- if customer.metafields.custom.tier == 'gold' -%}true{%- endif -%}"}
            details={meta.help}
            onInput={(e) => onChange({ ...condition, liquid: e.currentTarget.value })}
          />
        )}

        {(meta?.input === "products" || meta?.input === "variants") && (
          <s-stack gap="small">
            {condition.values.length > 0 && (
              <s-stack direction="inline" gap="small">
                {condition.values.map((id, i) => (
                  <s-chip key={id}>{condition.titles?.[i] ?? id}</s-chip>
                ))}
              </s-stack>
            )}
            <s-stack direction="inline">
              <s-button
                onClick={async () => {
                  const type = meta.input === "variants" ? "variant" : "product";
                  const picked = await shopify.resourcePicker({
                    type,
                    multiple: true,
                    action: "select",
                    selectionIds: condition.values.map((id) => ({ id })),
                  });
                  if (picked) {
                    onChange({
                      ...condition,
                      values: picked.map((p) => p.id),
                      titles: picked.map((p) => pickedTitle(p)),
                    });
                  }
                }}
              >
                {condition.values.length ? "Change selection" : `Select ${meta.input}`}
              </s-button>
            </s-stack>
            {meta.help && <s-paragraph color="subdued">{meta.help}</s-paragraph>}
          </s-stack>
        )}

        {(meta?.input === "number" || meta?.input === "amount") && (
          <s-number-field
            label={meta.input === "number" ? "Orders" : "Amount"}
            min={meta.input === "number" ? 1 : 0}
            step={meta.input === "number" ? 1 : 0.01}
            value={condition.amount === undefined ? "" : String(condition.amount)}
            details={meta.help}
            onInput={(e) => {
              const raw = e.currentTarget.value;
              onChange({ ...condition, amount: raw === "" ? undefined : Number(raw) });
            }}
          />
        )}

        {meta?.input === "datetime" && (
          <s-stack direction="inline" gap="small">
            <s-date-field
              label="Date"
              value={(condition.at ?? "").slice(0, 10)}
              onChange={(e) =>
                onChange({ ...condition, at: `${e.currentTarget.value}T${(condition.at ?? "").slice(11, 16) || "00:00"}` })
              }
            />
            <s-text-field
              label="Time (HH:MM)"
              value={(condition.at ?? "").slice(11, 16) || "00:00"}
              details={meta.help}
              onInput={(e) =>
                onChange({ ...condition, at: `${(condition.at ?? "").slice(0, 10)}T${e.currentTarget.value}` })
              }
            />
          </s-stack>
        )}

        {meta?.input === "schedule" && (
          <s-stack gap="small">
            <s-choice-list
              label="Days"
              name={`days-${condition.uid}`}
              multiple
              values={(condition.days ?? []).map(String)}
              onChange={(e) => onChange({ ...condition, days: [...e.currentTarget.values].map(Number).sort() })}
            >
              {WEEKDAYS.map((d) => (
                <s-choice key={d.value} value={String(d.value)}>
                  {d.label}
                </s-choice>
              ))}
            </s-choice-list>
            <s-stack direction="inline" gap="small">
              <s-text-field
                label="From (HH:MM)"
                value={condition.from ?? ""}
                onInput={(e) => onChange({ ...condition, from: e.currentTarget.value })}
              />
              <s-text-field
                label="To (HH:MM)"
                value={condition.to ?? ""}
                onInput={(e) => onChange({ ...condition, to: e.currentTarget.value })}
              />
            </s-stack>
            {meta.help && <s-paragraph color="subdued">{meta.help}</s-paragraph>}
          </s-stack>
        )}

        {meta?.list && (
          <s-select
            label={`Also accept a ${meta.list} list`}
            value={condition.listId ?? ""}
            details={lists.length ? undefined : "Create lists under Input lists to manage many values at once."}
            onChange={(e) => onChange({ ...condition, listId: e.currentTarget.value || undefined })}
          >
            <s-option value="">None</s-option>
            {lists.map((l) => (
              <s-option key={l.id} value={l.id}>
                {l.name} ({l.count})
              </s-option>
            ))}
          </s-select>
        )}

        {condition.type === "confirm" && (
          <s-text-area
            label="Prompt"
            rows={2}
            value={condition.prompt ?? ""}
            placeholder="I confirm I am 18 or older."
            details="Leave empty to use the default confirmation prompt from Settings."
            onInput={(e) => onChange({ ...condition, prompt: e.currentTarget.value })}
          />
        )}

        {condition.type === "secret_link" && (
          <s-stack gap="small">
            <s-text-field label="Secret link" value={secretUrl} readOnly />
            <s-paragraph color="subdued">
              Add ?to=/products/handle to send visitors to a page after unlocking. Saving is needed
              before a new link works.
            </s-paragraph>
            <s-stack direction="inline" gap="small">
              <s-button onClick={() => navigator.clipboard?.writeText(secretUrl)}>Copy link</s-button>
              <s-button
                tone="critical"
                variant="tertiary"
                onClick={() => onChange({ ...condition, code: newUid() })}
              >
                Replace link
              </s-button>
            </s-stack>
          </s-stack>
        )}

        {meta?.remote && (
          <s-number-field
            label="Unlock lasts (minutes)"
            min={0}
            step={1}
            value={condition.minutes ? String(condition.minutes) : ""}
            placeholder={condition.type === "ip" ? "1440 (1 day)" : "43200 (30 days)"}
            onInput={(e) => {
              const n = Math.floor(Number(e.currentTarget.value));
              onChange({ ...condition, minutes: n > 0 ? n : undefined });
            }}
          />
        )}

        <s-checkbox
          label="Invert (passes when this condition is NOT met)"
          checked={condition.inverted}
          onChange={(e) => onChange({ ...condition, inverted: e.currentTarget.checked })}
        />
      </s-stack>
    </s-box>
  );
}

export default function GateEditor() {
  const { isNew, gateId, gate: initial, content, inputLists, audiences, storeUrl, secureEnabled } =
    useLoaderData<typeof loader>();
  const [gate, setGate] = useState<GateInput>(initial);
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const saving = fetcher.state !== "idle";
  const errors = fetcher.data && !fetcher.data.ok ? fetcher.data.errors : [];

  // Reset only when switching gates: every action revalidates the loader, and
  // resetting on `initial` would wipe the form after a failed save.
  useEffect(() => setGate(initial), [gateId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const data = fetcher.data;
    if (!data?.ok) return;
    if (data.syncError) shopify.toast.show("Saved, but sync had problems. See Home.", { isError: true });
    else shopify.toast.show("Gate saved");
    if (data.created) navigate(`/app/gates/${data.id}`, { replace: true });
  }, [fetcher.data, shopify, navigate]);

  const set = <K extends keyof GateInput>(key: K, value: GateInput[K]) =>
    setGate((g) => ({ ...g, [key]: value }));

  const save = () =>
    fetcher.submit({ intent: "save", gate } as never, { method: "post", encType: "application/json" });

  const remove = () => {
    if (confirm(`Delete "${gate.name || "this gate"}"?`)) {
      fetcher.submit({ intent: "delete" }, { method: "post", encType: "application/json" });
    }
  };

  const pickResources = async () => {
    const selected = await shopify.resourcePicker({
      type: gate.resourceType as "product" | "collection" | "variant",
      multiple: true,
      action: "select",
      selectionIds: gate.resources.map((r) => ({ id: r.id })),
    });
    if (selected) {
      set(
        "resources",
        selected.map((r) => ({
          id: r.id,
          handle: (r as { handle?: string }).handle ?? "",
          title: pickedTitle(r),
        })),
      );
    }
  };

  // Vendor and product-tag gates name their targets instead of picking them.
  const [namedRaw, setNamedRaw] = useState(initial.resources.map((r) => r.title).join(", "));
  const setNamed = (raw: string) => {
    setNamedRaw(raw);
    set(
      "resources",
      splitList(raw).map((name) => ({ id: name.toLowerCase(), handle: "", title: name })),
    );
  };

  const setRules = (rules: GateInput["rules"]) => set("rules", rules);
  const updateRule = (r: number, conditions: ConditionInput[]) =>
    setRules(gate.rules.map((rule, i) => (i === r ? { conditions } : rule)));

  const isStore = gate.resourceType === "store";
  const isLiquid = gate.resourceType === "liquid";
  const usesLiquid = isLiquid || gate.rules.some((r) => r.conditions.some((c) => c.type === "liquid"));
  const options = CONTENT_TYPES.includes(gate.resourceType) ? content[gate.resourceType] : [];

  return (
    <s-page heading={isNew ? "New gate" : gate.name || "Edit gate"} inlineSize="base">
      <s-link slot="breadcrumb-actions" href="/app/gates">
        Gates
      </s-link>
      <s-button slot="primary-action" variant="primary" onClick={save} loading={saving}>
        Save
      </s-button>
      {!isNew && (
        <s-button slot="secondary-actions" tone="critical" onClick={remove}>
          Delete
        </s-button>
      )}

      {usesLiquid && !secureEnabled && (
        <s-banner tone="warning" heading="Custom Liquid needs secure mode">
          Custom Liquid only runs once secure mode is on. Until then, custom Liquid gates cover no pages
          and custom Liquid conditions never pass.{" "}
          <s-link href="/app/secure">Set up secure mode</s-link>
        </s-banner>
      )}

      {errors.length > 0 && (
        <s-banner tone="critical" heading="Fix these before saving">
          <s-unordered-list>
            {errors.map((e) => (
              <s-list-item key={e}>{e}</s-list-item>
            ))}
          </s-unordered-list>
        </s-banner>
      )}

      <s-section heading="What to protect">
        <s-stack gap="base">
          <s-text-field
            label="Gate name"
            value={gate.name}
            placeholder="Wholesale collection"
            onInput={(e) => set("name", e.currentTarget.value)}
            details={isNew ? undefined : `Gate ID: ${gateId} (for theme blocks, the JS API and the REST API)`}
          />
          <s-select
            label="Protects"
            value={gate.resourceType}
            onChange={(e) => {
              const resourceType = e.currentTarget.value as ResourceType;
              setNamedRaw("");
              setGate((g) => ({
                ...g,
                resourceType,
                resources: [],
                protect:
                  resourceType === "liquid" || (g.protect === "commerce" && !PRODUCT_TYPES.includes(resourceType))
                    ? "page"
                    : g.protect,
              }));
            }}
          >
            {RESOURCE_TYPES.map((r) => (
              <s-option key={r.value} value={r.value}>
                {r.label}
              </s-option>
            ))}
          </s-select>

          {PICKER_TYPES.includes(gate.resourceType) && (
            <s-stack gap="small">
              {gate.resources.length > 0 && (
                <s-stack direction="inline" gap="small">
                  {gate.resources.map((r) => (
                    <s-chip key={r.id}>{r.title}</s-chip>
                  ))}
                </s-stack>
              )}
              <s-stack direction="inline">
                <s-button onClick={pickResources}>
                  {gate.resources.length ? "Change selection" : `Select ${gate.resourceType}s`}
                </s-button>
              </s-stack>
              {gate.resourceType === "collection" && (
                <s-paragraph color="subdued">Products in a gated collection are gated too.</s-paragraph>
              )}
              {gate.resourceType === "variant" && (
                <s-paragraph color="subdued">
                  Gated variants disappear from the variant picker and can&apos;t be bought. Gate a
                  wholesale variant for retail shoppers (and the retail variant for wholesale, with an
                  inverted rule) to run price tiers.
                </s-paragraph>
              )}
            </s-stack>
          )}

          {isLiquid && (
            <s-text-area
              label="Liquid"
              rows={6}
              value={gate.liquidCode}
              placeholder={"{%- if template.name == 'page' and page.handle contains 'members' -%}true{%- endif -%}"}
              details="Output true on pages this gate covers. Runs inside your theme, so it can use any Liquid object (product, collection, page, request, customer...)."
              onInput={(e) => set("liquidCode", e.currentTarget.value)}
            />
          )}

          {NAMED_TYPES.includes(gate.resourceType) && (
            <s-text-field
              label={gate.resourceType === "vendor" ? "Vendors" : "Product tags"}
              value={namedRaw}
              placeholder={gate.resourceType === "vendor" ? "Acme, Globex" : "wholesale, members-only"}
              details="Comma-separated, not case-sensitive. Every product matching any of these is gated."
              onInput={(e) => setNamed(e.currentTarget.value)}
            />
          )}

          {CONTENT_TYPES.includes(gate.resourceType) &&
            (options.length === 0 ? (
              <s-paragraph color="subdued">Your store has none yet.</s-paragraph>
            ) : (
              <s-choice-list
                label={`Choose ${RESOURCE_TYPES.find((r) => r.value === gate.resourceType)?.label.toLowerCase()}`}
                name="content"
                multiple
                values={gate.resources.map((r) => r.id)}
                onChange={(e) => {
                  const ids = new Set(e.currentTarget.values);
                  set(
                    "resources",
                    options
                      .filter((o) => ids.has(o.id))
                      .map((o): GateResource => ({ id: o.id, handle: o.handle, title: o.title })),
                  );
                }}
              >
                {options.map((o) => (
                  <s-choice key={o.id} value={o.id}>
                    {o.title}
                  </s-choice>
                ))}
              </s-choice-list>
            ))}

          {isStore && (
            <s-choice-list
              label="Always open"
              name="exceptions"
              multiple
              values={gate.storeExceptions}
              details="Sign-in, account and password pages are always open."
              onChange={(e) => set("storeExceptions", [...e.currentTarget.values])}
            >
              {STORE_EXCEPTIONS.map((x) => (
                <s-choice key={x.value} value={x.value}>
                  {x.label}
                </s-choice>
              ))}
            </s-choice-list>
          )}

          <s-checkbox
            label="Gate is active"
            checked={gate.enabled}
            onChange={(e) => set("enabled", e.currentTarget.checked)}
          />
        </s-stack>
      </s-section>

      <s-section heading="Who gets in">
        <s-stack gap="base">
          <s-paragraph color="subdued">
            Visitors get in when they pass <s-text type="strong">any</s-text> rule. A rule passes when{" "}
            <s-text type="strong">all</s-text> its conditions do. With no rules, nobody gets in.
          </s-paragraph>

          {gate.rules.map((rule, r) => (
            <s-stack key={r} gap="small">
              {r > 0 && (
                <s-text type="strong" color="subdued">
                  OR
                </s-text>
              )}
              <s-box padding="base" background="subdued" borderRadius="base">
                <s-stack gap="small">
                  <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                    <s-heading>Rule {r + 1}</s-heading>
                    <s-stack direction="inline" gap="small">
                      <s-button
                        variant="tertiary"
                        onClick={() =>
                          setRules([
                            ...gate.rules.slice(0, r + 1),
                            {
                              conditions: rule.conditions.map((c) => ({
                                ...c,
                                uid: newUid(),
                                ...(c.code ? { code: newUid() } : {}),
                              })),
                            },
                            ...gate.rules.slice(r + 1),
                          ])
                        }
                      >
                        Duplicate
                      </s-button>
                      <s-button
                        variant="tertiary"
                        tone="critical"
                        onClick={() => setRules(gate.rules.filter((_, i) => i !== r))}
                      >
                        Remove rule
                      </s-button>
                    </s-stack>
                  </s-stack>

                  {rule.conditions.map((c, i) => (
                    <s-stack key={c.uid} gap="small">
                      {i > 0 && (
                        <s-text type="strong" color="subdued">
                          AND
                        </s-text>
                      )}
                      <ConditionRow
                        condition={c}
                        canRemove={rule.conditions.length > 1}
                        inputLists={inputLists}
                        audiences={audiences}
                        storeUrl={storeUrl}
                        onChange={(next) =>
                          updateRule(
                            r,
                            rule.conditions.map((x, j) => (j === i ? next : x)),
                          )
                        }
                        onRemove={() =>
                          updateRule(
                            r,
                            rule.conditions.filter((_, j) => j !== i),
                          )
                        }
                      />
                    </s-stack>
                  ))}
                  <s-stack direction="inline">
                    <s-button onClick={() => updateRule(r, [...rule.conditions, newCondition()])}>
                      Add condition
                    </s-button>
                  </s-stack>
                </s-stack>
              </s-box>
            </s-stack>
          ))}

          <s-stack direction="inline">
            <s-button onClick={() => setRules([...gate.rules, { conditions: [newCondition()] }])}>
              Add rule
            </s-button>
          </s-stack>
        </s-stack>
      </s-section>

      <s-section heading="How to protect">
        <s-stack gap="base">
          <s-select
            label="Protection"
            value={gate.protect}
            onChange={(e) => set("protect", e.currentTarget.value as ProtectMode)}
          >
            {PROTECT_MODES.filter(
              (p) =>
                (p.value !== "commerce" || PRODUCT_TYPES.includes(gate.resourceType)) && (!isLiquid || p.value === "page"),
            ).map(
              (p) => (
                <s-option key={p.value} value={p.value}>
                  {p.label}
                </s-option>
              ),
            )}
          </s-select>
          {gate.protect === "commerce" && (
            <s-paragraph color="subdued">
              Visitors without access still see the product, but not its price or buy buttons. Good
              for wholesale catalogs.
            </s-paragraph>
          )}
          {gate.protect === "sections" && (
            <s-text-area
              label="Sections or blocks to hide"
              rows={3}
              value={gate.sectionSelectors}
              placeholder={"#shopify-section-template--main__featured\n.product__description"}
              details="CSS selectors, one per line. Right-click an element and choose Inspect to find its id or class."
              onInput={(e) => set("sectionSelectors", e.currentTarget.value)}
            />
          )}
          {gate.protect === "manual" && (
            <s-paragraph color="subdued">
              Nothing is hidden automatically. Add Gatewise&apos;s Protected price, Protected add to cart
              or Protected content blocks in the theme editor where you want them.
              {!isNew && ` This gate's ID for the Protected content block: ${gateId}`}
            </s-paragraph>
          )}
          {SEO_TYPES.includes(gate.resourceType) && (
            <s-checkbox
              label="Hide from search engines"
              details="Sets Shopify's seo.hidden on the gated items: they get noindex and leave the sitemap."
              checked={gate.seoHidden}
              onChange={(e) => set("seoHidden", e.currentTarget.checked)}
            />
          )}
        </s-stack>
      </s-section>

      <s-section heading="When access is denied">
        <s-stack gap="base">
          <s-select
            label="Action"
            value={gate.deniedAction}
            onChange={(e) => set("deniedAction", e.currentTarget.value as DeniedAction)}
          >
            {DENIED_ACTIONS.map((a) => (
              <s-option key={a.value} value={a.value}>
                {a.label}
              </s-option>
            ))}
          </s-select>
          {gate.deniedAction === "redirect" ? (
            <s-text-field
              label="Redirect to"
              value={gate.redirectUrl}
              placeholder="/pages/members-only"
              onInput={(e) => set("redirectUrl", e.currentTarget.value)}
            />
          ) : (
            <s-text-area
              label="Message"
              rows={2}
              value={gate.deniedMessage}
              details="Leave empty to use the default message from Settings."
              onInput={(e) => set("deniedMessage", e.currentTarget.value)}
            />
          )}

          {!isStore && !isLiquid && (
            <>
              <s-checkbox
                label="Hide from collections and search results"
                details="Product, collection, page and blog cards linking here are hidden for visitors without access."
                checked={gate.hideFromLists}
                onChange={(e) => set("hideFromLists", e.currentTarget.checked)}
              />
              <s-checkbox
                label="Hide menu links"
                checked={gate.hideNavLinks}
                onChange={(e) => set("hideNavLinks", e.currentTarget.checked)}
              />
            </>
          )}
        </s-stack>
      </s-section>

      <s-section slot="aside" heading="How enforcement works">
        <s-paragraph>
          The Gatewise app embed hides gated pages in your theme. Checkout protection also stops
          gated products and collections from being bought by anyone without access.
        </s-paragraph>
        <s-paragraph color="subdued">
          Storefront gating runs in the visitor&apos;s browser, so treat it as visibility control.
          Checkout is always enforced on Shopify&apos;s servers.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

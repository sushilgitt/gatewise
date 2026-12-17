/*
 * Turns stored gates into the two JSON documents the store reads:
 *
 * 1. Storefront config: an app-data metafield (`app.metafields.gatewise.config`)
 *    that the theme app embed evaluates in Liquid on every page view.
 * 2. Checkout config: `$app:config` + `$app:vars` metafields on the Validation
 *    that runs extensions/checkout-gate. `vars` feeds the function's input query
 *    (customer tags, product tags and collections to test, and time slots).
 *
 * Condition codes and value formats must match
 * extensions/gatewise-theme/snippets/gw_open.liquid and
 * extensions/checkout-gate/src/cart_validations_generate_run.ts.
 *
 * Pure: no database or network access, so it can be unit-tested.
 */
import {
  conditionMeta,
  legacyId,
  NAMED_TYPES,
  REMOTE_CONDITIONS,
  RESOURCE_TYPES,
  type ConditionType,
  type GateResource,
  type ResourceType,
} from "./gates";
import type { Messages, ShopSettings } from "./settings";
import { localToEpoch } from "./time";
import { midstates, type Midstates } from "../../extensions/checkout-gate/src/hmac";

export interface CompilableGate {
  id: string;
  enabled: boolean;
  resourceType: string;
  resources: unknown;
  hideFromLists: boolean;
  hideNavLinks: boolean;
  protect?: string;
  sectionSelectors?: string | null;
  deniedAction: string;
  deniedMessage: string | null;
  redirectUrl: string | null;
  storeExceptions: unknown;
  rules: { conditions: { type: string; params: unknown; inverted: boolean }[] }[];
}

/**
 * t: condition type, v: values (lowercased text, numeric ids or ISO weekdays), i: inverted.
 * id: condition uid (remote conditions; tokens are signed against it). Their
 *     values (passcodes, IP ranges) stay on our server and are never compiled.
 * p: confirm prompt (storefront only).
 * n: number. Storefront: order count, subtotal in cents, or epoch seconds.
 *    Checkout: order count or subtotal in store currency.
 * f/e: schedule window. Storefront "HHMM"; checkout uses a time slot instead.
 * s: checkout time slot index (see DATE_SLOTS / SCHEDULE_SLOTS).
 * o: checkout schedule that runs overnight; its slot holds the reversed window.
 * x: values dropped to fit checkout's limits; the storefront enforces them.
 */
export type CompiledCondition = {
  t: string;
  v: string[];
  i: boolean;
  id?: string;
  p?: string;
  n?: number;
  f?: string;
  e?: string;
  s?: number;
  o?: boolean;
  x?: boolean;
};
export type CompiledRule = { c: CompiledCondition[] };

export interface StorefrontGate {
  id: string;
  type: string;
  /** Numeric ids as strings (Liquid compares with `id | append: ''`), or lowercased vendor/tag names. */
  ids: string[];
  handles: string[];
  rules: CompiledRule[];
  hide: boolean;
  nav: boolean;
  /** Protect mode: page | commerce | sections | manual. */
  pm: string;
  /** protect = sections: comma-joined CSS selectors. */
  sel: string;
  act: string;
  msg: string;
  url: string;
  ex: string[];
}

export interface StorefrontConfig {
  v: 1;
  gates: StorefrontGate[];
  msg: Messages;
  /** Per-locale message overrides. */
  msgs: Record<string, Partial<Messages>>;
}

export const CHECKOUT_TYPES = ["product", "collection", "store", "variant", "vendor", "product_tag"] as const;

export interface CheckoutGate {
  id: string;
  type: (typeof CHECKOUT_TYPES)[number];
  /** Gids, or lowercased names for vendor / product_tag gates. */
  ids: string[];
  rules: CompiledRule[];
}

export interface CheckoutConfig {
  gates: CheckoutGate[];
  message: string;
  /** Keyed HMAC state for verifying unlock tokens (extensions/checkout-gate/src/hmac.ts). */
  mid?: Midstates;
}

export type ListEntries = Map<string, { v: string; r?: string }[]>;

export interface CompileOptions {
  lists?: ListEntries;
  /** Token signing secret; without it remote conditions can't pass at checkout. */
  secret?: string;
  /** The store's IANA timezone, for date conditions. */
  timeZone?: string;
}

export interface CheckoutVars {
  tags: string[];
  productTags: string[];
  collectionIds: string[];
  /** Date slot: local datetime "YYYY-MM-DDTHH:MM:00". */
  d0?: string;
  /** Schedule slot: local window "HH:MM:00". */
  w0s?: string;
  w0e?: string;
}

// Shopify rejects input-query list variables with more than 100 elements.
export const MAX_FUNCTION_LIST = 100;
// JSON metafields are capped at 128KB; keep headroom.
export const MAX_STOREFRONT_BYTES = 120_000;
// Functions don't receive metafields over 10,000 bytes.
export const MAX_CHECKOUT_BYTES = 9_500;
// The checkout function's input query can only afford one date and one schedule
// comparison (shop.localTime fields take literal arguments and count toward the
// query cost limit). Extra time conditions are left to the storefront.
export const DATE_SLOTS = 1;
export const SCHEDULE_SLOTS = 1;

const HANDLE_TYPES = ["product", "collection", "page", "blog"];
const ID_INPUTS: ConditionType[] = ["cart_product", "cart_variant"];

type Target = "storefront" | "checkout";

type StoredParams = {
  uid?: string;
  values?: unknown;
  listId?: string;
  prompt?: string;
  amount?: number;
  at?: string;
  days?: number[];
  from?: string;
  to?: string;
};

function compileCondition(
  c: { type: string; params: unknown; inverted: boolean },
  lists: ListEntries,
  target: Target,
  timeZone: string,
): CompiledCondition {
  const type = c.type as ConditionType;
  const params = (c.params ?? {}) as StoredParams;
  const base = { t: type, v: [] as string[], i: c.inverted };
  const values = Array.isArray(params.values) ? params.values.map(String) : [];

  if (REMOTE_CONDITIONS.includes(type)) {
    return {
      ...base,
      id: params.uid,
      ...(type === "confirm" && params.prompt && target === "storefront" ? { p: params.prompt } : {}),
    };
  }
  if (ID_INPUTS.includes(type)) return { ...base, v: values.map(legacyId) };

  switch (type) {
    case "order_count":
      return { ...base, n: Math.max(1, Math.floor(Number(params.amount) || 1)) };
    case "cart_subtotal": {
      const amount = Math.max(0, Number(params.amount) || 0);
      // Liquid's cart.items_subtotal_price is in cents.
      return { ...base, n: target === "storefront" ? Math.round(amount * 100) : amount };
    }
    case "date_after":
    case "date_before":
      // Checkout fills in the slot later (see assignTimeSlots).
      return target === "storefront"
        ? { ...base, n: localToEpoch(params.at ?? "", timeZone) ?? 0 }
        : { ...base, f: params.at };
    case "schedule": {
      const days = (params.days ?? []).map(String);
      return target === "storefront"
        ? { ...base, v: days, f: (params.from ?? "").replace(":", ""), e: (params.to ?? "").replace(":", "") }
        : { ...base, v: days, f: params.from, e: params.to };
    }
  }

  let all = values;
  if (type === "email_in" && params.listId) all = all.concat((lists.get(params.listId) ?? []).map((e) => e.v));
  // Comparisons are case-insensitive: Liquid and the function downcase their side.
  return { ...base, v: [...new Set(all.map((s) => s.trim().toLowerCase()).filter(Boolean))] };
}

/** Rules with a condition from a removed feature can't open; the gate fails closed until it's edited. */
const isKnownRule = (rule: CompilableGate["rules"][number]) =>
  rule.conditions.every((c) => conditionMeta(c.type) !== undefined);
const isKnownGate = (gate: CompilableGate) =>
  RESOURCE_TYPES.some((r) => r.value === gate.resourceType) && gate.rules.every(isKnownRule);

function compileRules(gate: CompilableGate, lists: ListEntries, target: Target, timeZone: string): CompiledRule[] {
  return gate.rules.filter(isKnownRule).map((rule) => ({
    c: rule.conditions.map((c) => compileCondition(c, lists, target, timeZone)),
  }));
}

function gateIds(gate: CompilableGate, target: Target) {
  const resources = (gate.resources ?? []) as GateResource[];
  if (NAMED_TYPES.includes(gate.resourceType as ResourceType)) {
    return resources.map((r) => r.title.trim().toLowerCase());
  }
  return resources.map((r) => (target === "checkout" ? r.id : legacyId(r.id)));
}

/**
 * Gives checkout time conditions a slot in the function's input query. Dates
 * become `dateTimeAfter($d0)`, schedules `timeBetween($w0s, $w0e)`. Conditions
 * that don't fit keep no slot, which the function treats as storefront-only.
 */
function assignTimeSlots(gates: CheckoutGate[], vars: CheckoutVars) {
  const dates: string[] = [];
  const windows: { s: string; e: string }[] = [];
  let full = false;
  for (const gate of gates) {
    for (const rule of gate.rules) {
      for (const c of rule.c) {
        if (c.t === "date_after" || c.t === "date_before") {
          const at = `${c.f}:00`;
          delete c.f;
          let slot = dates.indexOf(at);
          if (slot < 0 && dates.length < DATE_SLOTS) slot = dates.push(at) - 1;
          if (slot >= 0) c.s = slot;
          else full = true;
        } else if (c.t === "schedule" && c.f && c.e) {
          // timeBetween needs start < end, so overnight windows are stored reversed and negated.
          const overnight = c.f > c.e;
          const w = overnight ? { s: `${c.e}:00`, e: `${c.f}:00` } : { s: `${c.f}:00`, e: `${c.e}:00` };
          delete c.f;
          delete c.e;
          if (overnight) c.o = true;
          let slot = windows.findIndex((x) => x.s === w.s && x.e === w.e);
          if (slot < 0 && windows.length < SCHEDULE_SLOTS) slot = windows.push(w) - 1;
          if (slot >= 0) c.s = slot;
          else full = true;
        }
      }
    }
  }
  if (dates[0]) vars.d0 = dates[0];
  if (windows[0]) {
    vars.w0s = windows[0].s;
    vars.w0e = windows[0].e;
  }
  return full;
}

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

export function compile(gates: CompilableGate[], settings: ShopSettings, options: CompileOptions = {}) {
  const { messages } = settings;
  const lists = options.lists ?? new Map();
  const timeZone = options.timeZone || "UTC";
  // Gates on a removed resource type (custom Liquid) are left out, so they protect nothing until edited.
  const enabled = gates.filter((g) => g.enabled && RESOURCE_TYPES.some((r) => r.value === g.resourceType));
  const warnings: string[] = [];
  if (gates.some((g) => g.enabled && !isKnownGate(g))) {
    warnings.push(
      "Some gates use features that have been removed. Rules that use them can't open, and gates on removed types are off, until you edit them.",
    );
  }

  const storefront: StorefrontConfig = {
    v: 1,
    msg: messages,
    msgs: settings.translations,
    gates: enabled.map((gate) => {
      const resources = (gate.resources ?? []) as GateResource[];
      const protect = gate.protect || "page";
      return {
        id: gate.id,
        type: gate.resourceType,
        ids: gateIds(gate, "storefront"),
        handles: HANDLE_TYPES.includes(gate.resourceType) ? resources.map((r) => r.handle) : [],
        rules: compileRules(gate, lists, "storefront", timeZone),
        hide: gate.hideFromLists,
        nav: gate.hideNavLinks,
        pm: protect,
        sel:
          protect === "sections"
            ? (gate.sectionSelectors ?? "")
                .split(/\r?\n/)
                .map((s) => s.trim().replace(/[<>{}]/g, ""))
                .filter(Boolean)
                .join(", ")
            : "",
        act: gate.deniedAction,
        msg: gate.deniedMessage ?? "",
        url: gate.redirectUrl ?? "",
        ex: (gate.storeExceptions ?? []) as string[],
      };
    }),
  };

  const checkout: CheckoutConfig = {
    message: messages.checkout,
    gates: enabled
      .filter((g) => (CHECKOUT_TYPES as readonly string[]).includes(g.resourceType))
      .map((gate) => ({
        id: gate.id,
        type: gate.resourceType as CheckoutGate["type"],
        ids: gateIds(gate, "checkout"),
        rules: compileRules(gate, lists, "checkout", timeZone),
      })),
    ...(options.secret ? { mid: midstates(options.secret) } : {}),
  };

  const tags = new Set<string>();
  const productTags = new Set<string>();
  const collectionIds = new Set<string>();
  for (const gate of checkout.gates) {
    if (gate.type === "collection") gate.ids.forEach((id) => collectionIds.add(id));
    if (gate.type === "product_tag") gate.ids.forEach((t) => productTags.add(t));
    for (const rule of gate.rules) {
      for (const c of rule.c) if (c.t === "tag") c.v.forEach((t) => tags.add(t));
    }
  }
  const vars: CheckoutVars = {
    tags: [...tags].slice(0, MAX_FUNCTION_LIST),
    productTags: [...productTags].slice(0, MAX_FUNCTION_LIST),
    collectionIds: [...collectionIds].slice(0, MAX_FUNCTION_LIST),
  };
  if (assignTimeSlots(checkout.gates, vars)) {
    warnings.push(
      `Checkout checks up to ${DATE_SLOTS} date and ${SCHEDULE_SLOTS} weekly schedule window. Other time conditions only apply on the storefront.`,
    );
  }
  if (tags.size > MAX_FUNCTION_LIST) {
    warnings.push(`Checkout protection only checks the first ${MAX_FUNCTION_LIST} customer tags.`);
  }
  if (productTags.size > MAX_FUNCTION_LIST) {
    warnings.push(`Checkout protection only checks the first ${MAX_FUNCTION_LIST} gated product tags.`);
  }
  if (collectionIds.size > MAX_FUNCTION_LIST) {
    warnings.push(`Checkout protection only checks the first ${MAX_FUNCTION_LIST} gated collections.`);
  }

  const storefrontBytes = bytes(storefront);
  const tooLarge = storefrontBytes > MAX_STOREFRONT_BYTES;
  if (tooLarge) {
    warnings.push(
      `Your gates compile to ${Math.round(storefrontBytes / 1024)}KB, over the 120KB storefront limit, so the storefront wasn't updated. Use customer tags instead of long email lists.`,
    );
  }

  if (bytes(checkout) > MAX_CHECKOUT_BYTES) {
    // Email lists are the usual cause: leave them to the storefront.
    for (const gate of checkout.gates) {
      for (const rule of gate.rules) {
        for (const c of rule.c) {
          if (c.t === "email_in" && c.v.length) {
            c.v = [];
            c.x = true;
          }
        }
      }
    }
    warnings.push(
      bytes(checkout) > MAX_CHECKOUT_BYTES
        ? "Your gates are too large for checkout protection. Reduce the number of gates or values."
        : "Email lists are too long to check at checkout, so they only apply on the storefront. Use customer tags for checkout protection.",
    );
  }

  return { storefront, checkout, vars, warnings, tooLarge, checkoutTooLarge: bytes(checkout) > MAX_CHECKOUT_BYTES };
}

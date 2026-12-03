/*
 * Turns stored gates into the two JSON documents the store reads:
 *
 * 1. Storefront config: an app-data metafield (`app.metafields.gatewise.config`)
 *    that the theme app embed evaluates in Liquid on every page view.
 * 2. Checkout config: `$app:config` + `$app:vars` metafields on the Validation
 *    that runs extensions/checkout-gate. `vars` feeds the function's input query
 *    (which customer tags and collections to test).
 *
 * Condition codes and value formats must match
 * extensions/gatewise-theme/snippets/gw_open.liquid and
 * extensions/checkout-gate/src/cart_validations_generate_run.ts.
 *
 * Pure: no database or network access, so it can be unit-tested.
 */
import { legacyId, REMOTE_CONDITIONS, type ConditionType, type GateResource } from "./gates";
import type { Messages, ShopSettings } from "./settings";
import { midstates, type Midstates } from "../../extensions/checkout-gate/src/hmac";

export interface CompilableGate {
  id: string;
  enabled: boolean;
  resourceType: string;
  resources: unknown;
  hideFromLists: boolean;
  hideNavLinks: boolean;
  deniedAction: string;
  deniedMessage: string | null;
  redirectUrl: string | null;
  storeExceptions: unknown;
  rules: { conditions: { type: string; params: unknown; inverted: boolean }[] }[];
}

/**
 * t: condition type, v: lowercased values, i: inverted.
 * id: condition uid (remote conditions; tokens are signed against it). Their
 *     values (passcodes, IP ranges) stay on our server and are never compiled.
 * p: confirm prompt (storefront only).
 * x: values dropped to fit checkout's size limit; the storefront enforces them.
 */
export type CompiledCondition = { t: string; v: string[]; i: boolean; id?: string; p?: string; x?: boolean };
export type CompiledRule = { c: CompiledCondition[] };

export interface StorefrontGate {
  id: string;
  type: string;
  /** Numeric ids as strings; Liquid compares them with `resource.id | append: ''`. */
  ids: string[];
  handles: string[];
  rules: CompiledRule[];
  hide: boolean;
  nav: boolean;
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

export const CHECKOUT_TYPES = ["product", "collection", "store"] as const;

export interface CheckoutGate {
  id: string;
  type: (typeof CHECKOUT_TYPES)[number];
  ids: string[]; // gids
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
}

export interface CheckoutVars {
  tags: string[];
  collectionIds: string[];
}

// Shopify rejects input-query list variables with more than 100 elements.
export const MAX_FUNCTION_LIST = 100;
// JSON metafields are capped at 128KB; keep headroom.
export const MAX_STOREFRONT_BYTES = 120_000;
// Functions don't receive metafields over 10,000 bytes.
export const MAX_CHECKOUT_BYTES = 9_500;

const HANDLE_TYPES = ["product", "collection", "page", "blog"];

type StoredParams = { uid?: string; values?: unknown; listId?: string; prompt?: string };

function compileRules(gate: CompilableGate, lists: ListEntries, target: "storefront" | "checkout"): CompiledRule[] {
  return gate.rules.map((rule) => ({
    c: rule.conditions.map((c): CompiledCondition => {
      const params = (c.params ?? {}) as StoredParams;
      if (REMOTE_CONDITIONS.includes(c.type as ConditionType)) {
        return {
          t: c.type,
          v: [],
          i: c.inverted,
          id: params.uid,
          ...(c.type === "confirm" && params.prompt && target === "storefront" ? { p: params.prompt } : {}),
        };
      }
      let values = Array.isArray(params.values) ? params.values.map(String) : [];
      if (c.type === "email_in" && params.listId) {
        values = values.concat((lists.get(params.listId) ?? []).map((e) => e.v));
      }
      return {
        t: c.type,
        // Comparisons are case-insensitive: Liquid and the function downcase their side.
        v: [...new Set(values.map((s) => s.trim().toLowerCase()).filter(Boolean))],
        i: c.inverted,
      };
    }),
  }));
}

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

export function compile(gates: CompilableGate[], settings: ShopSettings, options: CompileOptions = {}) {
  const { messages } = settings;
  const lists = options.lists ?? new Map();
  const enabled = gates.filter((g) => g.enabled);
  const warnings: string[] = [];

  const storefront: StorefrontConfig = {
    v: 1,
    msg: messages,
    msgs: settings.translations,
    gates: enabled.map((gate) => {
      const resources = (gate.resources ?? []) as GateResource[];
      return {
        id: gate.id,
        type: gate.resourceType,
        ids: resources.map((r) => legacyId(r.id)),
        handles: HANDLE_TYPES.includes(gate.resourceType) ? resources.map((r) => r.handle) : [],
        rules: compileRules(gate, lists, "storefront"),
        hide: gate.hideFromLists,
        nav: gate.hideNavLinks,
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
        ids: ((gate.resources ?? []) as GateResource[]).map((r) => r.id),
        rules: compileRules(gate, lists, "checkout"),
      })),
    ...(options.secret ? { mid: midstates(options.secret) } : {}),
  };

  const tags = new Set<string>();
  const collectionIds = new Set<string>();
  for (const gate of checkout.gates) {
    if (gate.type === "collection") gate.ids.forEach((id) => collectionIds.add(id));
    for (const rule of gate.rules) {
      for (const c of rule.c) if (c.t === "tag") c.v.forEach((t) => tags.add(t));
    }
  }
  if (tags.size > MAX_FUNCTION_LIST) {
    warnings.push(`Checkout protection only checks the first ${MAX_FUNCTION_LIST} customer tags.`);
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

  const vars: CheckoutVars = {
    tags: [...tags].slice(0, MAX_FUNCTION_LIST),
    collectionIds: [...collectionIds].slice(0, MAX_FUNCTION_LIST),
  };

  return { storefront, checkout, vars, warnings, tooLarge, checkoutTooLarge: bytes(checkout) > MAX_CHECKOUT_BYTES };
}

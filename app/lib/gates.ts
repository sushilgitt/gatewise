// Shared (client + server) gate types, catalogs and validation.

export const RESOURCE_TYPES = [
  { value: "product", label: "Products" },
  { value: "collection", label: "Collections" },
  { value: "page", label: "Pages" },
  { value: "blog", label: "Blogs" },
  { value: "article", label: "Blog posts" },
  { value: "store", label: "Entire store" },
  { value: "variant", label: "Product variants" },
  { value: "vendor", label: "Products by vendor" },
  { value: "product_tag", label: "Products by tag" },
  { value: "liquid", label: "Custom Liquid (secure mode)" },
] as const;

export type ResourceType = (typeof RESOURCE_TYPES)[number]["value"];

/** Resource types chosen with the App Bridge resource picker. */
export const PICKER_TYPES: ResourceType[] = ["product", "collection", "variant"];
/** Resource types whose targets are typed-in names (stored lowercased as the id). */
export const NAMED_TYPES: ResourceType[] = ["vendor", "product_tag"];
/** Resource types that cover products, so price/add-to-cart protection makes sense. */
export const PRODUCT_TYPES: ResourceType[] = ["product", "collection", "store", "vendor", "product_tag"];
/** Resource types that only secure mode can evaluate (merchant Liquid runs in the theme). */
export const SECURE_ONLY_TYPES: ResourceType[] = ["liquid"];
/** Resource types that honour Shopify's seo.hidden metafield. */
export const SEO_TYPES: ResourceType[] = ["product", "collection", "page", "article"];

export const PROTECT_MODES = [
  { value: "page", label: "Hide the whole page" },
  { value: "commerce", label: "Hide price and add to cart only" },
  { value: "sections", label: "Hide specific sections or blocks" },
  { value: "manual", label: "Manual: only Gatewise app blocks react" },
] as const;

export type ProtectMode = (typeof PROTECT_MODES)[number]["value"];

export const WEEKDAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 7, label: "Sun" },
] as const;
/** Resource types chosen from a list we load (no App Bridge picker exists). */
export const CONTENT_TYPES: ResourceType[] = ["page", "blog", "article"];

export const CONDITION_TYPES = [
  {
    value: "signed_in",
    group: "Customer",
    label: "Customer is signed in",
    input: "none",
  },
  {
    value: "tag",
    group: "Customer",
    label: "Customer has a tag",
    input: "list",
    help: "Comma-separated. Passes if the customer has any of these tags.",
  },
  {
    value: "email_in",
    group: "Customer",
    label: "Customer email is in a list",
    input: "list",
    list: "email",
    help: "One email per line or comma-separated.",
  },
  {
    value: "email_contains",
    group: "Customer",
    label: "Customer email contains",
    input: "list",
    help: "For example @acme.com. Passes if any of these match.",
  },
  {
    value: "b2b",
    group: "Customer",
    label: "Customer buys for a B2B company",
    input: "list",
    help: "Company names or IDs, comma-separated. Leave empty for any company. Needs Shopify B2B.",
  },
  {
    value: "passcode",
    group: "Visitor",
    label: "Visitor enters a passcode",
    input: "list",
    list: "passcode",
    remote: true,
    help: 'Comma-separated. Write "CODE -> /pages/next" to send visitors somewhere after unlocking.',
  },
  {
    value: "secret_link",
    group: "Visitor",
    label: "Visitor opens a secret link",
    input: "none",
    remote: true,
  },
  {
    value: "confirm",
    group: "Visitor",
    label: "Visitor confirms a prompt",
    input: "none",
    remote: true,
    help: "For example an age check. Uses the prompt below.",
  },
  {
    value: "domain",
    group: "Visitor",
    label: "Visitor is on a domain",
    input: "list",
    storefrontOnly: true,
    help: "For example wholesale.example.com. Not checked at checkout.",
  },
  {
    value: "country",
    group: "Location",
    label: "Visitor's country is",
    input: "list",
    help: "Two-letter codes such as US, CA. Uses the shopper's selected or detected country.",
  },
  {
    value: "market",
    group: "Location",
    label: "Visitor is in a Shopify Market",
    input: "list",
    storefrontOnly: true,
    help: "Market handles such as us or eu. Not checked at checkout.",
  },
  {
    value: "ip",
    group: "Location",
    label: "Visitor's IP address is",
    input: "list",
    remote: true,
    help: "Addresses or CIDR ranges, for example 203.0.113.7, 10.0.0.0/8.",
  },
  {
    value: "newsletter",
    group: "Marketing",
    label: "Visitor subscribes to a newsletter",
    input: "audience",
    remote: true,
    help: "Shows an email form; subscribing to the chosen Klaviyo or Mailchimp list unlocks the gate.",
  },
  {
    value: "klaviyo_member",
    group: "Marketing",
    label: "Customer is on a Klaviyo list or segment",
    input: "audience",
    remote: true,
    help: "Checked for signed-in customers by email. Unlocks last a day unless you set a duration.",
  },
  {
    value: "order_count",
    group: "Customer history",
    label: "Customer has placed at least N orders",
    input: "number",
  },
  {
    value: "purchased",
    group: "Customer history",
    label: "Customer has bought a product",
    input: "products",
    help: "Passes if they bought any of these. Run \"Sync purchase history\" in Settings once for past orders.",
  },
  {
    value: "cart_product",
    group: "Cart",
    label: "Cart contains a product",
    input: "products",
  },
  {
    value: "cart_variant",
    group: "Cart",
    label: "Cart contains a variant",
    input: "variants",
  },
  {
    value: "cart_subtotal",
    group: "Cart",
    label: "Cart subtotal is at least",
    input: "amount",
    help: "In your store currency. Other currencies are converted at checkout's exchange rate.",
  },
  {
    value: "date_after",
    group: "Time",
    label: "It's after a date",
    input: "datetime",
    help: "In your store's timezone.",
  },
  {
    value: "date_before",
    group: "Time",
    label: "It's before a date",
    input: "datetime",
    help: "In your store's timezone.",
  },
  {
    value: "schedule",
    group: "Time",
    label: "It's within a weekly schedule",
    input: "schedule",
    help: "In your store's timezone. An end time earlier than the start runs overnight.",
  },
  {
    value: "liquid",
    group: "Special",
    label: "Custom Liquid passes",
    input: "liquid",
    storefrontOnly: true,
    help: "Liquid that outputs true when the visitor may enter. Runs only in secure mode; without it the condition never passes. Not checked at checkout.",
  },
  {
    value: "always",
    group: "Special",
    label: "Always permit",
    input: "none",
    help: "Opens the gate for everyone. Invert it to build exclusions.",
  },
] as const;

export type ConditionType = (typeof CONDITION_TYPES)[number]["value"];

type ConditionMeta = (typeof CONDITION_TYPES)[number] & {
  help?: string;
  /** Input list kind this condition can draw values from. */
  list?: "email" | "passcode";
  /** Checked by our server through the app proxy, which issues a signed token. */
  remote?: boolean;
  /** Checkout functions can't see it, so only the storefront enforces it. */
  storefrontOnly?: boolean;
};

export function conditionMeta(type: string) {
  return CONDITION_TYPES.find((c) => c.value === type) as ConditionMeta | undefined;
}

export const PROVIDERS = [
  { value: "klaviyo", label: "Klaviyo" },
  { value: "mailchimp", label: "Mailchimp" },
] as const;
export type Provider = (typeof PROVIDERS)[number]["value"];
export type AudienceKind = "list" | "segment";

export const REMOTE_CONDITIONS = CONDITION_TYPES.filter((c) => (c as ConditionMeta).remote).map(
  (c) => c.value as ConditionType,
);

/** Default unlock lifetime when a condition doesn't set one: 30 days. */
export const DEFAULT_UNLOCK_MINUTES = 30 * 24 * 60;

export const DENIED_ACTIONS = [
  { value: "login", label: "Ask guests to sign in, show the denied message to others" },
  { value: "message", label: "Show the access-denied message" },
  { value: "redirect", label: "Redirect to another page" },
] as const;

export type DeniedAction = (typeof DENIED_ACTIONS)[number]["value"];

export const STORE_EXCEPTIONS = [
  { value: "home", label: "Home page" },
  { value: "pages", label: "Online store pages" },
  { value: "policies", label: "Policy pages" },
  { value: "search", label: "Search page" },
] as const;

export interface GateResource {
  id: string; // gid://shopify/Product/1
  handle: string;
  title: string;
}

export interface ConditionInput {
  /** Stable id that survives edits; later phases sign unlock tokens against it. */
  uid: string;
  type: ConditionType;
  values: string[];
  inverted: boolean;
  /** Input list used in addition to values (email_in, passcode). */
  listId?: string;
  /** Remote conditions: how long an unlock lasts. Empty = DEFAULT_UNLOCK_MINUTES. */
  minutes?: number;
  /** confirm: the prompt text. */
  prompt?: string;
  /** secret_link: the code in the link. */
  code?: string;
  /** products / variants inputs: display titles, parallel to values (gids). */
  titles?: string[];
  /** amount (store currency) or number (order count). */
  amount?: number;
  /** datetime: local "YYYY-MM-DDTHH:MM" in the store's timezone. */
  at?: string;
  /** newsletter / klaviyo_member: email provider and list (or Klaviyo segment). */
  provider?: Provider;
  audience?: string;
  audienceKind?: AudienceKind;
  /** Display name of the audience. */
  audienceName?: string;
  /** liquid: merchant Liquid that outputs "true" when the condition passes. */
  liquid?: string;
  /** schedule: ISO weekdays (1 = Monday) and a local "HH:MM" window. */
  days?: number[];
  from?: string;
  to?: string;
}

export interface RuleInput {
  conditions: ConditionInput[];
}

export interface GateInput {
  name: string;
  resourceType: ResourceType;
  resources: GateResource[];
  enabled: boolean;
  hideFromLists: boolean;
  hideNavLinks: boolean;
  protect: ProtectMode;
  /** protect = sections: CSS selectors, one per line. */
  sectionSelectors: string;
  seoHidden: boolean;
  deniedAction: DeniedAction;
  deniedMessage: string;
  redirectUrl: string;
  storeExceptions: string[];
  /** resourceType = liquid: Liquid that outputs "true" on pages the gate covers. */
  liquidCode: string;
  rules: RuleInput[];
}

export function newUid() {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0"))
    .join("")
    .slice(0, 12);
}

export function newCondition(type: ConditionType = "tag"): ConditionInput {
  return {
    uid: newUid(),
    type,
    values: [],
    inverted: false,
    ...(type === "secret_link" ? { code: newUid() } : {}),
    ...(type === "order_count" ? { amount: 1 } : {}),
    ...(type === "schedule" ? { days: [1, 2, 3, 4, 5], from: "09:00", to: "17:00" } : {}),
  };
}

/** "CODE -> /pages/x" => { code: "CODE", redirect: "/pages/x" } */
export function parsePasscode(entry: string) {
  const [code, redirect] = entry.split("->").map((s) => s.trim());
  return { code, redirect: redirect || undefined };
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export function isIpOrCidr(value: string) {
  const [ip, bits, extra] = value.split("/");
  if (extra !== undefined) return false;
  const okBits = (max: number) => bits === undefined || (/^\d+$/.test(bits) && +bits <= max);
  if (IPV4.test(ip)) return okBits(32);
  if (/^[0-9a-f:.]+$/i.test(ip) && ip.includes(":")) return okBits(128);
  return false;
}

/** Same-site path or absolute https URL; used for redirects. */
export const isSafeRedirect = (url: string) => /^(https:\/\/|\/(?![/\\]))/.test(url.trim());

export function emptyGate(): GateInput {
  return {
    name: "",
    resourceType: "product",
    resources: [],
    enabled: true,
    hideFromLists: false,
    hideNavLinks: false,
    protect: "page",
    sectionSelectors: "",
    seoHidden: false,
    deniedAction: "login",
    deniedMessage: "",
    redirectUrl: "",
    storeExceptions: [],
    liquidCode: "",
    rules: [{ conditions: [newCondition("signed_in")] }],
  };
}

export function splitList(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Numeric id from a Shopify gid ("gid://shopify/Product/12" -> "12"). */
export function legacyId(gid: string) {
  return gid.split("/").pop() ?? gid;
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const LOCAL_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const MAX_LIQUID = 5000;

/**
 * Merchant Liquid is pasted into a `case` branch of a theme snippet, so it must
 * not close that structure or open blocks that swallow the rest of the file.
 */
export function liquidProblem(code: string): string | null {
  if (!code.trim()) return "enter some Liquid";
  if (code.length > MAX_LIQUID) return `keep it under ${MAX_LIQUID} characters`;
  // Tags start after "{%" (or "{%-"), or on their own line inside {% liquid %}.
  const BLOCKED_TAG =
    /(\{%-?|^|\n)\s*(case|endcase|schema|endschema|raw|endraw|comment|endcomment|doc|enddoc|javascript|endjavascript|stylesheet|endstylesheet)\b/;
  if (BLOCKED_TAG.test(code)) {
    return "case, schema, raw, comment, doc, javascript and stylesheet tags aren't allowed";
  }
  const opens = (code.match(/\{%/g) ?? []).length;
  const closes = (code.match(/%\}/g) ?? []).length;
  if (opens !== closes) return "every {% needs a matching %}";
  return null;
}

/** Human-readable problems with a gate; empty when it can be saved. */
export function validateGate(gate: GateInput): string[] {
  const errors: string[] = [];
  if (!gate.name.trim()) errors.push("Give the gate a name.");
  if (!RESOURCE_TYPES.some((r) => r.value === gate.resourceType)) {
    errors.push("Choose what the gate protects.");
  } else if (gate.resourceType === "liquid") {
    const problem = liquidProblem(gate.liquidCode);
    if (problem) errors.push(`Custom Liquid: ${problem}.`);
    if (gate.protect !== "page") errors.push("Custom Liquid gates protect whole pages.");
  } else if (gate.resourceType !== "store" && gate.resources.length === 0) {
    errors.push("Pick at least one item to protect.");
  }
  if (gate.deniedAction === "redirect" && !/^(https?:\/\/|\/)/.test(gate.redirectUrl.trim())) {
    errors.push("The redirect URL must start with / or https://.");
  }
  if (!PROTECT_MODES.some((p) => p.value === gate.protect)) {
    errors.push("Choose how the gate protects pages.");
  } else if (gate.protect === "commerce" && !PRODUCT_TYPES.includes(gate.resourceType)) {
    errors.push("Hiding price and add to cart only works for gates that cover products.");
  } else if (gate.protect === "sections" && !gate.sectionSelectors.trim()) {
    errors.push("List at least one section or block selector to hide.");
  }
  if (/[<>{}]/.test(gate.sectionSelectors)) {
    errors.push("Section selectors can't contain <, >, { or }.");
  }
  gate.rules.forEach((rule, r) => {
    const where = (i: number) => `Rule ${r + 1}, condition ${i + 1}`;
    if (rule.conditions.length === 0) errors.push(`Rule ${r + 1} has no conditions.`);
    rule.conditions.forEach((c, i) => {
      const meta = conditionMeta(c.type);
      if (!meta) {
        errors.push(`${where(i)}: unknown condition.`);
      } else if (meta.input === "list" && c.values.length === 0 && !c.listId && c.type !== "b2b") {
        errors.push(`${where(i)}: enter at least one value${meta.list ? " or choose a list" : ""}.`);
      } else if (c.type === "email_in" && c.values.some((v) => !EMAIL.test(v))) {
        errors.push(`${where(i)}: "${c.values.find((v) => !EMAIL.test(v))}" isn't an email address.`);
      } else if (c.type === "ip" && c.values.some((v) => !isIpOrCidr(v))) {
        errors.push(`${where(i)}: "${c.values.find((v) => !isIpOrCidr(v))}" isn't an IP address or range.`);
      } else if (c.type === "country" && c.values.some((v) => !/^[a-z]{2}$/i.test(v))) {
        errors.push(`${where(i)}: use two-letter country codes.`);
      } else if (
        c.type === "passcode" &&
        c.values.some((v) => parsePasscode(v).redirect && !isSafeRedirect(parsePasscode(v).redirect!))
      ) {
        errors.push(`${where(i)}: passcode redirects must start with / or https://.`);
      } else if (meta.input === "audience" && !c.audience) {
        errors.push(`${where(i)}: choose a list.`);
      } else if (c.type === "newsletter" && (!c.provider || c.audienceKind === "segment")) {
        errors.push(`${where(i)}: newsletters subscribe to a Klaviyo or Mailchimp list.`);
      } else if (c.type === "klaviyo_member" && c.provider && c.provider !== "klaviyo") {
        errors.push(`${where(i)}: membership is checked in Klaviyo only.`);
      } else if (meta.input === "liquid" && liquidProblem(c.liquid ?? "")) {
        errors.push(`${where(i)}: ${liquidProblem(c.liquid ?? "")}.`);
      } else if (c.type === "secret_link" && !c.code) {
        errors.push(`${where(i)}: the secret link is missing its code.`);
      } else if (c.minutes !== undefined && !(Number.isInteger(c.minutes) && c.minutes >= 0)) {
        errors.push(`${where(i)}: unlock duration must be a whole number of minutes.`);
      } else if ((meta.input === "products" || meta.input === "variants") && c.values.length === 0) {
        errors.push(`${where(i)}: pick at least one item.`);
      } else if (meta.input === "number" && !(Number.isInteger(c.amount) && c.amount! >= 1)) {
        errors.push(`${where(i)}: enter a whole number of at least 1.`);
      } else if (meta.input === "amount" && !(typeof c.amount === "number" && c.amount >= 0)) {
        errors.push(`${where(i)}: enter an amount.`);
      } else if (meta.input === "datetime" && !LOCAL_DATETIME.test(c.at ?? "")) {
        errors.push(`${where(i)}: enter a date and time.`);
      } else if (
        meta.input === "schedule" &&
        (!c.days?.length || !HHMM.test(c.from ?? "") || !HHMM.test(c.to ?? "") || c.from === c.to)
      ) {
        errors.push(`${where(i)}: pick days and different start and end times.`);
      }
    });
  });
  return errors;
}

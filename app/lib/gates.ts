// Shared (client + server) gate types, catalogs and validation.

export const RESOURCE_TYPES = [
  { value: "product", label: "Products" },
  { value: "collection", label: "Collections" },
  { value: "page", label: "Pages" },
  { value: "blog", label: "Blogs" },
  { value: "article", label: "Blog posts" },
  { value: "store", label: "Entire store" },
] as const;

export type ResourceType = (typeof RESOURCE_TYPES)[number]["value"];

/** Resource types chosen with the App Bridge resource picker. */
export const PICKER_TYPES: ResourceType[] = ["product", "collection"];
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
  deniedAction: DeniedAction;
  deniedMessage: string;
  redirectUrl: string;
  storeExceptions: string[];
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
    deniedAction: "login",
    deniedMessage: "",
    redirectUrl: "",
    storeExceptions: [],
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

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Human-readable problems with a gate; empty when it can be saved. */
export function validateGate(gate: GateInput): string[] {
  const errors: string[] = [];
  if (!gate.name.trim()) errors.push("Give the gate a name.");
  if (!RESOURCE_TYPES.some((r) => r.value === gate.resourceType)) {
    errors.push("Choose what the gate protects.");
  } else if (gate.resourceType !== "store" && gate.resources.length === 0) {
    errors.push("Pick at least one item to protect.");
  }
  if (gate.deniedAction === "redirect" && !/^(https?:\/\/|\/)/.test(gate.redirectUrl.trim())) {
    errors.push("The redirect URL must start with / or https://.");
  }
  gate.rules.forEach((rule, r) => {
    const where = (i: number) => `Rule ${r + 1}, condition ${i + 1}`;
    if (rule.conditions.length === 0) errors.push(`Rule ${r + 1} has no conditions.`);
    rule.conditions.forEach((c, i) => {
      const meta = conditionMeta(c.type);
      if (!meta) {
        errors.push(`${where(i)}: unknown condition.`);
      } else if (meta.input === "list" && c.values.length === 0 && !c.listId) {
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
      } else if (c.type === "secret_link" && !c.code) {
        errors.push(`${where(i)}: the secret link is missing its code.`);
      } else if (c.minutes !== undefined && !(Number.isInteger(c.minutes) && c.minutes >= 0)) {
        errors.push(`${where(i)}: unlock duration must be a whole number of minutes.`);
      }
    });
  });
  return errors;
}

// Storefront messages and other shop-level settings, stored as JSON on Shop.settings.

export interface Messages {
  denied: string;
  login: string;
  loginButton: string;
  passcode: string;
  passcodeButton: string;
  passcodeError: string;
  confirm: string;
  confirmButton: string;
  newsletter: string;
  newsletterButton: string;
  newsletterError: string;
  checkout: string;
}

/**
 * Hides payment methods whose name contains one of `methods` when the customer
 * is missing (or has) one of `tags`. Mirrors extensions/payment-rules.
 */
export interface PaymentRule {
  methods: string[];
  when: "missing_tag" | "has_tag";
  tags: string[];
}

export interface ApprovalSettings {
  enabled: boolean;
  pendingTag: string;
  approvedTag: string;
  rejectedTag: string;
}

export interface ShopSettings {
  messages: Messages;
  paymentRules: PaymentRule[];
  approval: ApprovalSettings;
  /** Per-locale overrides keyed by ISO code ("fr", "pt-br"); missing keys use `messages`. */
  translations: Record<string, Partial<Messages>>;
}

export const MESSAGE_FIELDS: { key: keyof Messages; label: string; help?: string; multiline?: boolean }[] = [
  { key: "login", label: "Sign-in prompt", multiline: true },
  { key: "loginButton", label: "Sign-in button" },
  { key: "denied", label: "Access denied message", multiline: true },
  { key: "passcode", label: "Passcode prompt", multiline: true },
  { key: "passcodeButton", label: "Passcode button" },
  { key: "passcodeError", label: "Wrong passcode message" },
  { key: "confirm", label: "Confirmation prompt", help: "Used when a confirm condition has no prompt of its own.", multiline: true },
  { key: "confirmButton", label: "Confirmation button" },
  { key: "newsletter", label: "Newsletter prompt", multiline: true },
  { key: "newsletterButton", label: "Newsletter button" },
  { key: "newsletterError", label: "Newsletter error message" },
  {
    key: "checkout",
    label: "Checkout error",
    help: "Shown when a cart holds a gated product. {title} is replaced with the product name.",
  },
];

export const DEFAULT_SETTINGS: ShopSettings = {
  messages: {
    denied: "Sorry, you don't have access to this page.",
    login: "Please sign in to view this page.",
    loginButton: "Sign in",
    passcode: "Enter the passcode to continue.",
    passcodeButton: "Unlock",
    passcodeError: "That passcode isn't right. Try again.",
    confirm: "Please confirm to continue.",
    confirmButton: "I confirm",
    newsletter: "Subscribe to our newsletter to unlock this page.",
    newsletterButton: "Subscribe",
    newsletterError: "We couldn't subscribe that email. Check it and try again.",
    checkout: "{title} isn't available for your account.",
  },
  translations: {},
  paymentRules: [],
  approval: {
    enabled: false,
    pendingTag: "pending-approval",
    approvedTag: "approved",
    rejectedTag: "rejected",
  },
};

const MESSAGE_KEYS = Object.keys(DEFAULT_SETTINGS.messages) as (keyof Messages)[];
export const LOCALE = /^[a-z]{2,3}(-[a-z0-9]{2,4})?$/;

function cleanMessages(raw: unknown): Partial<Messages> {
  const out: Partial<Messages> = {};
  const src = (raw ?? {}) as Record<string, unknown>;
  for (const key of MESSAGE_KEYS) {
    const value = src[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim();
  }
  return out;
}

const cleanList = (list: unknown) =>
  Array.isArray(list) ? [...new Set(list.map((v) => String(v).trim().toLowerCase()).filter(Boolean))] : [];

/** Reads stored settings, filling gaps with defaults and dropping unknown keys. */
export function getSettings(raw: unknown): ShopSettings {
  const s = (raw ?? {}) as Partial<ShopSettings>;
  const translations: ShopSettings["translations"] = {};
  for (const [locale, msgs] of Object.entries(s.translations ?? {})) {
    const clean = cleanMessages(msgs);
    const code = locale.toLowerCase();
    if (LOCALE.test(code) && Object.keys(clean).length) translations[code] = clean;
  }
  const paymentRules = (Array.isArray(s.paymentRules) ? s.paymentRules : [])
    .map(
      (r): PaymentRule => ({
        methods: cleanList(r?.methods),
        when: r?.when === "has_tag" ? "has_tag" : "missing_tag",
        tags: cleanList(r?.tags),
      }),
    )
    .filter((r) => r.methods.length && r.tags.length);
  const a = { ...DEFAULT_SETTINGS.approval, ...(s.approval ?? {}) };
  const tag = (value: unknown, fallback: string) => (typeof value === "string" && value.trim()) || fallback;
  return {
    messages: { ...DEFAULT_SETTINGS.messages, ...cleanMessages(s.messages) },
    translations,
    paymentRules,
    approval: {
      enabled: a.enabled === true,
      pendingTag: tag(a.pendingTag, DEFAULT_SETTINGS.approval.pendingTag),
      approvedTag: tag(a.approvedTag, DEFAULT_SETTINGS.approval.approvedTag),
      rejectedTag: tag(a.rejectedTag, DEFAULT_SETTINGS.approval.rejectedTag),
    },
  };
}

import type {
  CartValidationsGenerateRunInput,
  CartValidationsGenerateRunResult,
  ValidationError,
} from "../generated/api";
import { hmacHex, type Midstates } from "./hmac";

// Mirrors CheckoutConfig in app/lib/compile.ts.
export type Condition = {
  t: string;
  v: string[];
  i: boolean;
  id?: string;
  n?: number;
  s?: number;
  o?: boolean;
  x?: boolean;
};
export type Rule = { c: Condition[] };
export type GateType = "product" | "collection" | "store" | "variant" | "vendor" | "product_tag";
export type Gate = { id: string; type: GateType; ids: string[]; rules: Rule[] };
export type Config = { gates: Gate[]; message: string; mid?: Midstates };

export type Buyer = {
  signedIn: boolean;
  email: string;
  tags: Set<string>;
  orders: number;
  /** Numeric product ids the customer bought (customer metafield, see app/lib/customers.server.ts). */
  purchased: Set<string>;
  country: string;
  /** B2B purchasing company: numeric id and lowercased name. */
  company: { id: string; name: string } | null;
  /** Is this condition uid unlocked by a valid, unexpired token? */
  unlocked: (uid: string) => boolean;
  cartProducts: Set<string>;
  cartVariants: Set<string>;
  /** Cart subtotal converted to the store currency. */
  subtotal: number;
  /** ISO weekday in shop time, 1 = Monday. */
  weekday: number;
  /** Shop local time is at or after the date slot. */
  dateSlots: boolean[];
  /** Shop local time is inside the schedule slot window. */
  scheduleSlots: boolean[];
};

// The storefront keeps at most 20 tokens (~120 chars each); more is someone stuffing the attribute.
const MAX_TOKEN_CHARS = 2600;
const DEFAULT_MESSAGE = "{title} isn't available for your account.";

const legacy = (gid: string) => gid.split("/").pop() ?? gid;

/**
 * Tokens are "<uid>.<expiresAtSeconds>.<hex hmac>" (app/lib/tokens.server.ts),
 * space-separated. Verifying one costs ~2M instructions and the attribute is
 * shopper-controlled, so input is capped, only the newest token per uid is
 * kept, and nothing is hashed until a gate needs that uid. Functions can't read
 * the clock, so expiry is compared with the shop's local date: a token lasts
 * to the end of its expiry day.
 */
export function tokenChecker(raw: string | null | undefined, mid: Midstates | undefined, today: string) {
  const byUid = new Map<string, [string, string]>();
  if (raw && mid) {
    const capped = raw.length > MAX_TOKEN_CHARS ? raw.slice(-MAX_TOKEN_CHARS) : raw;
    for (const token of capped.split(" ")) {
      const [uid, exp, sig, extra] = token.split(".");
      if (uid && /^\d+$/.test(exp ?? "") && sig && extra === undefined) byUid.set(uid, [exp, sig]);
    }
  }
  const verdicts = new Map<string, boolean>();
  return (uid: string) => {
    let ok = verdicts.get(uid);
    if (ok === undefined) {
      const entry = byUid.get(uid);
      ok = false;
      if (entry && new Date(Number(entry[0]) * 1000).toISOString().slice(0, 10) >= today) {
        ok = hmacHex(mid!, `${uid}.${entry[0]}`) === entry[1];
      }
      verdicts.set(uid, ok);
    }
    return ok;
  };
}

function conditionPasses(c: Condition, buyer: Buyer): boolean {
  // Values were too large to ship to checkout (see compile.ts); the storefront enforces them.
  if (c.x) return true;
  let pass: boolean;
  switch (c.t) {
    case "always":
      pass = true;
      break;
    case "signed_in":
      pass = buyer.signedIn;
      break;
    case "tag":
      pass = c.v.some((tag) => buyer.tags.has(tag));
      break;
    // Only the signed-in customer's email counts, never one typed into checkout.
    case "email_in":
      pass = buyer.signedIn && c.v.includes(buyer.email);
      break;
    case "email_contains":
      pass = buyer.signedIn && c.v.some((part) => buyer.email.includes(part));
      break;
    case "b2b":
      pass =
        buyer.company !== null &&
        (c.v.length === 0 || c.v.includes(buyer.company.id) || c.v.includes(buyer.company.name));
      break;
    case "order_count":
      pass = buyer.signedIn && buyer.orders >= (c.n ?? 1);
      break;
    case "purchased":
      pass = buyer.signedIn && c.v.some((id) => buyer.purchased.has(id));
      break;
    case "cart_product":
      pass = c.v.some((id) => buyer.cartProducts.has(id));
      break;
    case "cart_variant":
      pass = c.v.some((id) => buyer.cartVariants.has(id));
      break;
    case "cart_subtotal":
      pass = buyer.subtotal >= (c.n ?? 0);
      break;
    case "country":
      pass = c.v.includes(buyer.country);
      break;
    case "passcode":
    case "secret_link":
    case "confirm":
    case "ip":
    case "newsletter":
    case "klaviyo_member":
      pass = Boolean(c.id && buyer.unlocked(c.id));
      break;
    case "date_after":
    case "date_before":
      // No slot left in the input query: the storefront enforces it.
      if (c.s === undefined) return true;
      pass = c.t === "date_after" ? buyer.dateSlots[c.s] === true : buyer.dateSlots[c.s] === false;
      break;
    case "schedule": {
      if (c.s === undefined) return true;
      const inSlot = buyer.scheduleSlots[c.s] === true;
      pass = c.v.includes(String(buyer.weekday)) && (c.o ? !inSlot : inSlot);
      break;
    }
    case "domain":
    case "market":
    case "liquid":
      // Not visible to checkout functions; the storefront enforces these.
      return true;
    default:
      // Unknown condition: fail closed.
      pass = false;
  }
  return c.i ? !pass : pass;
}

export function gateOpens(gate: Gate, buyer: Buyer): boolean {
  return gate.rules.some((rule) => rule.c.length > 0 && rule.c.every((c) => conditionPasses(c, buyer)));
}

/** ISO weekday (1 = Monday) of a "YYYY-MM-DD" date. */
export function isoWeekday(date: string) {
  return ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

export function cartValidationsGenerateRun(
  input: CartValidationsGenerateRunInput,
): CartValidationsGenerateRunResult {
  const config = input.validation.config?.jsonValue as Config | undefined;
  const errors: ValidationError[] = [];

  if (config?.gates?.length) {
    const customer = input.cart.buyerIdentity?.customer;
    const time = input.shop.localTime;
    const variants = input.cart.lines.flatMap((l) =>
      l.merchandise.__typename === "ProductVariant" ? [l.merchandise] : [],
    );
    const purchased = customer?.purchased?.jsonValue;
    const company = input.cart.buyerIdentity?.purchasingCompany?.company;
    const rate = Number(input.presentmentCurrencyRate) || 1;

    const buyer: Buyer = {
      signedIn: Boolean(customer),
      email: (customer?.email ?? "").toLowerCase(),
      tags: new Set((customer?.hasTags ?? []).filter((t) => t.hasTag).map((t) => t.tag.toLowerCase())),
      orders: customer?.numberOfOrders ?? 0,
      purchased: new Set(Array.isArray(purchased) ? purchased.map(String) : []),
      country: String(input.localization.country.isoCode).toLowerCase(),
      company: company ? { id: legacy(company.id), name: company.name.toLowerCase() } : null,
      unlocked: tokenChecker(input.cart.tokens?.value, config.mid, time.date),
      cartProducts: new Set(variants.map((v) => legacy(v.product.id))),
      cartVariants: new Set(variants.map((v) => legacy(v.id))),
      subtotal: Number(input.cart.cost.subtotalAmount.amount) / rate,
      weekday: isoWeekday(time.date),
      dateSlots: [time.d0],
      scheduleSlots: [time.w0],
    };

    const openCache = new Map<string, boolean>();
    const isOpen = (gate: Gate) => {
      let open = openCache.get(gate.id);
      if (open === undefined) {
        open = gateOpens(gate, buyer);
        openCache.set(gate.id, open);
      }
      return open;
    };

    const reported = new Set<string>();
    for (const variant of variants) {
      const product = variant.product;
      // One message per product, even when several of its variants are in the cart.
      if (reported.has(product.id)) continue;

      const denied = config.gates.some((gate) => {
        let applies = false;
        switch (gate.type) {
          case "store":
            applies = true;
            break;
          case "product":
            applies = gate.ids.includes(product.id);
            break;
          case "variant":
            applies = gate.ids.includes(variant.id);
            break;
          case "collection":
            applies = product.inCollections.some((m) => m.isMember && gate.ids.includes(m.collectionId));
            break;
          case "vendor":
            applies = gate.ids.includes((product.vendor ?? "").toLowerCase());
            break;
          case "product_tag":
            applies = product.productTags.some((t) => t.hasTag && gate.ids.includes(t.tag.toLowerCase()));
            break;
        }
        return applies && !isOpen(gate);
      });

      if (denied) {
        reported.add(product.id);
        errors.push({
          message: (config.message || DEFAULT_MESSAGE).replace("{title}", product.title),
          target: "$.cart",
        });
      }
    }
  }

  return { operations: [{ validationAdd: { errors } }] };
}

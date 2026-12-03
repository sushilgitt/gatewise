import type {
  CartValidationsGenerateRunInput,
  CartValidationsGenerateRunResult,
  ValidationError,
} from "../generated/api";
import { hmacHex, type Midstates } from "./hmac";

// Mirrors CheckoutConfig in app/lib/compile.ts.
export type Condition = { t: string; v: string[]; i: boolean; x?: boolean; id?: string };
export type Rule = { c: Condition[] };
export type Gate = { id: string; type: "product" | "collection" | "store"; ids: string[]; rules: Rule[] };
export type Config = { gates: Gate[]; message: string; mid?: Midstates };

export type Buyer = {
  signedIn: boolean;
  email: string;
  tags: Set<string>;
  country: string;
  /** Is this condition uid unlocked by a valid, unexpired token? */
  unlocked: (uid: string) => boolean;
};

// The storefront keeps at most 20 tokens (~120 chars each); more is someone stuffing the attribute.
const MAX_TOKEN_CHARS = 2600;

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

const DEFAULT_MESSAGE = "{title} isn't available for your account.";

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
    case "country":
      pass = c.v.includes(buyer.country);
      break;
    case "passcode":
    case "secret_link":
    case "confirm":
    case "ip":
      pass = Boolean(c.id && buyer.unlocked(c.id));
      break;
    case "domain":
    case "market":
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

export function cartValidationsGenerateRun(
  input: CartValidationsGenerateRunInput,
): CartValidationsGenerateRunResult {
  const config = input.validation.config?.jsonValue as Config | undefined;
  const errors: ValidationError[] = [];

  if (config?.gates?.length) {
    const customer = input.cart.buyerIdentity?.customer;
    const buyer: Buyer = {
      signedIn: Boolean(customer),
      email: (customer?.email ?? "").toLowerCase(),
      tags: new Set((customer?.hasTags ?? []).filter((t) => t.hasTag).map((t) => t.tag.toLowerCase())),
      country: String(input.localization.country.isoCode).toLowerCase(),
      unlocked: tokenChecker(input.cart.tokens?.value, config.mid, input.shop.localTime.date),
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
    for (const line of input.cart.lines) {
      const variant = line.merchandise;
      if (variant.__typename !== "ProductVariant") continue;
      const product = variant.product;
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
          case "collection":
            applies = product.inCollections.some((m) => m.isMember && gate.ids.includes(m.collectionId));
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

import { describe, expect, test } from "vitest";
import { createHmac } from "node:crypto";
import { cartValidationsGenerateRun, tokenChecker, type Config } from "../src/cart_validations_generate_run";
import { midstates } from "../src/hmac";

const P1 = "gid://shopify/Product/1";
const P2 = "gid://shopify/Product/2";
const C9 = "gid://shopify/Collection/9";

type Line = { product: string; title?: string; collections?: string[]; variant?: string; vendor?: string; tags?: string[] };
type Customer = {
  email: string;
  tags?: string[];
  orders?: number;
  purchased?: string[];
  company?: { id: string; name: string };
} | null;

type Extra = {
  tokens?: string;
  country?: string;
  today?: string;
  subtotal?: string;
  rate?: string;
  d0?: boolean;
  w0?: boolean;
};

function input(config: Config | null, customer: Customer, lines: Line[], extra: Extra = {}) {
  return {
    validation: { config: config ? { jsonValue: config } : null },
    presentmentCurrencyRate: extra.rate ?? "1.0",
    shop: { localTime: { date: extra.today ?? "2026-12-03", d0: extra.d0 ?? false, w0: extra.w0 ?? false } },
    localization: { country: { isoCode: extra.country ?? "US" } },
    cart: {
      tokens: extra.tokens ? { value: extra.tokens } : null,
      cost: { subtotalAmount: { amount: extra.subtotal ?? "10.0" } },
      buyerIdentity: customer
        ? {
            purchasingCompany: customer.company ? { company: customer.company } : null,
            customer: {
              email: customer.email,
              numberOfOrders: customer.orders ?? 0,
              purchased: customer.purchased ? { jsonValue: customer.purchased } : null,
              hasTags: (customer.tags ?? []).map((tag) => ({ tag, hasTag: true })),
            },
          }
        : null,
      lines: lines.map((l, i) => ({
        merchandise: {
          __typename: "ProductVariant",
          id: l.variant ?? `gid://shopify/ProductVariant/${i}`,
          product: {
            id: l.product,
            title: l.title ?? "Item",
            vendor: l.vendor ?? "Acme",
            productTags: (l.tags ?? []).map((tag) => ({ tag, hasTag: true })),
            inCollections: (l.collections ?? []).map((collectionId) => ({ collectionId, isMember: true })),
          },
        },
      })),
    },
  } as never;
}

const errorsOf = (result: ReturnType<typeof cartValidationsGenerateRun>) =>
  (result.operations[0] as { validationAdd: { errors: { message: string }[] } }).validationAdd.errors;

const gate = (over: Partial<Config["gates"][number]>): Config["gates"][number] => ({
  id: "g1",
  type: "product",
  ids: [P1],
  rules: [{ c: [{ t: "tag", v: ["vip"], i: false }] }],
  ...over,
});
const cfg = (...gates: Config["gates"]): Config => ({ gates, message: "{title} is members-only." });

describe("checkout gate", () => {
  test("no config allows everything", () => {
    expect(errorsOf(cartValidationsGenerateRun(input(null, null, [{ product: P1 }])))).toEqual([]);
  });

  test("guest is blocked from a tag-gated product", () => {
    const errors = errorsOf(cartValidationsGenerateRun(input(cfg(gate({})), null, [{ product: P1, title: "Gold" }])));
    expect(errors).toEqual([{ message: "Gold is members-only.", target: "$.cart" }]);
  });

  test("tagged customer passes, tag match is case-insensitive", () => {
    const run = cartValidationsGenerateRun(input(cfg(gate({})), { email: "a@b.co", tags: ["VIP"] }, [{ product: P1 }]));
    expect(errorsOf(run)).toEqual([]);
  });

  test("ungated products are not affected", () => {
    expect(errorsOf(cartValidationsGenerateRun(input(cfg(gate({})), null, [{ product: P2 }])))).toEqual([]);
  });

  test("collection gate covers its products", () => {
    const g = gate({ type: "collection", ids: [C9], rules: [{ c: [{ t: "signed_in", v: [], i: false }] }] });
    expect(errorsOf(cartValidationsGenerateRun(input(cfg(g), null, [{ product: P2, collections: [C9] }])))).toHaveLength(1);
    expect(
      errorsOf(cartValidationsGenerateRun(input(cfg(g), { email: "x@y.z" }, [{ product: P2, collections: [C9] }]))),
    ).toEqual([]);
  });

  test("store gate covers every product; one error per product", () => {
    const g = gate({ type: "store", ids: [], rules: [{ c: [{ t: "signed_in", v: [], i: false }] }] });
    const errors = errorsOf(
      cartValidationsGenerateRun(input(cfg(g), null, [{ product: P1 }, { product: P1 }, { product: P2 }])),
    );
    expect(errors).toHaveLength(2);
  });

  test("rules are ORed, conditions ANDed", () => {
    const g = gate({
      rules: [
        { c: [{ t: "tag", v: ["wholesale"], i: false }, { t: "email_contains", v: ["@acme.com"], i: false }] },
        { c: [{ t: "email_in", v: ["boss@other.com"], i: false }] },
      ],
    });
    const run = (email: string, tags: string[] = []) =>
      errorsOf(cartValidationsGenerateRun(input(cfg(g), { email, tags }, [{ product: P1 }])));
    expect(run("joe@acme.com", ["wholesale"])).toEqual([]);
    expect(run("joe@acme.com")).toHaveLength(1);
    expect(run("joe@gmail.com", ["wholesale"])).toHaveLength(1);
    expect(run("Boss@Other.com")).toEqual([]);
  });

  test("inverted condition excludes a tag", () => {
    const g = gate({
      rules: [{ c: [{ t: "signed_in", v: [], i: false }, { t: "tag", v: ["banned"], i: true }] }],
    });
    const run = (tags: string[]) =>
      errorsOf(cartValidationsGenerateRun(input(cfg(g), { email: "a@b.co", tags }, [{ product: P1 }])));
    expect(run([])).toEqual([]);
    expect(run(["banned"])).toHaveLength(1);
  });

  test("gate with no rules blocks everyone; unknown conditions fail closed", () => {
    expect(
      errorsOf(cartValidationsGenerateRun(input(cfg(gate({ rules: [] })), { email: "a@b.co" }, [{ product: P1 }]))),
    ).toHaveLength(1);
    const unknown = gate({ rules: [{ c: [{ t: "mystery", v: [], i: false }] }] });
    expect(
      errorsOf(cartValidationsGenerateRun(input(cfg(unknown), { email: "a@b.co" }, [{ product: P1 }]))),
    ).toHaveLength(1);
  });

  test("email lists dropped for size (x) are left to the storefront", () => {
    const g = gate({ rules: [{ c: [{ t: "email_in", v: [], i: false, x: true }] }] });
    expect(errorsOf(cartValidationsGenerateRun(input(cfg(g), null, [{ product: P1 }])))).toEqual([]);
  });
});

const SECRET = "a".repeat(64);
const sign = (uid: string, exp: number, secret = SECRET) =>
  `${uid}.${exp}.${createHmac("sha256", secret).update(`${uid}.${exp}`).digest("hex")}`;
// 2026-12-10 and 2026-11-01, as epoch seconds
const FUTURE = Date.UTC(2026, 11, 10) / 1000;
const PAST = Date.UTC(2026, 10, 1) / 1000;

describe("unlock tokens at checkout", () => {
  const passcodeGate = gate({ rules: [{ c: [{ t: "passcode", v: [], i: false, id: "uid123" }] }] });
  const config = { ...cfg(passcodeGate), mid: midstates(SECRET) };
  const run = (tokens?: string, today?: string) =>
    errorsOf(cartValidationsGenerateRun(input(config, null, [{ product: P1 }], { tokens, today })));

  test("a valid token unlocks", () => {
    expect(run(sign("uid123", FUTURE))).toEqual([]);
  });

  test("missing, forged, wrong-uid and expired tokens are rejected", () => {
    expect(run()).toHaveLength(1);
    expect(run(sign("uid123", FUTURE, "b".repeat(64)))).toHaveLength(1);
    expect(run(sign("other", FUTURE))).toHaveLength(1);
    expect(run(sign("uid123", PAST))).toHaveLength(1);
    // Tampering with the expiry breaks the signature.
    expect(run(sign("uid123", PAST).replace(String(PAST), String(FUTURE)))).toHaveLength(1);
  });

  test("a token lasts to the end of its expiry day in shop time", () => {
    expect(run(sign("uid123", FUTURE), "2026-12-10")).toEqual([]);
    expect(run(sign("uid123", FUTURE), "2026-12-11")).toHaveLength(1);
  });

  test("works among other tokens and ignores junk", () => {
    expect(run(`junk x.y ${sign("other", FUTURE)} ${sign("uid123", FUTURE)}`)).toEqual([]);
  });

  test("without midstates no token passes", () => {
    const noMid = cfg(passcodeGate);
    expect(
      errorsOf(cartValidationsGenerateRun(input(noMid, null, [{ product: P1 }], { tokens: sign("uid123", FUTURE) }))),
    ).toHaveLength(1);
  });

  test("hashes only uids a gate asks about, once each", () => {
    const check = tokenChecker(`${sign("a", FUTURE)} ${sign("b", FUTURE)}`, midstates(SECRET), "2026-12-03");
    expect(check("a")).toBe(true);
    expect(check("a")).toBe(true);
    expect(check("zzz")).toBe(false);
  });
});

describe("B2B", () => {
  const co = { id: "gid://shopify/Company/7", name: "Acme Wholesale" };
  test("any company, or listed companies by id or name", () => {
    const any = gate({ rules: [{ c: [{ t: "b2b", v: [], i: false }] }] });
    expect(errorsOf(cartValidationsGenerateRun(input(cfg(any), { email: "a@b.co", company: co }, [{ product: P1 }])))).toEqual([]);
    expect(errorsOf(cartValidationsGenerateRun(input(cfg(any), { email: "a@b.co" }, [{ product: P1 }])))).toHaveLength(1);
    const listed = gate({ rules: [{ c: [{ t: "b2b", v: ["7"], i: false }] }] });
    expect(errorsOf(cartValidationsGenerateRun(input(cfg(listed), { email: "a@b.co", company: co }, [{ product: P1 }])))).toEqual([]);
    const byName = gate({ rules: [{ c: [{ t: "b2b", v: ["acme wholesale"], i: false }] }] });
    expect(errorsOf(cartValidationsGenerateRun(input(cfg(byName), { email: "a@b.co", company: co }, [{ product: P1 }])))).toEqual([]);
    const other = gate({ rules: [{ c: [{ t: "b2b", v: ["8"], i: false }] }] });
    expect(errorsOf(cartValidationsGenerateRun(input(cfg(other), { email: "a@b.co", company: co }, [{ product: P1 }])))).toHaveLength(1);
  });
});

describe("location and storefront-only conditions at checkout", () => {
  test("country uses the checkout's country", () => {
    const g = gate({ rules: [{ c: [{ t: "country", v: ["ca", "us"], i: false }] }] });
    expect(errorsOf(cartValidationsGenerateRun(input(cfg(g), null, [{ product: P1 }], { country: "US" })))).toEqual([]);
    expect(errorsOf(cartValidationsGenerateRun(input(cfg(g), null, [{ product: P1 }], { country: "FR" })))).toHaveLength(1);
  });

  test("domain and market pass at checkout (enforced on the storefront)", () => {
    const g = gate({ rules: [{ c: [{ t: "market", v: ["eu"], i: false }, { t: "domain", v: ["b2b.shop.com"], i: false }] }] });
    expect(errorsOf(cartValidationsGenerateRun(input(cfg(g), null, [{ product: P1 }])))).toEqual([]);
  });
});

describe("phase 3: commerce gates and conditions", () => {
  const run = (config: Config, customer: Customer, lines: Line[], extra: Extra = {}) =>
    errorsOf(cartValidationsGenerateRun(input(config, customer, lines, extra)));
  const buyer = { email: "a@b.co" };

  test("variant gates only block the gated variant", () => {
    const g = gate({ type: "variant", ids: ["gid://shopify/ProductVariant/77"] });
    expect(run(cfg(g), null, [{ product: P1, variant: "gid://shopify/ProductVariant/77" }])).toHaveLength(1);
    expect(run(cfg(g), null, [{ product: P1, variant: "gid://shopify/ProductVariant/78" }])).toEqual([]);
  });

  test("vendor and product tag gates match case-insensitively", () => {
    expect(run(cfg(gate({ type: "vendor", ids: ["acme"] })), null, [{ product: P1, vendor: "ACME" }])).toHaveLength(1);
    expect(run(cfg(gate({ type: "vendor", ids: ["globex"] })), null, [{ product: P1 }])).toEqual([]);
    const tagGate = gate({ type: "product_tag", ids: ["wholesale"] });
    expect(run(cfg(tagGate), null, [{ product: P2, tags: ["Wholesale"] }])).toHaveLength(1);
    expect(run(cfg(tagGate), null, [{ product: P2, tags: ["retail"] }])).toEqual([]);
  });

  test("one error per product even with several variants in the cart", () => {
    const lines = [
      { product: P1, variant: "gid://shopify/ProductVariant/1" },
      { product: P1, variant: "gid://shopify/ProductVariant/2" },
    ];
    expect(run(cfg(gate({})), null, lines)).toHaveLength(1);
  });

  test("order count and purchase history need a signed-in customer", () => {
    const orders = gate({ rules: [{ c: [{ t: "order_count", v: [], n: 2, i: false }] }] });
    expect(run(cfg(orders), { ...buyer, orders: 2 }, [{ product: P1 }])).toEqual([]);
    expect(run(cfg(orders), { ...buyer, orders: 1 }, [{ product: P1 }])).toHaveLength(1);
    const bought = gate({ rules: [{ c: [{ t: "purchased", v: ["555"], i: false }] }] });
    expect(run(cfg(bought), { ...buyer, purchased: ["555"] }, [{ product: P1 }])).toEqual([]);
    expect(run(cfg(bought), buyer, [{ product: P1 }])).toHaveLength(1);
    expect(run(cfg(bought), null, [{ product: P1 }])).toHaveLength(1);
  });

  test("cart conditions use numeric ids and the store-currency subtotal", () => {
    const withP2 = gate({ rules: [{ c: [{ t: "cart_product", v: ["2"], i: false }] }] });
    expect(run(cfg(withP2), null, [{ product: P1 }, { product: P2 }])).toEqual([]);
    expect(run(cfg(withP2), null, [{ product: P1 }])).toHaveLength(1);
    const min = gate({ rules: [{ c: [{ t: "cart_subtotal", v: [], n: 100, i: false }] }] });
    expect(run(cfg(min), null, [{ product: P1 }], { subtotal: "150.0", rate: "1.0" })).toEqual([]);
    // 150 EUR at a rate of 2.0 is 75 in the store currency.
    expect(run(cfg(min), null, [{ product: P1 }], { subtotal: "150.0", rate: "2.0" })).toHaveLength(1);
  });

  test("date and schedule conditions read their time slot", () => {
    const after = gate({ rules: [{ c: [{ t: "date_after", v: [], s: 0, i: false }] }] });
    expect(run(cfg(after), null, [{ product: P1 }], { d0: true })).toEqual([]);
    expect(run(cfg(after), null, [{ product: P1 }], { d0: false })).toHaveLength(1);
    const before = gate({ rules: [{ c: [{ t: "date_before", v: [], s: 0, i: false }] }] });
    expect(run(cfg(before), null, [{ product: P1 }], { d0: false })).toEqual([]);
    // No slot: enforced on the storefront only.
    expect(run(cfg(gate({ rules: [{ c: [{ t: "date_after", v: [], i: false }] }] })), null, [{ product: P1 }])).toEqual([]);

    // 2026-12-03 is a Thursday (ISO 4).
    const weekdays = gate({ rules: [{ c: [{ t: "schedule", v: ["4"], s: 0, i: false }] }] });
    expect(run(cfg(weekdays), null, [{ product: P1 }], { w0: true })).toEqual([]);
    expect(run(cfg(weekdays), null, [{ product: P1 }], { w0: false })).toHaveLength(1);
    expect(run(cfg(weekdays), null, [{ product: P1 }], { w0: true, today: "2026-12-05" })).toHaveLength(1);
    const overnight = gate({ rules: [{ c: [{ t: "schedule", v: ["4"], s: 0, o: true, i: false }] }] });
    expect(run(cfg(overnight), null, [{ product: P1 }], { w0: false })).toEqual([]);
    expect(run(cfg(overnight), null, [{ product: P1 }], { w0: true })).toHaveLength(1);
  });
});

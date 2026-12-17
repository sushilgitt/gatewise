import { describe, expect, test } from "vitest";
import { compile, MAX_CHECKOUT_BYTES, type CompilableGate } from "./compile";
import { DEFAULT_SETTINGS } from "./settings";
import { cartValidationsGenerateRun } from "../../extensions/checkout-gate/src/cart_validations_generate_run";

const base: CompilableGate = {
  id: "g1",
  enabled: true,
  resourceType: "product",
  resources: [{ id: "gid://shopify/Product/42", handle: "gold", title: "Gold" }],
  hideFromLists: true,
  hideNavLinks: false,
  deniedAction: "login",
  deniedMessage: null,
  redirectUrl: null,
  storeExceptions: [],
  rules: [{ conditions: [{ type: "tag", params: { uid: "u1", values: [" VIP ", "vip", "Gold"] }, inverted: false }] }],
};

describe("compile", () => {
  test("storefront uses numeric ids and handles; values are normalised", () => {
    const { storefront } = compile([base], DEFAULT_SETTINGS);
    expect(storefront.gates[0]).toMatchObject({
      id: "g1",
      type: "product",
      ids: ["42"],
      handles: ["gold"],
      hide: true,
      rules: [{ c: [{ t: "tag", v: ["vip", "gold"], i: false }] }],
    });
  });

  test("checkout keeps gids, skips content gates and disabled gates, and collects vars", () => {
    const gates: CompilableGate[] = [
      base,
      { ...base, id: "g2", resourceType: "page", resources: [{ id: "gid://shopify/Page/1", handle: "p", title: "P" }] },
      { ...base, id: "g3", enabled: false },
      {
        ...base,
        id: "g4",
        resourceType: "collection",
        resources: [{ id: "gid://shopify/Collection/7", handle: "c", title: "C" }],
      },
    ];
    const { checkout, vars, storefront } = compile(gates, DEFAULT_SETTINGS);
    expect(storefront.gates.map((g) => g.id)).toEqual(["g1", "g2", "g4"]);
    expect(checkout.gates.map((g) => g.id)).toEqual(["g1", "g4"]);
    expect(checkout.gates[0].ids).toEqual(["gid://shopify/Product/42"]);
    expect(vars).toEqual({ tags: ["vip", "gold"], productTags: [], collectionIds: ["gid://shopify/Collection/7"] });
  });

  test("oversized email lists are dropped from checkout with a warning", () => {
    const emails = Array.from({ length: 600 }, (_, i) => `customer${i}@example.com`);
    const gate = { ...base, rules: [{ conditions: [{ type: "email_in", params: { values: emails }, inverted: false }] }] };
    const { checkout, storefront, warnings } = compile([gate], DEFAULT_SETTINGS);
    expect(storefront.gates[0].rules[0].c[0].v).toHaveLength(600);
    expect(checkout.gates[0].rules[0].c[0]).toMatchObject({ v: [], x: true });
    expect(JSON.stringify(checkout).length).toBeLessThan(MAX_CHECKOUT_BYTES);
    expect(warnings[0]).toMatch(/Email lists/);
  });

  test("compiled checkout config drives the function end to end", () => {
    const { checkout } = compile([base], DEFAULT_SETTINGS);
    const run = (tags: string[] | null) =>
      cartValidationsGenerateRun({
        validation: { config: { jsonValue: checkout } },
        shop: { localTime: { date: "2026-12-03" } },
        localization: { country: { isoCode: "US" } },
        presentmentCurrencyRate: "1.0",
        cart: {
          cost: { subtotalAmount: { amount: "10.0" } },
          tokens: null,
          buyerIdentity: tags
            ? { customer: { email: "a@b.co", hasTags: tags.map((tag) => ({ tag, hasTag: true })) } }
            : null,
          lines: [
            {
              merchandise: {
                __typename: "ProductVariant",
                id: "gid://shopify/ProductVariant/1",
                product: { id: "gid://shopify/Product/42", title: "Gold", inCollections: [] },
              },
            },
          ],
        },
      } as never).operations[0];
    expect(run(["vip"])).toEqual({ validationAdd: { errors: [] } });
    expect(run(null)).toEqual({
      validationAdd: { errors: [{ message: "Gold isn't available for your account.", target: "$.cart" }] },
    });
  });
});

describe("phase 2: remote conditions, lists and tokens", () => {
  const secret = "f".repeat(64);
  const remoteGate: CompilableGate = {
    ...base,
    rules: [
      {
        conditions: [
          { type: "passcode", params: { uid: "pc1", values: ["SECRET-CODE"] }, inverted: false },
        ],
      },
      { conditions: [{ type: "confirm", params: { uid: "cf1", prompt: "I am 18+" }, inverted: false }] },
      { conditions: [{ type: "email_in", params: { uid: "em1", values: [], listId: "L1" }, inverted: false }] },
    ],
  };

  test("remote conditions ship only their uid; passcodes never leave the server", () => {
    const lists = new Map([["L1", [{ v: "Listed@Example.com" }]]]);
    const { storefront, checkout } = compile([remoteGate], DEFAULT_SETTINGS, { lists, secret });
    const [passcode, confirm, email] = storefront.gates[0].rules.map((r) => r.c[0]);
    expect(passcode).toEqual({ t: "passcode", v: [], i: false, id: "pc1" });
    expect(confirm).toEqual({ t: "confirm", v: [], i: false, id: "cf1", p: "I am 18+" });
    expect(email.v).toEqual(["listed@example.com"]);
    expect(JSON.stringify(storefront)).not.toContain("SECRET-CODE");
    expect(JSON.stringify(checkout)).not.toContain("SECRET-CODE");
    // Prompts are storefront-only; checkout gets the HMAC midstates, never the secret.
    expect(checkout.gates[0].rules[1].c[0].p).toBeUndefined();
    expect(checkout.mid?.i).toHaveLength(8);
    expect(JSON.stringify(checkout)).not.toContain(secret);
  });

  test("a token signed by the server opens the gate at checkout", async () => {
    const { signToken } = await import("./tokens.server");
    const { checkout } = compile([remoteGate], DEFAULT_SETTINGS, { secret });
    const run = (tokens: string | null) =>
      cartValidationsGenerateRun({
        validation: { config: { jsonValue: checkout } },
        shop: { localTime: { date: new Date().toISOString().slice(0, 10) } },
        localization: { country: { isoCode: "US" } },
        presentmentCurrencyRate: "1.0",
        cart: {
          cost: { subtotalAmount: { amount: "10.0" } },
          tokens: tokens ? { value: tokens } : null,
          buyerIdentity: null,
          lines: [
            {
              merchandise: {
                __typename: "ProductVariant",
                id: "gid://shopify/ProductVariant/1",
                product: { id: "gid://shopify/Product/42", title: "Gold", inCollections: [] },
              },
            },
          ],
        },
      } as never).operations[0] as { validationAdd: { errors: unknown[] } };
    expect(run(null).validationAdd.errors).toHaveLength(1);
    expect(run(signToken(secret, "pc1", 60)).validationAdd.errors).toEqual([]);
    expect(run(signToken("0".repeat(64), "pc1", 60)).validationAdd.errors).toHaveLength(1);
  });

  test("translations are published with the storefront config", () => {
    const { storefront } = compile([], { ...DEFAULT_SETTINGS, translations: { fr: { denied: "Accès refusé" } } });
    expect(storefront.msgs).toEqual({ fr: { denied: "Accès refusé" } });
  });
});

describe("removed features fail closed", () => {
  test("a rule with a removed condition can't open; other rules still work", () => {
    const gate: CompilableGate = {
      ...base,
      rules: [
        { conditions: [{ type: "newsletter", params: { uid: "n1" }, inverted: false }] },
        { conditions: [{ type: "tag", params: { uid: "u1", values: ["vip"] }, inverted: false }] },
      ],
    };
    const { storefront, checkout, warnings } = compile([gate], DEFAULT_SETTINGS);
    expect(storefront.gates[0].rules).toEqual([{ c: [{ t: "tag", v: ["vip"], i: false }] }]);
    expect(checkout.gates[0].rules).toEqual([{ c: [{ t: "tag", v: ["vip"], i: false }] }]);
    expect(warnings.join(" ")).toMatch(/features that have been removed/);
  });

  test("a gate whose only rule is removed stays closed at checkout", () => {
    const gate: CompilableGate = {
      ...base,
      rules: [{ conditions: [{ type: "klaviyo_member", params: { uid: "k1" }, inverted: false }] }],
    };
    const { checkout } = compile([gate], DEFAULT_SETTINGS);
    expect(checkout.gates[0].rules).toEqual([]);
    const errors = cartValidationsGenerateRun({
      validation: { config: { jsonValue: checkout } },
      presentmentCurrencyRate: "1.0",
      shop: { localTime: { date: "2026-12-03", d0: false, w0: false } },
      localization: { country: { isoCode: "US" } },
      cart: {
        tokens: null,
        cost: { subtotalAmount: { amount: "10.0" } },
        buyerIdentity: { purchasingCompany: null, customer: { email: "a@b.co", numberOfOrders: 0, purchased: null, hasTags: [] } },
        lines: [{ merchandise: { __typename: "ProductVariant", id: "gid://shopify/ProductVariant/1", product: { id: "gid://shopify/Product/42", title: "Gold", vendor: "", productTags: [], inCollections: [] } } }],
      },
    } as never).operations[0].validationAdd?.errors ?? [];
    expect(errors).toHaveLength(1);
  });

  test("gates on the removed custom Liquid resource are left out", () => {
    const gate: CompilableGate = { ...base, resourceType: "liquid", resources: [] };
    const { storefront, checkout, warnings } = compile([gate], DEFAULT_SETTINGS);
    expect(storefront.gates).toEqual([]);
    expect(checkout.gates).toEqual([]);
    expect(warnings.length).toBeGreaterThan(0);
  });
});

describe("phase 3: commerce compile", () => {
  const cond = (type: string, params: object, inverted = false) => ({ type, params, inverted });
  const withRule = (over: Partial<CompilableGate>, ...conditions: ReturnType<typeof cond>[]): CompilableGate => ({
    ...base,
    ...over,
    rules: [{ conditions }],
  });

  test("named gates lowercase their names; variant gates keep gids at checkout", () => {
    const vendor = withRule(
      { id: "v", resourceType: "vendor", resources: [{ id: "acme", handle: "", title: " ACME " }] },
      cond("always", {}),
    );
    const tag = withRule(
      { id: "t", resourceType: "product_tag", resources: [{ id: "x", handle: "", title: "Wholesale" }] },
      cond("always", {}),
    );
    const variant = withRule(
      { id: "va", resourceType: "variant", resources: [{ id: "gid://shopify/ProductVariant/9", handle: "", title: "V" }] },
      cond("always", {}),
    );
    const { storefront, checkout, vars } = compile([vendor, tag, variant], DEFAULT_SETTINGS);
    expect(storefront.gates.map((g) => g.ids)).toEqual([["acme"], ["wholesale"], ["9"]]);
    expect(checkout.gates.map((g) => g.ids)).toEqual([["acme"], ["wholesale"], ["gid://shopify/ProductVariant/9"]]);
    expect(vars.productTags).toEqual(["wholesale"]);
  });

  test("protect mode and section selectors reach the storefront", () => {
    const gate = { ...base, protect: "sections", sectionSelectors: "#a\n .b {x}\n\n" };
    expect(compile([gate], DEFAULT_SETTINGS).storefront.gates[0]).toMatchObject({ pm: "sections", sel: "#a, .b x" });
    expect(compile([base], DEFAULT_SETTINGS).storefront.gates[0]).toMatchObject({ pm: "page", sel: "" });
  });

  test("numbers, ids and money compile per target", () => {
    const gate = withRule(
      {},
      cond("order_count", { amount: 3 }),
      cond("cart_product", { values: ["gid://shopify/Product/5"] }),
      cond("cart_subtotal", { amount: 49.99 }),
    );
    const { storefront, checkout } = compile([gate], DEFAULT_SETTINGS);
    expect(storefront.gates[0].rules[0].c).toEqual([
      { t: "order_count", v: [], i: false, n: 3 },
      { t: "cart_product", v: ["5"], i: false },
      { t: "cart_subtotal", v: [], i: false, n: 4999 },
    ]);
    expect(checkout.gates[0].rules[0].c[2]).toEqual({ t: "cart_subtotal", v: [], i: false, n: 49.99 });
  });

  test("dates use the store timezone; checkout gets time slots", () => {
    const gate = withRule(
      {},
      cond("date_after", { at: "2026-12-24T09:00" }),
      cond("schedule", { days: [1, 2], from: "22:00", to: "06:00" }),
    );
    const { storefront, checkout, vars, warnings } = compile([gate], DEFAULT_SETTINGS, { timeZone: "America/New_York" });
    const [date, schedule] = storefront.gates[0].rules[0].c;
    expect(date.n).toBe(Date.UTC(2026, 11, 24, 14, 0) / 1000);
    expect(schedule).toMatchObject({ v: ["1", "2"], f: "2200", e: "0600" });
    expect(checkout.gates[0].rules[0].c).toEqual([
      { t: "date_after", v: [], i: false, s: 0 },
      { t: "schedule", v: ["1", "2"], i: false, s: 0, o: true },
    ]);
    expect(vars).toMatchObject({ d0: "2026-12-24T09:00:00", w0s: "06:00:00", w0e: "22:00:00" });
    expect(warnings).toEqual([]);
  });

  test("time conditions beyond the slots stay storefront-only", () => {
    const gate = withRule({}, cond("date_after", { at: "2026-12-24T09:00" }), cond("date_before", { at: "2027-01-01T00:00" }));
    const { checkout, warnings } = compile([gate], DEFAULT_SETTINGS);
    expect(checkout.gates[0].rules[0].c[1].s).toBeUndefined();
    expect(warnings[0]).toMatch(/Checkout checks up to 1 date/);
  });
});

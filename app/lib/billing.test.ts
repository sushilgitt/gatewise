import { describe, expect, test, vi } from "vitest";

vi.mock("../shopify.server", () => ({ authenticate: { admin: vi.fn() }, unauthenticated: { admin: vi.fn() } }));

import { planFromSubscriptions, planSelectionUrl } from "./billing.server";
import { allowsFeature, planFor, planFromSubscriptionName, planProblems, PLANS } from "./plans";
import { compile, type CompilableGate } from "./compile";
import { DEFAULT_SETTINGS } from "./settings";
import { simulate, type Visitor } from "./debug";

const free = planFor("free");
const basic = planFor("basic");
const pro = planFor("pro");

describe("plans", () => {
  test("unknown handles fall back to Free", () => {
    expect(planFor(undefined).handle).toBe("free");
    expect(planFor("enterprise").handle).toBe("free");
  });

  test("subscription names map to plans", () => {
    expect(planFromSubscriptionName("Pro").handle).toBe("pro");
    expect(planFromSubscriptionName("Gatewise Basic").handle).toBe("basic");
    expect(planFromSubscriptionName("Something else").handle).toBe("free");
  });

  test("each plan includes everything below it", () => {
    for (let i = 1; i < PLANS.length; i++) {
      for (const f of PLANS[i - 1].features) expect(allowsFeature(PLANS[i], f)).toBe(true);
    }
  });

  const gate = (types: string[], resourceType = "product") => ({
    resourceType,
    rules: [{ conditions: types.map((type) => ({ type })) }],
  });

  test("gate count only blocks new gates", () => {
    expect(planProblems(free, gate(["tag"]), 1, true)[0]).toMatch(/includes 1 gate/);
    expect(planProblems(free, gate(["tag"]), 5, false)).toEqual([]);
    expect(planProblems(pro, gate(["tag"]), 500, true)).toEqual([]);
  });

  test("Free allows customer conditions only; paid plans allow every condition", () => {
    expect(planProblems(free, gate(["passcode"]), 0, true)[0]).toMatch(/needs the Basic plan/);
    expect(planProblems(free, gate(["tag", "email_in"]), 0, true)).toEqual([]);
    expect(planProblems(basic, gate(["passcode", "ip", "cart_product"]), 0, true)).toEqual([]);
    expect(planProblems(pro, gate(["passcode", "order_count"]), 0, true)).toEqual([]);
  });
});

describe("billing", () => {
  test("only active subscriptions count; trials are reported while running", () => {
    expect(planFromSubscriptions([]).plan.handle).toBe("free");
    expect(planFromSubscriptions([{ name: "Pro", status: "PENDING", trialDays: 0, createdAt: new Date().toISOString() }]).plan.handle).toBe("free");
    const trial = planFromSubscriptions([{ name: "Basic", status: "ACTIVE", trialDays: 15, createdAt: new Date().toISOString() }]);
    expect(trial.plan.handle).toBe("basic");
    expect(trial.trialEndsAt!.getTime()).toBeGreaterThan(Date.now());
    const old = planFromSubscriptions([{ name: "Basic", status: "ACTIVE", trialDays: 15, createdAt: "2020-01-01T00:00:00Z" }]);
    expect(old.trialEndsAt).toBeNull();
  });

  test("app handle comes from the Admin API, not a guessed default", async () => {
    const { appHandle } = await import("./billing.server");
    const graphql = async () =>
      new Response(JSON.stringify({ data: { currentAppInstallation: { app: { handle: "gatewise-7x" } } } }));
    expect(await appHandle(graphql as never)).toBe("gatewise-7x");
  });

  test("plan selection URL uses the store and app handles", () => {
    expect(planSelectionUrl("demo.myshopify.com", "gatewise-pro")).toBe(
      "https://admin.shopify.com/store/demo/charges/gatewise-pro/pricing_plans",
    );
  });
});

describe("access debugger", () => {
  const base: CompilableGate = {
    id: "g1",
    enabled: true,
    resourceType: "collection",
    resources: [{ id: "gid://shopify/Collection/7", handle: "vip", title: "VIP" }],
    hideFromLists: false,
    hideNavLinks: false,
    protect: "commerce",
    deniedAction: "login",
    deniedMessage: null,
    redirectUrl: null,
    storeExceptions: [],
    rules: [
      { conditions: [{ type: "tag", params: { values: ["VIP"] }, inverted: false }] },
      {
        conditions: [
          { type: "order_count", params: { amount: 3 }, inverted: false },
          { type: "country", params: { values: ["CA"] }, inverted: true },
        ],
      },
    ],
  };
  const visitor = (over: Partial<Visitor> = {}): Visitor => ({
    signedIn: true,
    email: "a@b.co",
    tags: [],
    orders: 0,
    country: "US",
    company: "",
    market: "",
    host: "",
    subtotalCents: 0,
    cartProducts: [],
    cartVariants: [],
    now: 0,
    weekday: 1,
    hhmm: 900,
    unlockedRemote: false,
    ...over,
  });
  const { storefront } = compile([base], DEFAULT_SETTINGS);
  const productInVip = { template: "product" as const, id: "1", collections: ["7"] };

  test("explains why a gate covers the page and what the visitor sees", () => {
    const [r] = simulate(storefront, visitor(), productInVip);
    expect(r).toMatchObject({ applies: true, appliesWhy: "The product is in a gated collection", open: false });
    expect(r.effect).toBe("Price and add to cart are hidden");
    expect(r.rules[0].conditions[0]).toMatchObject({ pass: false, why: "Customer tags: none" });
  });

  test("tags match case-insensitively; inverted conditions are labelled", () => {
    expect(simulate(storefront, visitor({ tags: ["vip"] }), productInVip)[0].open).toBe(true);
    const [r] = simulate(storefront, visitor({ orders: 3 }), productInVip);
    expect(r.open).toBe(true);
    expect(r.rules[1].conditions[1]).toMatchObject({ pass: true, label: expect.stringMatching(/^NOT /) });
    expect(simulate(storefront, visitor({ orders: 3, country: "CA" }), productInVip)[0].open).toBe(false);
  });

  test("guests never pass customer conditions", () => {
    expect(simulate(storefront, visitor({ signedIn: false, tags: ["vip"] }), productInVip)[0].open).toBe(false);
  });

  test("pages outside the gate aren't covered", () => {
    expect(simulate(storefront, visitor(), { template: "product", id: "1", collections: ["8"] })[0].applies).toBe(false);
  });
});

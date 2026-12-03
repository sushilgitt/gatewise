import { beforeAll, describe, expect, test, vi } from "vitest";

// api.server reaches Shopify through shopify.server, which needs app credentials at import.
vi.mock("../shopify.server", () => ({ unauthenticated: { admin: vi.fn() } }));

import { decrypt, encrypt, sha256 } from "./crypto.server";
import { klaviyoEmailFilter, mailchimpBase } from "./integrations.server";
import { apiError, KEY_PREFIX, normalizeGate, rateLimited, RATE_PER_MINUTE } from "./api.server";
import { readListBody } from "./apiLists.server";
import { emptyGate, validateGate, newCondition } from "./gates";
import { compile, type CompilableGate } from "./compile";
import { DEFAULT_SETTINGS } from "./settings";
import { signToken } from "./tokens.server";
import { cartValidationsGenerateRun } from "../../extensions/checkout-gate/src/cart_validations_generate_run";

beforeAll(() => {
  process.env.ENCRYPTION_KEY = "a".repeat(64);
});

async function thrownStatus(run: () => unknown) {
  try {
    run();
  } catch (e) {
    if (e instanceof Response) return { status: e.status, body: await e.json() };
    throw e;
  }
  return null;
}

describe("credentials", () => {
  test("encrypt round-trips and is randomised", () => {
    const sealed = encrypt("pk_secret");
    expect(sealed).not.toContain("pk_secret");
    expect(encrypt("pk_secret")).not.toBe(sealed);
    expect(decrypt(sealed)).toBe("pk_secret");
  });

  test("tampering is detected", () => {
    const [v, iv, tag, data] = encrypt("pk_secret").split(".");
    const flipped = Buffer.from(data, "base64");
    flipped[0] ^= 1;
    expect(() => decrypt([v, iv, tag, flipped.toString("base64")].join("."))).toThrow();
  });

  test("API keys are stored as hashes", () => {
    expect(sha256(`${KEY_PREFIX}abc`)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("providers", () => {
  test("Mailchimp keys carry their data center", () => {
    expect(mailchimpBase("abc123-us21")).toBe("https://us21.api.mailchimp.com/3.0");
    expect(() => mailchimpBase("abc123")).toThrow(/data center/);
  });

  test("Klaviyo filters can't be broken out of", () => {
    expect(klaviyoEmailFilter(`a"),or(x@b.co`)).toBe(`equals(email,"a),or(x@b.co")`);
  });
});

describe("REST API input", () => {
  test("partial bodies are filled from defaults and validated", () => {
    const gate = normalizeGate({ name: "VIP", resourceType: "store" });
    expect(gate).toMatchObject({ name: "VIP", resourceType: "store", protect: "page", enabled: true });
    expect(validateGate(gate)).toEqual([]);
  });

  test("PATCH merges over the existing gate", () => {
    const base = { ...emptyGate(), name: "Old", resourceType: "store" as const };
    expect(normalizeGate({ enabled: false }, base)).toMatchObject({ name: "Old", enabled: false });
  });

  test("invalid gates are rejected with 422 and the reasons", async () => {
    const res = await thrownStatus(() => normalizeGate({ name: "", resourceType: "product" }));
    expect(res?.status).toBe(422);
    expect(res?.body.details).toContain("Give the gate a name.");
    expect((await thrownStatus(() => normalizeGate([])))?.status).toBe(400);
  });

  test("lists parse entries like the admin does", async () => {
    expect(readListBody({ name: "VIPs", kind: "email", entries: ["A@B.co", "not-an-email", "a@b.co"] })).toEqual({
      name: "VIPs",
      kind: "email",
      entries: [{ v: "a@b.co" }],
    });
    expect((await thrownStatus(() => readListBody({ name: "x", kind: "sms", entries: [] })))?.status).toBe(422);
  });

  test("rate limit is per key and per minute", () => {
    const now = 1_000_000;
    for (let i = 0; i < RATE_PER_MINUTE; i++) expect(rateLimited("k1", now)).toBe(false);
    expect(rateLimited("k1", now)).toBe(true);
    expect(rateLimited("k2", now)).toBe(false);
    expect(rateLimited("k1", now + 61_000)).toBe(false);
  });

  test("errors are JSON", async () => {
    const res = apiError(404, "Gate not found.");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Gate not found." });
  });
});

describe("marketing conditions", () => {
  test("need a list; newsletters can't use segments", () => {
    const gate = { ...emptyGate(), name: "G", resourceType: "store" as const };
    const withCondition = (c: object) => validateGate({ ...gate, rules: [{ conditions: [{ ...newCondition("newsletter"), ...c }] }] });
    expect(withCondition({})[0]).toMatch(/choose a list/);
    expect(withCondition({ provider: "klaviyo", audience: "S1", audienceKind: "segment" })[0]).toMatch(/list/);
    expect(withCondition({ provider: "mailchimp", audience: "L1", audienceKind: "list" })).toEqual([]);
  });

  test("ship only their uid, and a server token opens checkout", () => {
    const secret = "e".repeat(64);
    const gate: CompilableGate = {
      id: "g1",
      enabled: true,
      resourceType: "product",
      resources: [{ id: "gid://shopify/Product/1", handle: "a", title: "A" }],
      hideFromLists: false,
      hideNavLinks: false,
      deniedAction: "message",
      deniedMessage: null,
      redirectUrl: null,
      storeExceptions: [],
      rules: [
        { conditions: [{ type: "newsletter", params: { uid: "nl1", provider: "klaviyo", audience: "LIST1" }, inverted: false }] },
        { conditions: [{ type: "klaviyo_member", params: { uid: "km1", audience: "SEG1" }, inverted: false }] },
      ],
    };
    const { storefront, checkout } = compile([gate], DEFAULT_SETTINGS, { secret });
    expect(storefront.gates[0].rules.map((r) => r.c[0])).toEqual([
      { t: "newsletter", v: [], i: false, id: "nl1" },
      { t: "klaviyo_member", v: [], i: false, id: "km1" },
    ]);
    expect(JSON.stringify(storefront)).not.toMatch(/LIST1|SEG1/);

    const run = (tokens: string | null) =>
      cartValidationsGenerateRun({
        validation: { config: { jsonValue: checkout } },
        presentmentCurrencyRate: "1.0",
        shop: { localTime: { date: new Date().toISOString().slice(0, 10), d0: false, w0: false } },
        localization: { country: { isoCode: "US" } },
        cart: {
          cost: { subtotalAmount: { amount: "1.0" } },
          tokens: tokens ? { value: tokens } : null,
          buyerIdentity: null,
          lines: [
            {
              merchandise: {
                __typename: "ProductVariant",
                id: "gid://shopify/ProductVariant/1",
                product: { id: "gid://shopify/Product/1", title: "A", vendor: "", productTags: [], inCollections: [] },
              },
            },
          ],
        },
      } as never).operations[0] as { validationAdd: { errors: unknown[] } };
    expect(run(null).validationAdd.errors).toHaveLength(1);
    expect(run(signToken(secret, "nl1", 60)).validationAdd.errors).toEqual([]);
    expect(run(signToken(secret, "km1", 60)).validationAdd.errors).toEqual([]);
  });
});

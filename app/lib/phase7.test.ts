import { describe, expect, test } from "vitest";
import { parseBeacon, parseRange, rangeStart, summarize } from "./analytics";
import { parseCsv, parseCustomerCsv } from "./import";
import { memberAreas } from "./members";
import { storeClock } from "./time";
import { compile, type CompilableGate } from "./compile";
import { DEFAULT_SETTINGS } from "./settings";
import { evaluate, type Visitor } from "./debug";
import { validateGate, emptyGate } from "./gates";

describe("analytics", () => {
  const today = new Date("2026-12-04T15:00:00Z");

  test("ranges are inclusive UTC days and default to 30", () => {
    expect(rangeStart(7, today).toISOString()).toBe("2026-11-28T00:00:00.000Z");
    expect(parseRange("90")).toBe(90);
    expect(parseRange("12")).toBe(30);
    expect(parseRange(null)).toBe(30);
  });

  test("summarizes denials and unlocks per day, gate and method", () => {
    const s = summarize({
      days: 7,
      today,
      gates: [
        { id: "a", name: "VIP" },
        { id: "b", name: "Quiet" },
      ],
      stats: [
        { gateId: "a", day: new Date("2026-12-04T00:00:00Z"), denied: 8 },
        { gateId: "a", day: new Date("2026-12-01T00:00:00Z"), denied: 2 },
        { gateId: "gone", day: new Date("2026-12-02T00:00:00Z"), denied: 1 },
        { gateId: "a", day: new Date("2026-11-01T00:00:00Z"), denied: 100 },
      ],
      unlocks: [
        { gateId: "a", kind: "passcode", createdAt: new Date("2026-12-04T10:00:00Z") },
        { gateId: "a", kind: "passcode", createdAt: new Date("2026-12-03T10:00:00Z") },
        { gateId: null, kind: "ip", createdAt: new Date("2026-12-03T11:00:00Z") },
      ],
    });
    expect(s.totals).toEqual({ denied: 11, unlocks: 3, rate: 3 / 11 });
    expect(s.daily).toHaveLength(7);
    expect(s.daily.at(-1)).toEqual({ day: "2026-12-04", denied: 8, unlocks: 1 });
    expect(s.byGate.map((g) => [g.name, g.denied, g.unlocks])).toEqual([
      ["VIP", 10, 2],
      ["Deleted gate", 1, 0],
    ]);
    expect(s.byKind).toEqual([
      { kind: "passcode", count: 2 },
      { kind: "ip", count: 1 },
    ]);
  });

  test("beacon bodies are validated and capped", () => {
    expect(parseBeacon('{"ids":["a","a","b"]}')).toEqual(["a", "b"]);
    expect(parseBeacon('{"ids":["<x>"]}')).toEqual([]);
    expect(parseBeacon("nope")).toBeNull();
    expect(parseBeacon(JSON.stringify({ ids: Array.from({ length: 30 }, (_, i) => `g${i}`) }))).toHaveLength(10);
  });
});

describe("customer import", () => {
  test("parses quoted CSV with BOM and CRLF", () => {
    expect(parseCsv('\uFEFFa,"b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "2", "3"],
    ]);
  });

  test("reads Shopify's customer export columns and merges tags", () => {
    const csv = [
      "First Name,Last Name,Email,Tags",
      'Ann,Lee,ANN@x.co,"vip, Wholesale"',
      "Bob,,bob@x.co,",
      ",,not-an-email,",
      "Ann,Lee,ann@x.co,dupe",
    ].join("\n");
    const r = parseCustomerCsv(csv, ["wholesale", "imported"]);
    expect(r.error).toBeNull();
    expect(r.rows).toEqual([
      { email: "ann@x.co", tags: ["vip", "Wholesale", "imported"], firstName: "Ann", lastName: "Lee" },
      { email: "bob@x.co", tags: ["wholesale", "imported"], firstName: "Bob" },
    ]);
    expect(r.invalid).toEqual(["not-an-email"]);
    expect(r.duplicates).toBe(1);
  });

  test("needs an email header", () => {
    expect(parseCustomerCsv("name\nAnn").error).toMatch(/email column/);
    expect(parseCustomerCsv("email\n").error).toMatch(/no customer rows/);
  });
});

describe("store clock", () => {
  test("uses the store's wall clock", () => {
    // 2026-12-04 is a Friday; 02:30 UTC is still Thursday 21:30 in New York.
    const at = new Date("2026-12-04T02:30:00Z");
    expect(storeClock("UTC", at)).toMatchObject({ weekday: 5, hhmm: 230 });
    expect(storeClock("America/New_York", at)).toMatchObject({ weekday: 4, hhmm: 2130 });
  });
});

describe("B2B condition", () => {
  const visitor = (company: string): Visitor => ({
    signedIn: true, email: "a@b.co", tags: [], orders: 0, purchased: [], country: "", company, market: "", host: "",
    subtotalCents: 0, cartProducts: [], cartVariants: [], now: 0, weekday: 1, hhmm: 0, unlockedRemote: false, customLiquid: false,
  });

  test("any company or listed ones; empty list is valid", () => {
    expect(evaluate({ t: "b2b", v: [], i: false }, visitor("Acme")).pass).toBe(true);
    expect(evaluate({ t: "b2b", v: [], i: false }, visitor("")).pass).toBe(false);
    expect(evaluate({ t: "b2b", v: ["acme"], i: false }, visitor("ACME")).pass).toBe(true);
    expect(evaluate({ t: "b2b", v: ["7"], i: false }, visitor("8")).pass).toBe(false);
    const gate = { ...emptyGate(), name: "B2B", resourceType: "store" as const };
    gate.rules = [{ conditions: [{ ...gate.rules[0].conditions[0], type: "b2b", values: [] }] }];
    expect(validateGate(gate)).toEqual([]);
  });
});

describe("members access", () => {
  const gate = (id: string, rules: CompilableGate["rules"], over: Partial<CompilableGate> = {}): CompilableGate => ({
    id,
    enabled: true,
    resourceType: "collection",
    resources: [{ id: `gid://shopify/Collection/${id.length}`, handle: `${id}-items`, title: `${id} items` }],
    hideFromLists: false,
    hideNavLinks: false,
    protect: "page",
    deniedAction: "login",
    deniedMessage: null,
    redirectUrl: null,
    storeExceptions: [],
    rules,
    ...over,
  });
  const gates = [
    gate("vip", [{ conditions: [{ type: "tag", params: { values: ["VIP"] }, inverted: false }] }]),
    gate("b2b", [{ conditions: [{ type: "b2b", params: { values: ["acme"] }, inverted: false }] }], { resourceType: "page" }),
    gate("open", [{ conditions: [{ type: "always", params: {}, inverted: false }] }]),
    gate("code", [{ conditions: [{ type: "passcode", params: { uid: "u1", values: ["X"] }, inverted: false }] }]),
  ];
  const { storefront } = compile(gates, DEFAULT_SETTINGS);
  const meta = gates.map((g) => ({ id: g.id!, name: g.id!, resourceType: g.resourceType, resources: g.resources as never }));
  const clock = { now: 0, weekday: 1, hhmm: 0 };

  test("lists only gates the customer passes by who they are", () => {
    const areas = memberAreas(storefront, meta, { email: "a@b.co", tags: ["vip"], orders: 0, purchased: [], companies: [] }, clock);
    expect(areas).toEqual([{ name: "vip", items: [{ title: "vip items", url: "/collections/vip-items" }] }]);
  });

  test("companies match by id or name", () => {
    const areas = memberAreas(
      storefront,
      meta,
      { email: "a@b.co", tags: [], orders: 0, purchased: [], companies: [{ id: "7", name: "acme" }] },
      clock,
    );
    expect(areas.map((a) => a.items[0].url)).toEqual(["/pages/b2b-items"]);
  });
});

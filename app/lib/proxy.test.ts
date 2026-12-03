import { describe, expect, test } from "vitest";
import { ipMatches, isRateLimited, recordFailure } from "./proxy.server";
import { parseEntries } from "../models/inputList.server";
import { isIpOrCidr, parsePasscode } from "./gates";

describe("ipMatches", () => {
  test.each([
    ["203.0.113.7", "203.0.113.7", true],
    ["203.0.113.8", "203.0.113.7", false],
    ["10.1.2.3", "10.0.0.0/8", true],
    ["11.0.0.1", "10.0.0.0/8", false],
    ["192.168.1.200", "192.168.1.128/25", true],
    ["192.168.1.100", "192.168.1.128/25", false],
    ["1.2.3.4", "0.0.0.0/0", true],
    ["::ffff:10.0.0.5", "10.0.0.0/24", true],
    ["2001:db8::1", "2001:db8::/32", true],
    ["2001:db9::1", "2001:db8::/32", false],
    ["2001:db8::1", "10.0.0.0/8", false],
    ["not-an-ip", "10.0.0.0/8", false],
    ["10.0.0.1", "10.0.0.0/33", false],
  ])("%s in %s -> %s", (ip, rule, expected) => {
    expect(ipMatches(ip, rule)).toBe(expected);
  });
});

test("isIpOrCidr", () => {
  expect(["1.2.3.4", "10.0.0.0/8", "2001:db8::/32"].every(isIpOrCidr)).toBe(true);
  expect(["1.2.3", "300.1.1.1", "10.0.0.0/40", "a/b/c", "example.com"].some(isIpOrCidr)).toBe(false);
});

test("parsePasscode", () => {
  expect(parsePasscode("VIP -> /pages/vip")).toEqual({ code: "VIP", redirect: "/pages/vip" });
  expect(parsePasscode("VIP")).toEqual({ code: "VIP", redirect: undefined });
});

describe("parseEntries", () => {
  test("passcodes: dedupes case-insensitively, keeps safe redirects, reads CSV columns", () => {
    const text = 'code\nVIP -> /pages/vip\nvip\n"GOLD",/collections/gold\nEVIL -> //evil.com\n\n';
    expect(parseEntries("passcode", text)).toEqual([
      { v: "VIP", r: "/pages/vip" },
      { v: "GOLD", r: "/collections/gold" },
      { v: "EVIL" },
    ]);
  });

  test("emails: lowercases, skips header, invalid and duplicate rows", () => {
    const text = "Email,Name\nA@Example.com,Ann\nnot-an-email\na@example.com\nb@example.org";
    expect(parseEntries("email", text)).toEqual([{ v: "a@example.com" }, { v: "b@example.org" }]);
  });
});

test("rate limiting kicks in after 10 failures per key", () => {
  const key = `test:${Math.random()}`;
  for (let i = 0; i < 9; i++) recordFailure(key);
  expect(isRateLimited(key)).toBe(false);
  recordFailure(key);
  expect(isRateLimited(key)).toBe(true);
  expect(isRateLimited(key, Date.now() + 11 * 60 * 1000)).toBe(false);
});

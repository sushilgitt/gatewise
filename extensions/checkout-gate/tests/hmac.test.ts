import { createHmac, randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import { hmacHex, midstates } from "../src/hmac";

const node = (key: string, msg: string) => createHmac("sha256", key).update(msg).digest("hex");

describe("hmacHex", () => {
  test("matches Node's crypto for typical tokens", () => {
    for (let i = 0; i < 50; i++) {
      const key = randomBytes(32).toString("hex");
      const msg = `${randomBytes(6).toString("hex")}.${1700000000 + i}`;
      expect(hmacHex(midstates(key), msg)).toBe(node(key, msg));
    }
  });

  test("handles message lengths around SHA-256 block padding", () => {
    const key = "secret";
    for (const len of [0, 1, 55, 56, 63, 64, 65, 119, 120, 200]) {
      const msg = "x".repeat(len);
      expect(hmacHex(midstates(key), msg)).toBe(node(key, msg));
    }
  });

  test("RFC 4231 test case 2", () => {
    expect(hmacHex(midstates("Jefe"), "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });

  test("rejects keys over 64 bytes", () => {
    expect(() => midstates("k".repeat(65))).toThrow();
  });
});

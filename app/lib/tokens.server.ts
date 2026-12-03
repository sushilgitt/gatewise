import crypto from "node:crypto";
import { DEFAULT_UNLOCK_MINUTES } from "./gates";

/*
 * Unlock token: "<conditionUid>.<expiresAtEpochSeconds>.<hex hmac>"
 * where hmac = HMAC-SHA256(secret, "<conditionUid>.<expiresAt>").
 *
 * Kept space-separated in the `_gw` cart attribute. Verified in Liquid with the
 * hmac_sha256 filter (extensions/gatewise-theme/snippets/gw_unlocked.liquid) and
 * in the checkout function (extensions/checkout-gate/src/hmac.ts). Keep all
 * three in sync.
 */

export const TOKEN_ATTRIBUTE = "_gw";

/** 32 random bytes as hex: 64 ASCII characters, the most the function's HMAC accepts. */
export function newSecret() {
  return crypto.randomBytes(32).toString("hex");
}

export function signToken(secret: string, uid: string, minutes?: number, now = Date.now()) {
  const exp = Math.floor(now / 1000) + 60 * (minutes && minutes > 0 ? minutes : DEFAULT_UNLOCK_MINUTES);
  const payload = `${uid}.${exp}`;
  return `${payload}.${crypto.createHmac("sha256", secret).update(payload).digest("hex")}`;
}

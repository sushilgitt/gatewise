import prisma from "../db.server";
import { readParams } from "../models/gate.server";
import { parsePasscode } from "./gates";
import { signToken } from "./tokens.server";

/*
 * Helpers for the app proxy routes (app/routes/proxy.*). Shopify forwards
 * https://{shop}/apps/gatewise/* to {app}/proxy/* with a signed query string,
 * which authenticate.public.appProxy verifies.
 */

export function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export async function shopForProxy(domain: string | null) {
  if (!domain) return null;
  const shop = await prisma.shop.findUnique({ where: { domain } });
  return shop?.hmacSecret && !shop.uninstalledAt ? shop : null;
}

/** An enabled gate's condition, looked up by its uid or (secret links) its code. */
export async function findCondition(shopId: string, by: { uid?: string; code?: string }) {
  const key = by.uid ? "uid" : "code";
  const value = by.uid ?? by.code;
  if (!value) return null;
  const condition = await prisma.condition.findFirst({
    where: {
      params: { path: [key], equals: value },
      rule: { gate: { shopId, enabled: true } },
    },
    include: { rule: { select: { gateId: true } } },
  });
  if (!condition) return null;
  return { type: condition.type, gateId: condition.rule.gateId, p: readParams(condition.params) };
}

export type FoundCondition = NonNullable<Awaited<ReturnType<typeof findCondition>>>;

/** Matches an entered passcode (case-insensitive) against values and the input list. */
export async function matchPasscode(shopId: string, condition: FoundCondition, entered: string) {
  const needle = entered.trim().toLowerCase();
  if (!needle) return null;
  const candidates = condition.p.values.map(parsePasscode);
  if (condition.p.listId) {
    const list = await prisma.inputList.findFirst({
      where: { id: condition.p.listId, shopId, kind: "passcode" },
    });
    for (const e of (list?.entries ?? []) as { v: string; r?: string }[]) {
      candidates.push({ code: e.v, redirect: e.r });
    }
  }
  const hit = candidates.find((c) => c.code.toLowerCase() === needle);
  return hit ? { redirect: hit.redirect ?? null } : null;
}

export async function recordUnlock(args: {
  shopId: string;
  gateId: string;
  conditionUid: string;
  kind: string;
  value?: string | null;
  customerId?: string | null;
}) {
  await prisma.unlockEvent.create({
    data: {
      shopId: args.shopId,
      gateId: args.gateId,
      conditionUid: args.conditionUid,
      kind: args.kind,
      value: args.value ?? null,
      customerId: args.customerId || null,
    },
  });
}

export function issueToken(secret: string, condition: FoundCondition, fallbackMinutes?: number) {
  return signToken(secret, condition.p.uid, condition.p.minutes || fallbackMinutes);
}

// --- Rate limiting for passcode guesses (in memory, per app instance) ---------

const failures = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 10;

export function isRateLimited(key: string, now = Date.now()) {
  const entry = failures.get(key);
  return Boolean(entry && entry.resetAt > now && entry.count >= MAX_FAILURES);
}

export function recordFailure(key: string, now = Date.now()) {
  const entry = failures.get(key);
  if (!entry || entry.resetAt <= now) failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
  else entry.count++;
  if (failures.size > 10_000) {
    for (const [k, v] of failures) if (v.resetAt <= now) failures.delete(k);
  }
}

// --- Client IP and CIDR matching ----------------------------------------------

/** Shopify puts the shopper's IP first in X-Forwarded-For; later proxies append theirs. */
export function clientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  return forwarded.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "";
}

function parseIp(ip: string): { value: bigint; bits: 32 | 128 } | null {
  if (ip.startsWith("::ffff:") && ip.includes(".")) ip = ip.slice(7);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.some((p) => p > 255)) return null;
    return { value: parts.reduce((acc, p) => (acc << 8n) + BigInt(p), 0n), bits: 32 };
  }
  if (!ip.includes(":")) return null;
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const groups = halves.length === 2 ? [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail] : head;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null;
  return { value: groups.reduce((acc, g) => (acc << 16n) + BigInt(parseInt(g, 16)), 0n), bits: 128 };
}

/** Whether `ip` equals an address or falls inside a CIDR range. */
export function ipMatches(ip: string, rule: string) {
  const [base, prefix] = rule.trim().split("/");
  const a = parseIp(ip);
  const b = parseIp(base);
  if (!a || !b || a.bits !== b.bits) return false;
  const length = prefix === undefined ? a.bits : Number(prefix);
  if (!Number.isInteger(length) || length < 0 || length > a.bits) return false;
  const shift = BigInt(a.bits - length);
  return a.value >> shift === b.value >> shift;
}

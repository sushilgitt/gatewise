import crypto from "node:crypto";
import prisma from "../db.server";
import { unauthenticated } from "../shopify.server";
import { sha256 } from "./crypto.server";
import { syncShop } from "./compile.server";
import { emptyGate, validateGate, type ConditionInput, type GateInput } from "./gates";
import type { GateWithRules } from "../models/gate.server";
import { toGateInput } from "../models/gate.server";
import { cachedPlan } from "./billing.server";
import { allowsFeature, planNeededFor, planProblems } from "./plans";

/*
 * Public REST API (/api/v1/*) for managing gates and input lists from a
 * merchant's own systems. Authenticated with per-shop API keys created under
 * Developers in the app; only a SHA-256 hash of each key is kept.
 * Documented in docs/DEVELOPERS.md.
 */

import { KEY_PREFIX, RATE_PER_MINUTE } from "./api";

export { KEY_PREFIX, RATE_PER_MINUTE };

export function apiError(status: number, error: string, details?: unknown) {
  return Response.json({ error, ...(details ? { details } : {}) }, { status });
}

export async function createApiKey(shopId: string, name: string) {
  const key = KEY_PREFIX + crypto.randomBytes(24).toString("base64url");
  await prisma.apiKey.create({
    data: { shopId, name: name.trim().slice(0, 80) || "API key", prefix: key.slice(0, 14), hash: sha256(key) },
  });
  return key;
}

export async function listApiKeys(shopId: string) {
  const keys = await prisma.apiKey.findMany({ where: { shopId }, orderBy: { createdAt: "desc" } });
  return keys.map((k) => ({
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    createdAt: k.createdAt.toISOString(),
    lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
  }));
}

export async function revokeApiKey(shopId: string, id: string) {
  await prisma.apiKey.deleteMany({ where: { id, shopId } });
}

const windows = new Map<string, { count: number; resetAt: number }>();

/** Fixed one-minute window per key. In memory: per app instance. */
export function rateLimited(keyId: string, now = Date.now()) {
  const w = windows.get(keyId);
  if (!w || w.resetAt <= now) {
    windows.set(keyId, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  return ++w.count > RATE_PER_MINUTE;
}

/** Resolves the shop for an API request, or throws a JSON error Response. */
export async function authenticateApi(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token.startsWith(KEY_PREFIX)) {
    throw apiError(401, `Missing or malformed API key. Send Authorization: Bearer ${KEY_PREFIX}...`);
  }

  const key = await prisma.apiKey.findUnique({ where: { hash: sha256(token) }, include: { shop: true } });
  if (!key || key.shop.uninstalledAt) throw apiError(401, "Invalid API key.");
  if (rateLimited(key.id)) throw apiError(429, `Rate limit is ${RATE_PER_MINUTE} requests per minute.`);
  if (!allowsFeature(await cachedPlan(key.shopId), "api")) {
    throw apiError(402, `The REST API is on the ${planNeededFor((p) => allowsFeature(p, "api")).name} plan.`);
  }

  if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 5 * 60_000) {
    await prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  }
  return key.shop;
}

/** Recompiles and pushes gates after an API write, using the shop's offline session. */
export async function syncFromApi(domain: string) {
  const { admin } = await unauthenticated.admin(domain);
  return syncShop(admin.graphql, domain);
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw apiError(400, "Request body must be JSON.");
  }
}

/** Fills defaults so API clients can send only what they care about, then validates. */
export function normalizeGate(body: unknown, base: GateInput = emptyGate()): GateInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw apiError(400, "Expected a gate object.");
  const b = body as Partial<GateInput>;
  const text = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);
  const gate: GateInput = {
    ...base,
    ...b,
    name: text(b.name, base.name),
    deniedMessage: text(b.deniedMessage, base.deniedMessage),
    redirectUrl: text(b.redirectUrl, base.redirectUrl),
    sectionSelectors: text(b.sectionSelectors, base.sectionSelectors),
    liquidCode: text(b.liquidCode, base.liquidCode),
    enabled: typeof b.enabled === "boolean" ? b.enabled : base.enabled,
    resources: Array.isArray(b.resources) ? b.resources : base.resources,
    storeExceptions: Array.isArray(b.storeExceptions) ? b.storeExceptions.map(String) : base.storeExceptions,
    rules: Array.isArray(b.rules)
      ? b.rules.map((rule) => ({
          conditions: (Array.isArray(rule?.conditions) ? rule.conditions : []).map(
            (c): ConditionInput => ({
              ...c,
              uid: typeof c?.uid === "string" ? c.uid : "",
              values: Array.isArray(c?.values) ? c.values.map(String) : [],
              inverted: Boolean(c?.inverted),
            }),
          ),
        }))
      : base.rules,
  };
  const errors = validateGate(gate);
  if (errors.length) throw apiError(422, "Invalid gate.", errors);
  return gate;
}

/** Rejects gates the shop's plan doesn't cover (gate count, condition types) with 402. */
export async function enforcePlan(shopId: string, gate: GateInput, newGate: boolean) {
  const count = await prisma.gate.count({ where: { shopId } });
  const problems = planProblems(await cachedPlan(shopId), gate, count, newGate);
  if (problems.length) throw apiError(402, "Not available on your plan.", problems);
}

export function serializeGate(gate: GateWithRules) {
  return {
    id: gate.id,
    ...toGateInput(gate),
    createdAt: gate.createdAt.toISOString(),
    updatedAt: gate.updatedAt.toISOString(),
  };
}

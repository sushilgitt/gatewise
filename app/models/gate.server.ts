import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import {
  SEO_TYPES,
  newUid,
  type ConditionInput,
  type ConditionType,
  type DeniedAction,
  type GateInput,
  type GateResource,
  type ProtectMode,
  type ResourceType,
} from "../lib/gates";

export type ConditionParams = Omit<ConditionInput, "type" | "inverted">;

/** Condition params as stored, with defaults for anything missing. */
export function readParams(raw: unknown): ConditionParams {
  const p = (raw ?? {}) as Partial<ConditionParams>;
  const minutes = Number(p.minutes);
  return {
    uid: p.uid || newUid(),
    values: Array.isArray(p.values) ? p.values.map(String) : [],
    ...(p.listId ? { listId: String(p.listId) } : {}),
    ...(Number.isInteger(minutes) && minutes > 0 ? { minutes } : {}),
    ...(p.prompt ? { prompt: String(p.prompt) } : {}),
    ...(p.code ? { code: String(p.code) } : {}),
    ...(Array.isArray(p.titles) && p.titles.length ? { titles: p.titles.map(String) } : {}),
    ...(p.amount !== undefined && p.amount !== null && Number.isFinite(Number(p.amount))
      ? { amount: Number(p.amount) }
      : {}),
    ...(p.at ? { at: String(p.at) } : {}),
    ...(p.liquid ? { liquid: String(p.liquid) } : {}),
    ...(p.provider === "klaviyo" || p.provider === "mailchimp" ? { provider: p.provider } : {}),
    ...(p.audience ? { audience: String(p.audience) } : {}),
    ...(p.audienceKind === "segment" || p.audienceKind === "list" ? { audienceKind: p.audienceKind } : {}),
    ...(p.audienceName ? { audienceName: String(p.audienceName) } : {}),
    ...(Array.isArray(p.days) && p.days.length
      ? { days: [...new Set(p.days.map(Number))].filter((d) => d >= 1 && d <= 7).sort() }
      : {}),
    ...(p.from ? { from: String(p.from) } : {}),
    ...(p.to ? { to: String(p.to) } : {}),
  };
}

const gateInclude = {
  rules: {
    orderBy: { position: "asc" },
    include: { conditions: { orderBy: { position: "asc" } } },
  },
} satisfies Prisma.GateInclude;

export type GateWithRules = Prisma.GateGetPayload<{ include: typeof gateInclude }>;

export function listGates(shopId: string) {
  return prisma.gate.findMany({
    where: { shopId },
    orderBy: { createdAt: "asc" },
    include: gateInclude,
  });
}

export function getGate(shopId: string, id: string) {
  return prisma.gate.findFirst({ where: { id, shopId }, include: gateInclude });
}

function rulesCreate(input: GateInput) {
  const seen = new Set<string>();
  return {
    create: input.rules.map((rule, r) => ({
      position: r,
      conditions: {
        create: rule.conditions.map((c, i) => {
          // Duplicated conditions must not share a uid.
          let uid = c.uid || newUid();
          if (seen.has(uid)) uid = newUid();
          seen.add(uid);
          const params = readParams({
            uid,
            values: c.values.map((v) => v.trim()).filter(Boolean),
            listId: c.listId,
            minutes: c.minutes,
            prompt: c.type === "confirm" ? c.prompt?.trim() : undefined,
            code: c.type === "secret_link" ? c.code || newUid() : undefined,
            titles: c.titles,
            amount: c.amount,
            at: c.at,
            liquid: c.type === "liquid" ? c.liquid?.trim() : undefined,
            ...(c.type === "newsletter" || c.type === "klaviyo_member"
              ? {
                  provider: c.type === "klaviyo_member" ? "klaviyo" : c.provider,
                  audience: c.audience,
                  audienceKind: c.type === "newsletter" ? "list" : c.audienceKind,
                  audienceName: c.audienceName,
                }
              : {}),
            days: c.days,
            from: c.from,
            to: c.to,
          });
          return {
            position: i,
            type: c.type,
            params: params as unknown as Prisma.InputJsonValue,
            inverted: c.inverted,
          };
        }),
      },
    })),
  };
}

function gateData(input: GateInput) {
  // Store and custom Liquid gates cover pages without picked resources.
  const isStore = input.resourceType === "store" || input.resourceType === "liquid";
  return {
    name: input.name.trim(),
    resourceType: input.resourceType,
    resources: (isStore ? [] : input.resources) as unknown as Prisma.InputJsonValue,
    enabled: input.enabled,
    hideFromLists: !isStore && input.hideFromLists,
    hideNavLinks: !isStore && input.hideNavLinks,
    protect: input.protect,
    sectionSelectors: input.protect === "sections" ? input.sectionSelectors.trim() : null,
    seoHidden: SEO_TYPES.includes(input.resourceType) && input.seoHidden,
    deniedAction: input.deniedAction,
    deniedMessage: input.deniedMessage.trim() || null,
    redirectUrl: input.redirectUrl.trim() || null,
    storeExceptions: (input.resourceType === "store" ? input.storeExceptions : []) as unknown as Prisma.InputJsonValue,
    liquidCode: input.resourceType === "liquid" ? input.liquidCode.trim() : null,
  };
}

export function createGate(shopId: string, input: GateInput) {
  return prisma.gate.create({ data: { shopId, ...gateData(input), rules: rulesCreate(input) } });
}

export function updateGate(shopId: string, id: string, input: GateInput) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.gate.findFirst({ where: { id, shopId } });
    if (!existing) throw new Response("Gate not found", { status: 404 });
    await tx.accessRule.deleteMany({ where: { gateId: id } });
    return tx.gate.update({ where: { id }, data: { ...gateData(input), rules: rulesCreate(input) } });
  });
}

export function setGateEnabled(shopId: string, id: string, enabled: boolean) {
  return prisma.gate.updateMany({ where: { id, shopId }, data: { enabled } });
}

export function deleteGate(shopId: string, id: string) {
  return prisma.gate.deleteMany({ where: { id, shopId } });
}

export function toGateInput(gate: GateWithRules): GateInput {
  return {
    name: gate.name,
    resourceType: gate.resourceType as ResourceType,
    resources: (gate.resources ?? []) as unknown as GateResource[],
    enabled: gate.enabled,
    hideFromLists: gate.hideFromLists,
    hideNavLinks: gate.hideNavLinks,
    protect: gate.protect as ProtectMode,
    sectionSelectors: gate.sectionSelectors ?? "",
    seoHidden: gate.seoHidden,
    deniedAction: gate.deniedAction as DeniedAction,
    deniedMessage: gate.deniedMessage ?? "",
    redirectUrl: gate.redirectUrl ?? "",
    storeExceptions: (gate.storeExceptions ?? []) as string[],
    liquidCode: gate.liquidCode ?? "",
    rules: gate.rules.map((rule) => ({
      conditions: rule.conditions.map(
        (c): ConditionInput => ({
          ...readParams(c.params),
          type: c.type as ConditionType,
          inverted: c.inverted,
        }),
      ),
    })),
  };
}

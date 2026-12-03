import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import {
  newUid,
  type ConditionInput,
  type ConditionType,
  type DeniedAction,
  type GateInput,
  type GateResource,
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
  const isStore = input.resourceType === "store";
  return {
    name: input.name.trim(),
    resourceType: input.resourceType,
    resources: (isStore ? [] : input.resources) as unknown as Prisma.InputJsonValue,
    enabled: input.enabled,
    hideFromLists: !isStore && input.hideFromLists,
    hideNavLinks: !isStore && input.hideNavLinks,
    deniedAction: input.deniedAction,
    deniedMessage: input.deniedMessage.trim() || null,
    redirectUrl: input.redirectUrl.trim() || null,
    storeExceptions: (isStore ? input.storeExceptions : []) as unknown as Prisma.InputJsonValue,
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
    deniedAction: gate.deniedAction as DeniedAction,
    deniedMessage: gate.deniedMessage ?? "",
    redirectUrl: gate.redirectUrl ?? "",
    storeExceptions: (gate.storeExceptions ?? []) as string[],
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

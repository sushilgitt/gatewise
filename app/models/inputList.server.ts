import type { Prisma } from "@prisma/client";
import prisma from "../db.server";

export { MAX_LIST_ENTRIES, parseEntries, type ListEntry, type ListKind } from "../lib/lists";
import type { ListEntry, ListKind } from "../lib/lists";

export function listInputLists(shopId: string) {
  return prisma.inputList
    .findMany({ where: { shopId }, orderBy: { name: "asc" } })
    .then((lists) =>
      lists.map((l) => ({
        id: l.id,
        name: l.name,
        kind: l.kind as ListKind,
        count: ((l.entries ?? []) as ListEntry[]).length,
        updatedAt: l.updatedAt.toISOString(),
      })),
    );
}

export function getInputList(shopId: string, id: string) {
  return prisma.inputList.findFirst({ where: { id, shopId } });
}

export function saveInputList(
  shopId: string,
  id: string | null,
  data: { name: string; kind: ListKind; entries: ListEntry[] },
) {
  const fields = {
    name: data.name.trim(),
    kind: data.kind,
    entries: data.entries as unknown as Prisma.InputJsonValue,
  };
  if (!id) return prisma.inputList.create({ data: { shopId, ...fields } });
  return prisma.inputList.update({ where: { id, shopId }, data: fields });
}

export function deleteInputList(shopId: string, id: string) {
  return prisma.inputList.deleteMany({ where: { id, shopId } });
}

/** Entries of every list for the shop, keyed by list id (for the compiler). */
export async function loadListEntries(shopId: string) {
  const lists = await prisma.inputList.findMany({ where: { shopId } });
  return new Map(lists.map((l) => [l.id, (l.entries ?? []) as ListEntry[]]));
}

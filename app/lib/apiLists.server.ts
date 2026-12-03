import type { InputList } from "@prisma/client";
import { MAX_LIST_ENTRIES, parseEntries, type ListEntry, type ListKind } from "./lists";
import { apiError } from "./api.server";

/** Validates an API list body. Entries use the same format as pasting into the admin. */
export function readListBody(body: unknown, fixedKind?: ListKind) {
  if (!body || typeof body !== "object") throw apiError(400, "Expected a list object.");
  const b = body as { name?: unknown; kind?: unknown; entries?: unknown };
  const kind = fixedKind ?? (b.kind === "email" || b.kind === "passcode" ? b.kind : null);
  if (!kind) throw apiError(422, 'kind must be "email" or "passcode".');
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name) throw apiError(422, "name is required.");
  if (!Array.isArray(b.entries)) throw apiError(422, "entries must be an array of strings.");
  if (b.entries.length > MAX_LIST_ENTRIES) throw apiError(422, `Lists hold at most ${MAX_LIST_ENTRIES} entries.`);
  return { name, kind, entries: parseEntries(kind, b.entries.map(String).join("\n")) };
}

export function serializeList(list: InputList) {
  const entries = (list.entries ?? []) as ListEntry[];
  return {
    id: list.id,
    name: list.name,
    kind: list.kind,
    entries: entries.map((e) => (e.r ? `${e.v} -> ${e.r}` : e.v)),
    createdAt: list.createdAt.toISOString(),
    updatedAt: list.updatedAt.toISOString(),
  };
}

import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { deleteInputList, getInputList, saveInputList, type ListKind } from "../models/inputList.server";
import { apiError, authenticateApi, readJson, syncFromApi } from "../lib/api.server";
import { readListBody, serializeList } from "../lib/apiLists.server";

// GET /api/v1/lists/:id
export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const shop = await authenticateApi(request);
  const list = await getInputList(shop.id, params.id!);
  if (!list) return apiError(404, "List not found.");
  return Response.json({ list: serializeList(list) });
};

// PUT replaces name and entries (kind can't change), DELETE removes the list.
export const action = async ({ request, params }: ActionFunctionArgs) => {
  const shop = await authenticateApi(request);
  const existing = await getInputList(shop.id, params.id!);
  if (!existing) return apiError(404, "List not found.");

  if (request.method === "DELETE") {
    await deleteInputList(shop.id, existing.id);
    const sync = await syncFromApi(shop.domain);
    return Response.json({ deleted: true, syncError: sync.syncError });
  }
  if (request.method !== "PUT") return apiError(405, "Use PUT or DELETE.");

  const data = readListBody(await readJson(request), existing.kind as ListKind);
  const list = await saveInputList(shop.id, existing.id, data);
  const sync = await syncFromApi(shop.domain);
  return Response.json({ list: serializeList(list), syncError: sync.syncError });
};

import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { deleteGate, getGate, toGateInput, updateGate } from "../models/gate.server";
import { apiError, authenticateApi, enforcePlan, normalizeGate, readJson, serializeGate, syncFromApi } from "../lib/api.server";

// GET /api/v1/gates/:id
export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const shop = await authenticateApi(request);
  const gate = await getGate(shop.id, params.id!);
  if (!gate) return apiError(404, "Gate not found.");
  return Response.json({ gate: serializeGate(gate) });
};

// PUT replaces the gate, PATCH merges top-level fields, DELETE removes it.
export const action = async ({ request, params }: ActionFunctionArgs) => {
  const shop = await authenticateApi(request);
  const existing = await getGate(shop.id, params.id!);
  if (!existing) return apiError(404, "Gate not found.");

  if (request.method === "DELETE") {
    await deleteGate(shop.id, existing.id);
    const sync = await syncFromApi(shop.domain);
    return Response.json({ deleted: true, syncError: sync.syncError });
  }
  if (request.method !== "PUT" && request.method !== "PATCH") return apiError(405, "Use PUT, PATCH or DELETE.");

  const input = normalizeGate(await readJson(request), request.method === "PATCH" ? toGateInput(existing) : undefined);
  await enforcePlan(shop.id, input, false);
  await updateGate(shop.id, existing.id, input);
  const sync = await syncFromApi(shop.domain);
  const gate = await getGate(shop.id, existing.id);
  return Response.json({ gate: serializeGate(gate!), syncError: sync.syncError });
};

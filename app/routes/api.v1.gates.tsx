import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { createGate, getGate, listGates } from "../models/gate.server";
import { apiError, authenticateApi, enforcePlan, normalizeGate, readJson, serializeGate, syncFromApi } from "../lib/api.server";

// GET /api/v1/gates
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const shop = await authenticateApi(request);
  const gates = await listGates(shop.id);
  return Response.json({ gates: gates.map(serializeGate) });
};

// POST /api/v1/gates
export const action = async ({ request }: ActionFunctionArgs) => {
  const shop = await authenticateApi(request);
  if (request.method !== "POST") return apiError(405, "Use POST to create a gate.");
  const input = normalizeGate(await readJson(request));
  await enforcePlan(shop.id, input, true);
  const created = await createGate(shop.id, input);
  const sync = await syncFromApi(shop.domain);
  const gate = await getGate(shop.id, created.id);
  return Response.json({ gate: serializeGate(gate!), syncError: sync.syncError }, { status: 201 });
};

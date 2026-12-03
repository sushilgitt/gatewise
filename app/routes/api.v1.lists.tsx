import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { listInputLists, saveInputList } from "../models/inputList.server";
import { apiError, authenticateApi, readJson } from "../lib/api.server";
import { readListBody, serializeList } from "../lib/apiLists.server";

// GET /api/v1/lists (summaries; fetch one list for its entries)
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const shop = await authenticateApi(request);
  return Response.json({ lists: await listInputLists(shop.id) });
};

// POST /api/v1/lists  { name, kind: "email" | "passcode", entries: ["a@b.co", "CODE -> /pages/x"] }
export const action = async ({ request }: ActionFunctionArgs) => {
  const shop = await authenticateApi(request);
  if (request.method !== "POST") return apiError(405, "Use POST to create a list.");
  const data = readListBody(await readJson(request));
  const list = await saveInputList(shop.id, null, data);
  // New lists aren't used by any gate yet, so no sync is needed.
  return Response.json({ list: serializeList(list) }, { status: 201 });
};

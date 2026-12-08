import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { authenticate } from "../shopify.server";
import { planSelectionUrl } from "../lib/billing.server";

/*
 * GET /app/plan-selection: sends the merchant to Shopify's hosted plan selection page.
 *
 * Shopify's documented pattern: redirect with target "_top" from a loader. On a full
 * (document) load inside the admin iframe, the library answers with an App Bridge page
 * that moves the top window. The Plans page links here with window.location, not a
 * client-side navigation or form post: those are data requests, which the library
 * answers with a 401 + reauthorize header instead.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, redirect } = await authenticate.admin(request);
  return redirect(planSelectionUrl(session.shop), { target: "_top" });
};

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

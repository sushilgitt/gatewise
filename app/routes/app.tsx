import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Outlet, useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";

import { authenticate } from "../shopify.server";
import { ensureShop } from "../models/shop.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  await ensureShop(session.shop);
  return { apiKey: process.env.SHOPIFY_API_KEY || "" };
};

export default function App() {
  const { apiKey } = useLoaderData<typeof loader>();

  return (
    <AppProvider apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app">Home</s-link>
        <s-link href="/app/gates">Gates</s-link>
        <s-link href="/app/lists">Input lists</s-link>
        <s-link href="/app/analytics">Analytics</s-link>
        <s-link href="/app/unlocks">Unlock log</s-link>
        <s-link href="/app/payments">Payment rules</s-link>
        <s-link href="/app/approvals">Customer approval</s-link>
        <s-link href="/app/import">Import customers</s-link>
        <s-link href="/app/integrations">Integrations</s-link>
        <s-link href="/app/secure">Secure mode</s-link>
        <s-link href="/app/developers">Developers</s-link>
        <s-link href="/app/debug">Access debugger</s-link>
        <s-link href="/app/settings">Settings</s-link>
        <s-link href="/app/plans">Plans</s-link>
      </s-app-nav>
      <Outlet />
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses so their headers are kept.
export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

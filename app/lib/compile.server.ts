import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import { listGates } from "../models/gate.server";
import { loadListEntries } from "../models/inputList.server";
import { newSecret } from "./tokens.server";
import { syncSeo } from "./seo.server";
import { syncPaymentRules } from "./payments.server";
import { refreshSnippets, writeShopConfig } from "./secure/install.server";
import { compile, type CheckoutConfig, type CheckoutVars } from "./compile";
import { getSettings } from "./settings";

export const CONFIG_NAMESPACE = "gatewise";
export const CONFIG_KEY = "config";
export const SECRET_KEY = "secret";
export const FUNCTION_HANDLE = "checkout-gate";

export type GraphQL = AdminApiContext["graphql"];

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- callers read untyped GraphQL JSON
export async function gql<T = any>(graphql: GraphQL, query: string, variables?: Record<string, unknown>) {
  const res = await graphql(query, { variables });
  const json = (await res.json()) as { data?: T; errors?: unknown };
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data as T;
}

export function assertNoUserErrors(errors: { message: string }[] | undefined, what: string) {
  if (errors?.length) throw new Error(`${what}: ${errors.map((e) => e.message).join("; ")}`);
}

export type MetafieldInput = { ownerId: string; namespace: string; key: string; value: string; type?: string };

export async function setMetafields(graphql: GraphQL, metafields: MetafieldInput[]) {
  const data = await gql(
    graphql,
    `#graphql
    mutation GatewiseSetMetafields($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        userErrors { field message code }
      }
    }`,
    { metafields: metafields.map((m) => ({ type: "json", ...m })) },
  );
  return data.metafieldsSet.userErrors as { message: string; code?: string }[];
}

/** Writes the checkout config to our Validation, creating the Validation if needed. */
async function syncValidation(
  graphql: GraphQL,
  shop: { id: string; validationId: string | null },
  checkout: CheckoutConfig,
  vars: CheckoutVars,
) {
  const fields = [
    { namespace: "$app", key: "config", value: JSON.stringify(checkout) },
    { namespace: "$app", key: "vars", value: JSON.stringify(vars) },
  ];

  if (shop.validationId) {
    const errors = await setMetafields(
      graphql,
      fields.map((f) => ({ ...f, ownerId: shop.validationId! })),
    );
    if (!errors.length) return;
    // The merchant may have deleted it under Settings > Checkout; create a new one.
  }

  const data = await gql(
    graphql,
    `#graphql
    mutation GatewiseCreateValidation($validation: ValidationCreateInput!) {
      validationCreate(validation: $validation) {
        validation { id }
        userErrors { field message }
      }
    }`,
    {
      validation: {
        functionHandle: FUNCTION_HANDLE,
        title: "Gatewise checkout protection",
        enable: true,
        // Fail closed: if the function errors, block checkout rather than let gated items through.
        blockOnFailure: true,
        metafields: fields.map((f) => ({ type: "json", ...f })),
      },
    },
  );
  assertNoUserErrors(data.validationCreate.userErrors, "Checkout protection");
  await prisma.shop.update({
    where: { id: shop.id },
    data: { validationId: data.validationCreate.validation.id as string },
  });
}

/** Recompiles every gate for the shop and pushes the result to Shopify. */
export async function syncShop(graphql: GraphQL, domain: string) {
  let shop = await prisma.shop.findUniqueOrThrow({ where: { domain } });
  if (!shop.hmacSecret) {
    shop = await prisma.shop.update({ where: { id: shop.id }, data: { hmacSecret: newSecret() } });
  }
  const secret = shop.hmacSecret!;
  const [gates, lists] = await Promise.all([listGates(shop.id), loadListEntries(shop.id)]);
  const settings = getSettings(shop.settings);
  const problems: string[] = [];
  let timeZone = "UTC";
  try {
    const data = await gql(
      graphql,
      `#graphql
      query GatewiseShopTimezone { shop { ianaTimezone } }`,
    );
    timeZone = data.shop.ianaTimezone || "UTC";
  } catch (e) {
    problems.push(e instanceof Error ? e.message : String(e));
  }
  const { storefront, checkout, vars, warnings, tooLarge } = compile(gates, settings, { lists, secret, timeZone });
  problems.push(...warnings);

  if (!tooLarge) {
    try {
      const data = await gql(
        graphql,
        `#graphql
        query GatewiseInstallation { currentAppInstallation { id } }`,
      );
      const errors = await setMetafields(graphql, [
        {
          ownerId: data.currentAppInstallation.id,
          namespace: CONFIG_NAMESPACE,
          key: CONFIG_KEY,
          value: JSON.stringify(storefront),
        },
        {
          // Liquid verifies unlock tokens with it (snippets/gw_unlocked.liquid). App-data
          // metafields are only readable by our app and our theme extension.
          ownerId: data.currentAppInstallation.id,
          namespace: CONFIG_NAMESPACE,
          key: SECRET_KEY,
          value: secret,
          type: "single_line_text_field",
        },
      ]);
      assertNoUserErrors(errors, "Storefront config");
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
    }
  }

  const steps = [
    () => syncValidation(graphql, shop, checkout, vars),
    () => syncSeo(graphql, shop, gates),
    () => syncPaymentRules(graphql, shop, settings.paymentRules),
  ];
  if (shop.secureEnabled) {
    // Theme code reads its own copy (shop metafields) and holds custom Liquid in a snippet.
    if (!tooLarge) steps.push(() => writeShopConfig(graphql, storefront, secret));
    if (shop.secureThemeId) {
      const themeId = shop.secureThemeId;
      steps.push(() => refreshSnippets(graphql, themeId, gates));
    }
  }
  for (const step of steps) {
    try {
      await step();
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
    }
  }

  const syncError = problems.length ? problems.join("\n") : null;
  await prisma.shop.update({
    where: { id: shop.id },
    data: { lastSyncedAt: new Date(), syncError },
  });
  return { ok: !syncError, syncError };
}

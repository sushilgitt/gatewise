import prisma from "../db.server";
import { assertNoUserErrors, gql, setMetafields, type GraphQL } from "./compile.server";
import type { PaymentRule } from "./settings";

export const PAYMENT_FUNCTION_HANDLE = "payment-rules";

/** Mirrors Config in extensions/payment-rules/src. */
export interface PaymentConfig {
  rules: PaymentRule[];
}

/** Pushes payment rules to our payment customization, creating it on first use. */
export async function syncPaymentRules(
  graphql: GraphQL,
  shop: { id: string; paymentCustomizationId: string | null },
  rules: PaymentRule[],
) {
  if (!rules.length && !shop.paymentCustomizationId) return;

  const config: PaymentConfig = { rules };
  const vars = { tags: [...new Set(rules.flatMap((r) => r.tags))].slice(0, 100) };
  const fields = [
    { namespace: "$app", key: "config", value: JSON.stringify(config) },
    { namespace: "$app", key: "vars", value: JSON.stringify(vars) },
  ];

  if (shop.paymentCustomizationId) {
    const errors = await setMetafields(
      graphql,
      fields.map((f) => ({ ...f, ownerId: shop.paymentCustomizationId! })),
    );
    if (!errors.length) return;
    // Deleted under Settings > Payments; create a new one below.
  }

  const data = await gql(
    graphql,
    `#graphql
    mutation GatewiseCreatePaymentCustomization($paymentCustomization: PaymentCustomizationInput!) {
      paymentCustomizationCreate(paymentCustomization: $paymentCustomization) {
        paymentCustomization { id }
        userErrors { field message }
      }
    }`,
    {
      paymentCustomization: {
        functionHandle: PAYMENT_FUNCTION_HANDLE,
        title: "Gatewise payment rules",
        enabled: true,
        metafields: fields.map((f) => ({ type: "json", ...f })),
      },
    },
  );
  assertNoUserErrors(data.paymentCustomizationCreate.userErrors, "Payment rules");
  await prisma.shop.update({
    where: { id: shop.id },
    data: { paymentCustomizationId: data.paymentCustomizationCreate.paymentCustomization.id },
  });
}

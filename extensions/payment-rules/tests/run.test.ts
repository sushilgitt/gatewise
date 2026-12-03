import { describe, expect, test } from "vitest";
import { cartPaymentMethodsTransformRun, type Config } from "../src/cart_payment_methods_transform_run";

const METHODS = [
  { id: "pm-card", name: "Credit card" },
  { id: "pm-invoice", name: "Pay by Invoice (Net 30)" },
  { id: "pm-cod", name: "Cash on Delivery (COD)" },
];

function run(config: Config | null, tags: string[] | null) {
  return cartPaymentMethodsTransformRun({
    paymentCustomization: { config: config ? { jsonValue: config } : null },
    cart: { buyerIdentity: tags ? { customer: { hasTags: tags.map((tag) => ({ tag, hasTag: true })) } } : null },
    paymentMethods: METHODS,
  } as never).operations.map((op) => (op as { paymentMethodHide: { paymentMethodId: string } }).paymentMethodHide.paymentMethodId);
}

const invoiceForWholesale: Config = { rules: [{ methods: ["invoice"], when: "missing_tag", tags: ["wholesale"] }] };
const noCodForRisky: Config = { rules: [{ methods: ["cash on delivery"], when: "has_tag", tags: ["risky"] }] };

describe("payment rules", () => {
  test("no config hides nothing", () => expect(run(null, null)).toEqual([]));
  test("guests lose invoice", () => expect(run(invoiceForWholesale, null)).toEqual(["pm-invoice"]));
  test("wholesale keeps invoice, tags case-insensitive", () => expect(run(invoiceForWholesale, ["Wholesale"])).toEqual([]));
  test("has_tag hides for tagged customers only", () => {
    expect(run(noCodForRisky, ["risky"])).toEqual(["pm-cod"]);
    expect(run(noCodForRisky, ["vip"])).toEqual([]);
  });
  test("rules combine without duplicates", () => {
    const both: Config = { rules: [...invoiceForWholesale.rules, ...noCodForRisky.rules, ...invoiceForWholesale.rules] };
    expect(run(both, ["risky"])).toEqual(["pm-invoice", "pm-cod"]);
  });
});

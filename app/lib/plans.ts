/*
 * Plans and their limits (client + server). Prices and trials are set in the
 * Partner Dashboard under Shopify App Pricing; plan names there must match
 * `name` here (billing.server.ts maps the active subscription by name).
 */
import { conditionMeta, type ConditionType, type ResourceType } from "./gates";

export type PlanHandle = "free" | "basic" | "pro";
export type Feature = "lists" | "payments" | "approval" | "integrations" | "api" | "secure" | "import";

export interface Plan {
  handle: PlanHandle;
  name: string;
  /** Display only; keep in step with the Partner Dashboard. */
  price: string;
  /** null = unlimited. */
  maxGates: number | null;
  conditions: "customer" | "standard" | "all";
  features: Feature[];
  highlights: string[];
}

const CUSTOMER_CONDITIONS: ConditionType[] = ["signed_in", "tag", "email_in", "email_contains", "always"];
const PRO_CONDITIONS: ConditionType[] = ["newsletter", "klaviyo_member", "liquid"];
const PRO_RESOURCES: ResourceType[] = ["liquid"];

export const PLANS: Plan[] = [
  {
    handle: "free",
    name: "Free",
    price: "$0",
    maxGates: 1,
    conditions: "customer",
    features: [],
    highlights: ["1 gate", "Sign-in, customer tag and email conditions", "Checkout protection"],
  },
  {
    handle: "basic",
    name: "Basic",
    price: "$9.99/month",
    maxGates: 10,
    conditions: "standard",
    features: ["lists", "payments", "approval", "import"],
    highlights: [
      "10 gates",
      "Passcodes, secret links, location, cart, order history and time conditions",
      "Wholesale price hiding, input lists, payment rules, customer approval",
      "B2B company conditions and bulk customer import",
    ],
  },
  {
    handle: "pro",
    name: "Pro",
    price: "$24.99/month",
    maxGates: null,
    conditions: "all",
    features: ["lists", "payments", "approval", "import", "integrations", "api", "secure"],
    highlights: [
      "Unlimited gates",
      "Secure mode: gated content never reaches the browser",
      "Klaviyo and Mailchimp conditions, custom Liquid",
      "REST and JavaScript APIs",
    ],
  },
];

export const FEATURE_LABELS: Record<Feature, string> = {
  lists: "Input lists",
  payments: "Payment rules",
  approval: "Customer approval",
  integrations: "Integrations",
  api: "The REST API",
  secure: "Secure mode",
  import: "Customer import",
};

export function planFor(handle: string | null | undefined): Plan {
  return PLANS.find((p) => p.handle === handle) ?? PLANS[0];
}

/** Matches a Shopify App Pricing plan name ("Gatewise Pro", "pro") to a plan; unknown names are Free. */
export function planFromSubscriptionName(name: string | null | undefined): Plan {
  const n = (name ?? "").toLowerCase();
  return [...PLANS].reverse().find((p) => p.handle !== "free" && n.includes(p.handle)) ?? PLANS[0];
}

export function allowsCondition(plan: Plan, type: ConditionType) {
  if (plan.conditions === "all") return true;
  if (plan.conditions === "customer") return CUSTOMER_CONDITIONS.includes(type);
  return !PRO_CONDITIONS.includes(type);
}

export function allowsResource(plan: Plan, type: ResourceType) {
  return plan.conditions === "all" || !PRO_RESOURCES.includes(type);
}

export function allowsFeature(plan: Plan, feature: Feature) {
  return plan.features.includes(feature);
}

/** The cheapest plan that passes `check`, for upgrade prompts. */
export function planNeededFor(check: (plan: Plan) => boolean) {
  return PLANS.find(check) ?? PLANS[PLANS.length - 1];
}

/**
 * Why a gate can't be saved on this plan (empty when it can). `newGate` adds to
 * the gate count; edits of existing gates are never blocked by the count, so a
 * downgrade doesn't stop merchants maintaining what they have.
 */
export function planProblems(
  plan: Plan,
  gate: { resourceType: string; rules: { conditions: { type: string }[] }[] },
  gateCount: number,
  newGate: boolean,
) {
  const problems: string[] = [];
  if (newGate && plan.maxGates !== null && gateCount + 1 > plan.maxGates) {
    problems.push(
      `The ${plan.name} plan includes ${plan.maxGates} gate${plan.maxGates === 1 ? "" : "s"}. Upgrade to add more.`,
    );
  }
  if (!allowsResource(plan, gate.resourceType as ResourceType)) {
    problems.push(`Custom Liquid gates need the ${planNeededFor((p) => allowsResource(p, "liquid")).name} plan.`);
  }
  const blocked = new Set<ConditionType>();
  for (const rule of gate.rules) {
    for (const c of rule.conditions) {
      if (!allowsCondition(plan, c.type as ConditionType)) blocked.add(c.type as ConditionType);
    }
  }
  for (const type of blocked) {
    const needed = planNeededFor((p) => allowsCondition(p, type));
    problems.push(`"${conditionMeta(type)?.label ?? type}" needs the ${needed.name} plan.`);
  }
  return problems;
}

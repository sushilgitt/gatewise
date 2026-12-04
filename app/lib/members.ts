/*
 * "Your members access": the gated areas a signed-in customer can open, for the
 * customer account block (extensions-pending/members-access). Pure; the route
 * app/routes/customer.access.tsx loads the customer and the compiled config.
 *
 * Only access the customer holds by who they are counts (tags, email, company,
 * order history, purchases), so a gate anyone can open with "Always permit" or
 * a passcode isn't listed as a members area.
 */
import type { StorefrontConfig } from "./compile";
import { evaluate, type Visitor } from "./debug";
import type { ConditionType, GateResource } from "./gates";

export interface MemberCustomer {
  email: string;
  tags: string[];
  orders: number;
  purchased: string[];
  /** Companies the customer is a B2B contact for. */
  companies: { id: string; name: string }[];
}

export interface MemberArea {
  name: string;
  items: { title: string; url: string }[];
}

type GateMeta = { id: string; name: string; resourceType: string; resources: GateResource[] };

const MEMBER_CONDITIONS: ConditionType[] = ["tag", "email_in", "email_contains", "b2b", "order_count", "purchased"];

const PATHS: Record<string, string> = {
  product: "/products/",
  collection: "/collections/",
  page: "/pages/",
  blog: "/blogs/",
};

function itemsFor(gate: GateMeta): MemberArea["items"] {
  if (gate.resourceType === "store") return [{ title: "Shop", url: "/" }];
  const prefix = PATHS[gate.resourceType];
  if (!prefix) return [];
  return gate.resources.filter((r) => r.handle).map((r) => ({ title: r.title, url: prefix + r.handle }));
}

export function memberAreas(
  config: Pick<StorefrontConfig, "gates">,
  gates: GateMeta[],
  customer: MemberCustomer,
  clock: { now: number; weekday: number; hhmm: number },
): MemberArea[] {
  const base: Visitor = {
    signedIn: true,
    email: customer.email.toLowerCase(),
    tags: customer.tags,
    orders: customer.orders,
    purchased: customer.purchased,
    country: "",
    company: "",
    market: "",
    host: "",
    subtotalCents: 0,
    cartProducts: [],
    cartVariants: [],
    ...clock,
    unlockedRemote: false,
    customLiquid: false,
  };
  // A company matches by id or name; try each so either form in the condition works.
  const companyKeys = customer.companies.flatMap((c) => [c.id, c.name]);
  const visitors = companyKeys.length ? companyKeys.map((company) => ({ ...base, company })) : [base];
  const meta = new Map(gates.map((g) => [g.id, g]));

  const areas: MemberArea[] = [];
  for (const gate of config.gates) {
    const info = meta.get(gate.id);
    if (!info) continue;
    const opens = gate.rules.some(
      (rule) =>
        rule.c.some((c) => !c.i && MEMBER_CONDITIONS.includes(c.t as ConditionType)) &&
        visitors.some((v) => rule.c.length > 0 && rule.c.every((c) => evaluate(c, v).pass)),
    );
    const items = itemsFor(info);
    if (opens && items.length) areas.push({ name: info.name, items });
  }
  return areas;
}

/*
 * Access debugger: "why can't this customer see it?" Evaluates the compiled
 * storefront config for a simulated visitor on a page and explains every
 * condition. Mirrors extensions/gatewise-theme/snippets/gw_applies.liquid and
 * gw_open.liquid; keep it in step with them (and with app/lib/compile.ts).
 *
 * Pure, so it can be unit-tested.
 */
import type { CompiledCondition, StorefrontConfig, StorefrontGate } from "./compile";
import { conditionMeta, REMOTE_CONDITIONS, type ConditionType } from "./gates";

export interface Visitor {
  signedIn: boolean;
  email: string;
  tags: string[];
  orders: number;
  /** Numeric product ids the customer bought. */
  purchased: string[];
  country: string;
  /** B2B company the customer buys for: name or numeric id; empty for none. */
  company: string;
  market: string;
  host: string;
  subtotalCents: number;
  cartProducts: string[];
  cartVariants: string[];
  /** Epoch seconds. */
  now: number;
  /** ISO weekday in store time, 1 = Monday. */
  weekday: number;
  /** HHMM in store time. */
  hhmm: number;
  /** Pretend passcodes, links, prompts, IP, newsletter and membership conditions were unlocked. */
  unlockedRemote: boolean;
  /** Pretend custom Liquid passes. */
  customLiquid: boolean;
}

export interface PageContext {
  template: "product" | "collection" | "page" | "article" | "blog" | "index" | "search" | "other";
  /** Numeric id of the product, collection, page, article or blog. */
  id?: string;
  title?: string;
  collections?: string[];
  vendor?: string;
  tags?: string[];
  variants?: string[];
  blogId?: string;
}

export interface ConditionResult {
  label: string;
  pass: boolean;
  why: string;
}

export interface GateResult {
  id: string;
  applies: boolean;
  appliesWhy: string;
  open: boolean;
  /** What a visitor without access sees, given the gate's protect mode. */
  effect: string;
  rules: { pass: boolean; conditions: ConditionResult[] }[];
}

const lower = (list: string[] | undefined) => (list ?? []).map((s) => s.toLowerCase());

export function applies(gate: StorefrontGate, page: PageContext): [boolean, string] {
  const has = (v: string | undefined) => Boolean(v && gate.ids.includes(v));
  switch (gate.type) {
    case "store":
      if (page.template === "index" && gate.ex.includes("home")) return [false, "The home page is an exception"];
      if (page.template === "page" && gate.ex.includes("pages")) return [false, "Pages are an exception"];
      if (page.template === "search" && gate.ex.includes("search")) return [false, "Search is an exception"];
      return [true, "Covers the whole store"];
    case "product":
      return page.template === "product" && has(page.id)
        ? [true, "This product is gated"]
        : [false, "Not one of the gated products"];
    case "collection":
      if (page.template === "collection" && has(page.id)) return [true, "This collection is gated"];
      if (page.template === "product" && page.collections?.some((c) => gate.ids.includes(c))) {
        return [true, "The product is in a gated collection"];
      }
      return [false, "Not in a gated collection"];
    case "vendor":
      return page.template === "product" && gate.ids.includes((page.vendor ?? "").toLowerCase())
        ? [true, `Vendor "${page.vendor}" is gated`]
        : [false, "The vendor isn't gated"];
    case "product_tag": {
      const tag = page.tags?.find((t) => gate.ids.includes(t.toLowerCase()));
      return page.template === "product" && tag ? [true, `Tagged "${tag}"`] : [false, "No gated product tag"];
    }
    case "variant":
      return page.template === "product" && page.variants?.some((v) => gate.ids.includes(v))
        ? [true, "Some variants are gated (they're removed from the picker)"]
        : [false, "No gated variants"];
    case "page":
    case "article":
      return page.template === gate.type && has(page.id)
        ? [true, `This ${gate.type === "page" ? "page" : "blog post"} is gated`]
        : [false, `Not a gated ${gate.type === "page" ? "page" : "blog post"}`];
    case "blog":
      if (page.template === "blog" && has(page.id)) return [true, "This blog is gated"];
      if (page.template === "article" && has(page.blogId)) return [true, "The post is in a gated blog"];
      return [false, "Not in a gated blog"];
    case "liquid":
      return [false, "Custom Liquid gates run in your theme (secure mode); they can't be simulated here"];
    default:
      return [false, `${gate.type} gates aren't simulated`];
  }
}

function conditionLabel(c: CompiledCondition) {
  return conditionMeta(c.t)?.label ?? c.t;
}

export function evaluate(c: CompiledCondition, v: Visitor): ConditionResult {
  const list = c.v.join(", ");
  let label = conditionLabel(c);
  let pass = false;
  let why = "";
  const tags = lower(v.tags);
  const email = v.email.toLowerCase();

  switch (c.t) {
    case "always":
      [pass, why] = [true, "Always passes"];
      break;
    case "signed_in":
      [pass, why] = [v.signedIn, v.signedIn ? "Visitor is signed in" : "Visitor is a guest"];
      break;
    case "tag": {
      const hit = c.v.find((t) => tags.includes(t));
      label = `${label}: ${list}`;
      pass = v.signedIn && Boolean(hit);
      why = !v.signedIn ? "Guests have no tags" : hit ? `Has "${hit}"` : `Customer tags: ${v.tags.join(", ") || "none"}`;
      break;
    }
    case "email_in":
      label = `${label} (${c.v.length})`;
      pass = v.signedIn && c.v.includes(email);
      why = !v.signedIn ? "Guests have no email" : pass ? "The email is on the list" : `${email || "No email"} isn't on the list`;
      break;
    case "email_contains": {
      const hit = c.v.find((p) => email.includes(p));
      label = `${label}: ${list}`;
      pass = v.signedIn && Boolean(hit);
      why = pass ? `Contains "${hit}"` : "No match";
      break;
    }
    case "b2b": {
      const co = v.company.trim().toLowerCase();
      label = c.v.length ? `${label}: ${list}` : `${label} (any)`;
      pass = v.signedIn && Boolean(co) && (c.v.length === 0 || c.v.includes(co));
      why = !v.signedIn || !co ? "Not buying for a company" : pass ? `Buys for ${v.company}` : `${v.company} isn't listed`;
      break;
    }
    case "order_count":
      label = `At least ${c.n} order${c.n === 1 ? "" : "s"}`;
      pass = v.signedIn && v.orders >= (c.n ?? 1);
      why = v.signedIn ? `Has ${v.orders}` : "Guests have no orders";
      break;
    case "purchased":
      pass = v.signedIn && c.v.some((id) => v.purchased.includes(id));
      why = pass ? "Bought one of them" : "Hasn't bought any of them";
      break;
    case "cart_product":
      pass = c.v.some((id) => v.cartProducts.includes(id));
      why = pass ? "One of them is in the cart" : "None of them is in the cart";
      break;
    case "cart_variant":
      pass = c.v.some((id) => v.cartVariants.includes(id));
      why = pass ? "One of them is in the cart" : "None of them is in the cart";
      break;
    case "cart_subtotal":
      label = `Cart subtotal at least ${((c.n ?? 0) / 100).toFixed(2)}`;
      pass = v.subtotalCents >= (c.n ?? 0);
      why = `Cart is ${(v.subtotalCents / 100).toFixed(2)}`;
      break;
    case "date_after":
    case "date_before": {
      const at = new Date((c.n ?? 0) * 1000).toISOString().replace("T", " ").slice(0, 16);
      label = `${c.t === "date_after" ? "After" : "Before"} ${at} UTC`;
      pass = c.t === "date_after" ? v.now >= (c.n ?? 0) : v.now < (c.n ?? 0);
      why = pass ? "Within the dates" : c.t === "date_after" ? "Too early" : "The date has passed";
      break;
    }
    case "schedule": {
      const from = Number(c.f);
      const to = Number(c.e);
      const inWindow = from <= to ? v.hhmm >= from && v.hhmm < to : v.hhmm >= from || v.hhmm < to;
      label = `Schedule ${c.f}-${c.e} on days ${list}`;
      pass = c.v.includes(String(v.weekday)) && inWindow;
      why = pass ? "Within the schedule" : !c.v.includes(String(v.weekday)) ? "Not on a scheduled day" : "Outside the hours";
      break;
    }
    case "domain":
      label = `${label}: ${list}`;
      pass = c.v.includes(v.host.toLowerCase());
      why = `Visitor is on ${v.host || "the primary domain"}`;
      break;
    case "country":
      label = `${label}: ${list.toUpperCase()}`;
      pass = c.v.includes(v.country.toLowerCase());
      why = `Visitor is in ${v.country.toUpperCase() || "an unknown country"}`;
      break;
    case "market":
      label = `${label}: ${list}`;
      pass = c.v.includes(v.market.toLowerCase());
      why = `Visitor's market is ${v.market || "unknown"}`;
      break;
    case "liquid":
      [pass, why] = [v.customLiquid, "Custom Liquid can't be simulated; using the setting above"];
      break;
    default:
      if (REMOTE_CONDITIONS.includes(c.t as ConditionType)) {
        pass = v.unlockedRemote;
        why = pass ? "Assumed unlocked (setting above)" : "The visitor hasn't unlocked it in this browser";
      } else {
        why = "Unknown condition: it never passes";
      }
  }
  if (c.i) {
    pass = !pass;
    label = `NOT ${label}`;
    why = `${why} (inverted)`;
  }
  return { label, pass, why };
}

function effectOf(gate: StorefrontGate) {
  if (gate.type === "variant") return "Gated variants are hidden and can't be bought";
  switch (gate.pm) {
    case "commerce":
      return "Price and add to cart are hidden";
    case "sections":
      return `These sections are hidden: ${gate.sel || "none set"}`;
    case "manual":
      return "Only Gatewise app blocks react";
    default:
      return gate.act === "redirect" ? `Redirected to ${gate.url}` : gate.act === "login" ? "Asked to sign in" : "Shown the denied message";
  }
}

export function simulate(config: Pick<StorefrontConfig, "gates">, visitor: Visitor, page: PageContext): GateResult[] {
  return config.gates.map((gate) => {
    const [does, appliesWhy] = applies(gate, page);
    const rules = gate.rules.map((rule) => {
      const conditions = rule.c.map((c) => evaluate(c, visitor));
      return { pass: conditions.length > 0 && conditions.every((c) => c.pass), conditions };
    });
    return { id: gate.id, applies: does, appliesWhy, open: rules.some((r) => r.pass), effect: effectOf(gate), rules };
  });
}

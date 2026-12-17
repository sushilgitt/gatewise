import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { gql, type GraphQL } from "./compile.server";
import { allowsFeature, planFor, planFromSubscriptionName, planNeededFor, type Feature, type Plan } from "./plans";

/*
 * Shopify App Pricing (managed pricing): plans, prices and trials live in the
 * Partner Dashboard and Shopify hosts the plan selection page. We only read the
 * shop's active subscription and gate features by plan.
 *
 * Billing is on when BILLING_ENABLED=true. Without it every shop gets Pro,
 * which keeps development stores fully usable.
 */

const CACHE_MS = 10 * 60 * 1000;

export function billingEnabled() {
  return process.env.BILLING_ENABLED === "true";
}

let cachedAppHandle: string | null = null;

/**
 * The app's handle, from the Admin API (App.handle). The plan selection URL needs
 * it, and a hand-set value that doesn't match the Partner Dashboard sends merchants
 * to a dead page. APP_HANDLE is only a fallback if the lookup fails.
 */
export async function appHandle(graphql: GraphQL): Promise<string> {
  if (cachedAppHandle) return cachedAppHandle;
  try {
    const data = await gql(
      graphql,
      `#graphql
      query GatewiseAppHandle { currentAppInstallation { app { handle } } }`,
    );
    const handle = data.currentAppInstallation.app.handle as string | null;
    if (handle) cachedAppHandle = handle;
    return handle || process.env.APP_HANDLE || "gatewise";
  } catch (e) {
    console.error("App handle lookup failed:", e);
    return process.env.APP_HANDLE || "gatewise";
  }
}

/** Shopify's hosted plan selection page for this app. */
export function planSelectionUrl(shopDomain: string, handle: string) {
  const store = shopDomain.replace(".myshopify.com", "");
  return `https://admin.shopify.com/store/${store}/charges/${handle}/pricing_plans`;
}

type Subscription = { name: string; status: string; trialDays: number; createdAt: string };

/** The plan from a list of app subscriptions; only ACTIVE ones count. */
export function planFromSubscriptions(subs: Subscription[]) {
  const active = subs.find((s) => s.status === "ACTIVE");
  if (!active) return { plan: planFor("free"), trialEndsAt: null };
  const trialEnds = new Date(new Date(active.createdAt).getTime() + active.trialDays * 86_400_000);
  return {
    plan: planFromSubscriptionName(active.name),
    trialEndsAt: active.trialDays > 0 && trialEnds.getTime() > Date.now() ? trialEnds : null,
  };
}

/**
 * The shop's current plan, cached for a few minutes. Pass `refresh` after the
 * merchant returns from the plan selection page.
 */
export async function currentPlan(graphql: GraphQL, domain: string, refresh = false): Promise<Plan> {
  if (!billingEnabled()) return planFor("pro");

  const shop = await prisma.shop.findUniqueOrThrow({ where: { domain } });
  const fresh = shop.planCheckedAt && Date.now() - shop.planCheckedAt.getTime() < CACHE_MS;
  if (fresh && !refresh) return planFor(shop.planHandle);

  try {
    const data = await gql(
      graphql,
      `#graphql
      query GatewiseActiveSubscriptions {
        currentAppInstallation { activeSubscriptions { name status trialDays createdAt } }
      }`,
    );
    const { plan, trialEndsAt } = planFromSubscriptions(data.currentAppInstallation.activeSubscriptions);
    await prisma.shop.update({
      where: { id: shop.id },
      data: { planHandle: plan.handle, planCheckedAt: new Date(), trialEndsAt },
    });
    return plan;
  } catch (e) {
    // Don't lock merchants out because Shopify had a bad minute.
    console.error(`Plan check failed for ${domain}:`, e);
    return planFor(shop.planHandle ?? "free");
  }
}

/** Plan from the cache only, for places without an Admin API session (public API). */
export async function cachedPlan(shopId: string) {
  if (!billingEnabled()) return planFor("pro");
  const shop = await prisma.shop.findUnique({ where: { id: shopId } });
  return planFor(shop?.planHandle);
}

/** Null when the shop's plan includes `feature`, otherwise the name of the cheapest plan that does. */
export async function requireFeature(graphql: GraphQL, domain: string, feature: Feature) {
  const plan = await currentPlan(graphql, domain);
  if (allowsFeature(plan, feature)) return null;
  return planNeededFor((p) => allowsFeature(p, feature)).name;
}

/**
 * authenticate.admin for pages that need a plan feature: shops without it are
 * sent to the Plans page, which says which plan unlocks it.
 */
export async function adminWithFeature(request: Request, feature: Feature) {
  const context = await authenticate.admin(request);
  const needed = await requireFeature(context.admin.graphql, context.session.shop, feature);
  if (needed) throw context.redirect(`/app/plans?feature=${feature}`);
  return context;
}

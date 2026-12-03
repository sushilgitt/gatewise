import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { decrypt, encrypt } from "./crypto.server";
import type { AudienceKind, Provider } from "./gates";

/*
 * Klaviyo and Mailchimp clients for the "Visitor subscribes to a newsletter" and
 * "Customer is on a Klaviyo list or segment" conditions. API keys are stored
 * encrypted and never leave the server.
 */

export type Audience = { id: string; name: string; kind: AudienceKind };
export type IntegrationSettings = { doubleOptIn?: boolean };

const KLAVIYO = "https://a.klaviyo.com/api";
const KLAVIYO_REVISION = "2026-10-15";
const TIMEOUT_MS = 8000;

export class IntegrationError extends Error {}

async function call(url: string, init: RequestInit) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new IntegrationError(`${res.status} ${text.slice(0, 300)}`);
  }
  return res.status === 202 || res.status === 204 ? null : res.json();
}

// --- Klaviyo ------------------------------------------------------------------

const klaviyoHeaders = (apiKey: string) => ({
  Authorization: `Klaviyo-API-Key ${apiKey}`,
  revision: KLAVIYO_REVISION,
  Accept: "application/vnd.api+json",
  "Content-Type": "application/vnd.api+json",
});

type KlaviyoPage = { data?: { id: string; attributes?: { name?: string } }[]; links?: { next?: string | null } };

async function klaviyoAudiences(apiKey: string): Promise<Audience[]> {
  const out: Audience[] = [];
  for (const kind of ["list", "segment"] as const) {
    let url: string | null = `${KLAVIYO}/${kind}s?fields[${kind}]=name`;
    while (url && out.length < 500) {
      const page = (await call(url, { headers: klaviyoHeaders(apiKey) })) as KlaviyoPage;
      for (const d of page.data ?? []) out.push({ id: d.id, name: d.attributes?.name ?? d.id, kind });
      url = page.links?.next ?? null;
    }
  }
  return out;
}

async function klaviyoSubscribe(apiKey: string, listId: string, email: string) {
  await call(`${KLAVIYO}/profile-subscription-bulk-create-jobs`, {
    method: "POST",
    headers: klaviyoHeaders(apiKey),
    body: JSON.stringify({
      data: {
        type: "profile-subscription-bulk-create-job",
        attributes: {
          custom_source: "Gatewise",
          profiles: {
            data: [
              {
                type: "profile",
                attributes: { email, subscriptions: { email: { marketing: { consent: "SUBSCRIBED" } } } },
              },
            ],
          },
        },
        relationships: { list: { data: { type: "list", id: listId } } },
      },
    }),
  });
}

/** Klaviyo filter for one email, e.g. equals(email,"a@b.co"). Quotes and backslashes are stripped. */
export function klaviyoEmailFilter(email: string) {
  return `equals(email,"${email.replace(/["'\\]/g, "")}")`;
}

async function klaviyoIsMember(apiKey: string, audience: { id: string; kind: AudienceKind }, email: string) {
  const filter = encodeURIComponent(klaviyoEmailFilter(email));
  const page = (await call(
    `${KLAVIYO}/${audience.kind}s/${encodeURIComponent(audience.id)}/profiles?filter=${filter}`,
    { headers: klaviyoHeaders(apiKey) },
  )) as KlaviyoPage;
  return Array.isArray(page.data) && page.data.length > 0;
}

// --- Mailchimp ----------------------------------------------------------------

export function mailchimpBase(apiKey: string) {
  const dash = apiKey.lastIndexOf("-");
  const dc = dash > 0 ? apiKey.slice(dash + 1) : "";
  if (!/^[a-z]+\d+$/.test(dc)) {
    throw new IntegrationError("Mailchimp API keys end with a data center, like -us21.");
  }
  return `https://${dc}.api.mailchimp.com/3.0`;
}

const mailchimpHeaders = (apiKey: string) => ({
  Authorization: `Basic ${Buffer.from(`gatewise:${apiKey}`).toString("base64")}`,
  "Content-Type": "application/json",
});

async function mailchimpAudiences(apiKey: string): Promise<Audience[]> {
  const data = (await call(`${mailchimpBase(apiKey)}/lists?count=100&fields=lists.id,lists.name`, {
    headers: mailchimpHeaders(apiKey),
  })) as { lists?: { id: string; name: string }[] };
  return (data.lists ?? []).map((l) => ({ id: l.id, name: l.name, kind: "list" as const }));
}

async function mailchimpSubscribe(apiKey: string, listId: string, email: string, doubleOptIn: boolean) {
  const hash = crypto.createHash("md5").update(email.toLowerCase()).digest("hex");
  await call(`${mailchimpBase(apiKey)}/lists/${encodeURIComponent(listId)}/members/${hash}`, {
    method: "PUT",
    headers: mailchimpHeaders(apiKey),
    body: JSON.stringify({ email_address: email, status_if_new: doubleOptIn ? "pending" : "subscribed" }),
  });
}

// --- storage and dispatch -----------------------------------------------------

function audiencesFor(provider: Provider, apiKey: string) {
  return provider === "klaviyo" ? klaviyoAudiences(apiKey) : mailchimpAudiences(apiKey);
}

export async function getIntegration(shopId: string, provider: Provider) {
  const row = await prisma.integration.findUnique({ where: { shopId_provider: { shopId, provider } } });
  if (!row) return null;
  const { apiKey } = JSON.parse(decrypt(row.credentials)) as { apiKey: string };
  return { apiKey, settings: (row.settings ?? {}) as IntegrationSettings };
}

export async function listIntegrations(shopId: string) {
  const rows = await prisma.integration.findMany({ where: { shopId } });
  return rows.map((r) => ({
    provider: r.provider as Provider,
    settings: (r.settings ?? {}) as IntegrationSettings,
    connectedAt: r.createdAt.toISOString(),
  }));
}

/** Verifies the key by listing audiences, then stores it encrypted. */
export async function connect(shopId: string, provider: Provider, apiKey: string, settings: IntegrationSettings) {
  const key = apiKey.trim();
  const audiences = await audiencesFor(provider, key);
  const credentials = encrypt(JSON.stringify({ apiKey: key }));
  const json = settings as Prisma.InputJsonValue;
  await prisma.integration.upsert({
    where: { shopId_provider: { shopId, provider } },
    update: { credentials, settings: json },
    create: { shopId, provider, credentials, settings: json },
  });
  return audiences;
}

export async function disconnect(shopId: string, provider: Provider) {
  await prisma.integration.deleteMany({ where: { shopId, provider } });
}

/** Every audience across connected providers, for the gate editor. Failures yield an empty list. */
export async function allAudiences(shopId: string) {
  const out: Record<Provider, Audience[]> = { klaviyo: [], mailchimp: [] };
  for (const provider of ["klaviyo", "mailchimp"] as const) {
    const integration = await getIntegration(shopId, provider).catch(() => null);
    if (!integration) continue;
    out[provider] = await audiencesFor(provider, integration.apiKey).catch(() => []);
  }
  return out;
}

export async function subscribe(shopId: string, provider: Provider, listId: string, email: string) {
  const integration = await getIntegration(shopId, provider);
  if (!integration) throw new IntegrationError(`${provider} isn't connected.`);
  if (provider === "klaviyo") return klaviyoSubscribe(integration.apiKey, listId, email);
  return mailchimpSubscribe(integration.apiKey, listId, email, Boolean(integration.settings.doubleOptIn));
}

export async function isKlaviyoMember(shopId: string, audience: { id: string; kind: AudienceKind }, email: string) {
  const integration = await getIntegration(shopId, "klaviyo");
  if (!integration) throw new IntegrationError("Klaviyo isn't connected.");
  return klaviyoIsMember(integration.apiKey, audience, email);
}

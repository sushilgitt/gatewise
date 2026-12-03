/*
 * Secure mode writes Gatewise into the published theme so gated content is
 * never rendered for visitors without access:
 *   - layout/*.liquid: content_for_layout is wrapped in the page gate
 *   - sections/snippets/blocks: product, search and menu loops skip gated items
 *   - snippets/gatewise*.liquid: the gate plus theme copies of the embed's checks
 * The storefront config and token secret are mirrored to app-owned shop
 * metafields (`$app:gatewise`), which theme code reads as `app--{appId}--gatewise`.
 *
 * Writing theme files needs write_themes plus an exemption from Shopify; without
 * it every write fails and the report says so.
 */
import type { Prisma } from "@prisma/client";
import prisma from "../../db.server";
import type { GateWithRules } from "../../models/gate.server";
import { readParams } from "../../models/gate.server";
import { assertNoUserErrors, gql, setMetafields, type GraphQL } from "../compile.server";
import { legacyId } from "../gates";
import { findWarnings, injectLayout, injectLoops, isLayout, isScannable, stripAll } from "./patch";
import { SNIPPET_PREFIX, snippetFiles, type CustomRule } from "./templates";
import open from "../../../extensions/gatewise-theme/snippets/gw_open.liquid?raw";
import unlocked from "../../../extensions/gatewise-theme/snippets/gw_unlocked.liquid?raw";
import applies from "../../../extensions/gatewise-theme/snippets/gw_applies.liquid?raw";

export const SHOP_NAMESPACE = "$app:gatewise";
const EMBED_SOURCES = { open, unlocked, applies };
const UPSERT_BATCH = 50;
const READ_BATCH = 50;

export interface SecureReport {
  at?: string;
  themeId?: string;
  themeName?: string;
  edited?: string[];
  loops?: number;
  warnings?: string[];
  error?: string;
  needsExemption?: boolean;
  dryRun?: boolean;
}

type ThemeFile = { filename: string; content: string };

export class ExemptionError extends Error {}

function isAccessError(message: string) {
  return /access denied|exemption|write_themes|not approved|ACCESS_DENIED/i.test(message);
}

/** Runs a theme write, turning Shopify's permission errors into ExemptionError. */
async function themeWrite(run: () => Promise<void>) {
  try {
    await run();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (isAccessError(message)) throw new ExemptionError(message);
    throw e;
  }
}

export async function mainTheme(graphql: GraphQL) {
  const data = await gql(
    graphql,
    `#graphql
    query GatewiseSecureMainTheme { themes(first: 1, roles: [MAIN]) { nodes { id name } } }`,
  );
  return (data.themes.nodes[0] ?? null) as { id: string; name: string } | null;
}

export async function appId(graphql: GraphQL) {
  const data = await gql(
    graphql,
    `#graphql
    query GatewiseAppId { currentAppInstallation { app { id } } }`,
  );
  return legacyId(data.currentAppInstallation.app.id as string);
}

async function listFilenames(graphql: GraphQL, themeId: string) {
  const names: string[] = [];
  let after: string | null = null;
  do {
    const data: {
      theme: { files: { nodes: { filename: string }[]; pageInfo: { hasNextPage: boolean; endCursor: string } } };
    } = await gql(
      graphql,
      `#graphql
      query GatewiseThemeFiles($id: ID!, $after: String) {
        theme(id: $id) {
          files(first: 250, after: $after) {
            nodes { filename }
            pageInfo { hasNextPage endCursor }
          }
        }
      }`,
      { id: themeId, after },
    );
    names.push(...data.theme.files.nodes.map((n) => n.filename));
    after = data.theme.files.pageInfo.hasNextPage ? data.theme.files.pageInfo.endCursor : null;
  } while (after);
  return names;
}

async function readFiles(graphql: GraphQL, themeId: string, filenames: string[]) {
  const out: ThemeFile[] = [];
  for (let i = 0; i < filenames.length; i += READ_BATCH) {
    const data = await gql(
      graphql,
      `#graphql
      query GatewiseThemeFileBodies($id: ID!, $names: [String!]!) {
        theme(id: $id) {
          files(filenames: $names, first: 50) {
            nodes {
              filename
              body { ... on OnlineStoreThemeFileBodyText { content } }
            }
          }
        }
      }`,
      { id: themeId, names: filenames.slice(i, i + READ_BATCH) },
    );
    for (const node of data.theme.files.nodes) {
      if (typeof node.body?.content === "string") out.push({ filename: node.filename, content: node.body.content });
    }
  }
  return out;
}

async function writeFiles(graphql: GraphQL, themeId: string, files: ThemeFile[]) {
  for (let i = 0; i < files.length; i += UPSERT_BATCH) {
    await themeWrite(async () => {
      const data = await gql(
        graphql,
        `#graphql
        mutation GatewiseWriteTheme($themeId: ID!, $files: [OnlineStoreThemeFilesUpsertFileInput!]!) {
          themeFilesUpsert(themeId: $themeId, files: $files) {
            upsertedThemeFiles { filename }
            userErrors { field message }
          }
        }`,
        {
          themeId,
          files: files.slice(i, i + UPSERT_BATCH).map((f) => ({
            filename: f.filename,
            body: { type: "TEXT", value: f.content },
          })),
        },
      );
      assertNoUserErrors(data.themeFilesUpsert.userErrors, "Theme update");
    });
  }
}

async function deleteFiles(graphql: GraphQL, themeId: string, filenames: string[]) {
  if (!filenames.length) return;
  await themeWrite(async () => {
    const data = await gql(
      graphql,
      `#graphql
      mutation GatewiseDeleteThemeFiles($themeId: ID!, $files: [String!]!) {
        themeFilesDelete(themeId: $themeId, files: $files) {
          deletedThemeFiles { filename }
          userErrors { field message }
        }
      }`,
      { themeId, files: filenames },
    );
    assertNoUserErrors(data.themeFilesDelete.userErrors, "Theme cleanup");
  });
}

/** Merchant Liquid from enabled custom Liquid gates and conditions. */
export function customRules(gates: GateWithRules[]): CustomRule[] {
  const rules: CustomRule[] = [];
  for (const gate of gates) {
    if (!gate.enabled) continue;
    if (gate.resourceType === "liquid" && gate.liquidCode) {
      rules.push({ kind: "gate", id: gate.id, liquid: gate.liquidCode });
    }
    for (const rule of gate.rules) {
      for (const c of rule.conditions) {
        const p = readParams(c.params);
        if (c.type === "liquid" && p.liquid) rules.push({ kind: "cond", id: p.uid, liquid: p.liquid });
      }
    }
  }
  return rules;
}

async function ownSnippets(graphql: GraphQL, gates: GateWithRules[]) {
  return Object.entries(snippetFiles(await appId(graphql), customRules(gates), EMBED_SOURCES)).map(
    ([filename, content]) => ({ filename, content }),
  );
}

/** Plans every edit for a theme without writing anything (needs only read_themes). */
async function plan(graphql: GraphQL, themeId: string, excluded: string[], gates: GateWithRules[]) {
  const names = await listFilenames(graphql, themeId);
  const targets = names.filter((n) => (isLayout(n) || isScannable(n)) && !excluded.includes(n));
  const files = await readFiles(graphql, themeId, targets);

  const changes: ThemeFile[] = [];
  let loops = 0;
  let gated = false;
  for (const f of files) {
    let content = f.content;
    if (isLayout(f.filename)) {
      const r = injectLayout(content);
      content = r.content;
      gated ||= r.found;
    } else {
      const r = injectLoops(content);
      content = r.content;
      loops += r.count;
    }
    if (content !== f.content) changes.push({ filename: f.filename, content });
  }

  const warnings = findWarnings(files);
  if (!gated && !warnings.some((w) => w.includes("content_for_layout"))) {
    warnings.unshift("Secure mode couldn't find content_for_layout in your layouts.");
  }
  return { changes, snippets: await ownSnippets(graphql, gates), loops, warnings };
}

async function saveReport(shopId: string, report: SecureReport, extra: Prisma.ShopUpdateInput = {}) {
  await prisma.shop.update({
    where: { id: shopId },
    data: { secureReport: { ...report, at: new Date().toISOString() } as Prisma.InputJsonValue, ...extra },
  });
}

/** Mirrors the storefront config and secret where theme code can read them. */
export async function writeShopConfig(graphql: GraphQL, config: unknown, secret: string) {
  const data = await gql(
    graphql,
    `#graphql
    query GatewiseShopId { shop { id } }`,
  );
  const errors = await setMetafields(graphql, [
    { ownerId: data.shop.id, namespace: SHOP_NAMESPACE, key: "config", value: JSON.stringify(config), type: "json" },
    { ownerId: data.shop.id, namespace: SHOP_NAMESPACE, key: "secret", value: secret, type: "single_line_text_field" },
  ]);
  assertNoUserErrors(errors, "Secure mode config");
}

export async function previewSecure(graphql: GraphQL, shop: { id: string; secureExcluded: unknown }, gates: GateWithRules[]) {
  const theme = await mainTheme(graphql);
  if (!theme) return { error: "Your store has no published theme." } satisfies SecureReport;
  const { changes, snippets, loops, warnings } = await plan(
    graphql,
    theme.id,
    (shop.secureExcluded ?? []) as string[],
    gates,
  );
  const report: SecureReport = {
    dryRun: true,
    themeId: theme.id,
    themeName: theme.name,
    edited: [...snippets.map((s) => s.filename), ...changes.map((c) => c.filename)],
    loops,
    warnings,
  };
  await saveReport(shop.id, report);
  return report;
}

export async function installSecure(
  graphql: GraphQL,
  shop: { id: string; secureExcluded: unknown },
  gates: GateWithRules[],
  themeId?: string,
) {
  const theme = themeId ? { id: themeId, name: "" } : await mainTheme(graphql);
  if (!theme) {
    const report: SecureReport = { error: "Your store has no published theme." };
    await saveReport(shop.id, report);
    return report;
  }

  try {
    const { changes, snippets, loops, warnings } = await plan(
      graphql,
      theme.id,
      (shop.secureExcluded ?? []) as string[],
      gates,
    );
    // Snippets first so a layout never renders a gate that doesn't exist yet.
    await writeFiles(graphql, theme.id, snippets);
    await writeFiles(graphql, theme.id, changes);
    const report: SecureReport = {
      themeId: theme.id,
      themeName: theme.name || (await mainTheme(graphql))?.name,
      edited: [...snippets.map((s) => s.filename), ...changes.map((c) => c.filename)],
      loops,
      warnings,
    };
    await saveReport(shop.id, report, { secureEnabled: true, secureThemeId: theme.id });
    return report;
  } catch (e) {
    const exemption = e instanceof ExemptionError;
    const report: SecureReport = {
      themeId: theme.id,
      themeName: theme.name,
      needsExemption: exemption,
      error: exemption
        ? "Shopify hasn't granted Gatewise permission to edit theme files yet."
        : e instanceof Error
          ? e.message
          : String(e),
    };
    await saveReport(shop.id, report);
    return report;
  }
}

/** Rewrites only our snippets, e.g. after custom Liquid changed. */
export async function refreshSnippets(graphql: GraphQL, themeId: string, gates: GateWithRules[]) {
  await writeFiles(graphql, themeId, await ownSnippets(graphql, gates));
}

/** Removes everything secure mode added and restores the original theme files. */
export async function uninstallSecure(graphql: GraphQL, shop: { id: string; secureThemeId: string | null }) {
  const themeId = shop.secureThemeId;
  if (!themeId) {
    await prisma.shop.update({ where: { id: shop.id }, data: { secureEnabled: false } });
    return { ok: true as const, restored: 0 };
  }
  try {
    const names = await listFilenames(graphql, themeId);
    const files = await readFiles(graphql, themeId, names.filter((n) => isLayout(n) || isScannable(n)));
    const restored = files
      .map((f) => ({ filename: f.filename, content: stripAll(f.content) }))
      .filter((f, i) => f.content !== files[i].content);
    // Unwrap layouts first so nothing renders a missing gate.
    await writeFiles(graphql, themeId, restored);
    await deleteFiles(graphql, themeId, names.filter((n) => n.startsWith(SNIPPET_PREFIX)));
    await prisma.shop.update({
      where: { id: shop.id },
      data: { secureEnabled: false, secureThemeId: null, secureReport: {} },
    });
    return { ok: true as const, restored: restored.length };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}

/** themes/publish: move secure mode to the newly published theme. */
export async function followPublishedTheme(
  graphql: GraphQL,
  shop: { id: string; secureEnabled: boolean; secureExcluded: unknown; secureThemeId: string | null },
  themeId: string,
  gates: GateWithRules[],
) {
  if (!shop.secureEnabled || shop.secureThemeId === themeId) return null;
  return installSecure(graphql, shop, gates, themeId);
}

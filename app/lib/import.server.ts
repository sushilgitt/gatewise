import prisma from "../db.server";
import { unauthenticated } from "../shopify.server";
import { assertNoUserErrors, gql, type GraphQL } from "./compile.server";
import type { ImportRow } from "./import";

/*
 * Bulk customer import: each row becomes a Shopify customer (or updates the
 * existing one with that email) with the row's tags, so tag conditions work
 * for them right away. Existing customers keep their names and other tags.
 *
 * Runs in the background with the shop's offline session. If the server
 * restarts mid-import, the Import page restarts stalled jobs from where they
 * stopped (`processed`).
 */

const STALL_MS = 2 * 60 * 1000;
const MAX_ERRORS = 100;
const running = new Set<string>();

export type ImportOutcome = "created" | "updated" | "unchanged";

export async function importCustomer(graphql: GraphQL, row: ImportRow): Promise<ImportOutcome> {
  const found = await gql(
    graphql,
    `#graphql
    query GatewiseImportFind($query: String!) {
      customers(first: 1, query: $query) { nodes { id tags } }
    }`,
    { query: `email:"${row.email.replace(/["\\]/g, "")}"` },
  );
  const existing = found.customers.nodes[0] as { id: string; tags: string[] } | undefined;

  if (!existing) {
    const created = await gql(
      graphql,
      `#graphql
      mutation GatewiseImportCreate($input: CustomerInput!) {
        customerCreate(input: $input) { customer { id } userErrors { field message } }
      }`,
      {
        input: {
          email: row.email,
          tags: row.tags,
          ...(row.firstName ? { firstName: row.firstName } : {}),
          ...(row.lastName ? { lastName: row.lastName } : {}),
        },
      },
    );
    assertNoUserErrors(created.customerCreate.userErrors, row.email);
    return "created";
  }

  const have = new Set(existing.tags.map((t) => t.toLowerCase()));
  const missing = row.tags.filter((t) => !have.has(t.toLowerCase()));
  if (!missing.length) return "unchanged";
  const tagged = await gql(
    graphql,
    `#graphql
    mutation GatewiseImportTags($id: ID!, $tags: [String!]!) {
      tagsAdd(id: $id, tags: $tags) { userErrors { message } }
    }`,
    { id: existing.id, tags: missing },
  );
  assertNoUserErrors(tagged.tagsAdd.userErrors, row.email);
  return "updated";
}

export async function runImport(jobId: string) {
  if (running.has(jobId)) return;
  running.add(jobId);
  try {
    const job = await prisma.importJob.findUniqueOrThrow({ where: { id: jobId }, include: { shop: true } });
    if (job.status === "done" || job.status === "failed") return;
    const rows = job.rows as ImportRow[];
    const errors = [...((job.errors ?? []) as string[])];
    const { admin } = await unauthenticated.admin(job.shop.domain);
    await prisma.importJob.update({ where: { id: jobId }, data: { status: "running" } });

    let processed = job.processed;
    let imported = job.imported;
    for (let i = processed; i < rows.length; i++) {
      try {
        if ((await importCustomer(admin.graphql, rows[i])) !== "unchanged") imported++;
      } catch (e) {
        if (errors.length < MAX_ERRORS) errors.push(e instanceof Error ? e.message.slice(0, 200) : String(e));
      }
      processed = i + 1;
      if (processed % 10 === 0 || processed === rows.length) {
        await prisma.importJob.update({ where: { id: jobId }, data: { processed, imported, errors } });
      }
    }
    // Rows hold customer emails: drop them once the job is over.
    await prisma.importJob.update({
      where: { id: jobId },
      data: { status: errors.length && processed === errors.length ? "failed" : "done", rows: [], processed, imported, errors },
    });
  } catch (e) {
    console.error(`Import ${jobId} failed:`, e);
    await prisma.importJob
      .update({
        where: { id: jobId },
        data: { status: "failed", rows: [], errors: [e instanceof Error ? e.message.slice(0, 200) : String(e)] },
      })
      .catch(() => {});
  } finally {
    running.delete(jobId);
  }
}

export async function startImport(shopId: string, rows: ImportRow[]) {
  const job = await prisma.importJob.create({ data: { shopId, rows, total: rows.length } });
  void runImport(job.id);
  return job.id;
}

/** Restarts jobs whose worker died (server restart mid-import). */
export async function resumeStalled(shopId: string) {
  const stalled = await prisma.importJob.findMany({
    where: { shopId, status: { in: ["queued", "running"] }, updatedAt: { lt: new Date(Date.now() - STALL_MS) } },
    select: { id: true },
  });
  for (const job of stalled) void runImport(job.id);
}

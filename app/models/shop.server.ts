import prisma from "../db.server";

/** Returns the shop row, creating it on first load and clearing an old uninstall. */
export async function ensureShop(domain: string) {
  return prisma.shop.upsert({
    where: { domain },
    update: { uninstalledAt: null },
    create: { domain },
  });
}

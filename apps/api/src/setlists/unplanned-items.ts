import type { Prisma } from "@oneverse/db";
import { setOrder } from "../common/utils/set-order.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { announceSetChanged } from "./set-announce.js";

/** The set's items numbered from 0 again, after one was taken out. */
export async function closeGaps(tx: Prisma.TransactionClient, setlistId: string): Promise<void> {
  const remaining = await tx.setlistItem.findMany({ where: { setlistId }, orderBy: { position: "asc" }, select: { id: true } });
  await setOrder(tx, "SetlistItem", remaining.map(({ id }) => id));
}

/**
 * What was put up only for now (issue #1025), taken out of the set: the item
 * the screens just left, or, with `itemId` left out - Live over - all of
 * them. Nothing for an item that's planned, or kept in the set since.
 */
export async function removeUnplanned(prisma: PrismaService, setlistId: string, itemId?: string): Promise<void> {
  const where = { setlistId, unplanned: true, ...(itemId && { id: itemId }) };
  if (!(await prisma.client.setlistItem.count({ where }))) return;
  await prisma.client.$transaction(async (tx) => {
    await tx.setlistItem.deleteMany({ where });
    await closeGaps(tx, setlistId);
  });
  await announceSetChanged(setlistId);
}

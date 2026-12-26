import type { Prisma } from "@oneverse/db";
import { eventPictureKeys } from "../event-pictures/event-picture.js";

/** Who is about to be deleted, one of them. */
type Owner = { userId: string } | { teamId: string } | { organizationId: string };

/**
 * The stored files of what the database deletes with a person, a team or an
 * organisation (`onDelete: Cascade`, issue #794): screen templates' and their
 * parts' (issues #194, #281), brands' (#279), series' and events' pictures (#612, #947),
 * archives (#351), Media (#910) and what speakers sent for its dates (#526). Read before the delete, given to deleteUnreferenced()
 * after it. What they own that isn't deleted that way is its own service's.
 */
export async function filesGoneWith(db: Prisma.TransactionClient, owner: Owner): Promise<string[]> {
  const userId = "userId" in owner ? owner.userId : null;
  const teamId = "teamId" in owner ? owner.teamId : null;
  const organizationId = "organizationId" in owner ? owner.organizationId : null;
  const planned = teamId ? { teamId } : organizationId ? { organizationId } : null;
  const branded = teamId ? { ownerTeamId: teamId } : organizationId ? { ownerOrganizationId: organizationId } : null;
  const screens = teamId ? { ownerTeamId: teamId } : userId ? { ownerUserId: userId } : null;
  const [parts, brands, series, archives, sent, media, pictures] = await Promise.all([
    screens ? db.screenThemeAsset.findMany({ where: { OR: [{ theme: screens }, { part: screens }] }, select: { storageKey: true } }) : [],
    branded ? db.brandAsset.findMany({ where: { brand: branded }, select: { storageKey: true } }) : [],
    planned ? db.eventSeries.findMany({ where: planned, select: { avatarStorageKey: true } }) : [],
    db.contentArchive.findMany({ where: planned ?? { userId }, select: { storageKey: true } }),
    // An organisation's events go with it, its teams' own don't.
    planned ? db.teamEventFile.findMany({ where: { event: teamId ? { teamId } : { organizationEvent: { organizationId: organizationId! } } }, select: { storageKey: true } }) : [],
    db.mediaFile.findMany({ where: teamId ? { ownerTeamId: teamId } : organizationId ? { ownerOrganizationId: organizationId } : { ownerUserId: userId }, select: { storageKey: true, previewStorageKey: true } }),
    planned ? eventPictureKeys(db, planned) : [],
  ]);
  return [...parts, ...brands, ...archives, ...sent].map((row) => row.storageKey).concat(series.map((row) => row.avatarStorageKey), media.flatMap((row) => [row.storageKey, row.previewStorageKey]), pictures).filter((key): key is string => !!key);
}

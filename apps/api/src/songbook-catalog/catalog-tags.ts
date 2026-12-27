import { foldTagName, tagMatcher } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";

/** What one entry's tags were and are, when a change touched them. */
export interface EntryTagChange {
  entryCode: string;
  before: readonly string[];
  after: readonly string[];
}

/**
 * Tags a catalogue entry gains reach the songs already started from it, in
 * every songbook imported from the catalogue (issue #37): matched to the
 * built-in list as a song started from it is (tagMatcher), only ever added
 * - a tag someone took off a song isn't put back unless the entry gains it
 * again, and a tag the entry loses stays on the songs. Returns how many
 * songs gained a tag.
 */
export async function addEntryTagsToSongs(db: Prisma.TransactionClient, catalogId: string, changes: readonly EntryTagChange[]): Promise<number> {
  const gained = new Map<string, string[]>();
  for (const { entryCode, before, after } of changes) {
    const had = new Set(before.map(foldTagName));
    const added = after.filter((name) => !had.has(foldTagName(name)));
    if (added.length > 0) gained.set(entryCode, added);
  }
  if (gained.size === 0) return 0;
  const songs = await db.songbookEntry.findMany({
    where: { entryCode: { in: [...gained.keys()] }, songbook: { sourceCatalogId: catalogId } },
    select: { songVersionId: true, entryCode: true },
  });
  if (songs.length === 0) return 0;
  const match = tagMatcher(
    await db.tag.findMany({ where: { scope: "GLOBAL", isApproved: true }, select: { id: true, label: true, slug: true, translations: true, aliases: true, retired: true } }),
  );
  const rows = songs.flatMap(({ songVersionId, entryCode }) =>
    [...new Set((gained.get(entryCode!) ?? []).map(match).filter((id): id is string => !!id))].map((tagId) => ({ songVersionId, tagId })),
  );
  const had = new Set(
    (await db.songVersionTag.findMany({ where: { songVersionId: { in: songs.map((song) => song.songVersionId) } }, select: { songVersionId: true, tagId: true } })).map(
      (row) => `${row.songVersionId} ${row.tagId}`,
    ),
  );
  const fresh = rows.filter((row) => !had.has(`${row.songVersionId} ${row.tagId}`));
  if (fresh.length === 0) return 0;
  await db.songVersionTag.createMany({ data: fresh, skipDuplicates: true });
  return new Set(fresh.map((row) => row.songVersionId)).size;
}

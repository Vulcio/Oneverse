import type { Prisma, PrismaClient } from "@oneverse/db";
import { catalogKey, entryCodeForms } from "../songbook-catalog/catalog-songs.js";

type Db = Pick<PrismaClient, "songbookEntry" | "songVersion" | "teamMembership" | "organizationMembership">;

/** A song started from a catalogue entry (issue #1039), with what decides which copy someone sees first. */
interface CopyRow {
  songVersionId: string;
  key: string;
  owner: { ownerScope: string; ownerUserId: string | null; ownerTeamId: string | null; ownerOrganizationId: string | null };
  hasWords: boolean;
  updatedAt: Date;
}

const COPY_SELECT = {
  songVersionId: true,
  entryCode: true,
  songbook: { select: { sourceCatalogId: true } },
  songVersion: { select: { ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true, updatedAt: true } },
} satisfies Prisma.SongbookEntrySelect;

type EntryRow = Prisma.SongbookEntryGetPayload<{ select: typeof COPY_SELECT }>;

function copyRow(entry: EntryRow): CopyRow {
  const { updatedAt, ...owner } = entry.songVersion;
  return { songVersionId: entry.songVersionId, key: catalogKey(entry.songbook.sourceCatalogId!, entry.entryCode!), owner, hasWords: false, updatedAt };
}

/**
 * Which copy of one catalogue number someone sees first: their own, then
 * their teams', then their organisations', then anyone's; among those, one
 * with words, then the one changed last.
 */
async function preferenceOf(db: Db, userId: string): Promise<(row: CopyRow) => number[]> {
  const [teams, organizations] = await Promise.all([
    db.teamMembership.findMany({ where: { userId }, select: { teamId: true } }),
    db.organizationMembership.findMany({ where: { userId }, select: { organizationId: true } }),
  ]);
  const teamIds = new Set(teams.map((team) => team.teamId));
  const organizationIds = new Set(organizations.map((organization) => organization.organizationId));
  return ({ owner, hasWords, updatedAt }) => [
    owner.ownerUserId === userId ? 0 : owner.ownerTeamId && teamIds.has(owner.ownerTeamId) ? 1 : owner.ownerOrganizationId && organizationIds.has(owner.ownerOrganizationId) ? 2 : 3,
    hasWords ? 0 : 1,
    -updatedAt.getTime(),
  ];
}

const before = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
};

/**
 * The songs someone can see that are another's copy of the same catalogue
 * number (issue #1039): the catalogue and its number make one song, so a
 * library shows one of them - the copy they'd want first - and says how
 * many others there are. `shown` maps each copy shown to the others it
 * stands for; `hidden` are those others, left out of the list.
 */
export async function catalogCopiesFor(db: Db, userId: string, visible: Prisma.SongVersionWhereInput): Promise<{ hidden: string[]; shown: Map<string, string[]> }> {
  const entries = await db.songbookEntry.findMany({
    where: { entryCode: { not: null }, songbook: { sourceCatalogId: { not: null } }, songVersion: visible },
    select: COPY_SELECT,
  });
  const groups = new Map<string, Map<string, CopyRow>>();
  for (const row of entries.map(copyRow)) {
    const group = groups.get(row.key) ?? new Map<string, CopyRow>();
    group.set(row.songVersionId, row);
    groups.set(row.key, group);
  }
  const shown = new Map<string, string[]>();
  const hidden = new Set<string>();
  if (![...groups.values()].some((group) => group.size > 1)) return { hidden: [], shown };
  // Which have words, read only for the numbers with several copies (a library's words are long).
  const several = [...groups.values()].filter((group) => group.size > 1).flatMap((group) => [...group.keys()]);
  const withWords = new Set((await db.songVersion.findMany({ where: { id: { in: several }, lyricsText: { not: "" } }, select: { id: true } })).map((song) => song.id));
  for (const group of groups.values()) for (const row of group.values()) row.hasWords = withWords.has(row.songVersionId);
  const rank = await preferenceOf(db, userId);
  for (const group of groups.values()) {
    if (group.size < 2) continue;
    let best: CopyRow | null = null;
    for (const row of group.values()) if (!best || before(rank(row), rank(best))) best = row;
    const others = [...group.keys()].filter((id) => id !== best!.songVersionId);
    shown.set(best!.songVersionId, [...new Set([...(shown.get(best!.songVersionId) ?? []), ...others])]);
    for (const id of others) hidden.add(id);
  }
  // A song numbered in two catalogues stays shown if it's the copy to show for either.
  for (const id of shown.keys()) hidden.delete(id);
  return { hidden: [...hidden], shown };
}

/** The catalogue numbers a song is (issue #1039): its numbers in songbooks made from a catalogue. */
export async function catalogNumbersOf(db: Db, songVersionId: string): Promise<{ catalogId: string; entryCode: string }[]> {
  const entries = await db.songbookEntry.findMany({
    where: { songVersionId, entryCode: { not: null }, songbook: { sourceCatalogId: { not: null } } },
    select: { entryCode: true, songbook: { select: { sourceCatalogId: true } } },
  });
  const seen = new Map<string, { catalogId: string; entryCode: string }>();
  for (const entry of entries) seen.set(catalogKey(entry.songbook.sourceCatalogId!, entry.entryCode!), { catalogId: entry.songbook.sourceCatalogId!, entryCode: entry.entryCode! });
  return [...seen.values()];
}

/** The other songs someone can see with one of the same catalogue numbers as `songVersionId` (issue #1039). */
export async function otherCopiesOf(db: Db, songVersionId: string, visible: Prisma.SongVersionWhereInput): Promise<string[]> {
  const numbers = await catalogNumbersOf(db, songVersionId);
  if (numbers.length === 0) return [];
  const entries = await db.songbookEntry.findMany({
    where: {
      songVersionId: { not: songVersionId },
      songVersion: visible,
      OR: numbers.map((number) => ({ entryCode: { in: entryCodeForms(number.entryCode) }, songbook: { sourceCatalogId: number.catalogId } })),
    },
    select: { songVersionId: true },
  });
  return [...new Set(entries.map((entry) => entry.songVersionId))];
}

import { normalizeEntryCode, parseSongDocumentV2, readSongDocument, splitNames, type CatalogEntryData } from "@oneverse/core";
import type { ContributorRole, Prisma } from "@oneverse/db";
import { mergeCredits } from "../song-versions/song-credits.js";
import type { SongHistoryService } from "../song-versions/song-history.service.js";

/** A catalogue entry's facts, as the songs started from it take them. */
type EntryFacts = Pick<
  CatalogEntryData,
  "title" | "subtitle" | "sortTitle" | "album" | "year" | "copyright" | "ccli" | "isrc" | "reference" | "notes" | "artist" | "composer" | "lyricist" | "key" | "tempo" | "timeSignature" | "durationSeconds"
>;

/** Which of the song's own columns each of the entry's facts becomes. */
export const CATALOG_SONG_COLUMNS = {
  title: "title",
  subtitle: "alternateTitle",
  sortTitle: "sortTitle",
  album: "album",
  year: "year",
  copyright: "copyright",
  ccli: "ccli",
  isrc: "isrc",
  reference: "reference",
  notes: "notes",
} as const satisfies Partial<Record<keyof EntryFacts, string>>;

type SongColumn = (typeof CATALOG_SONG_COLUMNS)[keyof typeof CATALOG_SONG_COLUMNS];

/** The credits a song started from the entry gets: its artist, composers and lyricists. */
export function catalogCredits(entry: Pick<EntryFacts, "artist" | "composer" | "lyricist">): { source: string; roles: ContributorRole[] }[] {
  return mergeCredits([
    ...splitNames(entry.artist).map((name) => [name, "PERFORMER"] as const),
    ...splitNames(entry.composer).map((name) => [name, "COMPOSER"] as const),
    ...splitNames(entry.lyricist).map((name) => [name, "LYRICIST"] as const),
  ]);
}

export function parseTimeSignature(text: string | null | undefined): { numerator: number; denominator: number } | null {
  const match = text ? /^(\d+)\/(\d+)$/.exec(text) : null;
  return match ? { numerator: Number(match[1]), denominator: Number(match[2]) } : null;
}

/** The chart's defaults a song started from the entry gets: key, tempo, time signature, length. */
export function catalogDefaults(entry: Pick<EntryFacts, "key" | "tempo" | "timeSignature" | "durationSeconds">) {
  const timeSignature = parseTimeSignature(entry.timeSignature);
  return {
    ...(entry.key && { key: entry.key }),
    ...(entry.tempo && { tempo: entry.tempo }),
    ...(timeSignature && { timeSignature }),
    ...(entry.durationSeconds && { durationSeconds: entry.durationSeconds }),
  };
}

/**
 * The ways a number can be written in a songbook ("922", "0922"): a
 * catalogue's number and its songbooks' are one song (issue #1039).
 */
export function entryCodeForms(code: string): string[] {
  const plain = normalizeEntryCode(code);
  if (!/^\d+$/.test(plain)) return [...new Set([code, plain])];
  return [...new Set([code, plain, ...[2, 3, 4].map((width) => plain.padStart(width, "0"))])];
}

/** The key that makes songs from one catalogue entry one song: the catalogue and its number. */
export function catalogKey(catalogId: string, entryCode: string): string {
  return `${catalogId} ${normalizeEntryCode(entryCode).toLowerCase()}`;
}

/** One entry's facts before and after a change. */
export interface EntryFactChange {
  entryCode: string;
  before: EntryFacts;
  after: EntryFacts;
}

const sameCredits = (a: readonly { source: string | null; roles: readonly string[] }[], b: readonly { source: string; roles: readonly string[] }[]) =>
  a.length === b.length && a.every((credit, i) => credit.source?.toLowerCase() === b[i]!.source.toLowerCase() && [...credit.roles].sort().join() === [...b[i]!.roles].sort().join());

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * A catalogue correction reaches the songs already started from its entry
 * (issue #1039), in every songbook made from the catalogue: each fact the
 * entry changed is changed on a song that still has the entry's old value
 * - one its owner changed keeps theirs. Credits are taken as a whole (the
 * song still credits exactly what the entry did), the key, tempo, time
 * signature and length one by one in the chart's defaults. Each song's
 * change goes in its history ("From the catalogue", by who corrected it),
 * so it can be seen and undone. Returns how many songs changed.
 */
export async function applyEntryChangesToSongs(
  tx: Prisma.TransactionClient,
  history: SongHistoryService,
  catalogId: string,
  changes: readonly EntryFactChange[],
  authorUserId: string | null,
): Promise<number> {
  let changed = 0;
  for (const { entryCode, before, after } of changes) {
    const columns = (Object.keys(CATALOG_SONG_COLUMNS) as (keyof typeof CATALOG_SONG_COLUMNS)[]).filter((fact) => !sameValue(before[fact], after[fact]));
    const oldCredits = catalogCredits(before);
    const newCredits = catalogCredits(after);
    const credits = !sameCredits(oldCredits, newCredits);
    const oldDefaults: Record<string, unknown> = catalogDefaults(before);
    const newDefaults: Record<string, unknown> = catalogDefaults(after);
    const defaults = (["key", "tempo", "timeSignature", "durationSeconds"] as const).filter((name) => !sameValue(oldDefaults[name], newDefaults[name]));
    if (columns.length === 0 && !credits && defaults.length === 0) continue;

    const entries = await tx.songbookEntry.findMany({
      where: { entryCode: { in: entryCodeForms(entryCode) }, songbook: { sourceCatalogId: catalogId } },
      select: { songVersionId: true },
    });
    for (const songVersionId of new Set(entries.map((entry) => entry.songVersionId))) {
      const song = await tx.songVersion.findUnique({
        where: { id: songVersionId },
        select: {
          title: true,
          alternateTitle: true,
          sortTitle: true,
          album: true,
          year: true,
          copyright: true,
          ccli: true,
          isrc: true,
          reference: true,
          notes: true,
          documentJson: true,
          contributors: { select: { source: true, roles: true, userId: true }, orderBy: { displayOrder: "asc" } },
        },
      });
      if (!song) continue;
      const data: Prisma.SongVersionUpdateInput = {};
      for (const fact of columns) {
        const column = CATALOG_SONG_COLUMNS[fact];
        if (!sameValue(song[column], before[fact])) continue;
        // A song always has a title.
        if (column === "title" && !after.title) continue;
        (data as Record<SongColumn, unknown>)[column] = after[fact] ?? null;
      }
      const takesCredits = credits && song.contributors.every((credit) => !credit.userId) && sameCredits(song.contributors, oldCredits);
      let document: ReturnType<typeof readSongDocument> | null = null;
      if (defaults.length > 0) {
        const current = readSongDocument(song.documentJson);
        const next: Record<string, unknown> = { ...current.defaults };
        for (const name of defaults) {
          if (!sameValue((current.defaults as Record<string, unknown>)[name], oldDefaults[name])) continue;
          if (newDefaults[name] === undefined) delete next[name];
          else next[name] = newDefaults[name];
        }
        if (!sameValue(next, current.defaults)) document = parseSongDocumentV2({ ...current, defaults: next, revision: current.revision + 1 });
      }
      if (Object.keys(data).length === 0 && !takesCredits && !document) continue;

      const was = await history.before(tx, songVersionId);
      await tx.songVersion.update({ where: { id: songVersionId }, data: { ...data, ...(document && { documentJson: document as object }) } });
      if (takesCredits) {
        await tx.versionContributor.deleteMany({ where: { songVersionId } });
        if (newCredits.length > 0) {
          await tx.versionContributor.createMany({ data: newCredits.map((credit, displayOrder) => ({ songVersionId, source: credit.source, roles: credit.roles, displayOrder })) });
        }
      }
      await history.record(tx, songVersionId, { kind: "CATALOG", authorUserId, before: was });
      changed++;
    }
  }
  return changed;
}

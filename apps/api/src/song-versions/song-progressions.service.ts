import { Injectable } from "@nestjs/common";
import { findProgression, parseProgressionQuery, progressionGrams, progressionSimilarity, readSongDocument, songProgressions, type SectionProgression } from "@oneverse/core";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { ListItem } from "./song-version-rows.js";
import { SongVersionsService } from "./song-versions.service.js";

/** How many songs are compared with one, at most, to find those like it. */
const SIMILAR_CANDIDATES = 3000;
/** How long the count of each run in the library is good for. */
const COUNTED_FOR_MS = 60_000;
/** How many songs' progressions are worked out and stored at a time. */
const MISSING_BATCH = 500;

/** Songs by chord progression (issue #204): searched, and alike. Out of `SongVersionsService` (issue #427). */
@Injectable()
export class SongProgressionsService {
  private counted: { at: number; counts: Map<string, number>; songs: number } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly songs: SongVersionsService,
  ) {}

  /**
   * Songs whose chords go like `text` ("1 5 6m 4", "I V vi IV", issue #204),
   * in whatever key: those the user can see, with the sections it's in. Most
   * sections first, then by title; at most 100.
   */
  async searchProgressions(user: AuthenticatedUser, text: string): Promise<{ query: string[] | null; songs: (ListItem & { sections: SectionProgression[] })[] }> {
    const query = parseProgressionQuery(text);
    if (!query) return { query: null, songs: [] };
    const visibleWhere = await this.access.songsVisibleTo(user);
    await this.workOutMissing();
    // The runs of 3 and 4 in the query must all be in a song's runs; shorter queries are checked one by one.
    const runs = new Set<string>();
    for (const size of [4, 3]) {
      if (query.length < size) continue;
      for (let i = 0; i + size <= query.length; i++) runs.add(query.slice(i, i + size).join("-"));
      break;
    }
    const rows = await this.prisma.client.songProgression.findMany({
      // The songs seen as a condition, not a list of their IDs: a big library is more than a query's 32,767 values.
      where: { songVersion: visibleWhere, ...(runs.size > 0 && { grams: { hasEvery: [...runs] } }) },
      select: { songVersionId: true, sections: true },
    });
    const found = rows
      .map((row) => ({ id: row.songVersionId, sections: findProgression(row.sections as unknown as SectionProgression[], query) }))
      .filter((match) => match.sections.length > 0);
    // The most sections first, then by title: the titles of a short query's many songs read in parts, under the 32,767 values a query takes.
    const titles = new Map<string, string>();
    for (let i = 0; i < found.length; i += 10_000) {
      const part = await this.prisma.client.songVersion.findMany({ where: { id: { in: found.slice(i, i + 10_000).map((match) => match.id) } }, select: { id: true, title: true } });
      for (const row of part) titles.set(row.id, row.title);
    }
    const best = found
      .filter((match) => titles.has(match.id))
      .sort((a, b) => b.sections.length - a.sections.length || titles.get(a.id)!.localeCompare(titles.get(b.id)!))
      .slice(0, 100);
    const items = await this.songs.listItems(user, best.map((match) => match.id));
    const byId = new Map(items.map((item) => [item.id, item]));
    const songs = best.filter((match) => byId.has(match.id)).map((match) => ({ ...byId.get(match.id)!, sections: match.sections }));
    return { query, songs };
  }

  /**
   * A song's progressions, and the songs the user can see that move most
   * like it (issue #204): the runs of chords they share, each weighted by
   * how rare it is in the library - 1-4-5 is everywhere, so sharing it
   * says little. At most 10, alike enough to be worth showing.
   */
  async progressionsOf(user: AuthenticatedUser, id: string) {
    await this.access.assertCanSeeSong(user, id);
    const visibleWhere = await this.access.songsVisibleTo(user);
    await this.workOutMissing();
    const own = await this.prisma.client.songProgression.findUnique({ where: { songVersionId: id }, select: { sections: true, grams: true } });
    const sections = (own?.sections as unknown as SectionProgression[] | undefined) ?? [];
    if (!own || own.grams.length === 0) return { sections, similar: [] };
    const { counts, songs: librarySize } = await this.gramCounts();
    // The rarer a run, the more it counts.
    const weight = (gram: string) => Math.log(1 + librarySize / (counts.get(gram) ?? 1));
    // Every song with one of its runs, in a library of a few thousand. In a bigger one, those with its rarest
    // runs: songs that share only the ones found everywhere are hardly alike.
    const rarest: string[] = [];
    let expected = 0;
    for (const gram of [...own.grams].sort((a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0))) {
      expected += counts.get(gram) ?? 0;
      if (rarest.length > 0 && expected > SIMILAR_CANDIDATES) break;
      rarest.push(gram);
    }
    const rows = await this.prisma.client.songProgression.findMany({
      where: { grams: { hasSome: rarest }, songVersionId: { not: id }, songVersion: visibleWhere },
      select: { songVersionId: true, grams: true },
      take: SIMILAR_CANDIDATES,
    });
    const scored = rows
      .map((row) => ({
        id: row.songVersionId,
        score: progressionSimilarity(own.grams, row.grams, weight),
        shared: own.grams.filter((gram) => row.grams.includes(gram)),
      }))
      .filter((match) => match.score >= 0.12 && match.shared.length > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
    const items = await this.songs.listItems(user, scored.map((match) => match.id));
    const byId = new Map(items.map((item) => [item.id, item]));
    const similar = scored
      .filter((match) => byId.has(match.id))
      .map((match) => ({
        ...byId.get(match.id)!,
        score: Math.round(match.score * 100) / 100,
        // The longest runs they share, the rarest first: what makes them alike.
        shared: match.shared.sort((a, b) => b.split("-").length - a.split("-").length || weight(b) - weight(a)).slice(0, 3),
      }));
    return { sections, similar };
  }

  /** How many songs have each run, over the whole library: counted again after a minute, as a big one takes a moment. */
  private async gramCounts(): Promise<{ counts: Map<string, number>; songs: number }> {
    if (this.counted && Date.now() - this.counted.at < COUNTED_FOR_MS) return this.counted;
    const [rows, songs] = await Promise.all([
      this.prisma.client.$queryRaw<{ gram: string; songs: number }[]>`
        SELECT gram, count(*)::int AS songs FROM "SongProgression", unnest(grams) AS gram GROUP BY gram`,
      this.prisma.client.songProgression.count(),
    ]);
    this.counted = { at: Date.now(), counts: new Map(rows.map((row) => [row.gram, row.songs])), songs };
    return this.counted;
  }

  /**
   * Works out the progressions of the songs that have none: new ones, and
   * those whose chart changed since (the database forgets theirs, whichever
   * way it was changed), so the next search sees it.
   */
  private async workOutMissing(): Promise<void> {
    const missing = await this.prisma.client.$queryRaw<{ id: string }[]>`
      SELECT sv.id FROM "SongVersion" sv WHERE NOT EXISTS (SELECT 1 FROM "SongProgression" p WHERE p."songVersionId" = sv.id)`;
    for (let i = 0; i < missing.length; i += MISSING_BATCH) {
      const ids = missing.slice(i, i + MISSING_BATCH).map((row) => row.id);
      const batch = await this.prisma.client.$queryRaw<{ id: string; revision: string | null; documentJson: unknown }[]>`
        SELECT id, "documentJson"->>'revision' AS revision, "documentJson" FROM "SongVersion" WHERE id = ANY(${ids}::text[])`;
      const worked = batch.map((song) => {
        let sections: SectionProgression[] = [];
        try {
          sections = songProgressions(readSongDocument(song.documentJson));
        } catch {
          // Not a chart it can read: no progressions.
        }
        return { id: song.id, revision: song.revision, sections, grams: progressionGrams(sections) };
      });
      // Only for a chart that's still the one read: locked, so a save at the same moment comes before (and it's skipped) or after (and forgets it).
      await this.prisma.client.$executeRaw`
        INSERT INTO "SongProgression" ("songVersionId", revision, sections, grams, "updatedAt")
        SELECT sv.id, COALESCE(w.revision::int, 0), w.sections, ARRAY(SELECT jsonb_array_elements_text(w.grams)), now()
          FROM jsonb_to_recordset(${JSON.stringify(worked)}::jsonb) AS w(id text, revision text, sections jsonb, grams jsonb)
          JOIN "SongVersion" sv ON sv.id = w.id AND sv."documentJson"->>'revision' IS NOT DISTINCT FROM w.revision
         ORDER BY sv.id
           FOR SHARE OF sv
        ON CONFLICT ("songVersionId") DO NOTHING`;
    }
  }
}

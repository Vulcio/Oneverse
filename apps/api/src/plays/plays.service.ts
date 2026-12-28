import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@oneverse/db";
import { PrismaService } from "../prisma/prisma.service.js";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { SongVersionsService } from "../song-versions/song-versions.service.js";
import { currentAgent } from "../agents/agent-context.js";
import { SongRequestLibraryService } from "../setlists/song-request-library.service.js";
import { SongbooksService } from "../songbooks/songbooks.service.js";
import { songverseAccess } from "../access/songverse-access.js";
import { organizationSetManagerOf } from "../roles/capabilities.js";

/** The most plays one import takes. */
export const PLAYS_PER_IMPORT = 200;

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const startOfTodayUtc = () => {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
};
/** A title or a name compared loosely: no accents, case or punctuation. */
export const foldText = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const digits = (ccli: string) => ccli.replace(/\D/g, "");
/**
 * A songbook number as people write it - "JEM0850", "JEM 850", "JEMK-135" - as
 * the songbook's abbreviation and its number without leading zeros; null when
 * it isn't one.
 */
export function songbookNumber(text: string): { abbreviation: string; code: string } | null {
  const match = /^\s*([\p{L}][\p{L}.]*)[\s\-#n°.]*0*(\d+[a-z]?)\s*$/iu.exec(text);
  return match ? { abbreviation: foldText(match[1]!).replace(/ /g, ""), code: match[2]!.toLowerCase() } : null;
}
const entryCode = (code: string) => code.trim().toLowerCase().replace(/^0+(?=\d)/, "");

/** One past play, as an import gives it: a song by id, or by songbook number, CCLI number or title (and artist). */
export interface PlayRow {
  date: string;
  songId?: string;
  songbook?: string;
  ccli?: string;
  title?: string;
  artist?: string;
  eventType?: string;
  key?: string;
  position?: number;
}

/** A number of a songbook made from a catalogue that no one has started yet. */
interface PendingEntry {
  songbookId: string;
  songbook: string;
  catalogEntryId: string;
  number: string;
  title: string;
}

/** What a row came to: the song it matched, or why not. */
export interface RowResult {
  row: number;
  date: string;
  outcome: "matched" | "fromCatalog" | "unmatched" | "alreadyRecorded" | "refused";
  song?: { id: string; title: string; matchedBy: "id" | "songbook" | "ccli" | "title" };
  /** Unmatched: the songs it could be, to pick from and send again by id. */
  candidates?: { id: string; title: string; artists: string[] }[];
  /** fromCatalog: the songbook entry no one has started yet, which the import starts (a blank song, as Start does). */
  catalogEntry?: { songbookId: string; songbook: string; number: string; title: string };
  eventType?: { id: string | null; name: string };
  reason?: string;
}

/** How often a song was sung by a team: over the last 3, 6 and 12 months, ever, and when last. */
export interface PlayCounts {
  last3Months: number;
  last6Months: number;
  last12Months: number;
  total: number;
  lastPlayed: string;
}

/**
 * The songs teams sang (issue #1028, part of #464): past plays imported in
 * batches by whoever runs the team, a batch taken back whole, and how often
 * songs were sung. The record of the teams' own dates is PlaysRecorder's.
 */
@Injectable()
export class PlaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly songs: SongVersionsService,
    private readonly requests: SongRequestLibraryService,
    private readonly songbooks: SongbooksService,
  ) {}

  /** Whoever runs the team: its admins, its organisation's, the server's - as for its events. */
  private async assertRuns(user: AuthenticatedUser, teamId: string) {
    const team = await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { id: true, name: true, organizationId: true } });
    if (!team) throw new NotFoundException("No such team");
    if (!(await this.access.runsTeam(user, teamId))) throw new ForbiddenException("Only the team's admins (or its organisation's) record its plays");
    return team;
  }

  /** The team's organisation, when the user makes its sets (issue #1037): one of its admins, a role's canManageOrganizationSets, a global admin. */
  private async assertManagesSetsOf(user: AuthenticatedUser, organizationId: string | null): Promise<string> {
    if (!organizationId) throw new BadRequestException(["organizationSets: this team isn't part of an organisation"]);
    if (user.isGlobalAdmin || (await this.access.organizationRoles(user.id)).get(organizationId) === "ADMIN" || (await organizationSetManagerOf(this.prisma.client, user.id, [organizationId])).has(organizationId)) return organizationId;
    throw new ForbiddenException("Only the organisation's admins, or a role that manages its sets, make its sets");
  }

  /**
   * Imports past plays for a team: each row's song found among those the
   * person can see (by id, else CCLI number, else the exact title, and the
   * artist when given), its event type among the team's and its
   * organisation's by name. A row already in the record (the same song on the
   * same date) is left out. With `dryRun`, nothing is written: it says what
   * each row would be. Unmatched rows are kept by their title unless
   * `skipUnmatched`, so a song added later still knows it was sung.
   */
  async importPlays(
    user: AuthenticatedUser,
    teamId: string,
    rows: PlayRow[],
    options: { dryRun?: boolean; skipUnmatched?: boolean; requestMissing?: boolean; startFromCatalog?: boolean; asSets?: boolean; organizationSets?: boolean; note?: string } = {},
  ) {
    const team = await this.assertRuns(user, teamId);
    // A past set is the team's (issue #1033): only a team that uses Songverse owns sets.
    if (options.asSets) await this.access.assertSongverseTeam(teamId);
    // Or its organisation's (issue #1037), the team changing it: for who manages the organisation's sets.
    if (options.organizationSets && !options.asSets) throw new BadRequestException(["organizationSets is only with asSets"]);
    const setsOrganization = options.organizationSets ? await this.assertManagesSetsOf(user, team.organizationId) : null;
    if (rows.length === 0) throw new BadRequestException(["plays must have at least one row"]);
    if (rows.length > PLAYS_PER_IMPORT) throw new BadRequestException([`plays must have at most ${PLAYS_PER_IMPORT} rows: send the rest in another import`]);
    const today = isoDate(new Date(startOfTodayUtc()));

    const types = await this.prisma.client.teamEventType.findMany({
      where: { OR: [{ teamId }, ...(team.organizationId ? [{ organizationId: team.organizationId }] : [])] },
      select: { id: true, name: true, teamId: true },
    });
    // The team's own type first, when its organisation has one of the same name.
    const typeByName = new Map<string, { id: string; name: string }>();
    for (const type of [...types].sort((a, b) => Number(!!a.teamId) - Number(!!b.teamId))) typeByName.set(foldText(type.name), type);

    const visible = await this.access.songsVisibleTo(user);
    const songCache = new Map<string, Awaited<ReturnType<typeof this.matchSong>>>();
    const books = await this.access.songbooksVisibleTo(user);
    const entriesCache = new Map<string, Map<string, { id: string; title: string; workId: string; ccli: string | null }>>();
    const pendingCache = new Map<string, Map<string, PendingEntry>>();
    const startFromCatalog = options.startFromCatalog !== false;
    /** The songs of the person's songbooks with this abbreviation, by number. */
    let entriesRead = false;
    const entriesOf = async (abbreviation: string) => {
      if (!entriesRead) {
        entriesRead = true;
        const entries = await this.prisma.client.songbookEntry.findMany({
          where: { entryCode: { not: null }, songbook: { AND: [books, { abbreviation: { not: null } }] }, songVersion: visible },
          select: { entryCode: true, songbook: { select: { abbreviation: true } }, songVersion: { select: { id: true, title: true, workId: true, ccli: true } } },
        });
        for (const entry of entries) {
          const key = foldText(entry.songbook.abbreviation ?? "").replace(/ /g, "");
          const byCode = entriesCache.get(key) ?? new Map();
          entriesCache.set(key, byCode);
          byCode.set(entryCode(entry.entryCode!), entry.songVersion);
        }
        // A songbook made from a catalogue lists numbers no one has started: those the person may start (they can change the songbook) can be started.
        if (startFromCatalog && (await songverseAccess(this.prisma.client, user)).has) {
          const fromCatalogs = await this.prisma.client.songbook.findMany({
            where: { AND: [books, { abbreviation: { not: null }, sourceCatalogId: { not: null } }] },
            select: { id: true, name: true, abbreviation: true, sourceCatalogId: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true, entries: { where: { entryCode: { not: null } }, select: { entryCode: true } } },
            orderBy: { createdAt: "asc" },
          });
          for (const book of fromCatalogs) {
            if (!(await this.access.canEditSongbook(user, book)) && !(await this.access.canEdit(user, book))) continue;
            const key = foldText(book.abbreviation ?? "").replace(/ /g, "");
            const started = new Set(book.entries.map((entry) => entryCode(entry.entryCode!)));
            const byCode = pendingCache.get(key) ?? new Map<string, PendingEntry>();
            pendingCache.set(key, byCode);
            const catalogEntries = await this.prisma.client.songbookCatalogEntry.findMany({ where: { catalogId: book.sourceCatalogId! }, select: { id: true, entryCode: true, title: true } });
            for (const entry of catalogEntries) {
              const code = entryCode(entry.entryCode);
              if (!started.has(code) && !byCode.has(code)) byCode.set(code, { songbookId: book.id, songbook: book.name, catalogEntryId: entry.id, number: entry.entryCode, title: entry.title });
            }
          }
        }
      }
      return {
        songs: entriesCache.get(abbreviation) ?? new Map<string, { id: string; title: string; workId: string; ccli: string | null }>(),
        pending: pendingCache.get(abbreviation) ?? new Map<string, PendingEntry>(),
      };
    };
    const results: (RowResult & {
      data?: { songVersionId: string | null; workId: string | null; title: string; ccli: string | null; typeId: string | null; typeName: string | null; key: string | null; position: number | null; date: Date };
      asked?: { artist: string | null; songbook: string | null };
      pending?: PendingEntry;
    })[] = [];
    for (const [index, row] of rows.entries()) {
      const result: (typeof results)[number] = { row: index + 1, date: row.date, outcome: "matched" };
      results.push(result);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || Number.isNaN(Date.parse(`${row.date}T00:00:00Z`))) {
        Object.assign(result, { outcome: "refused", reason: "date must be YYYY-MM-DD" });
        continue;
      }
      if (row.date >= today) {
        Object.assign(result, { outcome: "refused", reason: "only past dates can be recorded" });
        continue;
      }
      if (!row.songId && !row.songbook?.trim() && !row.ccli?.trim() && !row.title?.trim()) {
        Object.assign(result, { outcome: "refused", reason: "a row needs a songId, a songbook number, a ccli or a title" });
        continue;
      }
      const cacheKey = JSON.stringify([row.songId, row.songbook && songbookNumber(row.songbook), row.ccli, row.title && foldText(row.title), row.artist && foldText(row.artist)]);
      if (!songCache.has(cacheKey)) songCache.set(cacheKey, await this.matchSong(user, visible, row, entriesOf));
      const match = songCache.get(cacheKey)!;
      if ("refused" in match) {
        Object.assign(result, { outcome: "refused", reason: match.refused });
        continue;
      }
      const typeName = row.eventType?.trim() || null;
      const type = typeName ? typeByName.get(foldText(typeName)) : undefined;
      if (typeName) result.eventType = { id: type?.id ?? null, name: type?.name ?? typeName };
      if (match.song) result.song = { id: match.song.id, title: match.song.title, matchedBy: match.by };
      else if (match.pending) {
        result.outcome = "fromCatalog";
        result.pending = match.pending;
        result.catalogEntry = { songbookId: match.pending.songbookId, songbook: match.pending.songbook, number: match.pending.number, title: match.pending.title };
      } else Object.assign(result, { outcome: "unmatched", candidates: match.candidates, asked: { artist: row.artist?.trim() || null, songbook: row.songbook?.trim() || null } });
      result.data = {
        songVersionId: match.song?.id ?? null,
        workId: match.song?.workId ?? null,
        title: match.song?.title ?? match.pending?.title ?? (row.title?.trim() || row.songbook?.trim() || `CCLI ${digits(row.ccli ?? "")}`),
        ccli: match.song?.ccli ?? (row.ccli ? digits(row.ccli) || null : null),
        typeId: type?.id ?? null,
        typeName: type?.name ?? typeName,
        key: row.key?.trim() || null,
        position: row.position ?? null,
        date: new Date(`${row.date}T00:00:00Z`),
      };
    }

    // Left out: what the record has already (the same song, or title, on the same day), or a row twice in this import.
    const datesIn = [...new Set(results.flatMap((result) => (result.data ? [result.data.date.getTime()] : [])))].map((time) => new Date(time));
    const existing = datesIn.length
      ? await this.prisma.client.songPlay.findMany({ where: { teamId, date: { in: datesIn } }, select: { date: true, workId: true, title: true } })
      : [];
    const playKey = (date: Date, workId: string | null, title: string, pending?: PendingEntry) => `${isoDate(date)}|${pending ? `entry:${pending.catalogEntryId}` : (workId ?? `title:${foldText(title)}`)}`;
    const seen = new Set(existing.map((play) => playKey(play.date, play.workId, play.title)));
    for (const result of results) {
      if (!result.data) continue;
      const key = playKey(result.data.date, result.data.workId, result.data.title, result.pending);
      if (seen.has(key)) {
        result.outcome = "alreadyRecorded";
        delete result.data;
      } else seen.add(key);
    }

    const toWrite = results.filter((result) => result.data && (result.outcome === "matched" || result.outcome === "fromCatalog" || (result.outcome === "unmatched" && !options.skipUnmatched)));
    const summary = {
      matched: results.filter((result) => result.outcome === "matched").length,
      fromCatalog: results.filter((result) => result.outcome === "fromCatalog").length,
      unmatched: results.filter((result) => result.outcome === "unmatched").length,
      alreadyRecorded: results.filter((result) => result.outcome === "alreadyRecorded").length,
      refused: results.filter((result) => result.outcome === "refused").length,
    };
    const rowsOut = results.map(({ data: _data, asked: _asked, pending: _pending, ...rest }) => rest);
    // The catalogue entries to start, once each.
    const toStart = new Map<string, PendingEntry>();
    for (const result of toWrite) if (result.pending) toStart.set(result.pending.catalogEntryId, result.pending);
    // The songs not in Songverse, once each: what a request asks for (by its title, with how often it was sung).
    const missing = new Map<string, { title: string; artist: string | null; songbook: string | null; dates: string[]; rows: typeof results }>();
    if (options.requestMissing && !options.skipUnmatched)
      for (const result of results) {
        if (result.outcome !== "unmatched" || !result.data) continue;
        const key = foldText(result.data.title);
        const one = missing.get(key) ?? { title: result.data.title, artist: result.asked?.artist ?? null, songbook: result.asked?.songbook ?? null, dates: [], rows: [] };
        missing.set(key, one);
        one.dates.push(result.date);
        one.rows.push(result);
      }
    if (options.dryRun || toWrite.length === 0) return { team: { id: team.id, name: team.name }, written: 0, dryRun: !!options.dryRun, ...summary, ...(missing.size && { requestsToAsk: missing.size }), ...(toStart.size && { songsToStart: toStart.size }), rows: rowsOut, importId: null };

    // Started first, as Start in the songbook does (each its own write): an import that then fails leaves blank songs a later import counts.
    for (const pending of toStart.values()) {
      const started = await this.songbooks.materializeEntry(pending.songbookId, pending.catalogEntryId).catch((error: unknown) => {
        // Started meanwhile (by someone in the songbook, or another import): use that song.
        if (error instanceof ConflictException) return null;
        throw error;
      });
      const songVersionId =
        started?.songVersionId ??
        (await this.prisma.client.songbookEntry.findFirst({ where: { songbookId: pending.songbookId, entryCode: pending.number }, select: { songVersionId: true } }))?.songVersionId;
      const song = songVersionId ? await this.prisma.client.songVersion.findUnique({ where: { id: songVersionId }, select: { id: true, title: true, workId: true, ccli: true } }) : null;
      for (const result of toWrite)
        if (result.pending?.catalogEntryId === pending.catalogEntryId && song) Object.assign(result.data!, { songVersionId: song.id, workId: song.workId, title: song.title, ccli: song.ccli });
      for (const result of results) if (result.pending?.catalogEntryId === pending.catalogEntryId && song) result.song = { id: song.id, title: song.title, matchedBy: "songbook" };
    }

    const batch = await this.prisma.client.$transaction(async (tx) => {
      const created = await tx.songPlayImport.create({ data: { teamId, createdByUserId: user.id, viaApp: currentAgent()?.name ?? null, note: options.note?.trim() || null }, select: { id: true } });
      // One request per song not in Songverse (or a vote for one already asked), its plays tied to it.
      const requestOf = new Map<(typeof results)[number], string>();
      for (const one of missing.values()) {
        const dates = [...one.dates].sort();
        const note = [one.songbook, `Sung ${dates.length} time${dates.length === 1 ? "" : "s"}, ${dates[0]}${dates.length > 1 ? ` to ${dates.at(-1)}` : ""} (imported past plays)`].filter(Boolean).join(" · ");
        const requestId = await this.requests.fromPlays(tx, user.id, teamId, { title: one.title, artist: one.artist, note });
        if (requestId) for (const row of one.rows) requestOf.set(row, requestId);
      }
      const setOf = options.asSets ? await this.pastSets(tx, user, { teamId, organizationId: setsOrganization }, created.id, toWrite, requestOf) : new Map<number, string>();
      await tx.songPlay.createMany({
        data: toWrite.map((result) => ({ ...result.data!, teamId, source: "IMPORT" as const, importId: created.id, songRequestId: requestOf.get(result) ?? null, setlistId: setOf.get(result.data!.date.getTime()) ?? null })),
      });
      return { id: created.id, requests: new Set(requestOf.values()).size, sets: setOf.size };
    });
    return { team: { id: team.id, name: team.name }, written: toWrite.length, dryRun: false, ...summary, ...(batch.requests && { requestsAsked: batch.requests }), ...(toStart.size && { songsStarted: toStart.size }), ...(options.asSets && { setsMade: batch.sets }), rows: results.map(({ data: _data, asked: _asked, pending: _pending, ...rest }) => rest), importId: batch.id };
  }

  /**
   * One past set per date of an import (issue #1033), the team's, with
   * nothing but its songs in the order given: a song found is a song item, a
   * song asked for in Library > Requests a request item tied to it (fulfilled,
   * the song takes its place in every such set). A date the team already has
   * a set on gets none. Archived like any set long past; tied to no calendar date.
   */
  private async pastSets(
    tx: Prisma.TransactionClient,
    user: AuthenticatedUser,
    { teamId, organizationId }: { teamId: string; organizationId: string | null },
    importId: string,
    rows: { row: number; data?: { songVersionId: string | null; title: string; date: Date; position: number | null }; asked?: { artist: string | null } }[],
    requestOf: Map<unknown, string>,
  ): Promise<Map<number, string>> {
    const byDate = new Map<number, typeof rows>();
    for (const row of rows) byDate.set(row.data!.date.getTime(), [...(byDate.get(row.data!.date.getTime()) ?? []), row]);
    // A date the team has a set on already, or its organisation, when the sets are the organisation's.
    const taken = await tx.setlist.findMany({
      where: { OR: [{ ownerTeamId: teamId }, ...(organizationId ? [{ ownerOrganizationId: organizationId }] : [])], eventDate: { in: [...byDate.keys()].map((time) => new Date(time)) } },
      select: { eventDate: true },
    });
    const takenDays = new Set(taken.map((set) => set.eventDate!.getTime()));
    const setOf = new Map<number, string>();
    for (const [time, dayRows] of byDate) {
      if (takenDays.has(time)) continue;
      // In the order given; a row with no position after those with one, as it came.
      const ordered = [...dayRows].sort((a, b) => (a.data!.position ?? Infinity) - (b.data!.position ?? Infinity) || a.row - b.row);
      const items = ordered.flatMap((row): Omit<Prisma.SetlistItemCreateManyInput, "setlistId" | "position">[] => {
        if (row.data!.songVersionId) return [{ kind: "SONG" as const, songVersionId: row.data!.songVersionId }];
        const songRequestId = requestOf.get(row);
        if (!songRequestId) return [];
        return [{ kind: "REQUEST" as const, request: { title: row.data!.title, ...(row.asked?.artist && { artist: row.asked.artist }) }, requestedByUserId: user.id, songRequestId }];
      });
      const set = await tx.setlist.create({
        data: {
          ...(organizationId ? { ownerOrganizationId: organizationId, editorTeams: { create: [{ teamId }] } } : { ownerTeamId: teamId }),
          eventDate: new Date(time),
          playImportId: importId,
          songRequestCount: items.filter((item) => item.kind === "REQUEST").length,
        },
        select: { id: true },
      });
      if (items.length) await tx.setlistItem.createMany({ data: items.map((item, position) => ({ ...item, setlistId: set.id, position })) });
      setOf.set(time, set.id);
    }
    return setOf;
  }

  /** The song a row names, among those the person can see. */
  private async matchSong(
    user: AuthenticatedUser,
    visible: Awaited<ReturnType<AccessPolicyService["songsVisibleTo"]>>,
    row: PlayRow,
    entriesOf: (abbreviation: string) => Promise<{ songs: Map<string, { id: string; title: string; workId: string; ccli: string | null }>; pending: Map<string, PendingEntry> }>,
  ): Promise<
    | { refused: string }
    | { song: { id: string; title: string; workId: string; ccli: string | null }; by: "id" | "songbook" | "ccli" | "title"; candidates?: undefined; pending?: undefined }
    | { song: null; by?: undefined; candidates?: undefined; pending: PendingEntry }
    | { song: null; by?: undefined; candidates: { id: string; title: string; artists: string[] }[]; pending?: undefined }
  > {
    const select = { id: true, title: true, workId: true, ccli: true } as const;
    if (row.songId) {
      const song = await this.prisma.client.songVersion.findFirst({ where: { AND: [{ id: row.songId }, visible] }, select });
      return song ? { song, by: "id" } : { refused: `no song ${row.songId} the person can see` };
    }
    const number = row.songbook ? songbookNumber(row.songbook) : null;
    const entries = number ? await entriesOf(number.abbreviation) : null;
    const song = number && entries?.songs.get(number.code);
    if (song) return { song, by: "songbook" };
    const ccli = row.ccli ? digits(row.ccli) : "";
    if (ccli) {
      const song = await this.prisma.client.songVersion.findFirst({ where: { AND: [{ ccli }, visible] }, select, orderBy: { createdAt: "asc" } });
      if (song) return { song, by: "ccli" };
    }
    const title = row.title?.trim();
    const pending = number ? entries?.pending.get(number.code) : undefined;
    if (!title) return pending ? { song: null, pending } : { song: null, candidates: [] };
    const found = await this.songs.findVisibleToUser(user, { q: title, page: 1, pageSize: 8 });
    const wanted = foldText(title);
    const artist = row.artist ? foldText(row.artist) : null;
    const artistsOf = (song: (typeof found.items)[number]) => song.artists.map((one) => one.source).filter((name): name is string => !!name);
    const exact = found.items.filter((song) => foldText(song.title) === wanted || (song.alternateTitle && foldText(song.alternateTitle) === wanted));
    const byArtist = artist ? exact.filter((song) => artistsOf(song).some((name) => foldText(name).includes(artist) || artist.includes(foldText(name)))) : exact;
    // One song by that title (and artist) - or several versions of one work: the first is as good as any for counting.
    const works = new Set(byArtist.map((song) => song.workId));
    if (byArtist.length > 0 && works.size === 1) {
      const song = byArtist[0]!;
      return { song: { id: song.id, title: song.title, workId: song.workId, ccli: song.ccli }, by: "title" };
    }
    if (pending) return { song: null, pending };
    return { song: null, candidates: (byArtist.length ? byArtist : found.items).slice(0, 5).map((song) => ({ id: song.id, title: song.title, artists: artistsOf(song) })) };
  }

  /** A team's imports, newest first: when, who, through which app, how many plays. */
  async imports(user: AuthenticatedUser, teamId: string) {
    const team = await this.assertRuns(user, teamId);
    const imports = await this.prisma.client.songPlayImport.findMany({
      where: { teamId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, createdAt: true, viaApp: true, note: true, createdBy: { select: { displayName: true } }, _count: { select: { plays: true } }, plays: { select: { date: true }, orderBy: { date: "asc" } } },
    });
    return {
      team: { id: team.id, name: team.name },
      imports: imports.map((one) => ({
        id: one.id,
        at: one.createdAt.toISOString(),
        by: one.createdBy?.displayName ?? null,
        viaApp: one.viaApp,
        note: one.note,
        plays: one._count.plays,
        from: one.plays[0] ? isoDate(one.plays[0].date) : null,
        to: one.plays.at(-1) ? isoDate(one.plays.at(-1)!.date) : null,
      })),
    };
  }

  /** Takes an import back: its plays leave the record. */
  async undoImport(user: AuthenticatedUser, importId: string) {
    const batch = await this.prisma.client.songPlayImport.findUnique({ where: { id: importId }, select: { id: true, teamId: true, _count: { select: { plays: true } } } });
    if (!batch) throw new NotFoundException("No such import");
    await this.assertRuns(user, batch.teamId);
    // Its past sets go with it (issue #1033); the batch's plays by cascade.
    const sets = await this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.setlist.deleteMany({ where: { playImportId: importId } });
      await tx.songPlayImport.delete({ where: { id: importId } });
      return count;
    });
    return { importId, removed: batch._count.plays, ...(sets && { setsRemoved: sets }) };
  }

  /**
   * How often songs were sung, by work (any version counts), in each of the
   * given teams: the plays before today, over the last 3, 6 and 12 months.
   */
  async counts(teamIds: string[], workIds: string[]): Promise<Map<string, Map<string, PlayCounts>>> {
    const byWork = new Map<string, Map<string, PlayCounts>>();
    if (teamIds.length === 0 || workIds.length === 0) return byWork;
    const today = startOfTodayUtc();
    const since = (months: number) => {
      const day = new Date(today);
      day.setUTCMonth(day.getUTCMonth() - months);
      return day.getTime();
    };
    const [m3, m6, m12] = [since(3), since(6), since(12)];
    const plays = await this.prisma.client.songPlay.findMany({ where: { teamId: { in: teamIds }, workId: { in: workIds }, date: { lt: new Date(today) } }, select: { teamId: true, workId: true, date: true } });
    for (const play of plays) {
      const teams = byWork.get(play.workId!) ?? new Map<string, PlayCounts>();
      byWork.set(play.workId!, teams);
      const counts = teams.get(play.teamId) ?? { last3Months: 0, last6Months: 0, last12Months: 0, total: 0, lastPlayed: "" };
      teams.set(play.teamId, counts);
      const time = play.date.getTime();
      counts.total += 1;
      if (time >= m3) counts.last3Months += 1;
      if (time >= m6) counts.last6Months += 1;
      if (time >= m12) counts.last12Months += 1;
      const day = isoDate(play.date);
      if (day > counts.lastPlayed) counts.lastPlayed = day;
    }
    return byWork;
  }

  /** The teams whose plays the person sees: the ones they're in (as they see the team's sets). */
  async teamsOf(user: AuthenticatedUser): Promise<{ id: string; name: string }[]> {
    const memberships = await this.prisma.client.teamMembership.findMany({ where: { userId: user.id }, select: { team: { select: { id: true, name: true } } } });
    return memberships.map((one) => one.team);
  }
}

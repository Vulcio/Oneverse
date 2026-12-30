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
import {
  datesOf,
  digits,
  entriesToStart,
  entryCode,
  eventTypesByName,
  foldText,
  isoDate,
  markAlreadyRecorded,
  matchKey,
  missingSongNote,
  missingSongs,
  outcomeCounts,
  publicRow,
  rowRefusal,
  rowResult,
  rowsToWrite,
  songbookNumber,
  type ImportRow,
  type MatchedSong,
  type MissingSong,
  type PendingEntry,
  type PlayRow,
  type SongMatch,
} from "./play-rows.js";

/** The most plays one import takes. */
export const PLAYS_PER_IMPORT = 200;

const startOfTodayUtc = () => {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
};

/** The songs of the person's songbooks with an abbreviation, by number, and the numbers of catalogue songbooks no one has started. */
type SongbookEntries = (abbreviation: string) => Promise<{ songs: Map<string, MatchedSong>; pending: Map<string, PendingEntry> }>;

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

    const results = await this.readRows(user, team, rows, options.startFromCatalog !== false);
    const datesIn = datesOf(results);
    markAlreadyRecorded(results, datesIn.length ? await this.prisma.client.songPlay.findMany({ where: { teamId, date: { in: datesIn } }, select: { date: true, workId: true, title: true } }) : []);

    const toWrite = rowsToWrite(results, options.skipUnmatched);
    const summary = outcomeCounts(results);
    const toStart = entriesToStart(toWrite);
    const missing = options.requestMissing && !options.skipUnmatched ? missingSongs(results) : new Map<string, MissingSong>();
    if (options.dryRun || toWrite.length === 0)
      return { team: { id: team.id, name: team.name }, written: 0, dryRun: !!options.dryRun, ...summary, ...(missing.size && { requestsToAsk: missing.size }), ...(toStart.size && { songsToStart: toStart.size }), rows: results.map(publicRow), importId: null };

    await this.startEntries(toStart, toWrite, results);
    const batch = await this.prisma.client.$transaction(async (tx) => {
      const created = await tx.songPlayImport.create({ data: { teamId, createdByUserId: user.id, viaApp: currentAgent()?.name ?? null, note: options.note?.trim() || null }, select: { id: true } });
      // One request per song not in Songverse (or a vote for one already asked), its plays tied to it: the organisation's when its sets are (issue #1073).
      const requestOf = new Map<ImportRow, string>();
      for (const one of missing.values()) {
        const requestId = await this.requests.fromPlays(tx, user.id, teamId, { title: one.title, artist: one.artist, note: missingSongNote(one) }, setsOrganization);
        if (requestId) for (const row of one.rows) requestOf.set(row, requestId);
      }
      const setOf = options.asSets ? await this.pastSets(tx, user, { teamId, organizationId: setsOrganization }, created.id, toWrite, requestOf) : new Map<number, string>();
      await tx.songPlay.createMany({
        data: toWrite.map((result) => ({ ...result.data!, teamId, organizationId: setsOrganization, source: "IMPORT" as const, importId: created.id, songRequestId: requestOf.get(result) ?? null, setlistId: setOf.get(result.data!.date.getTime()) ?? null })),
      });
      return { id: created.id, requests: new Set(requestOf.values()).size, sets: setOf.size };
    });
    return { team: { id: team.id, name: team.name }, written: toWrite.length, dryRun: false, ...summary, ...(batch.requests && { requestsAsked: batch.requests }), ...(toStart.size && { songsStarted: toStart.size }), ...(options.asSets && { setsMade: batch.sets }), rows: results.map(publicRow), importId: batch.id };
  }

  /** Each row's song found among those the person can see, its event type among the team's and its organisation's: what it comes to and the play to write. */
  private async readRows(user: AuthenticatedUser, team: { id: string; organizationId: string | null }, rows: PlayRow[], startFromCatalog: boolean): Promise<ImportRow[]> {
    const today = isoDate(new Date(startOfTodayUtc()));
    const types = await this.prisma.client.teamEventType.findMany({
      where: { OR: [{ teamId: team.id }, ...(team.organizationId ? [{ organizationId: team.organizationId }] : [])] },
      select: { id: true, name: true, teamId: true },
    });
    const typeByName = eventTypesByName(types);
    const visible = await this.access.songsVisibleTo(user);
    const entriesOf = this.songbookEntries(user, visible, startFromCatalog);
    const matches = new Map<string, SongMatch>();
    const results: ImportRow[] = [];
    for (const [index, row] of rows.entries()) {
      const result: ImportRow = { row: index + 1, date: row.date, outcome: "matched" };
      results.push(result);
      const refused = rowRefusal(row, today);
      if (refused) {
        Object.assign(result, { outcome: "refused", reason: refused });
        continue;
      }
      const key = matchKey(row);
      if (!matches.has(key)) matches.set(key, await this.matchSong(user, visible, row, entriesOf));
      rowResult(result, row, matches.get(key)!, typeByName);
    }
    return results;
  }

  /** The person's songbooks' songs by number, read once when a row first gives one; with the catalogue numbers no one has started, in songbooks they may change. */
  private songbookEntries(user: AuthenticatedUser, visible: Awaited<ReturnType<AccessPolicyService["songsVisibleTo"]>>, startFromCatalog: boolean): SongbookEntries {
    const songsBy = new Map<string, Map<string, MatchedSong>>();
    const pendingBy = new Map<string, Map<string, PendingEntry>>();
    let read: Promise<void> | null = null;
    const readAll = async () => {
      const books = await this.access.songbooksVisibleTo(user);
      const entries = await this.prisma.client.songbookEntry.findMany({
        where: { entryCode: { not: null }, songbook: { AND: [books, { abbreviation: { not: null } }] }, songVersion: visible },
        select: { entryCode: true, songbook: { select: { abbreviation: true } }, songVersion: { select: { id: true, title: true, workId: true, ccli: true } } },
      });
      for (const entry of entries) {
        const key = foldText(entry.songbook.abbreviation ?? "").replace(/ /g, "");
        const byCode = songsBy.get(key) ?? new Map();
        songsBy.set(key, byCode);
        byCode.set(entryCode(entry.entryCode!), entry.songVersion);
      }
      // A songbook made from a catalogue lists numbers no one has started: those the person may start (they can change the songbook) can be started.
      if (!startFromCatalog || !(await songverseAccess(this.prisma.client, user)).has) return;
      const fromCatalogs = await this.prisma.client.songbook.findMany({
        where: { AND: [books, { abbreviation: { not: null }, sourceCatalogId: { not: null } }] },
        select: { id: true, name: true, abbreviation: true, sourceCatalogId: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true, entries: { where: { entryCode: { not: null } }, select: { entryCode: true } } },
        orderBy: { createdAt: "asc" },
      });
      for (const book of fromCatalogs) {
        if (!(await this.access.canEditSongbook(user, book)) && !(await this.access.canEdit(user, book))) continue;
        const key = foldText(book.abbreviation ?? "").replace(/ /g, "");
        const started = new Set(book.entries.map((entry) => entryCode(entry.entryCode!)));
        const byCode = pendingBy.get(key) ?? new Map<string, PendingEntry>();
        pendingBy.set(key, byCode);
        const catalogEntries = await this.prisma.client.songbookCatalogEntry.findMany({ where: { catalogId: book.sourceCatalogId! }, select: { id: true, entryCode: true, title: true } });
        for (const entry of catalogEntries) {
          const code = entryCode(entry.entryCode);
          if (!started.has(code) && !byCode.has(code)) byCode.set(code, { songbookId: book.id, songbook: book.name, catalogEntryId: entry.id, number: entry.entryCode, title: entry.title });
        }
      }
    };
    return async (abbreviation) => {
      await (read ??= readAll());
      return { songs: songsBy.get(abbreviation) ?? new Map<string, MatchedSong>(), pending: pendingBy.get(abbreviation) ?? new Map<string, PendingEntry>() };
    };
  }

  /** Started first, as Start in the songbook does (each its own write): an import that then fails leaves blank songs a later import counts. */
  private async startEntries(toStart: Map<string, PendingEntry>, toWrite: ImportRow[], results: ImportRow[]) {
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
      if (!song) continue;
      for (const result of toWrite) if (result.pending?.catalogEntryId === pending.catalogEntryId) Object.assign(result.data!, { songVersionId: song.id, workId: song.workId, title: song.title, ccli: song.ccli });
      for (const result of results) if (result.pending?.catalogEntryId === pending.catalogEntryId) result.song = { id: song.id, title: song.title, matchedBy: "songbook" };
    }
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
    entriesOf: SongbookEntries,
  ): Promise<SongMatch> {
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

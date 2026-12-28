import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  arrangementFromChart,
  artistsAndWriters,
  lyricsSearchText,
  mapChartIds,
  readSongDocument,
  SHOWN_CREDIT_ROLES,
  type MergeableSong,
  type SongDocumentV2,
  type SongMergeChart,
  type SongMergeRefusal,
  type SongToMerge,
} from "@oneverse/core";
import { Prisma, type ContributorRole } from "@oneverse/db";
import { AccessPolicyService, OPEN_SUBMISSION_STATES } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { replaceCredits } from "../song-versions/song-credits.js";
import { SongHistoryService } from "../song-versions/song-history.service.js";
import { SongFoldService } from "./song-fold.service.js";

type Tx = Prisma.TransactionClient;

/** How alike two titles are (pg_trgm's similarity) to be offered as the same song under two spellings. */
const LIKE_TITLE = 0.5;
const MOST_DUPLICATES = 6;

const SONG_SELECT = {
  id: true,
  title: true,
  versionName: true,
  ownerScope: true,
  ownerUserId: true,
  ownerTeamId: true,
  ownerOrganizationId: true,
  publicationState: true,
  ownerTeam: { select: { name: true, organizationId: true } },
  ownerOrganization: { select: { name: true } },
  contributors: { where: { roles: { hasSome: [...SHOWN_CREDIT_ROLES] } }, select: { source: true, roles: true }, orderBy: { displayOrder: "asc" } },
} satisfies Prisma.SongVersionSelect;

type SongRow = Prisma.SongVersionGetPayload<{ select: typeof SONG_SELECT }>;

/** What the song kept takes from the other where it has nothing itself. */
const FILLED = ["alternateTitle", "album", "year", "copyright", "copyrightYear", "publisher", "ccli", "isrc", "reference"] as const;

const REFUSALS: Record<SongMergeRefusal, string> = {
  WOULD_BE_LOST: "People who have this song wouldn't see the one it goes into: keep this one instead",
  CATALOGUE: "A song of the global catalogue can only go into another one: keep this one instead",
  UNDER_REVIEW: "This song is waiting for review: answer or withdraw its submission first",
};

const sameOwner = (a: SongRow, b: SongRow) =>
  a.ownerScope === b.ownerScope && a.ownerUserId === b.ownerUserId && a.ownerTeamId === b.ownerTeamId && a.ownerOrganizationId === b.ownerOrganizationId;

function toMergeable({ ownerTeam, ownerOrganization, contributors, id, title, versionName, ownerScope }: SongRow): MergeableSong {
  const { artists, ...credit } = artistsAndWriters(contributors);
  return { id, title, versionName, ownerScope, ownerName: ownerTeam?.name ?? ownerOrganization?.name ?? null, artists: artists.map((c) => c.source ?? "").filter(Boolean), ...credit };
}

/**
 * Merging two songs that are the same one (issue #1034), written twice: who
 * could delete both chooses which to keep, and everything on the other moves
 * to it (SongFoldService) before it's deleted. The song kept is only added
 * to: details it lacks, or a chart if it had none. A merge that would take
 * the song from people who have it is refused.
 */
@Injectable()
export class SongMergeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly folds: SongFoldService,
    private readonly history: SongHistoryService,
  ) {}

  /** The songs `user` manages that look like this one: nearly the same title, or its CCLI number or ISRC. */
  async duplicates(user: AuthenticatedUser, songVersionId: string): Promise<MergeableSong[]> {
    const song = await this.managed(user, songVersionId);
    const [memberships, organizations] = await Promise.all([
      this.prisma.client.teamMembership.findMany({ where: { userId: user.id, role: "ADMIN" }, select: { teamId: true } }),
      this.access.organizationRoles(user.id),
    ]);
    const teamIds = memberships.map((membership) => membership.teamId);
    const organizationIds = [...organizations].filter(([, role]) => role === "ADMIN").map(([id]) => id);
    const found = await this.prisma.client.$queryRaw<{ id: string }[]>`
      WITH this AS (SELECT id, search_fold(title) AS title, NULLIF(ccli, '') AS ccli, NULLIF(isrc, '') AS isrc FROM "SongVersion" WHERE id = ${songVersionId})
      SELECT s.id
      FROM "SongVersion" s, this
      WHERE s.id <> this.id AND s."deletedAt" IS NULL
        AND ((s."ownerScope" = 'USER' AND s."ownerUserId" = ${user.id})
          OR (s."ownerScope" = 'TEAM' AND s."ownerTeamId" = ANY(${teamIds}))
          OR (s."ownerScope" = 'ORGANIZATION' AND s."ownerOrganizationId" = ANY(${organizationIds}))
          OR (s."ownerScope" = 'GLOBAL' AND ${user.isGlobalAdmin}))
        AND (s.ccli = this.ccli OR s.isrc = this.isrc OR similarity(search_fold(s.title), this.title) >= ${LIKE_TITLE})
      ORDER BY (s.ccli = this.ccli OR s.isrc = this.isrc) DESC NULLS LAST, similarity(search_fold(s.title), this.title) DESC, s.id
      LIMIT 30`;
    const rows = new Map((await this.prisma.client.songVersion.findMany({ where: { id: { in: found.map((row) => row.id) } }, select: SONG_SELECT })).map((row) => [row.id, row]));
    const offered: MergeableSong[] = [];
    for (const { id } of found) {
      const other = rows.get(id);
      if (!other) continue;
      // Two teams' songs, say, can't be one: not offered.
      if ((await this.refusal(song, other)) && (await this.refusal(other, song))) continue;
      offered.push(toMergeable(other));
      if (offered.length === MOST_DUPLICATES) break;
    }
    return offered;
  }

  /** Both songs, with what's on each and what keeping it would mean. */
  async preview(user: AuthenticatedUser, songVersionId: string, otherId: string): Promise<SongToMerge[]> {
    const [song, other] = await this.pair(user, songVersionId, otherId);
    return Promise.all([this.toMerge(song, other), this.toMerge(other, song)]);
  }

  /** `songVersionId` goes into `intoId`. */
  async merge(user: AuthenticatedUser, songVersionId: string, intoId: string): Promise<{ id: string }> {
    const [song, kept] = await this.pair(user, songVersionId, intoId);
    const refused = await this.refusal(song, kept);
    if (refused) throw new ConflictException(REFUSALS[refused]);
    const same = sameOwner(song, kept);
    await this.prisma.client.$transaction(
      async (tx) => {
        // Nobody saves, bins or merges either of them meanwhile.
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SongVersion" WHERE id IN (${songVersionId}, ${intoId}) AND "deletedAt" IS NULL ORDER BY id FOR UPDATE`;
        if (locked.length < 2) throw new NotFoundException("Song version not found");
        const before = await this.history.before(tx, intoId);
        await this.fill(tx, songVersionId, intoId, same);
        await this.carryShares(tx, songVersionId, kept, same);
        await this.folds.fold(tx, songVersionId, intoId, null, { mergedByUserId: user.id, sameOwner: same });
        await this.history.record(tx, intoId, { kind: "EDITED", authorUserId: user.id, before });
      },
      { timeout: 60_000 },
    );
    return { id: intoId };
  }

  /** What the song kept has nothing of, from the other: details, credits, links, and its chart if it has none. */
  private async fill(tx: Tx, fromId: string, intoId: string, same: boolean): Promise<void> {
    const select = {
      ...Object.fromEntries(FILLED.map((field) => [field, true])) as Record<(typeof FILLED)[number], true>,
      notes: true,
      capo: true,
      documentJson: true,
      workId: true,
      parentVersionId: true,
      relationshipType: true,
      contributors: { select: { source: true, roles: true }, orderBy: { displayOrder: "asc" } },
      identifiers: { select: { id: true, type: true } },
    } satisfies Prisma.SongVersionSelect;
    const [from, into] = await Promise.all([
      tx.songVersion.findUniqueOrThrow({ where: { id: fromId }, select }),
      tx.songVersion.findUniqueOrThrow({ where: { id: intoId }, select }),
    ]);
    const lacks = (value: unknown) => value === null || value === undefined || (typeof value === "string" && !value.trim());
    const details = Object.fromEntries(FILLED.filter((field) => lacks(into[field]) && !lacks(from[field])).map((field) => [field, from[field]]));
    const fromChart = readSongDocument(from.documentJson);
    const chart = readSongDocument(into.documentJson);
    const filled = filledChart(fromChart, chart);
    await tx.songVersion.update({
      where: { id: intoId },
      data: {
        ...details,
        // Its owner's notes on it: only theirs still.
        ...(same && lacks(into.notes) && !lacks(from.notes) && { notes: from.notes }),
        // The capo goes with the chart.
        ...(takesChart(fromChart, chart) && into.capo === null && { capo: from.capo }),
        ...(filled && { documentJson: filled as object, lyricsText: lyricsSearchText(filled) }),
        // What it's a translation of (issue #78).
        ...(!into.parentVersionId && from.parentVersionId && from.parentVersionId !== intoId && { parentVersionId: from.parentVersionId, relationshipType: from.relationshipType }),
      },
    });

    const credited = new Set(into.contributors.flatMap((credit) => credit.roles));
    const credits: Partial<Record<ContributorRole, string[]>> = {};
    for (const { source, roles } of from.contributors) for (const role of roles) if (source && !credited.has(role)) (credits[role] ??= []).push(source);
    await replaceCredits(tx, intoId, credits);

    const linked = new Set(into.identifiers.map((identifier) => identifier.type));
    await tx.songVersionIdentifier.updateMany({ where: { id: { in: from.identifiers.filter((identifier) => !linked.has(identifier.type)).map((identifier) => identifier.id) } }, data: { songVersionId: intoId } });
  }

  /** Who it was shared with has the song kept instead: to edit only if it's the same owner's to give. */
  private async carryShares(tx: Tx, fromId: string, kept: SongRow, same: boolean): Promise<void> {
    // Everyone sees a catalogue song.
    if (kept.ownerScope === "GLOBAL") return;
    const [grants, there] = await Promise.all([
      tx.accessGrant.findMany({ where: { songVersionId: fromId } }),
      tx.accessGrant.findMany({ where: { songVersionId: kept.id }, select: { id: true, canEdit: true, grantedToUserId: true, grantedToTeamId: true, grantedToOrganizationId: true } }),
    ]);
    for (const grant of grants) {
      if (grant.grantedToTeamId && grant.grantedToTeamId === kept.ownerTeamId) continue;
      if (grant.grantedToOrganizationId && grant.grantedToOrganizationId === kept.ownerOrganizationId) continue;
      const canEdit = same && grant.canEdit;
      const already = there.find((one) => one.grantedToUserId === grant.grantedToUserId && one.grantedToTeamId === grant.grantedToTeamId && one.grantedToOrganizationId === grant.grantedToOrganizationId);
      if (!already) await tx.accessGrant.update({ where: { id: grant.id }, data: { songVersionId: kept.id, canEdit } });
      else if (canEdit && !already.canEdit) await tx.accessGrant.update({ where: { id: already.id }, data: { canEdit } });
    }
  }

  /** Why `song` can't go into `kept`, if it can't: who has it must see the one kept. */
  private async refusal(song: SongRow, kept: SongRow): Promise<SongMergeRefusal | null> {
    if (song.ownerScope === "GLOBAL" && kept.ownerScope !== "GLOBAL") return "CATALOGUE";
    if (kept.ownerScope === "GLOBAL" && kept.publicationState !== "APPROVED") return "WOULD_BE_LOST";
    if (!(await this.reaches(song, kept))) return "WOULD_BE_LOST";
    const underReview = await this.prisma.client.submission.count({ where: { songVersionId: song.id, state: { in: [...OPEN_SUBMISSION_STATES] } } });
    return underReview > 0 ? "UNDER_REVIEW" : null;
  }

  private async reaches(song: SongRow, kept: SongRow): Promise<boolean> {
    if (kept.ownerScope === "GLOBAL") return true;
    // A personal song: its owner manages the other too, and who it's shared with follows (carryShares).
    if (song.ownerScope === "USER") return true;
    if (kept.ownerScope === "ORGANIZATION") {
      const organizationId = kept.ownerOrganizationId!;
      if (song.ownerScope === "TEAM") {
        if (song.ownerTeam?.organizationId !== organizationId) return false;
        return (await this.prisma.client.songVersion.count({ where: { AND: [{ id: kept.id }, this.access.organizationSongReadableByTeam(song.ownerTeamId!, organizationId)] } })) > 0;
      }
      if (song.ownerOrganizationId !== organizationId) return false;
      // Its songbooks kept to some teams (ADR 0016) are the song's kept too, once merged: whoever read either still must.
      const [ofSong, ofKept] = await Promise.all([this.organizationSongbooks(song.id), this.organizationSongbooks(kept.id)]);
      const open = (books: string[]) => !books.includes("TEAMS") || books.includes("ORGANIZATION");
      return (!open(ofSong) && !open(ofKept)) || open([...ofSong, ...ofKept]);
    }
    return sameOwner(song, kept);
  }

  /** Who reads each of the organisation's songbooks it's in. */
  private async organizationSongbooks(songVersionId: string): Promise<string[]> {
    const entries = await this.prisma.client.songbookEntry.findMany({ where: { songVersionId, songbook: { ownerScope: "ORGANIZATION" } }, select: { songbook: { select: { readers: true } } } });
    return entries.map((entry) => entry.songbook.readers);
  }

  private async toMerge(kept: SongRow, other: SongRow): Promise<SongToMerge> {
    const read = (id: string) =>
      this.prisma.client.songVersion.findUniqueOrThrow({
        where: { id },
        select: { documentJson: true, capo: true, _count: { select: { plays: true, songbookEntries: true, attachments: true, userNotes: true, arrangements: { where: { setlistItemId: null } } } } },
      });
    const [row, otherRow, sets, refused] = await Promise.all([
      read(kept.id),
      read(other.id),
      this.prisma.client.setlist.count({ where: { items: { some: { songVersionId: kept.id } } } }),
      this.refusal(other, kept),
    ]);
    const chart = readSongDocument(row.documentJson);
    return {
      ...toMergeable(kept),
      key: chart.defaults.key ?? null,
      sets,
      plays: row._count.plays,
      songbooks: row._count.songbookEntries,
      files: row._count.attachments,
      arrangements: row._count.arrangements,
      notes: row._count.userNotes,
      ifKept: { refused, chart: chartOutcome({ chart: readSongDocument(otherRow.documentJson), capo: otherRow.capo, ownerScope: other.ownerScope }, { chart, capo: row.capo, id: kept.id }) },
    };
  }

  private async pair(user: AuthenticatedUser, songVersionId: string, otherId: string): Promise<[SongRow, SongRow]> {
    if (songVersionId === otherId) throw new BadRequestException("Choose another song to merge this one with");
    return [await this.managed(user, songVersionId), await this.managed(user, otherId)];
  }

  /** A song `user` could delete: its owner, or an admin of what owns it. */
  private async managed(user: AuthenticatedUser, songVersionId: string): Promise<SongRow> {
    const song = await this.prisma.client.songVersion.findUnique({ where: { id: songVersionId }, select: SONG_SELECT });
    // One they can't see isn't said to be there.
    if (!song || !(await this.access.canSeeSong(user, song))) throw new NotFoundException("Song version not found");
    await this.access.assertCanEdit(user, song, "song");
    return song;
  }
}

/** The song kept has no chart, and the other does. */
const takesChart = (from: SongDocumentV2, into: SongDocumentV2) => into.sections.length === 0 && from.sections.length > 0;

/**
 * The chart kept, with what it lacks from the other: all of it if it has
 * none, else its tempo, time signature and duration. Null when it lacks
 * nothing.
 */
function filledChart(from: SongDocumentV2, into: SongDocumentV2): SongDocumentV2 | null {
  const revision = into.revision + 1;
  if (takesChart(from, into)) return { ...from, defaults: { ...into.defaults, ...given(from.defaults) }, revision };
  const missing = Object.fromEntries((["tempo", "timeSignature", "durationSeconds"] as const).filter((key) => into.defaults[key] == null && from.defaults[key] != null).map((key) => [key, from.defaults[key]]));
  return Object.keys(missing).length > 0 ? { ...into, defaults: { ...into.defaults, ...missing }, revision } : null;
}

const given = <T extends object>(values: T) => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null && value !== undefined)) as Partial<T>;

/** What becomes of `from`'s chart, as SongFoldService does. */
function chartOutcome(from: { chart: SongDocumentV2; capo: number | null; ownerScope: SongRow["ownerScope"] }, into: { chart: SongDocumentV2; capo: number | null; id: string }): SongMergeChart {
  if (from.chart.sections.length === 0) return "SAME";
  if (takesChart(from.chart, into.chart)) return "TAKEN";
  const kept = filledChart(from.chart, into.chart) ?? into.chart;
  if (!arrangementFromChart(from.chart, kept, mapChartIds(from.chart, kept), into.id, { capo: from.capo, toCapo: into.capo })) return "SAME";
  // Arrangements are people's and teams' (ADR 0014).
  return from.ownerScope === "USER" || from.ownerScope === "TEAM" ? "ARRANGEMENT" : "DROPPED";
}

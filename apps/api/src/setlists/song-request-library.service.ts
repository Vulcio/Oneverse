import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { type CreateSongRequestRequest, type DeclineSongRequestRequest, type ListSongRequestsQuery, type MetadataMatch, MetadataMatchSchema, type ReviewSongRequestRequest, type SongRequestTarget, type SongRequestView } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { announceSetChanged } from "./set-announce.js";

/** Where a request's notifications open. */
const REQUESTS_PATH = "/library/requests";

type Target = { kind: "team"; id: string } | { kind: "organization"; id: string };
type Rights = { see: boolean; fulfil: boolean; review: boolean };

const NOT_OPEN = "This request isn't open any more";

const person = { select: { id: true, displayName: true } } as const;
const ROW = {
  include: {
    team: { select: { id: true, name: true } },
    organization: { select: { id: true, name: true, defaultSongbook: { select: { id: true, name: true } } } },
    requestedBy: person,
    fulfilledBy: person,
    reviewedBy: person,
    songVersion: { select: { id: true, title: true } },
    votes: { select: { userId: true } },
    setItems: { select: { setlist: { select: { id: true, name: true, eventDate: true } } } },
  },
} satisfies Prisma.SongRequestDefaultArgs;
type Row = Prisma.SongRequestGetPayload<typeof ROW>;

/** A title or artist as two people would both type it: no case, accents or punctuation. */
const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * Library > Requests (issue #644): songs asked for a team that uses Songverse
 * or an organisation, in one place. Anyone in it asks (or votes for the same
 * song); its members fulfil one with a song made for it or already there;
 * its admins review that - confirmed, the song goes into the sets it was
 * asked for in - or decline it with a reason. Whoever asked and voted is told.
 */
@Injectable()
export class SongRequestLibraryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicyService,
    private readonly notifications: NotificationsService,
  ) {}

  /** What the user may do with a team's or an organisation's requests. */
  async rights(user: AuthenticatedUser, target: Target): Promise<Rights> {
    if (target.kind === "team") {
      const role = await this.policy.teamRole(user.id, target.id);
      const runs = await this.policy.runsTeam(user, target.id);
      return { see: role !== null || runs, fulfil: role !== null || runs, review: runs };
    }
    const role = (await this.policy.organizationRoles(user.id)).get(target.id);
    const review = user.isGlobalAdmin || (await this.policy.editsOrganizationSongs(user, target.id));
    const teamIds = await this.policy.teamIds(user.id);
    const inEditingTeam = teamIds.length > 0 && (await this.prisma.client.songbookEditorTeam.count({ where: { teamId: { in: teamIds }, songbook: { ownerOrganizationId: target.id } } })) > 0;
    return { see: role !== undefined || user.isGlobalAdmin, fulfil: review || inEditingTeam, review };
  }

  /** Who one can ask for: one's teams that use Songverse, and one's organisations. */
  async targets(user: AuthenticatedUser): Promise<SongRequestTarget[]> {
    const [teams, organizations] = await Promise.all([
      this.prisma.client.team.findMany({ where: { usesSongverse: true, memberships: { some: { userId: user.id } } }, select: { id: true, name: true, avatarUrl: true }, orderBy: { name: "asc" } }),
      this.prisma.client.organization.findMany({ where: { memberships: { some: { userId: user.id } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    ]);
    return [
      ...teams.map((team) => ({ kind: "team" as const, id: team.id, name: team.name, imageUrl: team.avatarUrl })),
      ...organizations.map((organization) => ({ kind: "organization" as const, id: organization.id, name: organization.name, imageUrl: null })),
    ];
  }

  async list(user: AuthenticatedUser, query: ListSongRequestsQuery): Promise<SongRequestView[]> {
    let targets = await this.targets(user);
    if (query.for) {
      const [kind, id] = query.for.split(":");
      targets = targets.filter((target) => target.kind === kind && target.id === id);
    }
    if (targets.length === 0) return [];
    const status = query.status ?? "open";
    const rows = await this.prisma.client.songRequest.findMany({
      where: {
        OR: [{ teamId: { in: targets.filter((t) => t.kind === "team").map((t) => t.id) } }, { organizationId: { in: targets.filter((t) => t.kind === "organization").map((t) => t.id) } }],
        status: status === "open" ? { in: ["OPEN", "FULFILLED"] } : status === "done" ? "DONE" : "DECLINED",
      },
      // Open: the most wanted first, then the oldest; the others, the latest first.
      orderBy: status === "open" ? [{ votes: { _count: "desc" } }, { createdAt: "asc" }] : [{ updatedAt: "desc" }],
      take: 300,
      ...ROW,
    });
    const rights = new Map<string, Rights>();
    for (const target of targets) rights.set(`${target.kind}:${target.id}`, await this.rights(user, target));
    return rows.map((row) => this.view(user, row, rights.get(keyOf(row))!));
  }

  /** How many requests wait for the user: open ones they can fulfil, found ones they review. */
  async count(user: AuthenticatedUser): Promise<{ open: number }> {
    const targets = await this.targets(user);
    let open = 0;
    for (const target of targets) {
      const rights = await this.rights(user, target);
      const statuses = [...(rights.fulfil ? (["OPEN"] as const) : []), ...(rights.review ? (["FULFILLED"] as const) : [])];
      if (statuses.length === 0) continue;
      open += await this.prisma.client.songRequest.count({ where: { [target.kind === "team" ? "teamId" : "organizationId"]: target.id, status: { in: statuses } } });
    }
    return { open };
  }

  async get(user: AuthenticatedUser, id: string): Promise<SongRequestView> {
    const { row, rights } = await this.find(user, id);
    return this.view(user, row, rights);
  }

  /** Asks for a song; the same song already asked for, open, gets the user's vote instead. */
  async create(user: AuthenticatedUser, dto: CreateSongRequestRequest): Promise<{ request: SongRequestView; joined: boolean }> {
    const target: Target = dto.teamId ? { kind: "team", id: dto.teamId } : { kind: "organization", id: dto.organizationId! };
    await this.assertTarget(target);
    const rights = await this.rights(user, target);
    if (!rights.see) throw new ForbiddenException("You can only ask for a song for a team or an organisation you're in");
    const { id, joined } = await this.prisma.client.$transaction((tx) => this.ask(tx, user.id, target, dto));
    if (!joined) await this.tellNew(user, id);
    return { request: await this.get(user, id), joined };
  }

  /**
   * A song asked for in a set (issue #621) is a request too: the set's team's,
   * if it uses Songverse, else its organisation's. Null when it has neither.
   */
  async fromSet(tx: Prisma.TransactionClient, userId: string, setlistId: string, request: { title: string; artist?: string | null | undefined; link?: string | undefined; note?: string | undefined }): Promise<{ id: string; joined: boolean } | null> {
    const target = await this.targetOfSet(tx, setlistId);
    return target ? this.ask(tx, userId, target, request) : null;
  }

  /**
   * A song sung in the past that isn't in Songverse (issue #1028, imported
   * plays) is asked for too: the team's, if it uses Songverse, else its
   * organisation's; null when it has neither. Its reviewers aren't told of
   * each one: an import may ask for many at once, and they're in Requests.
   * With `organizationId` (its past sets are the organisation's, issue #1073)
   * it's the organisation's, like the sets.
   */
  async fromPlays(
    tx: Prisma.TransactionClient,
    userId: string,
    teamId: string,
    request: { title: string; artist?: string | null | undefined; note?: string | undefined },
    organizationId: string | null = null,
  ): Promise<string | null> {
    if (organizationId) return (await this.ask(tx, userId, { kind: "organization", id: organizationId }, request)).id;
    const team = await tx.team.findUnique({ where: { id: teamId }, select: { id: true, usesSongverse: true, organizationId: true } });
    const target: Target | null = team?.usesSongverse ? { kind: "team", id: team.id } : team?.organizationId ? { kind: "organization", id: team.organizationId } : null;
    return target ? (await this.ask(tx, userId, target, request)).id : null;
  }

  /** Told once the set's transaction is in: the request is new. */
  async tellNew(user: AuthenticatedUser, requestId: string): Promise<void> {
    const row = await this.prisma.client.songRequest.findUnique({ where: { id: requestId }, ...ROW });
    if (!row) return;
    const reviewers = await this.reviewersOf(targetOf(row));
    await this.notifications.notify(
      reviewers.map((userId) => ({ userId, kind: "SONG_REQUEST_NEW" as const, data: { by: row.requestedBy?.displayName ?? "", song: songName(row), for: forName(row) }, url: REQUESTS_PATH, ...(row.teamId && { teamId: row.teamId }) })),
      user.id,
    );
  }

  async vote(user: AuthenticatedUser, id: string, on: boolean): Promise<SongRequestView> {
    const { row } = await this.find(user, id);
    if (row.status !== "OPEN" && row.status !== "FULFILLED") throw new ConflictException(NOT_OPEN);
    if (row.requestedByUserId === user.id) throw new BadRequestException("You asked for it: your vote is counted");
    if (on) await this.prisma.client.songRequestVote.upsert({ where: { requestId_userId: { requestId: id, userId: user.id } }, create: { requestId: id, userId: user.id }, update: {} });
    else await this.prisma.client.songRequestVote.deleteMany({ where: { requestId: id, userId: user.id } });
    return this.get(user, id);
  }

  /** A member's answer: the song made for it, or already there. Reviewers' answers need no review. */
  async fulfil(user: AuthenticatedUser, id: string, songVersionId: string): Promise<SongRequestView> {
    const { row, rights } = await this.find(user, id);
    if (!rights.fulfil) throw new ForbiddenException("Only its team's members fulfil a request");
    if (row.status !== "OPEN") throw new ConflictException(NOT_OPEN);
    await this.policy.assertCanSeeSong(user, songVersionId);
    const now = new Date();
    const done = rights.review;
    await this.answer(id, ["OPEN"], { songVersionId, fulfilledByUserId: user.id, fulfilledAt: now, status: done ? "DONE" : "FULFILLED", reviewNote: null, ...(done && { reviewedByUserId: user.id, reviewedAt: now }) });
    if (done) await this.done(user, id);
    else {
      const by = await this.nameOf(user.id);
      await this.notifications.notify(
        (await this.reviewersOf(targetOf(row))).map((userId) => ({ userId, kind: "SONG_REQUEST_TO_REVIEW" as const, data: { by, song: songName(row), for: forName(row) }, url: REQUESTS_PATH, ...(row.teamId && { teamId: row.teamId }) })),
        user.id,
      );
    }
    return this.get(user, id);
  }

  /** An admin's review of a song found: confirmed (in the sets it's asked for in), or sent back to be found again. */
  async review(user: AuthenticatedUser, id: string, dto: ReviewSongRequestRequest): Promise<SongRequestView> {
    const { row, rights } = await this.find(user, id);
    if (!rights.review) throw new ForbiddenException("Only its team's admins review a request");
    if (row.status !== "FULFILLED") throw new ConflictException("This request has no song waiting for review");
    const now = new Date();
    if (dto.accept) {
      await this.answer(id, ["FULFILLED"], { status: "DONE", reviewedByUserId: user.id, reviewedAt: now, reviewNote: dto.note ?? null });
      await this.done(user, id);
    } else {
      await this.answer(id, ["FULFILLED"], { status: "OPEN", songVersionId: null, fulfilledByUserId: null, fulfilledAt: null, reviewedByUserId: user.id, reviewedAt: now, reviewNote: dto.note ?? null });
      if (row.fulfilledByUserId)
        await this.notifications.notify([{ userId: row.fulfilledByUserId, kind: "SONG_REQUEST_SENT_BACK", data: { by: await this.nameOf(user.id), song: songName(row), note: dto.note ?? "" }, url: REQUESTS_PATH, ...(row.teamId && { teamId: row.teamId }) }], user.id);
    }
    return this.get(user, id);
  }

  /** An admin declines it, with a reason; the sets it was asked for in lose it. */
  async decline(user: AuthenticatedUser, id: string, dto: DeclineSongRequestRequest): Promise<SongRequestView> {
    const { row, rights } = await this.find(user, id);
    if (!rights.review) throw new ForbiddenException("Only its team's admins decline a request");
    if (row.status !== "OPEN" && row.status !== "FULFILLED") throw new ConflictException(NOT_OPEN);
    await this.answer(id, ["OPEN", "FULFILLED"], { status: "DECLINED", declineReason: dto.reason, reviewNote: dto.note ?? null, reviewedByUserId: user.id, reviewedAt: new Date() });
    await this.leaveSets(id);
    // Not a song after all (issue #1033): the past plays imported for it go too.
    await this.prisma.client.songPlay.deleteMany({ where: { songRequestId: id, songVersionId: null, source: "IMPORT" } });
    await this.tellAskers(user, row, "SONG_REQUEST_REFUSED");
    return this.get(user, id);
  }

  /** Changes a request that's still in one of `from`: of two answers at once, the first counts (issue #789). */
  private async answer(id: string, from: Row["status"][], data: Prisma.SongRequestUncheckedUpdateManyInput): Promise<void> {
    const { count } = await this.prisma.client.songRequest.updateMany({ where: { id, status: { in: from } }, data });
    if (count === 0) throw new ConflictException(NOT_OPEN);
  }

  /** Whoever asked takes it back while it's open; its reviewers may remove it. Sets keep their item, as a plain ask. */
  async withdraw(user: AuthenticatedUser, id: string): Promise<void> {
    const { row, rights } = await this.find(user, id);
    const mine = row.requestedByUserId === user.id && row.status === "OPEN";
    if (!mine && !rights.review) throw new ForbiddenException("Only whoever asked, or its team's admins, take a request back");
    // Fulfilled or declined a moment ago: no longer theirs to take back.
    const { count } = await this.prisma.client.songRequest.deleteMany({ where: { id, ...(!rights.review && { status: "OPEN" }) } });
    if (count === 0) throw new ConflictException(NOT_OPEN);
  }

  /** A set's music leader answered the ask on the set (issue #621): the request follows. */
  async answeredOnSet(user: AuthenticatedUser, requestId: string, songVersionId: string | undefined, note: string | undefined): Promise<void> {
    const now = new Date();
    await this.prisma.client.songRequest.updateMany({
      where: { id: requestId, status: { in: ["OPEN", "FULFILLED"] } },
      data: songVersionId
        ? { status: "DONE", songVersionId, fulfilledByUserId: user.id, fulfilledAt: now, reviewedByUserId: user.id, reviewedAt: now }
        : { status: "DECLINED", declineReason: "OTHER", reviewNote: note ?? null, reviewedByUserId: user.id, reviewedAt: now },
    });
    if (songVersionId) await this.playsTake(requestId, songVersionId);
  }

  /** The past plays imported for the song it asked for (issue #1028) become that song's. */
  private async playsTake(requestId: string, songVersionId: string): Promise<void> {
    const song = await this.prisma.client.songVersion.findUnique({ where: { id: songVersionId }, select: { workId: true } });
    if (song) await this.prisma.client.songPlay.updateMany({ where: { songRequestId: requestId, songVersionId: null }, data: { songVersionId, workId: song.workId } });
  }

  private async ask(tx: Prisma.TransactionClient, userId: string, target: Target, dto: { title: string; artist?: string | null | undefined; match?: MetadataMatch | null | undefined; link?: string | null | undefined; note?: string | null | undefined }): Promise<{ id: string; joined: boolean }> {
    const where = target.kind === "team" ? { teamId: target.id } : { organizationId: target.id };
    const open = await tx.songRequest.findMany({ where: { ...where, status: { in: ["OPEN", "FULFILLED"] } }, select: { id: true, title: true, artist: true, match: true, requestedByUserId: true } });
    const same = open.find((one) => sameSong(one, dto));
    if (same) {
      if (same.requestedByUserId !== userId) await tx.songRequestVote.upsert({ where: { requestId_userId: { requestId: same.id, userId } }, create: { requestId: same.id, userId }, update: {} });
      return { id: same.id, joined: true };
    }
    const created = await tx.songRequest.create({
      data: { ...where, title: dto.title, artist: dto.artist ?? null, match: dto.match ?? Prisma.DbNull, link: dto.link ?? null, note: dto.note ?? null, requestedByUserId: userId },
      select: { id: true },
    });
    return { id: created.id, joined: false };
  }

  private async targetOfSet(tx: Prisma.TransactionClient, setlistId: string): Promise<Target | null> {
    const set = await tx.setlist.findUnique({ where: { id: setlistId }, select: { ownerTeam: { select: { id: true, usesSongverse: true, organizationId: true } }, eventDates: { select: { event: { select: { team: { select: { organizationId: true } } } } } } } });
    if (!set) return null;
    if (set.ownerTeam?.usesSongverse) return { kind: "team", id: set.ownerTeam.id };
    const organizationId = set.ownerTeam?.organizationId ?? set.eventDates.map((date) => date.event.team.organizationId).find((id) => !!id);
    return organizationId ? { kind: "organization", id: organizationId } : null;
  }

  private async assertTarget(target: Target): Promise<void> {
    if (target.kind === "team") {
      const team = await this.prisma.client.team.findUnique({ where: { id: target.id }, select: { usesSongverse: true } });
      if (!team) throw new NotFoundException("Team not found");
      if (!team.usesSongverse) throw new BadRequestException(["teamId must be a team that uses Songverse"]);
    } else if (!(await this.prisma.client.organization.findUnique({ where: { id: target.id }, select: { id: true } }))) throw new NotFoundException("Organisation not found");
  }

  private async find(user: AuthenticatedUser, id: string): Promise<{ row: Row; rights: Rights }> {
    const row = await this.prisma.client.songRequest.findUnique({ where: { id }, ...ROW });
    if (!row) throw new NotFoundException("Song request not found");
    const rights = await this.rights(user, targetOf(row));
    if (!rights.see) throw new NotFoundException("Song request not found");
    return { row, rights };
  }

  /** Its song goes into the sets it was asked for in, and whoever asked and voted is told. */
  private async done(user: AuthenticatedUser, id: string): Promise<void> {
    const row = await this.prisma.client.songRequest.findUniqueOrThrow({ where: { id }, ...ROW });
    if (row.songVersionId) await this.playsTake(id, row.songVersionId);
    const items = await this.prisma.client.setlistItem.findMany({ where: { songRequestId: id, kind: "REQUEST" }, select: { id: true, setlistId: true } });
    if (row.songVersionId && items.length > 0) {
      await this.prisma.client.setlistItem.updateMany({ where: { id: { in: items.map((item) => item.id) }, kind: "REQUEST" }, data: { kind: "SONG", songVersionId: row.songVersionId, request: Prisma.DbNull } });
      for (const setlistId of new Set(items.map((item) => item.setlistId))) await announceSetChanged(setlistId);
    }
    await this.tellAskers(user, row, "SONG_REQUEST_FULFILLED");
  }

  private async leaveSets(id: string): Promise<void> {
    const items = await this.prisma.client.setlistItem.findMany({ where: { songRequestId: id, kind: "REQUEST" }, select: { id: true, setlistId: true } });
    if (items.length === 0) return;
    await this.prisma.client.setlistItem.deleteMany({ where: { id: { in: items.map((item) => item.id) } } });
    for (const setlistId of new Set(items.map((item) => item.setlistId))) await announceSetChanged(setlistId);
  }

  private async tellAskers(user: AuthenticatedUser, row: Row, kind: "SONG_REQUEST_FULFILLED" | "SONG_REQUEST_REFUSED"): Promise<void> {
    const askers = [...new Set([row.requestedByUserId, ...row.votes.map((vote) => vote.userId)].filter((id): id is string => !!id))];
    const by = kind === "SONG_REQUEST_FULFILLED" && row.fulfilledBy ? row.fulfilledBy.displayName : await this.nameOf(user.id);
    const url = kind === "SONG_REQUEST_FULFILLED" && row.songVersionId ? `/library/${row.songVersionId}` : REQUESTS_PATH;
    await this.notifications.notify(
      askers.map((userId) => ({ userId, kind, data: { by, song: songName(row), for: forName(row) }, url, ...(row.teamId && { teamId: row.teamId }) })),
      user.id,
    );
  }

  /** Who reviews a team's or an organisation's requests: its admins (a group without, its organisation's); an organisation's and its songbooks' editing teams' admins. */
  private async reviewersOf(target: Target): Promise<string[]> {
    if (target.kind === "team") return this.policy.teamAdminIds(target.id);
    const [admins, editors] = await Promise.all([
      this.prisma.client.organizationMembership.findMany({ where: { organizationId: target.id, role: "ADMIN" }, select: { userId: true } }),
      this.prisma.client.teamMembership.findMany({ where: { role: "ADMIN", team: { editedSongbooks: { some: { songbook: { ownerOrganizationId: target.id } } } } }, select: { userId: true } }),
    ]);
    return [...new Set([...admins, ...editors].map((row) => row.userId))];
  }

  private async nameOf(userId: string): Promise<string> {
    return (await this.prisma.client.user.findUnique({ where: { id: userId }, select: { displayName: true } }))?.displayName ?? "";
  }

  private view(user: AuthenticatedUser, row: Row, rights: Rights): SongRequestView {
    const match = MetadataMatchSchema.safeParse(row.match);
    return {
      id: row.id,
      for: row.team ? { kind: "team", id: row.team.id, name: row.team.name } : { kind: "organization", id: row.organization!.id, name: row.organization!.name },
      songbook: row.organization?.defaultSongbook ?? null,
      title: row.title,
      artist: row.artist,
      match: match.success ? match.data : null,
      link: row.link,
      note: row.note,
      status: row.status,
      requestedBy: row.requestedBy,
      createdAt: row.createdAt.toISOString(),
      votes: row.votes.length,
      voted: row.votes.some((vote) => vote.userId === user.id),
      mine: row.requestedByUserId === user.id,
      song: row.songVersion ? { id: row.songVersion.id, title: row.songVersion.title } : null,
      fulfilledBy: row.fulfilledBy,
      reviewedBy: row.reviewedBy,
      declineReason: row.declineReason,
      reviewNote: row.reviewNote,
      sets: row.setItems.map((item) => ({ id: item.setlist.id, name: item.setlist.name, eventDate: item.setlist.eventDate ? item.setlist.eventDate.toISOString().slice(0, 10) : null })),
      canFulfil: rights.fulfil && row.status === "OPEN",
      canReview: rights.review && (row.status === "OPEN" || row.status === "FULFILLED"),
      canWithdraw: (row.requestedByUserId === user.id && row.status === "OPEN") || rights.review,
    };
  }
}

function targetOf(row: { teamId: string | null; organizationId: string | null }): Target {
  return row.teamId ? { kind: "team", id: row.teamId } : { kind: "organization", id: row.organizationId! };
}

function keyOf(row: { teamId: string | null; organizationId: string | null }): string {
  const target = targetOf(row);
  return `${target.kind}:${target.id}`;
}

const songName = (row: { title: string; artist: string | null }) => (row.artist ? `${row.title} (${row.artist})` : row.title);
const forName = (row: Row) => row.team?.name ?? row.organization?.name ?? "";

/** The same song: one of the providers' IDs in common, else the same title and artist as typed (or no artist for both). */
function sameSong(a: { title: string; artist: string | null; match: unknown }, b: { title: string; artist?: string | null | undefined; match?: MetadataMatch | null | undefined }): boolean {
  const sources = (value: unknown) => {
    const match = MetadataMatchSchema.safeParse(value);
    return match.success ? match.data.sources.map((source) => `${source.provider}:${source.id}`) : [];
  };
  const theirs = new Set(sources(a.match));
  if (b.match?.sources.some((source) => theirs.has(`${source.provider}:${source.id}`))) return true;
  return fold(a.title) === fold(b.title) && fold(a.artist ?? "") === fold(b.artist ?? "");
}

import { ConflictException, ForbiddenException, Injectable } from "@nestjs/common";
import type { SetlistItemRequest } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SetlistAccessService } from "./setlist-access.service.js";

type SetNamed = { id: string; ownerTeamId: string | null; ownerOrganizationId?: string | null };

/**
 * Songs asked for in a set (issue #621): someone planning it - a host in the
 * running order - who can't find a song asks for it, and the set's music
 * leaders (those who edit it, in a team that uses Songverse) are told; they
 * put the song in its place or decline it, and who asked is told either way.
 * The set's organisation may limit how many one set takes
 * (`Organization.songRequestsPerSet`, every request on the set counted).
 */
@Injectable()
export class SongRequests {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sets: SetlistAccessService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Counts one more request on the set, refused past its organisation's limit (none: no limit); in the transaction that adds it. */
  async count(tx: Prisma.TransactionClient, set: SetNamed, limit: number | null): Promise<void> {
    const counted = await tx.setlist.updateMany({
      where: { id: set.id, ...(limit !== null && { songRequestCount: { lt: limit } }) },
      data: { songRequestCount: { increment: 1 } },
    });
    if (counted.count === 0) {
      if (limit === 0) throw new ForbiddenException("This organisation doesn't take song requests");
      throw new ConflictException({ code: "SONG_REQUEST_LIMIT", message: `This set takes ${limit} song request${limit === 1 ? "" : "s"} at most`, limit });
    }
  }

  /** The set's organisation's limit: its team's organisation, or its dates' teams'. */
  async limitOf(set: SetNamed): Promise<number | null> {
    // An organisation's set (issue #1037): its own.
    if (set.ownerOrganizationId) return (await this.prisma.client.organization.findUnique({ where: { id: set.ownerOrganizationId }, select: { songRequestsPerSet: true } }))?.songRequestsPerSet ?? null;
    const teamIds = set.ownerTeamId ? [set.ownerTeamId] : (await this.sets.datesOf(set.id)).map((date) => date.teamId);
    if (teamIds.length === 0) return null;
    const team = await this.prisma.client.team.findFirst({ where: { id: { in: teamIds }, organizationId: { not: null } }, select: { organization: { select: { songRequestsPerSet: true } } } });
    return team?.organization?.songRequestsPerSet ?? null;
  }

  /** Tells the set's music leaders: who edits it in a team that uses Songverse, else everyone who edits it. */
  async told(user: AuthenticatedUser, set: SetNamed, request: SetlistItemRequest): Promise<void> {
    const editors = (await this.sets.editorsOf(set.id)).filter((id) => id !== user.id);
    if (editors.length === 0) return;
    const musicians = await this.prisma.client.teamMembership.findMany({ where: { userId: { in: editors }, team: { usesSongverse: true } }, select: { userId: true } });
    const leaders = musicians.length > 0 ? [...new Set(musicians.map((row) => row.userId))] : editors;
    const [by, name] = await Promise.all([this.nameOf(user.id), this.setName(set.id)]);
    await this.notifications.notify(leaders.map((userId) => ({ userId, kind: "SONG_REQUESTED" as const, data: { by, song: songName(request), set: name }, url: `/sets/${set.id}` })));
  }

  /** Tells who asked how it was answered: the song added, or declined with a note. */
  async answered(user: AuthenticatedUser, set: SetNamed, requestedBy: string | null, request: SetlistItemRequest, added: boolean, note?: string): Promise<void> {
    if (!requestedBy || requestedBy === user.id) return;
    const [by, name] = await Promise.all([this.nameOf(user.id), this.setName(set.id)]);
    await this.notifications.notify([
      {
        userId: requestedBy,
        kind: added ? ("SONG_REQUEST_ADDED" as const) : ("SONG_REQUEST_DECLINED" as const),
        data: { by, song: songName(request), set: name, note: note ?? "" },
        url: `/sets/${set.id}`,
      },
    ]);
  }

  /** What a set is called in a notification: its name, else its date. */
  private async setName(setlistId: string): Promise<string> {
    const set = await this.prisma.client.setlist.findUnique({ where: { id: setlistId }, select: { name: true, eventDate: true } });
    return set?.name || (set?.eventDate ? set.eventDate.toISOString().slice(0, 10) : "");
  }

  private async nameOf(userId: string): Promise<string> {
    return (await this.prisma.client.user.findUnique({ where: { id: userId }, select: { displayName: true } }))?.displayName ?? "";
  }
}

const songName = (request: SetlistItemRequest) => (request.artist ? `${request.title} (${request.artist})` : request.title);

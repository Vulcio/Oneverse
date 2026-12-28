import { randomBytes } from "node:crypto";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PeopleService, shareTargetColumn, type ShareTarget } from "../people/people.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { announceSetChanged } from "./set-announce.js";
import { SetlistAccessService } from "./setlist-access.service.js";
import { summarize } from "./setlists.service.js";

/**
 * Sharing a set by link. Its editors (the owner, or a team set's admins) can
 * turn on one link per set; anyone signed in who opens it joins as a guest:
 * they can open the set and read every song in it, and keep private notes,
 * but not change it. Resetting the link stops the old one from working;
 * guests who already joined stay until removed or they leave. They also share
 * it by name (issue #921) with a person, a team or an organisation, to view
 * or to edit.
 */
@Injectable()
export class SetlistSharingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sets: SetlistAccessService,
    private readonly notifications: NotificationsService,
    private readonly people: PeopleService,
  ) {}

  async sharing(user: AuthenticatedUser, setlistId: string) {
    await this.sets.findShareable(user, setlistId);
    const [link, guests, shares] = await Promise.all([
      this.prisma.client.setlistShareLink.findUnique({ where: { setlistId }, select: { token: true, createdAt: true } }),
      this.prisma.client.setlistGuest.findMany({
        where: { setlistId },
        orderBy: { joinedAt: "asc" },
        select: { joinedAt: true, user: { select: { id: true, displayName: true, avatarUrl: true } } },
      }),
      this.prisma.client.setlistShare.findMany({
        where: { setlistId },
        orderBy: { createdAt: "asc" },
        select: { canEdit: true, user: { select: { id: true, displayName: true, avatarUrl: true } }, team: { select: { id: true, name: true } }, organization: { select: { id: true, name: true } } },
      }),
    ]);
    return {
      link,
      shares,
      guests: guests.map(({ joinedAt, user: guest }) => ({
        userId: guest.id,
        displayName: guest.displayName,
        avatarUrl: guest.avatarUrl,
        joinedAt,
      })),
    };
  }

  /** Shares it by name (issue #921), or changes what they may do; a person is told when it's shared, and when they can edit it now. */
  async share(user: AuthenticatedUser, setlistId: string, to: ShareTarget, canEdit: boolean) {
    const set = await this.sets.findShareable(user, setlistId);
    if ((to.kind === "user" && to.id === set.ownerUserId) || (to.kind === "team" && to.id === set.ownerTeamId) || (to.kind === "organization" && to.id === set.ownerOrganizationId)) throw new BadRequestException("It's already theirs");
    await this.people.assertMayShareWith(user, to, canEdit);
    const where =
      to.kind === "user" ? { setlistId_userId: { setlistId, userId: to.id } } : to.kind === "team" ? { setlistId_teamId: { setlistId, teamId: to.id } } : { setlistId_organizationId: { setlistId, organizationId: to.id } };
    const before = await this.prisma.client.setlistShare.findUnique({ where, select: { canEdit: true } });
    await this.prisma.client.setlistShare.upsert({ where, create: { setlistId, ...shareTargetColumn(to), canEdit, sharedById: user.id }, update: { canEdit } });
    if (to.kind === "user" && (!before || (canEdit && !before.canEdit))) await this.tellShared(user, setlistId, to.id, canEdit);
    await announceSetChanged(setlistId);
    return this.sharing(user, setlistId);
  }

  async unshare(user: AuthenticatedUser, setlistId: string, to: ShareTarget) {
    await this.sets.findShareable(user, setlistId);
    await this.prisma.client.setlistShare.deleteMany({ where: { setlistId, ...shareTargetColumn(to) } });
    await announceSetChanged(setlistId);
    return this.sharing(user, setlistId);
  }

  private async tellShared(user: AuthenticatedUser, setlistId: string, userId: string, canEdit: boolean) {
    const [set, by] = await Promise.all([
      this.prisma.client.setlist.findUniqueOrThrow({ where: { id: setlistId }, select: { name: true, eventDate: true } }),
      this.prisma.client.user.findUnique({ where: { id: user.id }, select: { displayName: true } }),
    ]);
    const date = set.eventDate?.toISOString().slice(0, 10);
    await this.notifications.notify([{ userId, kind: "SET_SHARED", data: { by: by?.displayName ?? "", set: set.name ?? "", ...(date && { date }), canEdit }, url: `/sets/${setlistId}` }]);
  }

  /** Turns the link on, or replaces it with a new one (the old one stops working). */
  async resetLink(user: AuthenticatedUser, setlistId: string) {
    await this.sets.findShareable(user, setlistId);
    const token = randomBytes(18).toString("base64url");
    await this.prisma.client.setlistShareLink.upsert({
      where: { setlistId },
      create: { setlistId, token },
      update: { token, createdAt: new Date() },
    });
    return this.sharing(user, setlistId);
  }

  async removeLink(user: AuthenticatedUser, setlistId: string) {
    await this.sets.findShareable(user, setlistId);
    await this.prisma.client.setlistShareLink.deleteMany({ where: { setlistId } });
    return this.sharing(user, setlistId);
  }

  async removeGuest(user: AuthenticatedUser, setlistId: string, guestUserId: string) {
    await this.sets.findShareable(user, setlistId);
    await this.prisma.client.setlistGuest.deleteMany({ where: { setlistId, userId: guestUserId } });
    return this.sharing(user, setlistId);
  }

  async leave(user: AuthenticatedUser, setlistId: string): Promise<void> {
    const where = { setlistId, userId: user.id };
    const [guest, share] = await this.prisma.client.$transaction([this.prisma.client.setlistGuest.deleteMany({ where }), this.prisma.client.setlistShare.deleteMany({ where })]);
    if (guest.count + share.count === 0) throw new NotFoundException("You're not a guest of this set");
  }

  /** What the link leads to, shown before signing in to accept it. */
  async preview(token: string) {
    const link = await this.prisma.client.setlistShareLink.findUnique({
      where: { token },
      select: {
        setlist: {
          include: {
            ownerTeam: { select: { name: true } },
            ownerUser: { select: { displayName: true } },
            eventDates: { select: { id: true }, take: 1 },
            _count: { select: { items: true } },
          },
        },
      },
    });
    if (!link) throw new NotFoundException("This link doesn't work any more. Ask for a new one.");
    const { name, eventDate, teamName, ownerName, fromEvent } = summarize(link.setlist);
    return { name, eventDate, teamName, ownerName, fromEvent, itemCount: link.setlist._count.items };
  }

  /** Joins the set as a guest - or, for someone who can already open it, just says where it is. */
  async join(user: AuthenticatedUser, token: string): Promise<{ setlistId: string }> {
    const link = await this.prisma.client.setlistShareLink.findUnique({
      where: { token },
      select: { setlist: { select: { id: true, name: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } } },
    });
    if (!link) throw new NotFoundException("This link doesn't work any more. Ask for a new one.");
    const { setlist } = link;
    const access = await this.sets.access(user, setlist);
    if (!access.canView) {
      const already = await this.prisma.client.setlistGuest.count({ where: { setlistId: setlist.id, userId: user.id } });
      await this.prisma.client.setlistGuest.upsert({
        where: { setlistId_userId: { setlistId: setlist.id, userId: user.id } },
        create: { setlistId: setlist.id, userId: user.id },
        update: {},
      });
      if (!already) await this.tellJoined(setlist, user.id);
    }
    return { setlistId: setlist.id };
  }

  /** Its owner - a team set's admins - told who joined it (issue #149). */
  private async tellJoined(setlist: { id: string; name: string | null; ownerUserId: string | null; ownerTeamId: string | null; ownerOrganizationId: string | null }, guestId: string) {
    const owners = setlist.ownerTeamId
      ? (await this.prisma.client.teamMembership.findMany({ where: { teamId: setlist.ownerTeamId, role: "ADMIN" }, select: { userId: true } })).map((row) => row.userId)
      : setlist.ownerOrganizationId
        ? // An organisation's set (issue #1037): the admins of the teams that change it.
          (await this.prisma.client.teamMembership.findMany({ where: { team: { editedSetlists: { some: { setlistId: setlist.id } } }, role: "ADMIN" }, select: { userId: true } })).map((row) => row.userId)
        : setlist.ownerUserId
        ? [setlist.ownerUserId]
        : [];
    const guest = await this.prisma.client.user.findUnique({ where: { id: guestId }, select: { displayName: true } });
    await this.notifications.notify(owners.map((userId) => ({ userId, kind: "SET_JOINED" as const, data: { by: guest?.displayName ?? "", set: setlist.name ?? "" }, url: `/sets/${setlist.id}` })), guestId);
  }
}

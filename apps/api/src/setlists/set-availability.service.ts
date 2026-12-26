import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { LEAD, setLeaders, setLeadingKeys, withAsks, type SetAvailability } from "@oneverse/core";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { AvailabilityService } from "../team-events/availability.service.js";
import { offerWaits } from "../team-events/signups.js";
import { dateText, partList, partsOf } from "../team-events/team-events.service.js";
import { SetlistAccessService } from "./setlist-access.service.js";

/**
 * Who can play on the date a set was made for (issue #520): the team's
 * answers, the parts each would like to play, and the date's line-up, for
 * those who can edit the set - the team's admins and the date's leaders
 * (issue #605). Notes stay the admins'.
 */
@Injectable()
export class SetAvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sets: SetlistAccessService,
    private readonly policy: AccessPolicyService,
    private readonly availability: AvailabilityService,
  ) {}

  async forSet(user: AuthenticatedUser, setlistId: string): Promise<SetAvailability> {
    const { set, access } = await this.sets.findViewable(user, setlistId);
    if (!access.canEdit || access.byShare) throw new ForbiddenException("Only those who can edit the set see who can play");
    // An organisation's date has one set for all its groups (issue #578): who can play in the
    // group one is an admin of, else in the group that owns the set.
    const rows = await this.prisma.client.teamEventDate.findMany({
      where: { setlistId },
      select: { eventId: true, date: true, title: true, asks: true, leaders: true, event: { select: { teamId: true, title: true, parts: true, leaders: true, required: true, team: { select: { name: true } } } } },
    });
    const adminOf = rows.length > 1 ? await this.prisma.client.teamMembership.findMany({ where: { userId: user.id, role: "ADMIN", teamId: { in: rows.map((r) => r.event.teamId) } }, select: { teamId: true } }) : [];
    const row = rows.find((r) => adminOf.some((m) => m.teamId === r.event.teamId)) ?? rows.find((r) => r.event.teamId === set.ownerTeamId) ?? rows[0];
    if (!row || !set.ownerTeamId) throw new NotFoundException("The set wasn't made for a date of the team's calendar");
    const date = dateText(row.date);
    const teamId = row.event.teamId;
    const [members, lineup] = await Promise.all([
      this.availability.answersFor(teamId, row.eventId, date, user.id),
      this.prisma.client.teamEventAssignment.findMany({
        where: { eventId: row.eventId, date: row.date },
        select: { id: true, userId: true, guestName: true, partKey: true, status: true, assignedByUserId: true, user: { select: { displayName: true } } },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    const isAdmin = await this.policy.runsTeam(user, teamId);
    const asks = partList(row.asks);
    const places = lineup.map((place) => ({ id: place.id, userId: place.userId, displayName: place.user?.displayName ?? place.guestName ?? "", partKey: place.partKey, status: place.status }));
    return {
      teamId,
      teamName: row.event.team.name,
      eventId: row.eventId,
      date,
      title: row.title || row.event.title,
      // With what the date asks for besides (issue #549).
      parts: withAsks(partsOf({ ...row.event, dates: [row] }, date), []),
      asks,
      // The team's admins and the date's leaders (issue #605) ask for its positions.
      canAsk: isAdmin || lineup.some((place) => place.userId === user.id && place.partKey === LEAD && place.status !== "DECLINED" && !offerWaits(place)),
      // They choose its leaders on the set's page (issue #627).
      canPlace: isAdmin,
      // Their notes, and the other teams they're on, are for the team's admins.
      members: isAdmin ? members : members.map((member) => ({ ...member, note: null, clash: undefined })),
      lineup: places,
      leaders: setLeaders(places, setLeadingKeys(partsOf({ ...row.event, dates: [row] }, date))),
      leadingParts: setLeadingKeys(partsOf({ ...row.event, dates: [row] }, date)),
    };
  }
}

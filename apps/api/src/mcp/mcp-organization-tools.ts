import { Injectable } from "@nestjs/common";
import { z } from "zod";
import { CreateGroupSchema, CreateOrganizationEventSchema, eventDatePath, UpdateOrganizationEventSchema } from "@oneverse/core";
import type { McpServer } from "@modelcontextprotocol/server";
import { planiverseUrl, songverseUrl } from "../common/utils/web-apps.js";
import { LocationsService } from "../locations/locations.service.js";
import { GroupsService } from "../organizations/groups.service.js";
import { OrganizationEventsService } from "../organizations/organization-events.service.js";
import { OrganizationsService } from "../organizations/organizations.service.js";
import { AGENT_WRITE_SCOPE } from "../auth/oauth-clients.js";
import type { AgentCaller } from "./mcp-tools.js";
import { DAY_MS, dateText, id, isoDate, partList, toolMaker, WRITES } from "./tool-kit.js";

const organizationId = id("The organisation's id, from whoami");

/** The groups an organisation's event needs, each with the parts it asks of it. */
const needList = z
  .array(
    z.strictObject({
      teamId: id("One of the organisation's groups, from get_organization"),
      parts: partList.optional().describe("The parts it asks of this group besides its leaders: instruments, the group's positions or names, with how many"),
      leaders: z.number().int().min(0).max(10).optional().describe("How many lead this group on each date; 1 when left out"),
      callMinutes: z.number().int().min(1).max(600).optional().describe("Minutes before the start this group is to be there"),
      editsSet: z.boolean().optional().describe("Whether this group edits each date's set; left out, a group that uses Songverse does"),
    }),
  )
  .min(1)
  .max(30);

/** create_organization_event's fields, all optional for update_organization_event. */
const eventFields = {
  title: z.string().trim().min(1).max(120).describe("Sunday service, Christmas concert"),
  date: dateText("date").describe("Its first date, YYYY-MM-DD"),
  startTime: z.string().trim().describe("HH:MM, in timeZone"),
  timeZone: z.string().trim().describe("An IANA time zone, like Europe/Paris: ask the person if you don't know it"),
  durationMinutes: z.number().int().min(5).max(14 * 24 * 60).describe("90 when left out"),
  place: z.string().trim().max(200).describe("Where, in words; filled from the location when left out"),
  locationId: id("One of the organisation's locations, from get_organization"),
  note: z.string().trim().max(1000),
  repeatEveryWeeks: z.number().int().min(1).max(52).describe("Repeats every n weeks on the first date's weekday; left out, a one-off"),
  repeatUntil: dateText("repeatUntil").describe("Its last date (included); left out, it goes on"),
  hostUserId: id("Who's in charge of it: one of the organisation's members, from get_organization"),
  withSet: z.boolean().describe("Whether each date has a set, one for all its groups; true when left out"),
  needs: needList.describe("The groups it needs: each gets the event on its calendar, with its own line-up"),
};

/**
 * An organisation's tools (issue #957): what it is, its calendar, and - for
 * its admins and an event's host - its events, the dates of which every
 * group it needs keeps on its own calendar, and its groups. Each calls the
 * service its route calls; those services check the person's role in the
 * organisation themselves (no route guard to repeat here), and hide the
 * groups they may not see. A group's line-up for one of these dates is the
 * group's: get_date_answers and assign_part with the group's event
 * (teamEventId).
 */
@Injectable()
export class McpOrganizationTools {
  constructor(
    private readonly organizations: OrganizationsService,
    private readonly events: OrganizationEventsService,
    private readonly groups: GroupsService,
    private readonly locations: LocationsService,
  ) {}

  register(server: McpServer, { user, scopes }: AgentCaller): void {
    const tool = toolMaker(server);
    const planner = planiverseUrl() ?? songverseUrl();
    const organizationUrl = (id: string) => `${planner}/organizations/${id}`;

    /** An event as its tools give it: its groups' dates open from the group's event. */
    const eventAnswer = (event: Awaited<ReturnType<OrganizationEventsService["create"]>>) => ({
      ...(event as Record<string, unknown>),
      url: `${organizationUrl(event.organizationId)}/events`,
    });

    tool(
      "get_organization",
      "Get an organisation",
      "One of the person's organisations: its groups (teams, under one another by parentId) with their positions, its members with their role, its locations with their rooms, and its event types. The ids to plan its events with.",
      z.strictObject({ organizationId }),
      async ({ organizationId }) => {
        const organization = await this.organizations.findOne(user, organizationId);
        const [members, locations, eventTypes] = await Promise.all([
          this.organizations.members(user, organizationId),
          this.locations.list(user, { organizationId }),
          this.events.eventTypes(user, organizationId),
        ]);
        return {
          id: organization.id,
          name: organization.name,
          description: organization.description,
          role: organization.currentUserRole,
          city: organization.city,
          website: organization.website,
          groups: organization.teams.map((team) => ({ id: team.id, name: team.name, parentId: team.parentId, mine: team.mine, memberCount: team.memberCount, usesSongverse: team.usesSongverse, usesPlan: team.usesPlan, positions: team.positions })),
          members: members.map((member) => ({ userId: member.userId, name: member.displayName, role: member.role })),
          locations: locations.map((location) => ({ id: location.id, name: location.name, address: location.address, timeZone: location.timeZone, rooms: location.rooms.map((room) => ({ id: room.id, name: room.name })) })),
          eventTypes,
          url: organizationUrl(organization.id),
        };
      },
    );

    tool(
      "get_organization_calendar",
      "Get an organisation's calendar",
      "An organisation's events' dates between two days, each with every group it needs: the group's event (teamEventId, for get_event_date, get_date_answers and assign_part), its set, who's on its line-up and - for its admins and the event's host - how its parts are covered.",
      z.strictObject({
        organizationId,
        from: dateText("from").optional().describe("The first day, YYYY-MM-DD; defaults to today"),
        to: dateText("to").optional().describe("The last day, YYYY-MM-DD; defaults to 31 days after from, at most a year after it"),
      }),
      async ({ organizationId, from, to }) => {
        const start = from ?? isoDate(new Date());
        const latest = isoDate(new Date(Date.parse(`${start}T00:00:00Z`) + 366 * DAY_MS));
        const end = to ? (to > latest ? latest : to) : isoDate(new Date(Date.parse(`${start}T00:00:00Z`) + 31 * DAY_MS));
        const dates = await this.events.dates(user, organizationId, start, end);
        return {
          from: start,
          to: end,
          dates: dates.map(({ groups, ...date }) => ({
            ...date,
            groups: (groups as { teamEventId: string }[]).map((group) => ({ ...group, url: `${planner}${eventDatePath(group.teamEventId, date.date)}` })),
          })),
          url: `${organizationUrl(organizationId)}/events`,
        };
      },
    );

    if (!scopes.includes(AGENT_WRITE_SCOPE)) return;

    tool(
      "create_organization_event",
      "Create an organisation's event",
      "For the organisation's admins: an event for several of its groups at once - a service, a concert - one-off or repeating, with who's in charge (its host) and what it asks of each group. Each group gets it on its calendar with its own line-up; each date has one set for all of them.",
      z.strictObject({
        organizationId,
        ...eventFields,
        durationMinutes: eventFields.durationMinutes.optional(),
        place: eventFields.place.optional(),
        locationId: eventFields.locationId.optional(),
        note: eventFields.note.optional(),
        repeatEveryWeeks: eventFields.repeatEveryWeeks.optional(),
        repeatUntil: eventFields.repeatUntil.optional(),
        hostUserId: eventFields.hostUserId.optional().describe("Who's in charge of it, one of the organisation's members (get_organization); left out, the person"),
        withSet: eventFields.withSet.optional(),
      }),
      async ({ organizationId, repeatEveryWeeks, repeatUntil, hostUserId, ...rest }) => {
        const dto = CreateOrganizationEventSchema.parse({ ...rest, hostUserId: hostUserId ?? user.id, ...(repeatEveryWeeks && { repeat: { everyWeeks: repeatEveryWeeks, ...(repeatUntil && { until: repeatUntil }) } }) });
        return eventAnswer(await this.events.create(user, organizationId, dto));
      },
      WRITES,
    );

    tool(
      "update_organization_event",
      "Change an organisation's event",
      "For the organisation's admins and the event's host: changes an event and its coming dates for every group - title, time, length, place, note, how it repeats, its host (admins only), the groups it needs. Only what's given changes; needs replaces them all, so give every group it keeps.",
      z.strictObject({
        organizationId,
        eventId: id("The organisation's event, from get_organization_calendar (eventId)"),
        title: eventFields.title.optional(),
        date: eventFields.date.optional().describe("Its new first date"),
        startTime: eventFields.startTime.optional(),
        timeZone: eventFields.timeZone.optional(),
        durationMinutes: eventFields.durationMinutes.optional(),
        place: eventFields.place.optional().describe("Empty clears it"),
        locationId: eventFields.locationId.nullable().optional().describe("null: no location"),
        note: eventFields.note.optional().describe("Empty clears it"),
        repeatEveryWeeks: eventFields.repeatEveryWeeks.nullable().optional().describe("null makes it a one-off"),
        repeatUntil: eventFields.repeatUntil.nullable().optional().describe("With repeatEveryWeeks: its last date; null, it goes on"),
        hostUserId: eventFields.hostUserId.optional(),
        withSet: eventFields.withSet.optional().describe("false: its coming empty sets go (sets with songs stay)"),
        needs: eventFields.needs.optional(),
      }),
      async ({ organizationId, eventId, repeatEveryWeeks, repeatUntil, ...rest }) => {
        const repeat = repeatEveryWeeks === null ? null : repeatEveryWeeks !== undefined ? { everyWeeks: repeatEveryWeeks, ...(repeatUntil && { until: repeatUntil }) } : undefined;
        const dto = UpdateOrganizationEventSchema.parse({ ...rest, ...(repeat !== undefined && { repeat }) });
        return eventAnswer(await this.events.update(user, organizationId, eventId, dto));
      },
      WRITES,
    );

    tool(
      "change_organization_event_date",
      "Cancel or move one date of an organisation's event",
      "For the organisation's admins and the event's host: one date of its event, for every group at once - cancelled (or back), or moved to another day with its answers, line-ups and set. Its other dates stay.",
      z.strictObject({
        organizationId,
        eventId: id("The organisation's event, from get_organization_calendar (eventId)"),
        date: dateText("date").describe("The date, YYYY-MM-DD"),
        cancelled: z.boolean().optional().describe("true cancels it, false brings it back"),
        moveTo: dateText("moveTo").optional().describe("Another day for it, YYYY-MM-DD"),
      }),
      async ({ organizationId, eventId, date, cancelled, moveTo }) => {
        if (cancelled === undefined && !moveTo) return { changed: false, note: "Give cancelled or moveTo" };
        if (cancelled !== undefined) await this.events.updateDate(user, organizationId, eventId, date, cancelled);
        if (moveTo) await this.events.moveDate(user, organizationId, eventId, date, moveTo);
        return { eventId, date: moveTo ?? date, cancelled, url: `${organizationUrl(organizationId)}/events` };
      },
      { ...WRITES, idempotentHint: true },
    );

    tool(
      "create_group",
      "Create a group",
      "For the organisation's admins, or a group's admins under their own group: a new group (a team) in the organisation - the worship team, Welcome, Kids. One that only plans owns no songs; usesSongverse gives it its own songs and songbooks.",
      z.strictObject({
        organizationId,
        name: z.string().trim().min(2).max(100),
        description: z.string().trim().max(500).optional(),
        usesSongverse: z.boolean().optional().describe("Its own songs, songbooks and arrangements; left out, it only plans"),
        parentId: id("The group it's under, from get_organization").optional(),
        adminUserId: id("Its first admin, one of the organisation's members; left out, the organisation's admins run it").optional(),
      }),
      async ({ organizationId, ...rest }) => {
        const group = (await this.groups.create(user, organizationId, CreateGroupSchema.parse(rest))) as { id: string } & Record<string, unknown>;
        return { ...group, url: `${planner}/teams/${group.id}` };
      },
      WRITES,
    );
  }
}

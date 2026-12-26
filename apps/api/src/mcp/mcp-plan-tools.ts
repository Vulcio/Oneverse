import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { AnswerEventDateSchema, AssignPartSchema, AVAILABILITY_ANSWERS, CreateAwaySchema, CreateTeamEventSchema, eventDatePath, INSTRUMENTS, RespondAssignmentSchema, UpdateTeamEventDateSchema, UpdateTeamEventSchema, VolunteerSchema } from "@oneverse/core";
import type { McpServer } from "@modelcontextprotocol/server";
import { PrismaService } from "../prisma/prisma.service.js";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { planiverseUrl, songverseUrl } from "../common/utils/web-apps.js";
import { AvailabilityService } from "../team-events/availability.service.js";
import { LineupService } from "../team-events/lineup.service.js";
import { TeamEventsService } from "../team-events/team-events.service.js";
import { AGENT_WRITE_SCOPE } from "../auth/oauth-clients.js";
import type { AgentCaller } from "./mcp-tools.js";
import { DAY_MS, REMOVES, WRITES, dateText, isoDate, toolMaker } from "./tool-kit.js";

const id = (what: string) => z.string().trim().min(1).max(100).describe(what);
const eventDate = {
  eventId: id("The event's id, from get_calendar"),
  date: dateText("date").describe("The date, YYYY-MM-DD"),
};
const partList = z
  .array(
    z.strictObject({
      part: z.string().trim().min(1).max(64).optional().describe(`An instrument (${INSTRUMENTS.join(", ")}) or one of the team's own instruments, by its key`),
      position: z.string().trim().min(1).max(64).optional().describe("One of the team's positions, by its id"),
      name: z.string().trim().min(1).max(60).optional().describe("Or any name: Sound, Welcome"),
      count: z.number().int().min(1).max(20).describe("How many people"),
    }),
  )
  .max(30);

/**
 * Oneverse Plan's tools (issue #751, step 4): a team's calendar as its
 * people use it - answering a date, accepting a place on its line-up, days
 * away, taking an open place - and, for those who run the team, its events,
 * one date's changes and the line-up. Each calls the services the routes
 * call, after the checks the routes' guards make (TeamMemberGuard,
 * TeamAdminGuard), which those services take as done. An organisation's
 * event changes only through the organisation, as in the app: its groups'
 * services refuse the rest.
 */
@Injectable()
export class McpPlanTools {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly availability: AvailabilityService,
    private readonly lineup: LineupService,
    private readonly events: TeamEventsService,
  ) {}

  register(server: McpServer, { user, scopes }: AgentCaller): void {
    const tool = toolMaker(server);
    const planner = planiverseUrl() ?? songverseUrl();
    const dateUrl = (eventId: string, date: string) => `${planner}${eventDatePath(eventId, date)}`;

    /** The team an event is a date of. */
    const teamOf = async (eventId: string): Promise<string> => {
      const event = await this.prisma.client.teamEvent.findUnique({ where: { id: eventId }, select: { teamId: true } });
      if (!event) throw new NotFoundException("No such event");
      return event.teamId;
    };
    /** What TeamMemberGuard checks. */
    const asMember = async (eventId: string): Promise<string> => {
      const teamId = await teamOf(eventId);
      if (!user.isGlobalAdmin && (await this.access.teamRole(user.id, teamId)) === null) throw new ForbiddenException("Not a member of this team");
      return teamId;
    };
    /** What TeamAdminGuard checks: the team's admins, its organisation's, the server's. */
    const asRunner = async (teamId: string): Promise<string> => {
      if (!(await this.access.runsTeam(user, teamId))) throw new ForbiddenException("Team admin role required");
      return teamId;
    };
    /** A date as get_event_date gives it, after a change; only where it is when the person can't open its page (they run the team from outside it). */
    const dateAnswer = async (eventId: string, date: string): Promise<Record<string, unknown>> => {
      try {
        return { ...((await this.availability.myDate(user.id, eventId, date)) as Record<string, unknown>), url: dateUrl(eventId, date) };
      } catch (error) {
        if (error instanceof NotFoundException) return { eventId, date, url: dateUrl(eventId, date) };
        throw error;
      }
    };

    tool(
      "list_open_places",
      "List open places",
      "Places on the person's teams' line-ups (and their organisations' groups') that they may put themselves on, with places left: take one with take_open_place.",
      z.strictObject({
        from: dateText("from").optional().describe("The first day, YYYY-MM-DD; defaults to today"),
        to: dateText("to").optional().describe("The last day, YYYY-MM-DD; defaults to 60 days after from"),
      }),
      async ({ from, to }) => {
        const start = from ?? isoDate(new Date());
        const end = to ?? isoDate(new Date(Date.parse(`${start}T00:00:00Z`) + 60 * DAY_MS));
        return { from: start, to: end, places: await this.lineup.openPlaces(user.id, start, end) };
      },
    );

    tool(
      "get_date_answers",
      "Get a date's answers",
      "For those who run the team: every member's answer for one date (Available, If needed, Not available, away), their notes, the parts they'd like, and what they play - to fill its line-up with assign_part.",
      z.strictObject(eventDate),
      async ({ eventId, date }) => {
        const teamId = await asRunner(await teamOf(eventId));
        return { eventId, date, members: await this.availability.answersFor(teamId, eventId, date, user.id), url: dateUrl(eventId, date) };
      },
    );

    if (!scopes.includes(AGENT_WRITE_SCOPE)) return;

    tool(
      "answer_event_date",
      "Answer a date",
      "The person's answer for one date of their team's calendar: AVAILABLE, IF_NEEDED (free if asked) or UNAVAILABLE, with a note their team's admins see. Not available takes them off that date's line-up.",
      z.strictObject({
        ...eventDate,
        answer: z.enum(AVAILABILITY_ANSWERS),
        note: z.string().trim().max(300).optional().describe('"Can only play keys", "arriving late"; seen by the team\'s admins. Empty clears it'),
        wishes: z.array(z.string().trim().min(1).max(200)).max(20).optional().describe("The parts they'd like to play that date, by key (get_event_date's parts)"),
      }),
      async ({ eventId, date, ...rest }) => {
        const teamId = await asMember(eventId);
        await this.availability.answer(teamId, eventId, date, user.id, AnswerEventDateSchema.parse(rest));
        return dateAnswer(eventId, date);
      },
      { ...WRITES, idempotentHint: true },
    );

    tool(
      "respond_to_place",
      "Accept or decline a place",
      "The person accepts or declines the place they were given on a date's line-up (its id is in get_event_date's line-up), with a note for the team's admins.",
      z.strictObject({
        ...eventDate,
        assignmentId: id("The place's id, from get_event_date"),
        accept: z.boolean().describe("true accepts, false declines"),
        note: z.string().trim().max(300).optional(),
      }),
      async ({ eventId, date, assignmentId, accept, note }) => {
        // Not only members: a guest answers for their own place (the service checks it is theirs).
        const teamId = await teamOf(eventId);
        await this.lineup.respond(teamId, eventId, date, assignmentId, user.id, RespondAssignmentSchema.parse({ status: accept ? "ACCEPTED" : "DECLINED", ...(note !== undefined && { note }) }));
        return dateAnswer(eventId, date);
      },
      { ...WRITES, idempotentHint: true },
    );

    tool(
      "add_days_away",
      "Add days away",
      "Days the person is away, across all their teams: every date in them reads Not available unless they answer it.",
      z.strictObject({
        from: dateText("from").describe("The first day away, YYYY-MM-DD"),
        to: dateText("to").describe("The last day away, YYYY-MM-DD"),
        note: z.string().trim().max(300).optional().describe("Holidays, a trip"),
      }),
      async (args) => ({ ...(await this.availability.addAway(user.id, CreateAwaySchema.parse(args))) }),
      WRITES,
    );

    tool(
      "take_open_place",
      "Take an open place",
      "Puts the person on an open place (list_open_places): on the line-up at once, accepted.",
      z.strictObject({ ...eventDate, part: z.string().trim().min(1).max(80).describe("The place's part key, from list_open_places") }),
      async ({ eventId, date, part }) => {
        await this.lineup.volunteer(user.id, VolunteerSchema.parse({ teamId: await teamOf(eventId), eventId, date, part }));
        return dateAnswer(eventId, date);
      },
      WRITES,
    );

    tool(
      "create_event",
      "Create an event",
      "For those who run a team (whoami: role ADMIN): a new event on its calendar, one-off or repeating every few weeks, with the parts it needs. Its dates get a set when the team uses Songverse.",
      z.strictObject({
        teamId: id("The team, from whoami"),
        title: z.string().trim().min(1).max(120).describe("Sunday service, Rehearsal"),
        date: dateText("date").describe("Its first date, YYYY-MM-DD"),
        startTime: z.string().trim().describe("HH:MM, in timeZone"),
        timeZone: z.string().trim().describe("An IANA time zone, like Europe/Paris: ask the person if you don't know it"),
        durationMinutes: z.number().int().min(5).max(14 * 24 * 60).optional().describe("90 when left out"),
        callMinutes: z.number().int().min(1).max(600).optional().describe("Minutes before the start the team is to be there"),
        place: z.string().trim().max(200).optional(),
        note: z.string().trim().max(1000).optional(),
        repeatEveryWeeks: z.number().int().min(1).max(52).optional().describe("Repeats every n weeks on the first date's weekday; left out, a one-off"),
        repeatUntil: dateText("repeatUntil").optional().describe("Its last date (included); left out, it goes on"),
        leaders: z.number().int().min(0).max(10).optional().describe("How many lead the team on each date; 1 when left out"),
        parts: partList.optional().describe("The parts it needs besides its leaders: instruments, positions or names, with how many"),
        withSet: z.boolean().optional().describe("Whether its dates get a set; left out, if the team uses Songverse"),
      }),
      async ({ teamId, repeatEveryWeeks, repeatUntil, ...rest }) => {
        await asRunner(teamId);
        const dto = CreateTeamEventSchema.parse({ ...rest, ...(repeatEveryWeeks && { repeat: { everyWeeks: repeatEveryWeeks, ...(repeatUntil && { until: repeatUntil }) } }) });
        const event = (await this.events.create(teamId, user.id, dto)) as { id: string } & Record<string, unknown>;
        return { ...event, url: dateUrl(event.id, rest.date) };
      },
      WRITES,
    );

    tool(
      "update_event",
      "Change an event",
      "For those who run its team: changes an event and its coming dates - title, time, length, place, note, how it repeats, its parts. Only what's given changes. A group's part of an organisation's event changes only its parts and call time here; the rest is the organisation's.",
      z.strictObject({
        eventId: id("The event's id"),
        title: z.string().trim().min(1).max(120).optional(),
        date: dateText("date").optional().describe("Its new first date"),
        startTime: z.string().trim().optional().describe("HH:MM"),
        timeZone: z.string().trim().optional(),
        durationMinutes: z.number().int().min(5).max(14 * 24 * 60).optional(),
        callMinutes: z.number().int().min(1).max(600).nullable().optional().describe("null: no call time"),
        place: z.string().trim().max(200).optional().describe("Empty clears it"),
        note: z.string().trim().max(1000).optional().describe("Empty clears it"),
        repeatEveryWeeks: z.number().int().min(1).max(52).nullable().optional().describe("null makes it a one-off"),
        repeatUntil: dateText("repeatUntil").nullable().optional().describe("With repeatEveryWeeks: its last date; null, it goes on"),
        leaders: z.number().int().min(0).max(10).optional(),
        parts: partList.optional().describe("Replaces the parts it needs"),
      }),
      async ({ eventId, repeatEveryWeeks, repeatUntil, ...rest }) => {
        const teamId = await asRunner(await teamOf(eventId));
        const repeat = repeatEveryWeeks === null ? null : repeatEveryWeeks !== undefined ? { everyWeeks: repeatEveryWeeks, ...(repeatUntil && { until: repeatUntil }) } : undefined;
        const dto = UpdateTeamEventSchema.parse({ ...rest, ...(repeat !== undefined && { repeat }) });
        const event = (await this.events.update(teamId, eventId, dto, user.id)) as Record<string, unknown>;
        return { ...event };
      },
      WRITES,
    );

    tool(
      "change_event_date",
      "Change or cancel one date",
      "For those who run its team: one date of an event on its own - cancelled (or back), at another time, or under another title. The event's other dates stay.",
      z.strictObject({
        ...eventDate,
        cancelled: z.boolean().optional(),
        startTime: z.string().trim().nullable().optional().describe("HH:MM; null: the event's time"),
        title: z.string().trim().max(120).nullable().optional().describe("null: the event's title"),
      }),
      async ({ eventId, date, ...rest }) => {
        const teamId = await asRunner(await teamOf(eventId));
        await this.events.updateDate(teamId, eventId, date, UpdateTeamEventDateSchema.parse(rest), user.id);
        return dateAnswer(eventId, date);
      },
      { ...WRITES, idempotentHint: true },
    );

    tool(
      "assign_part",
      "Put someone on the line-up",
      "For those who run its team: puts a member (get_date_answers) on one of the date's parts. They're asked, and told, unless accepted is true. Someone on a team that clashes with this one that day (`clash` in get_date_answers) is refused: ask the person before trying again with anyway. Someone without an account comes by name and email.",
      z.strictObject({
        ...eventDate,
        part: z.string().trim().min(1).max(80).describe("The part's key, from get_event_date's parts (LEAD: leading the team)"),
        userId: id("The member, from get_date_answers").optional(),
        guestName: z.string().trim().min(1).max(80).optional().describe("Or someone without an account: their name, with guestEmail"),
        guestEmail: z.string().trim().max(320).optional(),
        accepted: z.boolean().optional().describe("Put them on without asking (they can still decline)"),
        anyway: z.boolean().optional().describe("Put them on though they're on a team that clashes that day"),
      }),
      async ({ eventId, date, ...rest }) => {
        const teamId = await asRunner(await teamOf(eventId));
        await this.lineup.assign(teamId, eventId, date, AssignPartSchema.parse(rest), user.id);
        return dateAnswer(eventId, date);
      },
      WRITES,
    );

    tool(
      "unassign_part",
      "Take someone off the line-up",
      "For those who run its team: takes one place off a date's line-up (its id from get_event_date). They're told.",
      z.strictObject({ ...eventDate, assignmentId: id("The place's id, from get_event_date") }),
      async ({ eventId, date, assignmentId }) => {
        const teamId = await asRunner(await teamOf(eventId));
        await this.lineup.unassign(teamId, eventId, date, assignmentId, user.id);
        return dateAnswer(eventId, date);
      },
      REMOVES,
    );
  }
}

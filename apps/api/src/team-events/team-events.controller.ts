import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { isCalendarDate } from "@oneverse/core";
import { BadRequestException } from "@nestjs/common";
import { CurrentUser } from "../common/decorators/current-user.decorator.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { TeamAdminGuard } from "../common/guards/team-admin.guard.js";
import { TeamMemberGuard } from "../common/guards/team-member.guard.js";
import { TeamReaderGuard } from "../common/guards/team-reader.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { AnswerEventDateDto, AssignPartDto, CreateAnswerRequestDto, RequestSwapDto, OfferSwitchDto, AnswerSwitchDto, RespondAssignmentDto, CreateTeamEventDto, CreateTeamEventTypeDto, TeamEventDatesQueryDto, UpdateTeamCalendarDto, UpdateTeamEventDateDto, MoveEventDateDto, SetTeamEventDateAsksDto, SetTeamEventDateTeamDto, UpdateTeamEventDto, UpdateTeamEventTypeDto } from "./dto/team-events.dto.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { AvailabilityService } from "./availability.service.js";
import { CalendarFeedService } from "./calendar-feed.service.js";
import { EventFilesService } from "./event-files.service.js";
import { EventTypesService } from "./event-types.service.js";
import { JoinsService } from "./joins.service.js";
import { SwitchesService } from "./switches.service.js";
import { LineupService } from "./lineup.service.js";
import { RemindersService } from "./reminders.service.js";
import { TeamEventsService } from "./team-events.service.js";

export function dateParam(date: string): string {
  if (!isCalendarDate(date)) throw new BadRequestException(["date must be a date, YYYY-MM-DD"]);
  return date;
}

/**
 * A team's calendar (issue #235): every member sees it; its admins manage
 * the events, change or cancel a date, and choose how far ahead the dates'
 * sets are made.
 */
@ApiTags("team calendar")
@ApiBearerAuth()
@Controller("teams/:teamId")
export class TeamEventsController {
  constructor(
    private readonly events: TeamEventsService,
    private readonly availability: AvailabilityService,
    private readonly reminders: RemindersService,
    private readonly switches: SwitchesService,
    private readonly lineup: LineupService,
    private readonly joins: JoinsService,
    private readonly files: EventFilesService,
    private readonly access: AccessPolicyService,
    private readonly feeds: CalendarFeedService,
    private readonly types: EventTypesService,
  ) {}

  /** The team's event types (issue #523): every member sees them; its admins keep them. */
  @Get("event-types")
  @UseGuards(TeamReaderGuard)
  listTypes(@Param("teamId") teamId: string) {
    return this.types.list(teamId);
  }

  @Post("event-types")
  @UseGuards(TeamAdminGuard)
  createType(@Param("teamId") teamId: string, @Body() dto: CreateTeamEventTypeDto) {
    return this.types.create({ teamId }, dto);
  }

  @Patch("event-types/:typeId")
  @UseGuards(TeamAdminGuard)
  updateType(@Param("teamId") teamId: string, @Param("typeId") typeId: string, @Body() dto: UpdateTeamEventTypeDto) {
    return this.types.update({ teamId }, typeId, dto);
  }

  /** Its events stay, with no type. */
  @Delete("event-types/:typeId")
  @UseGuards(TeamAdminGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  removeType(@Param("teamId") teamId: string, @Param("typeId") typeId: string) {
    return this.types.remove({ teamId }, typeId);
  }

  /** The team's calendar link (issue #240): all its dates, no answers. Its members see it (issue #551); its admins make, reset or turn it off. */
  @Get("calendar-feed")
  @UseGuards(TeamReaderGuard)
  feed(@Param("teamId") teamId: string) {
    return this.feeds.team(teamId);
  }

  @Post("calendar-feed")
  @UseGuards(TeamAdminGuard)
  resetFeed(@Param("teamId") teamId: string, @SignedIn() user: AuthenticatedUser) {
    return this.feeds.resetTeam(teamId, user.id);
  }

  @Delete("calendar-feed")
  @UseGuards(TeamAdminGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  turnOffFeed(@Param("teamId") teamId: string) {
    return this.feeds.turnOffTeam(teamId);
  }

  @Get("events")
  @UseGuards(TeamReaderGuard)
  list(@Param("teamId") teamId: string) {
    return this.events.list(teamId);
  }

  /**
   * The team's dates in a range (at most 400 days), every event's, in time
   * order, with their sets and the viewer's answer; for its admins, the
   * counts of the members' answers too.
   */
  @Get("event-dates")
  @UseGuards(TeamReaderGuard)
  async dates(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Query() query: TeamEventDatesQueryDto) {
    const isAdmin = await this.access.runsTeam(user, teamId);
    return this.availability.withAnswers(teamId, user.id, isAdmin, await this.events.dates(teamId, query.from, query.to));
  }

  /** The viewer's answer for a date: Available, If needed or Not available, with a note for the team's admins. */
  @Put("events/:eventId/dates/:date/answer")
  @UseGuards(TeamMemberGuard)
  answer(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Body() dto: AnswerEventDateDto) {
    return this.availability.answer(teamId, eventId, dateParam(date), user.id, dto);
  }

  @Delete("events/:eventId/dates/:date/answer")
  @UseGuards(TeamMemberGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  clearAnswer(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string) {
    return this.availability.clear(teamId, eventId, dateParam(date), user.id);
  }

  /** Every member's answer for a date, with their notes: for the team's admins. */
  @Get("events/:eventId/dates/:date/answers")
  @UseGuards(TeamAdminGuard)
  answers(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string) {
    return this.availability.answersFor(teamId, eventId, dateParam(date), user.id);
  }

  /** An admin answering for a member (who doesn't use the app, say): marked as answered by them. */
  @Put("events/:eventId/dates/:date/answers/:userId")
  @UseGuards(TeamAdminGuard)
  answerFor(
    @SignedIn() user: AuthenticatedUser,
    @Param("teamId") teamId: string,
    @Param("eventId") eventId: string,
    @Param("date") date: string,
    @Param("userId") memberId: string,
    @Body() dto: AnswerEventDateDto,
  ) {
    return this.availability.answer(teamId, eventId, dateParam(date), memberId, dto, user.id);
  }

  @Delete("events/:eventId/dates/:date/answers/:userId")
  @UseGuards(TeamAdminGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  clearFor(@Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("userId") memberId: string) {
    return this.availability.clear(teamId, eventId, dateParam(date), memberId);
  }

  @Post("events")
  @UseGuards(TeamAdminGuard)
  create(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Body() dto: CreateTeamEventDto) {
    return this.events.create(teamId, user.id, dto);
  }

  @Get("events/:eventId")
  @UseGuards(TeamReaderGuard)
  get(@Param("teamId") teamId: string, @Param("eventId") eventId: string) {
    return this.events.get(teamId, eventId);
  }

  @Patch("events/:eventId")
  @UseGuards(TeamAdminGuard)
  update(@CurrentUser() user: AuthenticatedUser | undefined, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Body() dto: UpdateTeamEventDto) {
    return this.events.update(teamId, eventId, dto, user?.id ?? null);
  }

  /** Coming dates' sets still empty go with it; the others stay as the team's sets. */
  @Delete("events/:eventId")
  @UseGuards(TeamAdminGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthenticatedUser | undefined, @Param("teamId") teamId: string, @Param("eventId") eventId: string) {
    return this.events.remove(teamId, eventId, user?.id ?? null);
  }

  @Patch("events/:eventId/dates/:date")
  @UseGuards(TeamAdminGuard)
  updateDate(@CurrentUser() user: AuthenticatedUser | undefined, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Body() dto: UpdateTeamEventDateDto) {
    return this.events.updateDate(teamId, eventId, dateParam(date), dto, user?.id ?? null);
  }

  /** One date moved to another day (issue #576), with its answers, line-up and set. */
  @Post("events/:eventId/dates/:date/move")
  @UseGuards(TeamAdminGuard)
  moveDate(@CurrentUser() user: AuthenticatedUser | undefined, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Body() dto: MoveEventDateDto) {
    return this.events.moveDate(teamId, eventId, dateParam(date), dto.to, user?.id ?? null);
  }

  /** One date's own leaders and people for the team (issue #605, "Change for this date"); null: the event's. */
  @Put("events/:eventId/dates/:date/team")
  @UseGuards(TeamAdminGuard)
  setDateTeam(@Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Body() dto: SetTeamEventDateTeamDto) {
    return this.events.setDateTeam(teamId, eventId, dateParam(date), dto);
  }

  /**
   * What a date asks for besides its event's parts (issues #549, #605): the
   * instruments and positions its leaders want. The team's admins or the
   * date's leaders.
   */
  @Put("events/:eventId/dates/:date/asks")
  async setAsks(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Body() dto: SetTeamEventDateAsksDto) {
    const isAdmin = await this.access.runsTeam(user, teamId);
    return this.events.setAsks(teamId, eventId, dateParam(date), dto, user.id, isAdmin);
  }

  /** Asked to become the team's organisation's event (issue #549); its admins accept or decline. */
  @Post("events/:eventId/transfer")
  @UseGuards(TeamAdminGuard)
  requestTransfer(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string) {
    return this.events.requestTransfer(teamId, eventId, user.id);
  }

  @Delete("events/:eventId/transfer")
  @UseGuards(TeamAdminGuard)
  cancelTransfer(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string) {
    return this.events.requestTransfer(teamId, eventId, user.id, false);
  }

  /** A date's set now, however far ahead: to plan it. */
  /** A member put on a part for a date (issue #235, phase 7): they're asked, and told. */
  @Post("events/:eventId/dates/:date/lineup")
  @UseGuards(TeamAdminGuard)
  assign(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Body() dto: AssignPartDto) {
    return this.lineup.assign(teamId, eventId, dateParam(date), dto, user.id);
  }

  @Delete("events/:eventId/dates/:date/lineup/:assignmentId")
  @UseGuards(TeamAdminGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  unassign(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("assignmentId") assignmentId: string) {
    return this.lineup.unassign(teamId, eventId, dateParam(date), assignmentId, user.id);
  }

  /** Someone without an account is emailed a link to send files for the date (issue #526); sent again, it replaces the last one. */
  @Post("events/:eventId/dates/:date/lineup/:assignmentId/speaker-link")
  @UseGuards(TeamAdminGuard)
  @RateLimit("heavy")
  sendSpeakerLink(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("assignmentId") assignmentId: string) {
    return this.files.sendLink(teamId, eventId, dateParam(date), assignmentId, user.id);
  }

  /** An offer that waits for an admin (issue #559) is confirmed: by the team's admins or its organisation's (the service checks). */
  @Post("events/:eventId/dates/:date/lineup/:assignmentId/confirm")
  confirmOffer(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("assignmentId") assignmentId: string) {
    return this.lineup.confirmOffer(teamId, eventId, dateParam(date), assignmentId, user);
  }

  /** Someone who asked to join a date (issue #788) is confirmed: by the team's admins or the date's leaders (the service checks). */
  @Post("events/:eventId/dates/:date/joins/:userId/confirm")
  @HttpCode(HttpStatus.NO_CONTENT)
  confirmJoin(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("userId") userId: string) {
    return this.joins.confirm(teamId, eventId, dateParam(date), userId, user);
  }

  /** …or declined. */
  @Delete("events/:eventId/dates/:date/joins/:userId")
  @HttpCode(HttpStatus.NO_CONTENT)
  declineJoin(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("userId") userId: string) {
    return this.joins.decline(teamId, eventId, dateParam(date), userId, user);
  }

  /** The person scheduled accepts or declines their place. */
  @Put("events/:eventId/dates/:date/lineup/:assignmentId/response")
  // Not only members: a guest answers for their own place (the service checks it is theirs).
  respond(
    @SignedIn() user: AuthenticatedUser,
    @Param("teamId") teamId: string,
    @Param("eventId") eventId: string,
    @Param("date") date: string,
    @Param("assignmentId") assignmentId: string,
    @Body() dto: RespondAssignmentDto,
  ) {
    return this.lineup.respond(teamId, eventId, dateParam(date), assignmentId, user.id, dto);
  }

  /** One asks for a replacement on their place: those who play the part are offered it. */
  @Post("events/:eventId/dates/:date/lineup/:assignmentId/swap")
  // Not only members: a guest answers for their own place (the service checks it is theirs).
  requestSwap(
    @SignedIn() user: AuthenticatedUser,
    @Param("teamId") teamId: string,
    @Param("eventId") eventId: string,
    @Param("date") date: string,
    @Param("assignmentId") assignmentId: string,
    @Body() dto: RequestSwapDto,
  ) {
    return this.lineup.requestSwap(teamId, eventId, dateParam(date), assignmentId, user.id, dto);
  }

  @Delete("events/:eventId/dates/:date/lineup/:assignmentId/swap")
  // Not only members: a guest answers for their own place (the service checks it is theirs).
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelSwap(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("assignmentId") assignmentId: string) {
    return this.lineup.cancelSwap(teamId, eventId, dateParam(date), assignmentId, user.id);
  }

  /** A member takes the place offered: the first one gets it. */
  @Post("events/:eventId/dates/:date/lineup/:assignmentId/take")
  @UseGuards(TeamMemberGuard)
  takeSwap(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("assignmentId") assignmentId: string) {
    return this.lineup.takeSwap(teamId, eventId, dateParam(date), assignmentId, user.id);
  }

  /** Who one could offer one's place to (issue #950), and what they could give in return. */
  @Get("events/:eventId/dates/:date/lineup/:assignmentId/switch-options")
  switchOptions(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("assignmentId") assignmentId: string) {
    return this.switches.options(teamId, eventId, dateParam(date), assignmentId, user.id);
  }

  /** One's place offered to one person (issue #950), for theirs on another date or nothing in return: only the two of them see it. */
  @Post("events/:eventId/dates/:date/lineup/:assignmentId/switch")
  offerSwitch(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("assignmentId") assignmentId: string, @Body() dto: OfferSwitchDto) {
    return this.switches.offer(teamId, eventId, dateParam(date), assignmentId, user.id, dto);
  }

  @Delete("events/:eventId/dates/:date/lineup/:assignmentId/switch")
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelSwitch(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("assignmentId") assignmentId: string) {
    return this.switches.cancel(teamId, eventId, dateParam(date), assignmentId, user.id);
  }

  /** The one it's offered to accepts or declines (the service checks it's them). */
  @Put("events/:eventId/dates/:date/lineup/:assignmentId/switch")
  @HttpCode(HttpStatus.NO_CONTENT)
  answerSwitch(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("assignmentId") assignmentId: string, @Body() dto: AnswerSwitchDto) {
    return this.switches.answer(teamId, eventId, dateParam(date), assignmentId, user.id, dto.accept);
  }

  /** The set for a date is ready: the people signed up for it are told (issue #235). */
  @Post("events/:eventId/dates/:date/set-ready")
  @UseGuards(TeamAdminGuard)
  setReady(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string) {
    return this.reminders.setReady(teamId, eventId, dateParam(date), user.id);
  }

  /** The team's open requests for answers: for everyone, so members see what's asked by when. */
  @Get("answer-requests")
  @UseGuards(TeamReaderGuard)
  answerRequests(@Param("teamId") teamId: string) {
    return this.reminders.listRequests(teamId);
  }

  /** Answers asked for, by a deadline: members missing some are told now, and reminded the day before it. */
  @Post("answer-requests")
  @UseGuards(TeamAdminGuard)
  askForAnswers(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Body() dto: CreateAnswerRequestDto) {
    return this.reminders.createRequest(teamId, user.id, dto);
  }

  @Delete("answer-requests/:requestId")
  @UseGuards(TeamAdminGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  removeAnswerRequest(@Param("teamId") teamId: string, @Param("requestId") requestId: string) {
    return this.reminders.removeRequest(teamId, requestId);
  }

  @Post("events/:eventId/dates/:date/set")
  @UseGuards(TeamAdminGuard)
  ensureSet(@Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string) {
    return this.events.ensureDateSet(teamId, eventId, dateParam(date));
  }

  @Get("calendar-settings")
  @UseGuards(TeamReaderGuard)
  settings(@Param("teamId") teamId: string) {
    return this.events.calendarSettings(teamId);
  }

  @Put("calendar-settings")
  @UseGuards(TeamAdminGuard)
  updateSettings(@Param("teamId") teamId: string, @Body() dto: UpdateTeamCalendarDto) {
    return this.events.updateCalendarSettings(teamId, dto);
  }
}

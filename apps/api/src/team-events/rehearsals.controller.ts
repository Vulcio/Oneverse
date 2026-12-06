import { Body, Controller, Delete, Get, Param, Patch, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { PlanRehearsalDto, RehearsalReplyDto, UpdateRehearsalDto } from "./dto/team-events.dto.js";
import { RehearsalsService } from "./rehearsals.service.js";
import { dateParam } from "./team-events.controller.js";

/**
 * Rehearsals planned date by date (issue #635), in a team that rehearses:
 * the date's leaders and the team's admins plan them, those on its line-up
 * say whether they come.
 */
@ApiTags("team calendar")
@ApiBearerAuth()
@Controller()
export class RehearsalsController {
  constructor(private readonly rehearsals: RehearsalsService) {}

  /** A date's rehearsals: for the team's members, whoever runs it, and those invited. */
  @Get("users/me/event-dates/:eventId/:date/rehearsals")
  forDate(@SignedIn() user: AuthenticatedUser, @Param("eventId") eventId: string, @Param("date") date: string) {
    return this.rehearsals.forDate(user, eventId, dateParam(date));
  }

  /** The rehearsals of the dates a set was made for, those the viewer sees; [] for a set of no date. */
  @Get("setlists/:setlistId/rehearsals")
  forSet(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string) {
    return this.rehearsals.forSet(user, setlistId);
  }

  @Post("teams/:teamId/events/:eventId/dates/:date/rehearsals")
  plan(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Body() dto: PlanRehearsalDto) {
    return this.rehearsals.plan(user, teamId, eventId, dateParam(date), dto);
  }

  @Patch("teams/:teamId/events/:eventId/dates/:date/rehearsals/:rehearsalId")
  update(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("rehearsalId") rehearsalId: string, @Body() dto: UpdateRehearsalDto) {
    return this.rehearsals.update(user, teamId, eventId, dateParam(date), rehearsalId, dto);
  }

  @Delete("teams/:teamId/events/:eventId/dates/:date/rehearsals/:rehearsalId")
  cancel(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("rehearsalId") rehearsalId: string) {
    return this.rehearsals.cancel(user, teamId, eventId, dateParam(date), rehearsalId);
  }

  @Put("teams/:teamId/events/:eventId/dates/:date/rehearsals/:rehearsalId/reply")
  reply(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Param("eventId") eventId: string, @Param("date") date: string, @Param("rehearsalId") rehearsalId: string, @Body() dto: RehearsalReplyDto) {
    return this.rehearsals.reply(user, teamId, eventId, dateParam(date), rehearsalId, dto.coming);
  }
}

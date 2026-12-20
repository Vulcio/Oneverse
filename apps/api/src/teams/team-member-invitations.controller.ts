import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { WhileAwaitingApproval } from "../common/decorators/while-awaiting-approval.decorator.js";
import { TeamAdminGuard } from "../common/guards/team-admin.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { letInByInvitation } from "../organizations/organization-signup.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { AddTeamMemberDto, PeopleToAddQueryDto } from "./dto/team-member-invitation.dto.js";
import { TeamMemberInvitationsService } from "./team-member-invitations.service.js";
import { TeamsService } from "./teams.service.js";

/**
 * Adding someone already on the server to a team (issue #766): whoever runs
 * it picks them among people they know, and they accept or decline.
 */
@ApiTags("teams")
@ApiBearerAuth()
@Controller()
export class TeamMemberInvitationsController {
  constructor(
    private readonly invitations: TeamMemberInvitationsService,
    private readonly teams: TeamsService,
  ) {}

  @Get("teams/:teamId/people-to-add")
  @UseGuards(TeamAdminGuard)
  @ApiOperation({ summary: "People one may add to the team", description: "Issue #766: the team's organisation's members and one's connections, not in it nor waiting to answer; up to 20, by a part of their name." })
  peopleToAdd(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Query() query: PeopleToAddQueryDto): ReturnType<TeamMemberInvitationsService["peopleToAdd"]> {
    return this.invitations.peopleToAdd(user, teamId, query.q);
  }

  @Get("teams/:teamId/member-invitations")
  @UseGuards(TeamAdminGuard)
  list(@Param("teamId") teamId: string): ReturnType<TeamMemberInvitationsService["list"]> {
    return this.invitations.list(teamId);
  }

  @Post("teams/:teamId/member-invitations")
  @UseGuards(TeamAdminGuard)
  @RateLimit("heavy")
  @ApiOperation({ summary: "Adds someone to the team", description: "Issue #766: they're told and are in once they accept, with this role." })
  add(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Body() dto: AddTeamMemberDto): ReturnType<TeamMemberInvitationsService["add"]> {
    return this.invitations.add(user, teamId, dto.userId, dto.role ?? "MEMBER");
  }

  @Delete("teams/:teamId/member-invitations/:invitationId")
  @UseGuards(TeamAdminGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  cancel(@Param("teamId") teamId: string, @Param("invitationId") invitationId: string): Promise<void> {
    return this.invitations.cancel(teamId, invitationId);
  }

  @Get("team-invitations")
  @WhileAwaitingApproval()
  mine(@SignedIn() user: AuthenticatedUser): ReturnType<TeamMemberInvitationsService["mine"]> {
    return this.invitations.mine(user.id);
  }

  @Post("team-invitations/:invitationId/accept")
  @WhileAwaitingApproval()
  async accept(@SignedIn() user: AuthenticatedUser, @Param("invitationId") invitationId: string): ReturnType<TeamsService["findOne"]> {
    const { teamId } = await this.invitations.accept(user, invitationId);
    // Invitations always work (issue #533): waiting for an organisation's approval or not.
    if (user.awaitingApproval) await letInByInvitation(user.id);
    return this.teams.findOne(user.id, teamId);
  }

  @Post("team-invitations/:invitationId/decline")
  @WhileAwaitingApproval()
  @HttpCode(HttpStatus.NO_CONTENT)
  decline(@SignedIn() user: AuthenticatedUser, @Param("invitationId") invitationId: string): Promise<void> {
    return this.invitations.decline(user, invitationId);
  }
}

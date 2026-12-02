import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { GiveSongbookToOrganizationSchema, GiveSongbookToTeamSchema } from "@oneverse/core";
import { zodDto } from "../common/zod-validation.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { ShareDto } from "../people/people.dto.js";
import { SongbookSharesService } from "./songbook-shares.service.js";

class GiveSongbookToTeamDto extends zodDto(GiveSongbookToTeamSchema) {}
class GiveSongbookToOrganizationDto extends zodDto(GiveSongbookToOrganizationSchema) {}

/** Who a songbook is shared with (issue #211): people and teams, to view or to edit. */
@ApiTags("songbooks")
@ApiBearerAuth()
@Controller("songbooks/:songbookId/shares")
export class SongbookSharesController {
  constructor(private readonly shares: SongbookSharesService) {}

  @Get()
  async list(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string) {
    await this.shares.assertManages(user, songbookId);
    return this.shares.list(songbookId);
  }

  @Put("users/:userId")
  shareWithUser(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Param("userId") userId: string, @Body() dto: ShareDto) {
    return this.shares.shareWithUser(user, songbookId, userId, dto.canEdit);
  }

  @Put("teams/:teamId")
  shareWithTeam(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Param("teamId") teamId: string, @Body() dto: ShareDto) {
    return this.shares.shareWithTeam(user, songbookId, teamId, dto.canEdit);
  }

  /** Stops sharing it with someone; `me`: someone it's shared with leaves it. */
  @Delete("users/:userId")
  @HttpCode(HttpStatus.OK)
  async unshareUser(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Param("userId") userId: string) {
    const me = user;
    if (userId === "me" || userId === me.id) {
      await this.shares.leave(me, songbookId);
      return [];
    }
    return this.shares.unshareUser(me, songbookId, userId);
  }

  @Delete("teams/:teamId")
  unshareTeam(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Param("teamId") teamId: string) {
    return this.shares.unshareTeam(user, songbookId, teamId);
  }

  /** With everyone in an organisation (issue #620), to view: `canEdit` must be false. */
  @Put("organizations/:organizationId")
  shareWithOrganization(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Param("organizationId") organizationId: string, @Body() dto: ShareDto) {
    return this.shares.shareWithOrganization(user, songbookId, organizationId, dto.canEdit);
  }

  @Delete("organizations/:organizationId")
  unshareOrganization(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Param("organizationId") organizationId: string) {
    return this.shares.unshareOrganization(user, songbookId, organizationId);
  }
}

/** Giving a personal songbook to a team (issue #211). */
@ApiTags("songbooks")
@ApiBearerAuth()
@Controller("songbooks/:songbookId")
export class SongbookGiveController {
  constructor(private readonly shares: SongbookSharesService) {}

  /** For one of the team's admins: the songbook becomes the team's, the giver's own songs in it moved or shared with it. */
  @Post("give-to-team")
  @HttpCode(HttpStatus.OK)
  give(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Body() dto: GiveSongbookToTeamDto) {
    return this.shares.giveToTeam(user, songbookId, dto.teamId, dto.songs);
  }

  /** For one of the organisation's admins who owns it: the songbook becomes the organisation's (issue #620), its owner's songs in it moved or kept. */
  @Post("give-to-organization")
  @HttpCode(HttpStatus.OK)
  giveToOrganization(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Body() dto: GiveSongbookToOrganizationDto) {
    return this.shares.giveToOrganization(user, songbookId, dto.organizationId, dto.songs);
  }
}

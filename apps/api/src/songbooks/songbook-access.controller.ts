import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AskSongbookAccessSchema, DeclineSongbookAccessSchema, SetSongbookReadersSchema } from "@oneverse/core";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { zodDto } from "../common/zod-validation.js";
import { SongbookAccessService } from "./songbook-access.service.js";

class SetSongbookReadersDto extends zodDto(SetSongbookReadersSchema) {}
class AskSongbookAccessDto extends zodDto(AskSongbookAccessSchema) {}
class DeclineSongbookAccessDto extends zodDto(DeclineSongbookAccessSchema) {}

/** Who reads an organisation's songbook, and teams asking for one (issue #665). */
@ApiTags("songbooks")
@ApiBearerAuth()
@Controller()
export class SongbookAccessController {
  constructor(private readonly access: SongbookAccessService) {}

  /** Everyone in the organisation, or only the teams given it: for its admins. */
  @Put("songbooks/:songbookId/readers")
  @HttpCode(HttpStatus.NO_CONTENT)
  setReaders(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Body() dto: SetSongbookReadersDto): Promise<void> {
    return this.access.setReaders(user, songbookId, dto.readers);
  }

  /** A team's admin asks for it for the team, to read it or to read and edit it. */
  @Post("songbooks/:songbookId/access-requests")
  @HttpCode(HttpStatus.NO_CONTENT)
  ask(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Body() dto: AskSongbookAccessDto): Promise<void> {
    return this.access.ask(user, songbookId, dto.teamId, dto.canEdit ?? false, dto.message);
  }

  @Delete("songbooks/:songbookId/access-requests/teams/:teamId")
  @HttpCode(HttpStatus.NO_CONTENT)
  cancel(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Param("teamId") teamId: string): Promise<void> {
    return this.access.cancel(user, songbookId, teamId);
  }

  @Get("songbooks/:songbookId/access-requests")
  list(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string): ReturnType<SongbookAccessService["list"]> {
    return this.access.list(user, songbookId);
  }

  @Post("songbooks/:songbookId/access-requests/:requestId/accept")
  @HttpCode(HttpStatus.NO_CONTENT)
  accept(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Param("requestId") requestId: string): Promise<void> {
    return this.access.accept(user, songbookId, requestId);
  }

  @Post("songbooks/:songbookId/access-requests/:requestId/decline")
  @HttpCode(HttpStatus.NO_CONTENT)
  decline(@SignedIn() user: AuthenticatedUser, @Param("songbookId") songbookId: string, @Param("requestId") requestId: string, @Body() dto: DeclineSongbookAccessDto): Promise<void> {
    return this.access.decline(user, songbookId, requestId, dto.reason);
  }

  /** The organisation's songbooks: who reads each and the asks waiting, for its admins; what their teams have, for its teams' admins to ask. */
  @Get("organizations/:organizationId/songbook-access")
  overview(@SignedIn() user: AuthenticatedUser, @Param("organizationId") organizationId: string): ReturnType<SongbookAccessService["overview"]> {
    return this.access.overview(user, organizationId);
  }
}

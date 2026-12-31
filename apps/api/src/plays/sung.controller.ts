import { Controller, Get, Param, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { SungStatisticsQuerySchema } from "@oneverse/core";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { zodDto } from "../common/zod-validation.js";
import { SungService } from "./sung.service.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";

class SungStatisticsQueryDto extends zodDto(SungStatisticsQuerySchema) {}

/** How often songs are sung (issue #1077): about songs, never about people. */
@ApiTags("sung")
@ApiBearerAuth()
@Controller()
export class SungController {
  constructor(
    private readonly sung: SungService,
    private readonly access: AccessPolicyService,
  ) {}

  /** Your teams and organisations with a play record. */
  @Get("sung/scopes")
  scopes(@SignedIn() user: AuthenticatedUser): ReturnType<SungService["scopes"]> {
    return this.sung.scopes(user);
  }

  /** What one of your teams, or one of your organisations' own sets, sang over a period. */
  @Get("sung/statistics")
  statistics(@SignedIn() user: AuthenticatedUser, @Query() query: SungStatisticsQueryDto): ReturnType<SungService["statistics"]> {
    return this.sung.statistics(user, query);
  }

  /** How often each of your teams and organisations sang a song, and when. */
  @Get("song-versions/:songVersionId/sung")
  async ofSong(@SignedIn() user: AuthenticatedUser, @Param("songVersionId") songVersionId: string): ReturnType<SungService["ofSong"]> {
    await this.access.assertCanSeeSong(user, songVersionId);
    return this.sung.ofSong(user, songVersionId);
  }
}

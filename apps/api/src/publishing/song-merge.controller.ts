import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { MergeableSong, SongToMerge } from "@oneverse/core";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { MergeSongDto } from "./dto/publishing.dto.js";
import { SongMergeService } from "./song-merge.service.js";

/** Making one song of two that are the same (issue #1034), for who manages both. */
@ApiTags("song-versions")
@ApiBearerAuth()
@Controller("song-versions/:songVersionId")
export class SongMergeController {
  constructor(private readonly merges: SongMergeService) {}

  @Get("duplicates")
  duplicates(@SignedIn() user: AuthenticatedUser, @Param("songVersionId") songVersionId: string): Promise<MergeableSong[]> {
    return this.merges.duplicates(user, songVersionId);
  }

  @Get("merge/:otherId")
  preview(@SignedIn() user: AuthenticatedUser, @Param("songVersionId") songVersionId: string, @Param("otherId") otherId: string): Promise<SongToMerge[]> {
    return this.merges.preview(user, songVersionId, otherId);
  }

  @Post("merge")
  @HttpCode(HttpStatus.OK)
  merge(@SignedIn() user: AuthenticatedUser, @Param("songVersionId") songVersionId: string, @Body() dto: MergeSongDto): Promise<{ id: string }> {
    return this.merges.merge(user, songVersionId, dto.intoId);
  }
}

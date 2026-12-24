import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Req, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { ApiBearerAuth, ApiConsumes, ApiExcludeEndpoint, ApiOperation, ApiTags } from "@nestjs/swagger";
import { AddYouTubeMediaSchema, MediaOwnerQuerySchema, MediaQuerySchema, MediaUploadQuerySchema, UpdateMediaSchema } from "@oneverse/core";
import type { Request, Response } from "express";
import { Public } from "../common/decorators/public.decorator.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import type { UploadedDiskFile } from "../common/uploads.js";
import { zodDto } from "../common/zod-validation.js";
import { DECK_FILE_LIMITS } from "../decks/deck-files.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { UploadInterceptor } from "../uploads/upload.interceptor.js";
import { MediaService } from "./media.service.js";

class MediaQueryDto extends zodDto(MediaQuerySchema) {}
class MediaOwnerQueryDto extends zodDto(MediaOwnerQuerySchema) {}
class MediaUploadQueryDto extends zodDto(MediaUploadQuerySchema) {}
class AddYouTubeMediaDto extends zodDto(AddYouTubeMediaSchema) {}
class UpdateMediaDto extends zodDto(UpdateMediaSchema) {}

const said = (value: unknown) => (typeof value === "string" && value ? value : undefined);

/** Media (issue #910): pictures, videos and sounds kept to be used again, a person's own, a team's or an organisation's. */
@ApiTags("media")
@ApiBearerAuth()
@Controller("media")
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Get()
  @ApiOperation({ summary: "What's in Media", description: "The user's own, a team's or an organisation's they're in, or `all` of it; 60 a page. `bin`: what was deleted in the last 30 days that they may bring back." })
  list(@Query() query: MediaQueryDto, @SignedIn() user: AuthenticatedUser): ReturnType<MediaService["list"]> {
    return this.media.list(user, query);
  }

  @RateLimit("heavy")
  @Post()
  @UseInterceptors(UploadInterceptor("file", {
    limit: DECK_FILE_LIMITS.video,
    allowed: { service: MediaService, check: (media, { user, query }, bytes) => media.assertCanAdd(user, { teamId: said(query.teamId), organizationId: said(query.organizationId) }, bytes) },
  }))
  @ApiConsumes("multipart/form-data")
  @ApiOperation({
    summary: "Adds a picture, a video or a sound to Media",
    description: "The user's own, or a team's or an organisation's they run. JPEG, PNG, WebP, AVIF or GIF up to 20 MB; MP4, MOV or WebM up to 300 MB; MP3, AAC (M4A), WAV, Ogg or FLAC up to 100 MB; or less where the organisation says. A picture larger than its owner keeps them is made smaller, and where it was taken is removed. The same file twice is one: the one there is answered.",
  })
  add(@Query() { seconds, ...owner }: MediaUploadQueryDto, @UploadedFile() file: UploadedDiskFile | undefined, @SignedIn() user: AuthenticatedUser): ReturnType<MediaService["add"]> {
    if (!file) throw new BadRequestException("A file is required");
    return this.media.add(user, owner, file, seconds);
  }

  @Post("youtube")
  @ApiOperation({ summary: "Adds a YouTube video to Media", description: "Its ID and a name; it's played in YouTube's own player, nothing of it is stored." })
  addYouTube(@Body() dto: AddYouTubeMediaDto, @SignedIn() user: AuthenticatedUser): ReturnType<MediaService["addYouTube"]> {
    return this.media.addYouTube(user, dto);
  }

  @Get("libraries")
  @ApiOperation({ summary: "Whose Media the user sees", description: "Their own, their teams' and their organisations', and whether they may add to each." })
  libraries(@SignedIn() user: AuthenticatedUser): ReturnType<MediaService["libraries"]> {
    return this.media.libraries(user);
  }

  @Get("limits")
  @ApiOperation({ summary: "What images and videos are kept as", description: "For the user's own, or a team's or an organisation's: the longest side of an image in pixels (0: as uploaded), the largest image and video in MB. The same in Media, sets and presentations." })
  limits(@Query() owner: MediaOwnerQueryDto, @SignedIn() user: AuthenticatedUser): ReturnType<MediaService["limitsOf"]> {
    return this.media.limitsOf(user, owner);
  }

  @Public()
  @RateLimit("none")
  @Get("files/:mediaId")
  @ApiExcludeEndpoint()
  sendFile(@Param("mediaId") mediaId: string, @Query("key") key: string | undefined, @Query("expires") expires: string | undefined, @Query("signature") signature: string | undefined, @Req() req: Request, @Res() res: Response): Promise<void> {
    return this.media.sendFile(mediaId, key, expires, signature, req, res);
  }

  @Get(":mediaId")
  @ApiOperation({ summary: "One thing in Media, and where it's used", description: "The sets, presentations and quizzes the user can open that show it; `upcoming` says a set is still to come. `others`: how many more sets of their organisations' teams they can't open." })
  get(@Param("mediaId") mediaId: string, @SignedIn() user: AuthenticatedUser): ReturnType<MediaService["get"]> {
    return this.media.get(user, mediaId);
  }

  @Patch(":mediaId")
  @ApiOperation({ summary: "Renames it, or changes how it's usually shown", description: "A picture's crop and point of interest, where a video or a sound starts and stops: copied into each new use. Those there are don't change." })
  update(@Param("mediaId") mediaId: string, @Body() dto: UpdateMediaDto, @SignedIn() user: AuthenticatedUser): ReturnType<MediaService["update"]> {
    return this.media.update(user, mediaId, dto);
  }

  @Delete(":mediaId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Puts it in the bin", description: "For 30 days, then it's deleted for good. The sets, presentations and quizzes showing it keep it." })
  remove(@Param("mediaId") mediaId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.media.remove(user, mediaId);
  }

  @Post(":mediaId/restore")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Brings it back from the bin" })
  restore(@Param("mediaId") mediaId: string, @SignedIn() user: AuthenticatedUser): ReturnType<MediaService["restore"]> {
    return this.media.restore(user, mediaId);
  }

  @Delete(":mediaId/for-good")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Deletes it for good, from the bin" })
  removeForGood(@Param("mediaId") mediaId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.media.removeForGood(user, mediaId);
  }
}

import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from "@nestjs/common";
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CreateScreenPartSchema, SCREEN_THEME_ASSET_KINDS, ScreenPartsQuerySchema, UpdateScreenPartSchema, type ScreenThemeAssetKind } from "@oneverse/core";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import type { UploadedDiskFile } from "../common/uploads.js";
import { UploadInterceptor } from "../uploads/upload.interceptor.js";
import { zodDto } from "../common/zod-validation.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { SCREEN_THEME_ASSET_LIMITS } from "./screen-theme-assets.js";
import { ScreenPartsService } from "./screen-parts.service.js";

class CreateScreenPartDto extends zodDto(CreateScreenPartSchema) {}
class UpdateScreenPartDto extends zodDto(UpdateScreenPartSchema) {}
class ScreenPartsQueryDto extends zodDto(ScreenPartsQuerySchema) {}

/** Templates' parts (issue #281): content themes, background themes and effects, a person's own or a team's. */
@ApiTags("screens")
@ApiBearerAuth()
@Controller("screen-parts")
export class ScreenPartsController {
  constructor(private readonly parts: ScreenPartsService) {}

  @Get()
  @ApiOperation({ summary: "The user's screen parts and their teams'", description: "Content themes, background themes and effects (or one `kind`), each with `canEdit` and how many templates use it." })
  list(@Query() query: ScreenPartsQueryDto, @SignedIn() user: AuthenticatedUser): ReturnType<ScreenPartsService["list"]> {
    return this.parts.list(user, query.kind);
  }

  @Post()
  @ApiOperation({ summary: "A screen part", description: "A content theme (screen-content/v1), a background theme (screen-background/v1) or effects (screen-effects/v1): the user's own, or with `teamId` a team's they're an admin of." })
  create(@Body() dto: CreateScreenPartDto, @SignedIn() user: AuthenticatedUser): ReturnType<ScreenPartsService["create"]> {
    return this.parts.create(user, dto);
  }

  @Patch(":partId")
  @ApiOperation({ summary: "Changes a screen part", description: "Every template using it changes, and their screens at once." })
  update(@Param("partId") partId: string, @Body() dto: UpdateScreenPartDto, @SignedIn() user: AuthenticatedUser): ReturnType<ScreenPartsService["update"]> {
    return this.parts.update(user, partId, dto);
  }

  @RateLimit("heavy")
  @Post(":partId/assets")
  @UseInterceptors(UploadInterceptor("file", {
    limit: ({ query }) => (query.kind === "font" ? SCREEN_THEME_ASSET_LIMITS.font : SCREEN_THEME_ASSET_LIMITS.video),
    allowed: { service: ScreenPartsService, check: (parts, { user, params }, bytes) => parts.assertCanAddAsset(user, String(params.partId), bytes) },
  }))
  @ApiConsumes("multipart/form-data")
  @ApiOperation({
    summary: "Adds a file to a screen part",
    description: "A background theme's `kind` media: a picture (JPEG, PNG, WebP, AVIF, GIF, up to 15 MB) or looping video (MP4, WebM, up to 150 MB); a background theme's `shader`: an ISF fragment shader (.fs, .frag, .glsl or .isf, up to 64 KB, its header checked); a content theme's font: WOFF2, WOFF, TTF or OTF (up to 5 MB). The part's document then refers to it by its id.",
  })
  addAsset(
    @Param("partId") partId: string,
    @Query("kind") kind: string | undefined,
    @UploadedFile() file: UploadedDiskFile | undefined,
    @SignedIn() user: AuthenticatedUser,
  ): ReturnType<ScreenPartsService["addAsset"]> {
    if (!file) throw new BadRequestException("A file is required");
    if (!(SCREEN_THEME_ASSET_KINDS as readonly string[]).includes(kind ?? "")) throw new BadRequestException("kind must be media, font or shader");
    return this.parts.addAsset(user, partId, kind as ScreenThemeAssetKind, file);
  }

  @Delete(":partId/assets/:assetId")
  @HttpCode(HttpStatus.NO_CONTENT)
  removeAsset(@Param("partId") partId: string, @Param("assetId") assetId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.parts.removeAsset(user, partId, assetId);
  }

  @Delete(":partId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Deletes a screen part", description: "Refused while a template uses it." })
  remove(@Param("partId") partId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.parts.remove(user, partId);
  }
}

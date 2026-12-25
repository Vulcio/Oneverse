import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CreateMediaCollectionSchema, MediaCollectionsQuerySchema, UpdateMediaCollectionSchema, type MediaCollection, type MediaCollectionDetail } from "@oneverse/core";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { zodDto } from "../common/zod-validation.js";
import { MediaCollectionsService } from "./media-collections.service.js";

class MediaCollectionsQueryDto extends zodDto(MediaCollectionsQuerySchema) {}
class CreateMediaCollectionDto extends zodDto(CreateMediaCollectionSchema) {}
class UpdateMediaCollectionDto extends zodDto(UpdateMediaCollectionSchema) {}

/** Media's collections (issue #910): photos, videos and sounds kept together, put in a set at once. */
@ApiTags("media")
@ApiBearerAuth()
@Controller("media/collections")
export class MediaCollectionsController {
  constructor(private readonly collections: MediaCollectionsService) {}

  @Get()
  @ApiOperation({ summary: "The collections in Media", description: "The user's own, a team's or an organisation's they're in, or `all` of them, by name, each with its first few." })
  list(@Query() query: MediaCollectionsQueryDto, @SignedIn() user: AuthenticatedUser): Promise<MediaCollection[]> {
    return this.collections.list(user, query);
  }

  @Post()
  @ApiOperation({ summary: "Makes a collection", description: "The user's own, or a team's or an organisation's they run: photos (100 at most), videos (50) and sounds (50) of the same owner's Media." })
  create(@Body() dto: CreateMediaCollectionDto, @SignedIn() user: AuthenticatedUser): Promise<MediaCollectionDetail> {
    return this.collections.create(user, dto);
  }

  @Get(":collectionId")
  @ApiOperation({ summary: "One collection: what it holds, in order, and the sets it was put in" })
  get(@Param("collectionId") collectionId: string, @SignedIn() user: AuthenticatedUser): Promise<MediaCollectionDetail> {
    return this.collections.get(user, collectionId);
  }

  @Patch(":collectionId")
  @ApiOperation({ summary: "Changes a collection", description: "Its name, how a set shows or plays it at first, what's in it and its order; by its owner's admins and whoever made it. The sets it's in don't change: who edits one is told, and may take what changed." })
  update(@Param("collectionId") collectionId: string, @Body() dto: UpdateMediaCollectionDto, @SignedIn() user: AuthenticatedUser): Promise<MediaCollectionDetail> {
    return this.collections.update(user, collectionId, dto);
  }

  @Delete(":collectionId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Deletes a collection", description: "What it held stays in Media, and in the sets it was put in." })
  remove(@Param("collectionId") collectionId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.collections.remove(user, collectionId);
  }
}

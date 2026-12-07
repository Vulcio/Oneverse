import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import { CreateSongRequestSchema, DeclineSongRequestSchema, FulfilSongRequestSchema, ListSongRequestsQuerySchema, ReviewSongRequestSchema } from "@oneverse/core";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { zodDto } from "../common/zod-validation.js";
import { SongRequestLibraryService } from "./song-request-library.service.js";

class CreateSongRequestDto extends zodDto(CreateSongRequestSchema) {}
class ListSongRequestsQueryDto extends zodDto(ListSongRequestsQuerySchema) {}
class FulfilSongRequestDto extends zodDto(FulfilSongRequestSchema) {}
class ReviewSongRequestDto extends zodDto(ReviewSongRequestSchema) {}
class DeclineSongRequestDto extends zodDto(DeclineSongRequestSchema) {}

/**
 * Library > Requests (issue #644): songs asked for a team or an organisation,
 * asked, voted for, fulfilled, reviewed and declined. Open to anyone in it,
 * with or without Songverse of their own: asking is planning too.
 */
@Controller("song-requests")
export class SongRequestsController {
  constructor(private readonly requests: SongRequestLibraryService) {}

  @Get()
  list(@SignedIn() user: AuthenticatedUser, @Query() query: ListSongRequestsQueryDto) {
    return this.requests.list(user, query);
  }

  @Get("count")
  count(@SignedIn() user: AuthenticatedUser) {
    return this.requests.count(user);
  }

  @Get("targets")
  targets(@SignedIn() user: AuthenticatedUser) {
    return this.requests.targets(user);
  }

  @Get(":id")
  get(@SignedIn() user: AuthenticatedUser, @Param("id") id: string) {
    return this.requests.get(user, id);
  }

  @Post()
  create(@SignedIn() user: AuthenticatedUser, @Body() dto: CreateSongRequestDto) {
    return this.requests.create(user, dto);
  }

  @Put(":id/vote")
  vote(@SignedIn() user: AuthenticatedUser, @Param("id") id: string) {
    return this.requests.vote(user, id, true);
  }

  @Delete(":id/vote")
  unvote(@SignedIn() user: AuthenticatedUser, @Param("id") id: string) {
    return this.requests.vote(user, id, false);
  }

  @Post(":id/fulfil")
  @HttpCode(200)
  fulfil(@SignedIn() user: AuthenticatedUser, @Param("id") id: string, @Body() dto: FulfilSongRequestDto) {
    return this.requests.fulfil(user, id, dto.songVersionId);
  }

  @Post(":id/review")
  @HttpCode(200)
  review(@SignedIn() user: AuthenticatedUser, @Param("id") id: string, @Body() dto: ReviewSongRequestDto) {
    return this.requests.review(user, id, dto);
  }

  @Post(":id/decline")
  @HttpCode(200)
  decline(@SignedIn() user: AuthenticatedUser, @Param("id") id: string, @Body() dto: DeclineSongRequestDto) {
    return this.requests.decline(user, id, dto);
  }

  @Delete(":id")
  @HttpCode(204)
  withdraw(@SignedIn() user: AuthenticatedUser, @Param("id") id: string) {
    return this.requests.withdraw(user, id);
  }
}

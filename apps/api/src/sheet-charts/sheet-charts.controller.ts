import { Controller, Delete, Get, Param, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import { SongbookOwnerGuard } from "../common/guards/songbook-owner.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { SheetChartsService } from "./sheet-charts.service.js";

/** A songbook's charts from its songs' sheet music (issue #1099), for who edits it. */
@ApiTags("sheet-charts")
@ApiBearerAuth()
@Feature("sheetMusic")
@UseGuards(SongbookOwnerGuard)
@Controller("songbooks/:songbookId/sheet-charts")
export class SheetChartsController {
  constructor(private readonly charts: SheetChartsService) {}

  @Get()
  @ApiOkResponse({ description: "How many songs can take a chart, chords or bars from their sheet music, and how the last time went." })
  state(@Param("songbookId") songbookId: string, @SignedIn() user: AuthenticatedUser) {
    return this.charts.state(user, songbookId);
  }

  @RateLimit("heavy")
  @Post()
  @ApiOkResponse({ description: "Those songs take it, one after another in the background. The words and chords a song has stay as they are." })
  start(@Param("songbookId") songbookId: string, @SignedIn() user: AuthenticatedUser) {
    return this.charts.start(user, songbookId);
  }

  @Delete()
  @ApiOkResponse({ description: "The songs it hasn't come to are left as they are; those done stay done." })
  stop(@Param("songbookId") songbookId: string, @SignedIn() user: AuthenticatedUser) {
    return this.charts.stop(user, songbookId);
  }

  @RateLimit("heavy")
  @Post("undo")
  @ApiOkResponse({ description: "The songs changed the last time go back to how they were, but those changed since." })
  undo(@Param("songbookId") songbookId: string, @SignedIn() user: AuthenticatedUser) {
    return this.charts.undo(user, songbookId);
  }
}

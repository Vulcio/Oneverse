import { Body, Controller, Delete, Get, Param, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { SongbookOwnerGuard } from "../common/guards/songbook-owner.guard.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { ConvertSongbookSheetsDto } from "./dto.js";
import { SongbookSheetConversionService } from "./songbook-sheet-conversion.service.js";

/** A whole songbook's PDFs made into sheet music (issue #1086), for who edits it. */
@ApiTags("sheet-conversion")
@ApiBearerAuth()
@Feature("sheetMusic")
@UseGuards(SongbookOwnerGuard)
@Controller("songbooks/:songbookId/sheet-conversions")
export class SongbookSheetConversionController {
  constructor(private readonly conversions: SongbookSheetConversionService) {}

  @Get()
  @ApiOkResponse({ description: "The songbook's PDFs without a sheet, with one an earlier converter made, or that couldn't be converted, and how far those asked for are." })
  state(@Param("songbookId") songbookId: string, @SignedIn() user: AuthenticatedUser) {
    return this.conversions.state(user, songbookId);
  }

  @RateLimit("heavy")
  @Post()
  @ApiOkResponse({ description: "Those PDFs wait to be made into sheet music, sent a few at a time." })
  start(@Param("songbookId") songbookId: string, @Body() dto: ConvertSongbookSheetsDto, @SignedIn() user: AuthenticatedUser) {
    return this.conversions.start(user, songbookId, dto.which);
  }

  @Delete()
  @ApiOkResponse({ description: "Those not sent yet are no longer asked for; the few already sent finish." })
  stop(@Param("songbookId") songbookId: string, @SignedIn() user: AuthenticatedUser) {
    return this.conversions.stop(user, songbookId);
  }
}

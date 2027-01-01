import { Controller, Get, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { SheetConversionService } from "./sheet-conversion.service.js";

/** A song's PDF made into sheet music (issue #1062). */
@ApiTags("sheet-conversion")
@ApiBearerAuth()
@Feature("sheetMusic")
@Controller("song-versions/:songVersionId")
export class SheetConversionController {
  constructor(private readonly conversions: SheetConversionService) {}

  @Get("sheet-conversions")
  @ApiOkResponse({ description: "The version of the converter the song's Sonic server has (null: it has none, or you may not use it), and each PDF's last conversion." })
  list(@Param("songVersionId") songVersionId: string, @SignedIn() user: AuthenticatedUser) {
    return this.conversions.list(user, songVersionId);
  }

  @RateLimit("heavy")
  @Post("attachments/:attachmentId/sheet-conversion")
  @ApiOkResponse({ description: "The PDF is sent to be made into sheet music; the sheet joins the song's files when it's done." })
  start(@Param("songVersionId") songVersionId: string, @Param("attachmentId") attachmentId: string, @SignedIn() user: AuthenticatedUser) {
    return this.conversions.start(user, songVersionId, attachmentId);
  }
}

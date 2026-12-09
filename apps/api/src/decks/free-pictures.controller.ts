import { BadRequestException, Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { DeckFreePictureSchema, FREE_PICTURE_PROVIDERS, FreePictureKeysSchema, FreePictureSearchSchema, type FreePictureProvider } from "@oneverse/core";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import { GlobalAdminGuard } from "../common/guards/global-admin.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { zodDto } from "../common/zod-validation.js";
import { DecksService } from "./decks.service.js";
import { FreePicturesService } from "./free-pictures.service.js";

class FreePictureSearchDto extends zodDto(FreePictureSearchSchema) {}
class DeckFreePictureDto extends zodDto(DeckFreePictureSchema) {}
class FreePictureKeysDto extends zodDto(FreePictureKeysSchema) {}

/**
 * Free pictures for slides (issue #648): Pexels and Pixabay, searched with
 * the keys the admin sets here (else the environment's), and a found one
 * kept with a deck.
 */
@ApiTags("decks")
@ApiBearerAuth()
@Controller()
export class FreePicturesController {
  constructor(
    private readonly pictures: FreePicturesService,
    private readonly decks: DecksService,
  ) {}

  @Get("free-pictures")
  @Feature("slides")
  @ApiOperation({ summary: "Which free picture providers can be searched", description: "Those with an API key, set in Admin or the server's environment." })
  available() {
    return this.pictures.available();
  }

  @Get("free-pictures/search")
  @Feature("slides")
  @ApiOperation({ summary: "Searches free pictures", description: "A page of 24 from Pexels or Pixabay, each with a small version to show and who took it. Kept a day." })
  search(@Query() query: FreePictureSearchDto) {
    return this.pictures.search(query);
  }

  @Post("decks/:deckId/files/free-picture")
  @Feature("slides")
  @ApiOperation({ summary: "Adds a free picture to a deck's files", description: "Downloaded by the server from the provider and kept with the deck; answers the file and the credit to show with it (who took it, and where it's from)." })
  addFreePicture(@Param("deckId") deckId: string, @Body() dto: DeckFreePictureDto, @SignedIn() user: AuthenticatedUser) {
    return this.decks.addFreePicture(user, deckId, dto.provider, dto.id);
  }

  @Get("admin/free-pictures")
  @UseGuards(GlobalAdminGuard)
  settings() {
    return this.pictures.settings();
  }

  @Put("admin/free-pictures")
  @UseGuards(GlobalAdminGuard)
  saveKeys(@Body() dto: FreePictureKeysDto) {
    return this.pictures.saveKeys(dto);
  }

  @Post("admin/free-pictures/:provider/test")
  @HttpCode(HttpStatus.OK)
  @UseGuards(GlobalAdminGuard)
  test(@Param("provider") provider: string) {
    if (!FREE_PICTURE_PROVIDERS.includes(provider as FreePictureProvider)) throw new BadRequestException(["provider must be pexels or pixabay"]);
    return this.pictures.test(provider as FreePictureProvider);
  }
}

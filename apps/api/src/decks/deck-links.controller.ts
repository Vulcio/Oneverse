import { Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Put, Req, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from "@nestjs/swagger";
import { DeckLinkSchema } from "@oneverse/core";
import type { Request, Response } from "express";
import { Public } from "../common/decorators/public.decorator.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { zodDto } from "../common/zod-validation.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { DeckLinksService } from "./deck-links.service.js";

class DeckLinkDto extends zodDto(DeckLinkSchema) {}

/** A deck's public link (issue #905), for who manages the deck. */
@ApiTags("decks")
@ApiBearerAuth()
@Controller("decks/:deckId/link")
@Feature("slides")
export class DeckLinksController {
  constructor(private readonly links: DeckLinksService) {}

  @Get()
  @ApiOperation({ summary: "A deck's public link", description: "`link`, null when there's none. For who owns the deck, or an admin of the team or organisation that does." })
  get(@Param("deckId") deckId: string, @SignedIn() user: AuthenticatedUser): ReturnType<DeckLinksService["get"]> {
    return this.links.get(user, deckId);
  }

  @Put()
  @ApiOperation({ summary: "Turns a deck's public link on", description: "Anyone who has the address then views the slides without an account, until `expiresAt` if given. Already on, only its last day changes." })
  save(@Param("deckId") deckId: string, @Body() dto: DeckLinkDto, @SignedIn() user: AuthenticatedUser): ReturnType<DeckLinksService["save"]> {
    return this.links.save(user, deckId, dto);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Turns a deck's public link off", description: "At once and for good: turned on again, the deck gets a new address." })
  remove(@Param("deckId") deckId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.links.remove(user, deckId);
  }
}

/** What a deck's public link opens (issue #905), without signing in. */
@ApiTags("decks")
@Controller("public/decks/:token")
@Public()
export class PublicDecksController {
  constructor(private readonly links: DeckLinksService) {}

  // A room opening the link from one network shares an address, as for a quiz's code.
  @RateLimit("quiz")
  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "A presentation, from its public link", description: "Its slides as they are now, without the speaker's notes, the hidden slides nothing opens, or whose it is. 404 once the link is turned off or past its last day." })
  open(@Param("token") token: string): ReturnType<DeckLinksService["open"]> {
    return this.links.open(token);
  }

  @RateLimit("none")
  @Get("files/:fileId")
  @ApiExcludeEndpoint()
  sendFile(@Param("token") token: string, @Param("fileId") fileId: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    return this.links.sendFile(token, fileId, req, res);
  }
}

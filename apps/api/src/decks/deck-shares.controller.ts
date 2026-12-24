import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { ShareDto } from "../people/people.dto.js";
import { DeckSharesService } from "./deck-shares.service.js";

/** Who a deck is shared with by name (issue #921), for who manages the deck. */
@ApiTags("decks")
@ApiBearerAuth()
@Controller("decks/:deckId")
@Feature("slides")
export class DeckSharesController {
  constructor(private readonly shares: DeckSharesService) {}

  @Get("shares")
  @ApiOperation({ summary: "Who a deck is shared with", description: "People, teams and organisations, each to view or to edit. For who owns the deck, or an admin of the team or organisation that does." })
  list(@SignedIn() user: AuthenticatedUser, @Param("deckId") deckId: string): ReturnType<DeckSharesService["list"]> {
    return this.shares.list(user, deckId);
  }

  @Put("shares/users/:userId")
  @ApiOperation({ summary: "Shares a deck with someone", description: "One of the user's people or teammates, to view or to edit; or changes which." })
  shareWithUser(@SignedIn() user: AuthenticatedUser, @Param("deckId") deckId: string, @Param("userId") id: string, @Body() dto: ShareDto): ReturnType<DeckSharesService["share"]> {
    return this.shares.share(user, deckId, { kind: "user", id }, dto.canEdit);
  }

  @Put("shares/teams/:teamId")
  @ApiOperation({ summary: "Shares a deck with a team", description: "One the user is in: its members, now and later." })
  shareWithTeam(@SignedIn() user: AuthenticatedUser, @Param("deckId") deckId: string, @Param("teamId") id: string, @Body() dto: ShareDto): ReturnType<DeckSharesService["share"]> {
    return this.shares.share(user, deckId, { kind: "team", id }, dto.canEdit);
  }

  @Put("shares/organizations/:organizationId")
  @ApiOperation({ summary: "Shares a deck with an organisation", description: "One the user is in, to view: `canEdit` must be false." })
  shareWithOrganization(@SignedIn() user: AuthenticatedUser, @Param("deckId") deckId: string, @Param("organizationId") id: string, @Body() dto: ShareDto): ReturnType<DeckSharesService["share"]> {
    return this.shares.share(user, deckId, { kind: "organization", id }, dto.canEdit);
  }

  @Delete("shares/users/:userId")
  unshareUser(@SignedIn() user: AuthenticatedUser, @Param("deckId") deckId: string, @Param("userId") id: string): ReturnType<DeckSharesService["unshare"]> {
    return this.shares.unshare(user, deckId, { kind: "user", id });
  }

  @Delete("shares/teams/:teamId")
  unshareTeam(@SignedIn() user: AuthenticatedUser, @Param("deckId") deckId: string, @Param("teamId") id: string): ReturnType<DeckSharesService["unshare"]> {
    return this.shares.unshare(user, deckId, { kind: "team", id });
  }

  @Delete("shares/organizations/:organizationId")
  unshareOrganization(@SignedIn() user: AuthenticatedUser, @Param("deckId") deckId: string, @Param("organizationId") id: string): ReturnType<DeckSharesService["unshare"]> {
    return this.shares.unshare(user, deckId, { kind: "organization", id });
  }

  @Post("leave")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Leaves a deck shared with the user", description: "One shared with a team or an organisation of theirs stays." })
  leave(@SignedIn() user: AuthenticatedUser, @Param("deckId") deckId: string): Promise<void> {
    return this.shares.leave(user, deckId);
  }
}

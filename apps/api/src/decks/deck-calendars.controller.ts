import { Body, Controller, Get, HttpCode, HttpStatus, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { DeckCalendarPreviewSchema } from "@oneverse/core";
import { Feature } from "../common/guards/feature.guard.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { zodDto } from "../common/zod-validation.js";
import { DeckCalendarsService } from "./deck-calendars.service.js";

class DeckCalendarPreviewDto extends zodDto(DeckCalendarPreviewSchema) {}

/** Setting up a calendar on a slide (issue #650). */
@ApiTags("decks")
@ApiBearerAuth()
@Controller("deck-calendars")
@Feature("slides")
export class DeckCalendarsController {
  constructor(private readonly calendars: DeckCalendarsService) {}

  @Get()
  @ApiOperation({ summary: "The calendars the user may put on a slide", description: "Their organisations' and the teams' they see, with their event types." })
  sources(@SignedIn() user: AuthenticatedUser): ReturnType<DeckCalendarsService["sources"]> {
    return this.calendars.sources(user);
  }

  @Post("preview")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "A calendar's events", description: "As a slide would show them: coming dates of events shown on screens. `leftOut`: the user's other events it would show if they were, and whether they may mark them." })
  preview(@Body() dto: DeckCalendarPreviewDto, @SignedIn() user: AuthenticatedUser): ReturnType<DeckCalendarsService["preview"]> {
    return this.calendars.preview(user, dto);
  }
}

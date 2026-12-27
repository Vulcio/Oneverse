import { Body, Controller, Delete, Get, Headers, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Res, UnauthorizedException, BadRequestException } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AskScreenSchema, BorrowableScreensQuerySchema, BorrowScreenSchema, DateScreensQuerySchema, DeclineScreenRequestSchema, ScreenRequestsQuerySchema, ClaimScreenPairingSchema, ConfirmScreenPairingSchema, PickScreenSetSchema, PickScreenThemeSchema, ScreenCurrentQuerySchema, StartScreenPairingSchema, UpdateScreenSchema, SetScreenTemplateSchema, ScreenTemplatesQuerySchema } from "@oneverse/core";
import type { Response } from "express";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { Public } from "../common/decorators/public.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { zodDto } from "../common/zod-validation.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { ScreenRequestsService } from "./screen-requests.service.js";
import { ScreensService } from "./screens.service.js";

class ConfirmScreenPairingDto extends zodDto(ConfirmScreenPairingSchema) {}
class ClaimScreenPairingDto extends zodDto(ClaimScreenPairingSchema) {}
class StartScreenPairingDto extends zodDto(StartScreenPairingSchema) {}
class UpdateScreenDto extends zodDto(UpdateScreenSchema) {}
class ScreenCurrentQueryDto extends zodDto(ScreenCurrentQuerySchema) {}
class PickScreenSetDto extends zodDto(PickScreenSetSchema) {}
class PickScreenThemeDto extends zodDto(PickScreenThemeSchema) {}
class SetScreenTemplateDto extends zodDto(SetScreenTemplateSchema) {}
class ScreenTemplatesQueryDto extends zodDto(ScreenTemplatesQuerySchema) {}
class BorrowScreenDto extends zodDto(BorrowScreenSchema) {}
class BorrowableScreensQueryDto extends zodDto(BorrowableScreensQuerySchema) {}
class AskScreenDto extends zodDto(AskScreenSchema) {}
class DeclineScreenRequestDto extends zodDto(DeclineScreenRequestSchema) {}
class ScreenRequestsQueryDto extends zodDto(ScreenRequestsQuerySchema) {}
class DateScreensQueryDto extends zodDto(DateScreensQuerySchema) {}

/** A screen's token, sent as `Authorization: Screen <token>`. */
function screenToken(header: string | undefined): string {
  const match = /^Screen\s+(\S+)$/.exec(header ?? "");
  if (!match) throw new UnauthorizedException("Missing screen token");
  return match[1]!;
}

/** Screens (issue #186): pairing one by its code, what it shows, and the screens of a set. */
@ApiTags("screens")
@ApiBearerAuth()
@Controller("screens")
export class ScreensController {
  constructor(
    private readonly screens: ScreensService,
    private readonly requestsService: ScreenRequestsService,
  ) {}

  /** A screen asks for a code to show (no sign-in). */
  @Public()
  @RateLimit("heavy")
  @Post("pairings")
  startPairing(@Body() dto: StartScreenPairingDto): ReturnType<ScreensService["startPairing"]> {
    return this.screens.startPairing(dto?.kind ?? "SCREEN");
  }

  /** The screen asks for its token, every couple of seconds: 202 until someone confirms its code. */
  @Public()
  @RateLimit("none")
  @Post("pairings/:pairingId/claim")
  async claim(@Param("pairingId") pairingId: string, @Body() dto: ClaimScreenPairingDto, @Res({ passthrough: true }) res: Response) {
    const claimed = await this.screens.claim(pairingId, dto.secret);
    if (!claimed) res.status(HttpStatus.ACCEPTED);
    return claimed ?? { pending: true };
  }

  /** A code someone typed or scanned, before they confirm it. */
  @Get("pairings/:code")
  checkCode(@Param("code") code: string, @SignedIn() _user: AuthenticatedUser): ReturnType<ScreensService["checkCode"]> {
    return this.screens.checkCode(code);
  }

  @Post("pairings/:code/confirm")
  confirm(@Param("code") code: string, @Body() dto: ConfirmScreenPairingDto, @SignedIn() user: AuthenticatedUser): ReturnType<ScreensService["confirm"]> {
    return this.screens.confirm(user, code, dto);
  }

  /** What the screen signed in by its token shows: itself and its set. */
  @Public()
  @RateLimit("none")
  @Get("current")
  current(@Headers("authorization") authorization: string | undefined, @Query() query: ScreenCurrentQueryDto): ReturnType<ScreensService["current"]> {
    return this.screens.current(screenToken(authorization), query);
  }

  /** The sets the screen offers to pick from (issue #274): its owner's, upcoming first, then the archive. */
  @Public()
  @Get("current/sets")
  sets(@Headers("authorization") authorization: string | undefined, @Query() query: ScreenCurrentQueryDto): ReturnType<ScreensService["sets"]> {
    return this.screens.sets(screenToken(authorization), query.today ?? new Date().toISOString().slice(0, 10));
  }

  /** A set picked on the screen for today (issue #274); null goes back to the day's own. */
  @Public()
  @Post("current/set")
  @HttpCode(HttpStatus.OK)
  pick(@Headers("authorization") authorization: string | undefined, @Body() dto: PickScreenSetDto): ReturnType<ScreensService["pick"]> {
    return this.screens.pick(screenToken(authorization), dto.setlistId, dto.today);
  }

  /** Its set's quizzes played from Live (issue #709): their codes, players and answers counted, as its Quiz slides show them. */
  @Public()
  @RateLimit("none")
  @Get("current/quiz-runs")
  quizRuns(@Headers("authorization") authorization: string | undefined): ReturnType<ScreensService["quizRuns"]> {
    return this.screens.quizRuns(screenToken(authorization));
  }

  /** The themes the screen offers (issue #276): its owner's saved ones, and the one it has. */
  @Public()
  @Get("current/themes")
  themes(@Headers("authorization") authorization: string | undefined): ReturnType<ScreensService["themeOptions"]> {
    return this.screens.themeOptions(screenToken(authorization));
  }

  /** A theme picked on the screen (issue #276), kept on it. */
  @Public()
  @Post("current/theme")
  @HttpCode(HttpStatus.OK)
  pickTheme(@Headers("authorization") authorization: string | undefined, @Body() dto: PickScreenThemeDto): ReturnType<ScreensService["pickTheme"]> {
    return this.screens.pickTheme(screenToken(authorization), { themeId: dto.themeId, themeTemplate: dto.themeTemplate, for: dto.for });
  }

  /** The screens showing a set (for who leads it), or the user's own. */
  @Get()
  list(@Query("setlistId") setlistId: string | undefined, @SignedIn() user: AuthenticatedUser): ReturnType<ScreensService["list"]> {
    return this.screens.list(user, typeof setlistId === "string" && setlistId ? setlistId : undefined);
  }

  /** How the screens showing a set look (issue #358), for its operator's console. */
  @Get("looks")
  looks(@Query("setlistId") setlistId: string | undefined, @SignedIn() user: AuthenticatedUser): ReturnType<ScreensService["looks"]> {
    if (typeof setlistId !== "string" || !setlistId) throw new BadRequestException(["setlistId should not be empty"]);
    return this.screens.looks(user, setlistId);
  }

  /** Whose a screen paired now can be (issues #222, #322): the teams and organisations they run, or whose screens they manage by a role. */
  /** The screens one may borrow for a set (issue #480). */
  @Get("borrowable")
  borrowable(@Query() query: BorrowableScreensQueryDto, @SignedIn() user: AuthenticatedUser): ReturnType<ScreensService["borrowable"]> {
    return this.screens.borrowable(user, query.setlistId, query.all);
  }

  /** The requests for an organisation's screens waiting for the user's answer (issue #623). */
  @Get("requests")
  requests(@Query() query: ScreenRequestsQueryDto, @SignedIn() user: AuthenticatedUser): ReturnType<ScreenRequestsService["pending"]> {
    return this.requestsService.pending(user, query);
  }

  /** An event date's organisation's screens, and whether its team uses each or asked (issue #623). */
  @Get("for-date")
  forDate(@Query() query: DateScreensQueryDto, @SignedIn() user: AuthenticatedUser): ReturnType<ScreenRequestsService["forDate"]> {
    return this.requestsService.forDate(user, query.eventId, query.date);
  }

  @Post("requests/:requestId/approve")
  @HttpCode(HttpStatus.NO_CONTENT)
  approveRequest(@Param("requestId") requestId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.requestsService.approve(user, requestId);
  }

  @Post("requests/:requestId/decline")
  @HttpCode(HttpStatus.NO_CONTENT)
  declineRequest(@Param("requestId") requestId: string, @Body() dto: DeclineScreenRequestDto, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.requestsService.decline(user, requestId, dto.note);
  }

  /** A team asks to use an organisation's screen for one of its dates (issue #623). */
  @Post(":screenId/requests")
  ask(@Param("screenId") screenId: string, @Body() dto: AskScreenDto, @SignedIn() user: AuthenticatedUser): ReturnType<ScreenRequestsService["ask"]> {
    return this.requestsService.ask(user, screenId, dto);
  }

  @Get("owners")
  owners(@SignedIn() user: AuthenticatedUser): ReturnType<ScreensService["pairingOwners"]> {
    return this.screens.pairingOwners(user);
  }

  @Patch(":screenId")
  update(@Param("screenId") screenId: string, @Body() dto: UpdateScreenDto, @SignedIn() user: AuthenticatedUser): ReturnType<ScreensService["update"]> {
    return this.screens.update(user, screenId, dto);
  }

  /** A pairing code shown on it again (issue #284): another profile, beside this one. */
  /** The screen shows this set for a while (issue #480), then what it showed before. */
  @Post(":screenId/borrow")
  borrow(@Param("screenId") screenId: string, @Body() dto: BorrowScreenDto, @SignedIn() user: AuthenticatedUser): ReturnType<ScreensService["borrow"]> {
    return this.screens.borrow(user, screenId, dto);
  }

  /** The templates it offers in the operator's console (issue #1025), for the set it shows. */
  @Get(":screenId/templates")
  templates(@Param("screenId") screenId: string, @Query() query: ScreenTemplatesQueryDto, @SignedIn() user: AuthenticatedUser): ReturnType<ScreensService["templateChoices"]> {
    return this.screens.templateChoices(user, screenId, query.setlistId);
  }

  /** One picked there (issue #1025): for that set alone, kept, or the screen's own again. */
  @Put(":screenId/template")
  @HttpCode(204)
  setTemplate(@Param("screenId") screenId: string, @Body() dto: SetScreenTemplateDto, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.screens.setTemplate(user, screenId, dto);
  }

  /** A borrowed screen given back now (issue #480). */
  @Post(":screenId/give-back")
  @HttpCode(HttpStatus.NO_CONTENT)
  giveBack(@Param("screenId") screenId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.screens.giveBack(user, screenId);
  }

  @Post(":screenId/pair-again")
  @HttpCode(HttpStatus.NO_CONTENT)
  pairAgain(@Param("screenId") screenId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.screens.pairAgain(user, screenId);
  }

  /** Disconnects it: its token stops working, and it goes back to showing a code. */
  @Delete(":screenId")
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param("screenId") screenId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.screens.remove(user, screenId);
  }
}

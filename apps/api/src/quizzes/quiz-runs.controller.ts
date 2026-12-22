import { Body, Controller, Delete, Get, Header, Headers, HttpCode, HttpStatus, Param, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import { HideQuizWordSchema, JoinQuizRunSchema, MoveQuizRunSchema, QuizAnswerSchema, QuizClockSchema, QuizJoiningSchema } from "@oneverse/core";
import { Public } from "../common/decorators/public.decorator.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { zodDto } from "../common/zod-validation.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { QuizRunsService } from "./quiz-runs.service.js";

class MoveQuizRunDto extends zodDto(MoveQuizRunSchema) {}
class JoinQuizRunDto extends zodDto(JoinQuizRunSchema) {}
class QuizAnswerDto extends zodDto(QuizAnswerSchema) {}
class HideQuizWordDto extends zodDto(HideQuizWordSchema) {}
class QuizClockDto extends zodDto(QuizClockSchema) {}
class QuizJoiningDto extends zodDto(QuizJoiningSchema) {}

const PARTICIPANT = { name: "X-Quiz-Participant", required: false, description: "A phone's token, given when it joined" } as const;

/**
 * A quiz's runs (issue #700). Phones join and answer without an account, so
 * these routes aren't behind the quizzes feature: whoever runs one had it.
 * Starting one is `POST /quizzes/:quizId/runs`. A room's phones share one
 * address on its wifi, so the per-address limit would stop them: a code looked
 * up and a run joined have a higher limit of their own (issue #783), and the
 * rest is bounded by the run (500 people, one answer each per question).
 */
@ApiTags("quizzes")
@Controller("quiz-runs")
export class QuizRunsController {
  constructor(private readonly runs: QuizRunsService) {}

  @Public()
  @RateLimit("quiz")
  @Get("code/:code")
  @ApiOperation({ summary: "A run by its code", description: "Its quiz's name and whether it takes people, before joining." })
  atCode(@Param("code") code: string): ReturnType<QuizRunsService["atCode"]> {
    return this.runs.atCode(code);
  }

  @Public()
  @RateLimit("quiz")
  @Post("code/:code/join")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Joins a run", description: "Signed in (a Bearer token): under their first name, the same player from any device. Otherwise under `name`. Gives the token the phone answers with; `token` joins again as the same player. 409 QUIZ_RUN_FULL with 500 people in, QUIZ_JOINING_CLOSED once whoever runs it closed joining." })
  join(@Param("code") code: string, @Body() dto: JoinQuizRunDto, @Headers("authorization") bearer: string | undefined): ReturnType<QuizRunsService["join"]> {
    return this.runs.join(code, dto, bearer);
  }

  @Public()
  @RateLimit("none")
  @Get(":runId")
  @ApiHeader(PARTICIPANT)
  @ApiOperation({ summary: "A run", description: "For a phone in it (its token): the question asked without its right answers, and its own answer. For its presenter (signed in): everything, the answers counted as they come." })
  get(@Param("runId") runId: string, @Headers("x-quiz-participant") token: string | undefined, @Headers("authorization") bearer: string | undefined): ReturnType<QuizRunsService["get"]> {
    return this.runs.get(runId, token, bearer);
  }

  @Public()
  @RateLimit("none")
  @Post(":runId/answers")
  @ApiHeader(PARTICIPANT)
  @ApiOperation({ summary: "Answers the question asked", description: "Once, while it's open: 409 QUIZ_ANSWER_CLOSED after its time, QUIZ_ANSWERED a second time. A right answer scores 500 to 1,000 points, more the quicker (twice for a question worth double)." })
  answer(@Param("runId") runId: string, @Headers("x-quiz-participant") token: string | undefined, @Body() dto: QuizAnswerDto): ReturnType<QuizRunsService["answer"]> {
    return this.runs.answer(runId, token, dto);
  }

  @ApiBearerAuth()
  @Feature("quizzes")
  @Patch(":runId")
  @ApiOperation({ summary: "Moves a run", description: "Its presenter's: a question asked (`asking`, its time starts), its results (its time stops), back to waiting (`lobby`) or over (`ended`)." })
  move(@Param("runId") runId: string, @Body() dto: MoveQuizRunDto, @SignedIn() user: AuthenticatedUser): ReturnType<QuizRunsService["move"]> {
    return this.runs.move(user, runId, dto);
  }

  @ApiBearerAuth()
  @Feature("quizzes")
  @Get(":runId/results")
  @ApiOperation({ summary: "A run's results", description: "Issue #711: its players ranked and each question's answers counted. For the quiz's editors and whoever ran it. A question marked anonymous is counted, never shown with names." })
  results(@Param("runId") runId: string, @SignedIn() user: AuthenticatedUser): ReturnType<QuizRunsService["results"]> {
    return this.runs.results(user, runId);
  }

  @ApiBearerAuth()
  @Feature("quizzes")
  @Get(":runId/results.csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="quiz-results.csv"')
  @ApiOperation({ summary: "A run's results as a spreadsheet", description: "A row a player: place, name, score, right answers, then each question's answer and points (an anonymous question's answer left blank)." })
  csv(@Param("runId") runId: string, @SignedIn() user: AuthenticatedUser): Promise<string> {
    return this.runs.resultsCsv(user, runId);
  }

  @ApiBearerAuth()
  @Feature("quizzes")
  @Delete(":runId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Deletes a run's results", description: "Its players and answers with it. Refused while it's played (409 QUIZ_RUN_OPEN): end it first." })
  remove(@Param("runId") runId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.runs.remove(user, runId);
  }

  @ApiBearerAuth()
  @Feature("quizzes")
  @Post(":runId/words")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Hides a word, or shows it again", description: "Issue #713: every answer to the question with that word, however it's written, kept off the screens and phones. For whoever runs it, who may also show a word a bad-word list caught." })
  hideWord(@Param("runId") runId: string, @Body() dto: HideQuizWordDto, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.runs.hideWord(user, runId, dto);
  }

  @ApiBearerAuth()
  @Feature("quizzes")
  @Post(":runId/clock")
  @ApiOperation({ summary: "Pauses the question asked, starts it again, gives it more time, or closes its answers now", description: "Issue #714: for whoever runs it. Paused, answers wait (409 QUIZ_PAUSED) and its time left is kept; 409 QUIZ_NOT_ASKING when no question is asked." })
  clock(@Param("runId") runId: string, @Body() dto: QuizClockDto, @SignedIn() user: AuthenticatedUser): ReturnType<QuizRunsService["clock"]> {
    return this.runs.clock(user, runId, dto);
  }

  @ApiBearerAuth()
  @Feature("quizzes")
  @Post(":runId/joining")
  @ApiOperation({ summary: "Closes joining, or opens it again", description: "Issue #783: for whoever runs it. Closed, nobody new gets in (409 QUIZ_JOINING_CLOSED); those already in come back as before." })
  joining(@Param("runId") runId: string, @Body() dto: QuizJoiningDto, @SignedIn() user: AuthenticatedUser): ReturnType<QuizRunsService["joining"]> {
    return this.runs.joining(user, runId, dto);
  }

  @ApiBearerAuth()
  @Feature("quizzes")
  @Delete(":runId/participants/:participantId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Takes someone out of a run", description: "Issue #714: for whoever runs it, their answers with them (a name that can't be shown). Their phone is told it's not in the run any more." })
  removePlayer(@Param("runId") runId: string, @Param("participantId") participantId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.runs.removePlayer(user, runId, participantId);
  }
}

import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CreateQuizSchema, QuizzesQuerySchema, UpdateQuizSchema } from "@oneverse/core";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { zodDto } from "../common/zod-validation.js";
import { QuizzesService } from "./quizzes.service.js";

class CreateQuizDto extends zodDto(CreateQuizSchema) {}
class UpdateQuizDto extends zodDto(UpdateQuizSchema) {}
class QuizzesQueryDto extends zodDto(QuizzesQuerySchema) {}

/** Quizzes and polls (issue #649): a person's own, a team's or an organisation's, shown in decks by Quiz slides. */
@ApiTags("quizzes")
@ApiBearerAuth()
@Controller("quizzes")
// Not for everyone yet: Admin > Features opens them.
@Feature("quizzes")
export class QuizzesController {
  constructor(private readonly quizzes: QuizzesService) {}

  @Get()
  @ApiOperation({ summary: "The quizzes the user sees", description: "Their own, their teams' and their organisations' (or one owner's), newest change first." })
  list(@Query() query: QuizzesQueryDto, @SignedIn() user: AuthenticatedUser): ReturnType<QuizzesService["list"]> {
    return this.quizzes.list(user, query);
  }

  @Post()
  @ApiOperation({ summary: "A quiz or a poll", description: "The user's own, or with `teamId` or `organizationId` one its admins make. No questions unless a document is given." })
  create(@Body() dto: CreateQuizDto, @SignedIn() user: AuthenticatedUser): ReturnType<QuizzesService["create"]> {
    return this.quizzes.create(user, dto);
  }

  @Get(":quizId")
  @ApiOperation({ summary: "A quiz", description: "Its questions (quiz-document/v1)." })
  get(@Param("quizId") quizId: string, @SignedIn() user: AuthenticatedUser): ReturnType<QuizzesService["get"]> {
    return this.quizzes.get(user, quizId);
  }

  @Patch(":quizId")
  @ApiOperation({ summary: "Changes a quiz", description: "Its name, or its questions: ones edited from an older revision than the saved one are refused with 409 QUIZ_CHANGED. The ones replaced are kept in its history." })
  update(@Param("quizId") quizId: string, @Body() dto: UpdateQuizDto, @SignedIn() user: AuthenticatedUser): ReturnType<QuizzesService["update"]> {
    return this.quizzes.update(user, quizId, dto);
  }

  @Delete(":quizId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Deletes a quiz", description: "With its history. A deck's Quiz slide showing it shows nothing until another is chosen." })
  remove(@Param("quizId") quizId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.quizzes.remove(user, quizId);
  }

  @Get(":quizId/history")
  @ApiOperation({ summary: "A quiz's saves", description: "Newest first, the last 100." })
  history(@Param("quizId") quizId: string, @SignedIn() user: AuthenticatedUser): ReturnType<QuizzesService["history"]> {
    return this.quizzes.history(user, quizId);
  }

  @Post(":quizId/history/:revisionId/restore")
  @ApiOperation({ summary: "Brings back a save", description: "As a new save; the current one stays in the history." })
  restore(@Param("quizId") quizId: string, @Param("revisionId") revisionId: string, @SignedIn() user: AuthenticatedUser): ReturnType<QuizzesService["restore"]> {
    return this.quizzes.restore(user, quizId, revisionId);
  }
}

import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Req, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { ApiBearerAuth, ApiConsumes, ApiExcludeEndpoint, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CreateQuizSchema, FileFromMediaSchema, QuizFileQuerySchema, StartQuizRunSchema, QuizzesQuerySchema, UpdateQuizSchema } from "@oneverse/core";
import type { Request, Response } from "express";
import { Public } from "../common/decorators/public.decorator.js";
import type { UploadedDiskFile } from "../common/uploads.js";
import { UploadInterceptor } from "../uploads/upload.interceptor.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { QUIZ_FILE_LIMITS } from "./quiz-files.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { zodDto } from "../common/zod-validation.js";
import { QuizRunsService } from "./quiz-runs.service.js";
import { QuizzesService } from "./quizzes.service.js";

class FileFromMediaDto extends zodDto(FileFromMediaSchema) {}
class CreateQuizDto extends zodDto(CreateQuizSchema) {}
class UpdateQuizDto extends zodDto(UpdateQuizSchema) {}
class QuizzesQueryDto extends zodDto(QuizzesQuerySchema) {}
class QuizFileQueryDto extends zodDto(QuizFileQuerySchema) {}
class StartQuizRunDto extends zodDto(StartQuizRunSchema) {}

/** Quizzes and polls (issue #649): a person's own, a team's or an organisation's, shown in decks by Quiz slides. */
@ApiTags("quizzes")
@ApiBearerAuth()
@Controller("quizzes")
// Not for everyone yet: Admin > Features opens them.
@Feature("quizzes")
export class QuizzesController {
  constructor(
    private readonly quizzes: QuizzesService,
    private readonly runs: QuizRunsService,
  ) {}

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

  @Public()
  @RateLimit("none")
  @Get("files/:fileId")
  @ApiExcludeEndpoint()
  sendFile(@Param("fileId") fileId: string, @Query("expires") expires: string | undefined, @Query("signature") signature: string | undefined, @Req() req: Request, @Res() res: Response): Promise<void> {
    return this.quizzes.sendFile(fileId, expires, signature, req, res);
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

  @RateLimit("heavy")
  @Post(":quizId/files")
  @UseInterceptors(UploadInterceptor("file", {
    limit: ({ query }) => (query.kind === "picture" ? QUIZ_FILE_LIMITS.picture : query.kind === "audio" ? QUIZ_FILE_LIMITS.audio : QUIZ_FILE_LIMITS.video),
    allowed: { service: QuizzesService, check: (quizzes, { user, params }, bytes) => quizzes.assertCanAddFile(user, String(params.quizId), bytes) },
  }))
  @ApiConsumes("multipart/form-data")
  @ApiOperation({ summary: "Adds a picture, a sound or a video to a quiz", description: "`kind` picture: JPEG, PNG, WebP, AVIF or GIF, up to 20 MB; audio: MP3, M4A, AAC, OGG, WAV, WebM or FLAC, up to 50 MB; video: MP4 or WebM, up to 300 MB. A question then shows it by id (`media`)." })
  addFile(@Param("quizId") quizId: string, @Query() query: QuizFileQueryDto, @UploadedFile() file: UploadedDiskFile | undefined, @SignedIn() user: AuthenticatedUser): ReturnType<QuizzesService["addFile"]> {
    if (!file) throw new BadRequestException("A file is required");
    return this.quizzes.addFile(user, quizId, query.kind, file);
  }

  @Post(":quizId/files/from-media")
  @ApiOperation({ summary: "Adds something of Media to a quiz's files", description: "A photo, a video or a sound you see in Media (issue #910), for a question to show by id (`media`); a sound is up to 50 MB. Stored once: the same file as Media's. A YouTube video isn't a file, and can't be." })
  addFromMedia(@Param("quizId") quizId: string, @Body() dto: FileFromMediaDto, @SignedIn() user: AuthenticatedUser): ReturnType<QuizzesService["addFromMedia"]> {
    return this.quizzes.addFromMedia(user, quizId, dto.mediaId);
  }

  @Delete(":quizId/files/:fileId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Removes a quiz's file", description: "Refused while a question shows it." })
  removeFile(@Param("quizId") quizId: string, @Param("fileId") fileId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.quizzes.removeFile(user, quizId, fileId);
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

  @Post(":quizId/runs")
  @ApiOperation({ summary: "Starts a run of a quiz", description: "Played with phones (issue #700): by its editors, or with `deckId` the editors of a deck showing it. The presenter's run still open for it is given back rather than another started." })
  startRun(@Param("quizId") quizId: string, @Body() dto: StartQuizRunDto, @SignedIn() user: AuthenticatedUser): ReturnType<QuizRunsService["start"]> {
    return this.runs.start(user, quizId, dto);
  }

  @Get(":quizId/runs")
  @ApiOperation({ summary: "A quiz's runs", description: "Its Results page (issue #711): every run for its editors; for someone who ran it and doesn't edit it, their own. Newest first." })
  listRuns(@Param("quizId") quizId: string, @SignedIn() user: AuthenticatedUser): ReturnType<QuizRunsService["forQuiz"]> {
    return this.runs.forQuiz(user, quizId);
  }
}

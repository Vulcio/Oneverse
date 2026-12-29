import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { ApiBearerAuth, ApiConsumes, ApiExcludeEndpoint, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CreateDeckSchema, DeckBrandLogoSchema, DeckPassageSchema, DeckFileQuerySchema, DecksQuerySchema, DuplicateDeckSchema, FileFromMediaSchema, MoveDeckSchema, UpdateDeckSchema } from "@oneverse/core";
import type { Request, Response } from "express";
import { Public } from "../common/decorators/public.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import type { UploadedDiskFile } from "../common/uploads.js";
import { UploadInterceptor } from "../uploads/upload.interceptor.js";
import { zodDto } from "../common/zod-validation.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { DECK_FILE_LIMITS } from "./deck-files.js";
import { DecksService } from "./decks.service.js";

class CreateDeckDto extends zodDto(CreateDeckSchema) {}
class UpdateDeckDto extends zodDto(UpdateDeckSchema) {}
class DuplicateDeckDto extends zodDto(DuplicateDeckSchema) {}
class MoveDeckDto extends zodDto(MoveDeckSchema) {}
class DecksQueryDto extends zodDto(DecksQuerySchema) {}
class FileFromMediaDto extends zodDto(FileFromMediaSchema) {}
class DeckFileQueryDto extends zodDto(DeckFileQuerySchema) {}
class DeckBrandLogoDto extends zodDto(DeckBrandLogoSchema) {}
class DeckPassageDto extends zodDto(DeckPassageSchema) {}

/** Decks of slides (Oneverse Slides, issue #646): a person's own, a team's or an organisation's. */
@ApiTags("decks")
@ApiBearerAuth()
@Controller("decks")
// Not for everyone yet: Admin > Features opens Oneverse Slides.
@Feature("slides")
export class DecksController {
  constructor(private readonly decks: DecksService) {}

  @Get()
  @ApiOperation({ summary: "The decks the user sees", description: "Their own, their teams' and their organisations' (or one owner's), newest change first, without the archived ones (or only those), each with its first slide for a card and `canEdit`." })
  list(@Query() query: DecksQueryDto, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["list"]> {
    return this.decks.list(user, query);
  }

  @Post()
  @ApiOperation({ summary: "A deck", description: "The user's own, or with `teamId` or `organizationId` one its admins make. An empty 1920×1080 deck unless a document is given." })
  create(@Body() dto: CreateDeckDto, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["create"]> {
    return this.decks.create(user, dto);
  }

  @Public()
  @RateLimit("none")
  @Get("files/:fileId")
  @ApiExcludeEndpoint()
  sendFile(@Param("fileId") fileId: string, @Query("expires") expires: string | undefined, @Query("signature") signature: string | undefined, @Req() req: Request, @Res() res: Response): Promise<void> {
    return this.decks.sendFile(fileId, expires, signature, req, res);
  }

  @Get(":deckId")
  @ApiOperation({ summary: "A deck", description: "Its document (deck-document/v1), its files with their addresses, and whether a file is being made into slides (`importing`)." })
  get(@Param("deckId") deckId: string, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["get"]> {
    return this.decks.get(user, deckId);
  }

  @Patch(":deckId")
  @ApiOperation({ summary: "Changes a deck", description: "Its name, whether it's archived, or its document: one edited from an older revision than the saved one is refused with 409 DECK_CHANGED. The one replaced is kept in its history." })
  update(@Param("deckId") deckId: string, @Body() dto: UpdateDeckDto, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["update"]> {
    return this.decks.update(user, deckId, dto);
  }

  @Delete(":deckId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Deletes a deck", description: "With its history and files; the sets' items showing it go too." })
  remove(@Param("deckId") deckId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.decks.remove(user, deckId);
  }

  @Post(":deckId/duplicate")
  @ApiOperation({ summary: "Copies a deck", description: "With its files, not its history: its owner's when the user may change it, else the user's own. A Quiz slide shows the same quiz. For anyone who sees the deck." })
  duplicate(@Param("deckId") deckId: string, @Body() dto: DuplicateDeckDto, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["duplicate"]> {
    return this.decks.duplicate(user, deckId, dto);
  }

  @Put(":deckId/owner")
  @ApiOperation({ summary: "Gives a deck another owner", description: "A team or an organisation whose admin the user is, or the user. Its files then count in that owner's storage; the sets showing it keep it, for those who can see it." })
  move(@Param("deckId") deckId: string, @Body() dto: MoveDeckDto, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["move"]> {
    return this.decks.move(user, deckId, dto);
  }

  @Post(":deckId/passage")
  @HttpCode(HttpStatus.OK)
  @RateLimit("heavy")
  @ApiOperation({
    summary: "Reads a Bible passage to put in a deck",
    description: "From an imported Bible or a YouVersion version: its reference as that Bible names it, and its verses, to cut into slides. Nothing is kept: the deck holds only the reference, its verses read with it each time.",
  })
  passage(@Param("deckId") deckId: string, @Body() dto: DeckPassageDto, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["passage"]> {
    return this.decks.passage(user, deckId, dto);
  }

  @Post(":deckId/download")
  @HttpCode(HttpStatus.OK)
  @RateLimit("heavy")
  @ApiOperation({ summary: "Downloads a deck as a file", description: "`url`, theirs for an hour: the deck as a Oneverse presentation (.oneverse), with the files its slides show and its quizzes, to open again with `POST /decks/:deckId/import`, here or on another server. For anyone who sees the deck." })
  download(@Param("deckId") deckId: string, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["downloadLink"]> {
    return this.decks.downloadLink(user, deckId);
  }

  @Public()
  @Get(":deckId/file")
  @ApiExcludeEndpoint()
  sendPackage(@Param("deckId") deckId: string, @Query("user") userId: string | undefined, @Query("expires") expires: string | undefined, @Query("signature") signature: string | undefined, @Res() res: Response): Promise<void> {
    return this.decks.sendPackage(deckId, userId, expires, signature, res);
  }

  @Get(":deckId/history")
  @ApiOperation({ summary: "A deck's saves", description: "Newest first: the deck as it is now (`current`, its id `now`), then the last 100 before it. One person's changes within 10 minutes are one." })
  history(@Param("deckId") deckId: string, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["history"]> {
    return this.decks.history(user, deckId);
  }

  @Get(":deckId/history/:revisionId")
  @ApiOperation({ summary: "One of a deck's saves", description: "Its slides as they were, and what it changed from the one before it. Files removed since are left out." })
  save(@Param("deckId") deckId: string, @Param("revisionId") revisionId: string, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["save"]> {
    return this.decks.save(user, deckId, revisionId);
  }

  @Post(":deckId/history/:revisionId/restore")
  @ApiOperation({ summary: "Brings back a save", description: "As a new save; the current one stays in the history. Files removed since are left out." })
  restore(@Param("deckId") deckId: string, @Param("revisionId") revisionId: string, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["restore"]> {
    return this.decks.restore(user, deckId, revisionId);
  }

  @RateLimit("heavy")
  @Post(":deckId/files")
  @UseInterceptors(UploadInterceptor("file", {
    limit: ({ query }) => DECK_FILE_LIMITS[query.kind as "picture" | "video" | "sound" | "shader" | "font" | "html"] ?? DECK_FILE_LIMITS.video,
    allowed: { service: DecksService, check: (decks, { user, params }, bytes) => decks.assertCanAddFile(user, String(params.deckId), bytes) },
  }))
  @ApiConsumes("multipart/form-data")
  @ApiOperation({ summary: "Adds a picture, a video, a sound, a filter, a font or an HTML piece to a deck", description: "`kind` picture: JPEG, PNG, WebP, AVIF or GIF, up to 20 MB; video: MP4 or WebM, up to 300 MB; sound: MP3, AAC, WAV, Ogg or FLAC, up to 100 MB; shader: a filter for its pictures and videos, an ISF shader (.fs, up to 64 KB) with an image input named sv_image or inputImage; font: TrueType, OpenType, WOFF or WOFF2, up to 20 MB, refused when its maker doesn't allow embedding it; html: one .html file with everything it needs in it, up to 20 MB, shown walled off in a box on a slide. The document then refers to it by id." })
  addFile(@Param("deckId") deckId: string, @Query() query: DeckFileQueryDto, @UploadedFile() file: UploadedDiskFile | undefined, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["addFile"]> {
    if (!file) throw new BadRequestException("A file is required");
    return this.decks.addFile(user, deckId, query.kind, file);
  }

  @Post(":deckId/files/from-media")
  @ApiOperation({ summary: "Adds something of Media to a deck's files", description: "A photo, a video or a sound you see in Media (issue #910), to show on its slides. Stored once: the same file as Media's, which can then change or go without changing the deck. A YouTube video has no file: put its ID in a `youtube` element." })
  addFromMedia(@Param("deckId") deckId: string, @Body() dto: FileFromMediaDto, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["addFromMedia"]> {
    return this.decks.addFromMedia(user, deckId, dto.mediaId);
  }

  @Post(":deckId/files/brand-logo")
  @ApiOperation({ summary: "Adds the deck's brand's logo to its files", description: "One of the brand's logos, kept with the deck as a picture its slides can show (issue #648). Stored once: the same file as the brand's." })
  addBrandLogo(@Param("deckId") deckId: string, @Body() dto: DeckBrandLogoDto, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["addBrandLogo"]> {
    return this.decks.addBrandLogo(user, deckId, dto.assetId);
  }

  @Delete(":deckId/files/:fileId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Removes a deck's file", description: "Refused while a slide shows it." })
  removeFile(@Param("deckId") deckId: string, @Param("fileId") fileId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.decks.removeFile(user, deckId, fileId);
  }

  @RateLimit("heavy")
  @Post(":deckId/import")
  @UseInterceptors(UploadInterceptor("file", {
    limit: DECK_FILE_LIMITS.oneverse,
    allowed: { service: DecksService, check: (decks, { user, params }, bytes) => decks.assertCanAddFile(user, String(params.deckId), bytes) },
  }))
  @ApiConsumes("multipart/form-data")
  @ApiOperation({ summary: "Makes slides from a Oneverse presentation, a PDF, a PowerPoint, an OpenDocument or an HTML presentation", description: "A Oneverse presentation (.oneverse, up to 2 GB, issue #848; or a backup holding just one): its slides as they were, an empty deck becoming it. A PDF up to 100 MB and 200 pages: each page becomes a slide showing it, with the words it holds. A PowerPoint (.pptx, .ppt) or an OpenDocument presentation (.odp) up to 200 MB: its slides as editable ones, with the videos and sounds it holds. Added at the end by the Worker. An HTML presentation (.html, up to 20 MB, issue #768) at once, as one slide showing it as it is, its pages that slide's steps. The deck's `importing` says how far it got, then what came in and what didn't (`state: done`, `leftOut`)." })
  importFile(@Param("deckId") deckId: string, @UploadedFile() file: UploadedDiskFile | undefined, @SignedIn() user: AuthenticatedUser): ReturnType<DecksService["importFile"]> {
    if (!file) throw new BadRequestException("A file is required");
    return this.decks.importFile(user, deckId, file);
  }

  @Delete(":deckId/import")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Closes an import's summary", description: "Once a file is made into slides (or failed), the deck's `importing` says so until it's closed here; one still being made is left as it is." })
  closeImport(@Param("deckId") deckId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.decks.closeImport(user, deckId);
  }
}

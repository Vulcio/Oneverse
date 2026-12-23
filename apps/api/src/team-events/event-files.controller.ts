import { Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query, Req, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { ApiBearerAuth, ApiConsumes, ApiExcludeEndpoint, ApiOperation, ApiTags } from "@nestjs/swagger";
import { EventFilesQuerySchema, SPEAKER_FILE_LIMITS, SpeakerFileQuerySchema, type EventFiles, type SpeakerSlides, type SpeakerUploadPage } from "@oneverse/core";
import type { Request, Response } from "express";
import { Public } from "../common/decorators/public.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import type { UploadedDiskFile } from "../common/uploads.js";
import { zodDto } from "../common/zod-validation.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { UploadInterceptor } from "../uploads/upload.interceptor.js";
import { EventFilesService } from "./event-files.service.js";

class EventFilesQueryDto extends zodDto(EventFilesQuerySchema) {}
class SpeakerFileQueryDto extends zodDto(SpeakerFileQuerySchema) {}

/** The files speakers sent for a date (issue #526), for whoever sees the date. */
@ApiTags("team calendar")
@ApiBearerAuth()
@Controller("event-files")
export class EventFilesController {
  constructor(private readonly files: EventFilesService) {}

  @Get()
  @ApiOperation({ summary: "The files sent for a date", description: "By `eventId` and `date`, or by the date's set (`setlistId`). Each with a signed address that opens it." })
  list(@SignedIn() user: AuthenticatedUser, @Query() query: EventFilesQueryDto): Promise<EventFiles> {
    return this.files.list(user, query.setlistId ? { setlistId: query.setlistId } : { eventId: query.eventId!, date: query.date! });
  }

  @Public()
  @RateLimit("none")
  @Get(":fileId/content")
  @ApiExcludeEndpoint()
  content(@Param("fileId") fileId: string, @Query("expires") expires: string | undefined, @Query("signature") signature: string | undefined, @Req() req: Request, @Res() res: Response): Promise<void> {
    return this.files.sendContent(fileId, expires, signature, req, res);
  }

  @Post(":fileId/deck")
  @Feature("slides")
  @ApiOperation({ summary: "Makes a deck from a PDF or a PowerPoint sent for a date", description: "Of the team's, by its admins; its slides are made in the background. Made once: after that, the same deck." })
  makeDeck(@SignedIn() user: AuthenticatedUser, @Param("fileId") fileId: string): Promise<{ deckId: string }> {
    return this.files.makeDeck(user, fileId);
  }

  @Delete(":fileId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Removes a file sent for a date", description: "By the admins of the team whose date it is." })
  remove(@SignedIn() user: AuthenticatedUser, @Param("fileId") fileId: string): Promise<void> {
    return this.files.remove(user, fileId);
  }
}

/** The public side (issue #526): what a speaker's link opens. The link is all they have, and all it gives is their date and their own files. */
@ApiTags("team calendar")
@Controller("public/speaker/:token")
export class SpeakerController {
  constructor(private readonly files: EventFilesService) {}

  @Public()
  @Get()
  page(@Param("token") token: string): Promise<SpeakerUploadPage> {
    return this.files.page(token);
  }

  @Public()
  @Post("files")
  @UseInterceptors(UploadInterceptor("file", {
    limit: SPEAKER_FILE_LIMITS.bytes,
    allowed: { service: EventFilesService, check: (files, { params, query }, bytes) => files.assertCanSend(String(params.token), bytes, typeof query.replaces === "string" ? query.replaces : undefined) },
  }))
  @ApiConsumes("multipart/form-data")
  @ApiOperation({ summary: "Sends a file for the speaker's date", description: "Slides, documents, pictures and videos, up to 200 MB each (an HTML presentation, 20 MB) and 20 files. Counts toward the team's storage. `replaces`: the id of one sent before that this corrects, taken back once it's in. A PDF, a PowerPoint or an HTML presentation is made into slides when the team has Oneverse Slides." })
  send(@Param("token") token: string, @UploadedFile() file: UploadedDiskFile | undefined, @Query() query: SpeakerFileQueryDto): Promise<SpeakerUploadPage> {
    return this.files.send(token, file, query.replaces);
  }

  @Public()
  @Get("files/:fileId/slides")
  @ApiOperation({ summary: "The slides made from one of the speaker's files", description: "As they came in, with the file's fonts drawn with another and what was left out. What the team changes since isn't in them." })
  slides(@Param("token") token: string, @Param("fileId") fileId: string): Promise<SpeakerSlides> {
    return this.files.slides(token, fileId);
  }

  @Public()
  @Post("files/:fileId/checked")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "The speaker says the slides look right" })
  check(@Param("token") token: string, @Param("fileId") fileId: string): Promise<SpeakerUploadPage> {
    return this.files.check(token, fileId);
  }

  @Public()
  @Delete("files/:fileId")
  takeBack(@Param("token") token: string, @Param("fileId") fileId: string): Promise<SpeakerUploadPage> {
    return this.files.takeBack(token, fileId);
  }
}

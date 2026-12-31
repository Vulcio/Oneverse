import type { AttachmentTypeValue } from "@oneverse/core";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UnsupportedMediaTypeException,
  UploadedFile,
  UseInterceptors, UseGuards } from "@nestjs/common";
import { SongverseGuard } from "../common/guards/songverse.guard.js";
import { ApiBearerAuth, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { AttachmentsService } from "./attachments.service.js";
import { AttachmentResponseDto, WaveformResponseDto } from "./dto/attachment-response.dto.js";
import { AnswerRecordingAskDto, CorrectSheetDto, UndoSheetDto, ProcessAttachmentDto, ReviewSheetDto, UpdateAttachmentDto, UploadAttachmentDto, UseTakeDto } from "./dto/upload-attachment.dto.js";
import { SheetReviewService } from "./sheet-review.service.js";
import { sniffAudioType } from "./sniff-audio.js";
import { FileLinksService } from "../files/file-links.service.js";
import { sendFile } from "../files/send-file.js";
import { StorageService } from "../storage/storage.service.js";
import { RateLimit } from "../security/rate-limit.decorator.js";

import { BYTES_PER_MB, fileSizeLimitsFor } from "../uploads/file-size-limits.js";
import { type UploadedDiskFile, uploadHead } from "../common/uploads.js";
import { largestSongFile, UploadInterceptor } from "../uploads/upload.interceptor.js";

/** How a type is called in a message. */
const FILE_TYPE_NAMES: Record<AttachmentTypeValue, string> = {
  PDF: "PDF",
  CHORDPRO: "ChordPro",
  MUSICXML: "MusicXML",
  ABC_NOTATION: "ABC notation",
  TEXT: "Text",
  IMAGE: "Image",
  AUDIO: "Audio",
  OTHER: "Other",
};

@ApiTags("attachments")
@ApiBearerAuth()
@Controller("song-versions/:songVersionId/attachments")
export class AttachmentsController {
  constructor(
    private readonly attachmentsService: AttachmentsService,
    private readonly sheetReview: SheetReviewService,
    private readonly access: AccessPolicyService,
    private readonly links: FileLinksService,
    private readonly storage: StorageService,
  ) {}

  @Get()
  @ApiOkResponse({ type: AttachmentResponseDto, isArray: true })
  async list(
    @Param("songVersionId") songVersionId: string,
    @SignedIn() user: AuthenticatedUser,
  ): Promise<Awaited<ReturnType<AttachmentsService["listForSongVersion"]>>> {
    await this.access.assertCanSeeSong(user, songVersionId);
    return this.attachmentsService.listForSongVersion(user, songVersionId);
  }

  /**
   * The waveforms of the song's audio files (issue #388), worked out once by
   * the Worker: drawn before the audio has arrived. Files without one yet
   * aren't listed. Levels are one byte each, in base64 (see @oneverse/core's
   * readWaveform).
   */
  @Get("waveforms")
  @ApiOkResponse({ type: WaveformResponseDto, isArray: true })
  async waveforms(@Param("songVersionId") songVersionId: string, @SignedIn() user: AuthenticatedUser): Promise<WaveformResponseDto[]> {
    await this.access.assertCanSeeSong(user, songVersionId);
    return this.attachmentsService.waveforms(user, songVersionId);
  }

  /** Anyone who can see the song adds their own files; who else sees each is up to them (issue #72). */
  @RateLimit("heavy")
  @Post()
  @UseGuards(SongverseGuard)
  @UseInterceptors(UploadInterceptor("file", {
    limit: largestSongFile,
    allowed: { service: AttachmentsService, check: (attachments, { user, params }, bytes) => attachments.assertCanAddFile(user, String(params.songVersionId), bytes) },
  }))
  @ApiConsumes("multipart/form-data")
  @ApiCreatedResponse({ type: AttachmentResponseDto })
  async upload(
    @Param("songVersionId") songVersionId: string,
    @Body() dto: UploadAttachmentDto,
    @UploadedFile() file: UploadedDiskFile | undefined,
    @SignedIn() user: AuthenticatedUser,
  ): ReturnType<AttachmentsService["upload"]> {
    if (!file) throw new BadRequestException("A file is required");
    await this.access.assertCanSeeSong(user, songVersionId);
    // Its type's limit (issue #163), set in Admin > Storage; a global admin's, the server's (#183).
    const limitMb = (await fileSizeLimitsFor(user))[dto.type];
    if (file.size > limitMb * BYTES_PER_MB) throw new PayloadTooLargeException(`${FILE_TYPE_NAMES[dto.type]} files can be up to ${limitMb} MB`);
    let mimeType = file.mimetype;
    if (dto.type === "AUDIO") {
      // Browsers give some audio files (.opus, say) no type or a generic one: then the bytes decide.
      if (!mimeType.startsWith("audio/")) mimeType = sniffAudioType(await uploadHead(file, 16)) ?? mimeType;
      if (!mimeType.startsWith("audio/")) throw new UnsupportedMediaTypeException("That isn't an audio file");
      // A WAV with nothing after its header (a take where nothing was captured) can't be played anywhere.
      if (file.size <= 44 && (await uploadHead(file, 4)).toString("ascii") === "RIFF") throw new BadRequestException("The recording is empty");
    }
    return this.attachmentsService.upload(
      user,
      songVersionId,
      dto.type,
      { ...file, mimetype: mimeType },
      dto.stemPart ?? null,
      dto.visibility ?? "PRIVATE",
      dto.teamId ?? null,
      {
        recordingKey: dto.recordingKey,
        recordingTempo: dto.recordingTempo,
        recordingTimeSignature: dto.recordingTimeSignature,
        recordingFirstBeat: dto.recordingFirstBeat,
        recordingFreeIntro: dto.recordingFreeIntro,
        pitchOffset: dto.pitchOffset,
        multitrackId: dto.multitrackId,
        multitrackName: dto.multitrackName,
        multitrackSetlistId: dto.multitrackSetlistId,
      },
      { process: dto.process, otherTake: dto.otherTake, partName: dto.partName },
    );
  }

  /** An audio file's part of the song, for the stem player (#64), its recording's key and tempo (#65), and who sees it (#72). */
  @Patch(":attachmentId")
  @ApiOkResponse({ type: AttachmentResponseDto })
  async update(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @Body() dto: UpdateAttachmentDto,
    @SignedIn() user: AuthenticatedUser,
  ): ReturnType<AttachmentsService["update"]> {
    await this.access.assertCanSeeSong(user, songVersionId);
    return this.attachmentsService.update(user, songVersionId, attachmentId, dto);
  }

  /** Plays this take of its part (issue #127), instead of another file of its multitrack, which is kept as another take. Answers the song's files. */
  @Post(":attachmentId/use-take")
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AttachmentResponseDto, isArray: true })
  async useTake(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @Body() dto: UseTakeDto,
    @SignedIn() user: AuthenticatedUser,
  ): ReturnType<AttachmentsService["useTake"]> {
    await this.access.assertCanSeeSong(user, songVersionId);
    return this.attachmentsService.useTake(user, songVersionId, attachmentId, dto.instead ?? null);
  }

  /** A recording asked for a team (issue #728), answered by one of the team's admins: given to the team, or not. */
  @Post(":attachmentId/team-ask")
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AttachmentResponseDto })
  async answerAsk(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @Body() dto: AnswerRecordingAskDto,
    @SignedIn() user: AuthenticatedUser,
  ): ReturnType<AttachmentsService["answerAsk"]> {
    await this.access.assertCanSeeSong(user, songVersionId);
    return this.attachmentsService.answerAsk(user, songVersionId, attachmentId, dto.accept);
  }

  /** Cleans up an audio file afterwards (issue #132), in the background: RNNoise on a voice, its level, its noise. It comes back as Opus, a new file. */
  @Post(":attachmentId/process")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOkResponse({ type: AttachmentResponseDto })
  async process(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @Body() dto: ProcessAttachmentDto,
    @SignedIn() user: AuthenticatedUser,
  ): ReturnType<AttachmentsService["process"]> {
    await this.access.assertCanSeeSong(user, songVersionId);
    return this.attachmentsService.process(user, songVersionId, attachmentId, dto.steps);
  }

  /** What a PDF to MusicXML converter said of the sheet (issue #1057): where its bars are on the PDF's pages, and the places to check. */
  @Get(":attachmentId/sheet-report")
  @ApiOkResponse({ description: "The converter's report: `bars` and `places`, as its .review.json file, and how many saved corrections can be taken back (`undo`). 404 for a file without one." })
  async sheetReport(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @SignedIn() user: AuthenticatedUser,
  ): ReturnType<AttachmentsService["sheetReport"]> {
    await this.access.assertCanSeeSong(user, songVersionId);
    return this.attachmentsService.sheetReport(user, songVersionId, attachmentId);
  }

  /** What someone made of a converted sheet's places to check, or of the whole song (issue #1054). */
  @Patch(":attachmentId/sheet-report")
  @ApiOkResponse({ description: "The report, with its places marked." })
  async reviewSheet(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @SignedIn() user: AuthenticatedUser,
    @Body() dto: ReviewSheetDto,
  ): ReturnType<SheetReviewService["review"]> {
    await this.access.assertCanSeeSong(user, songVersionId);
    return this.sheetReview.review(user, songVersionId, attachmentId, dto);
  }

  /** Small corrections on a converted sheet (issue #1054): words, chords, note lengths, bar lines. */
  @Post(":attachmentId/sheet-corrections")
  @UseGuards(SongverseGuard)
  @ApiCreatedResponse({ type: AttachmentResponseDto, description: "The corrected sheet: a new file, with a new id, in the place of the one corrected. 409 SHEET_CHANGED when it was corrected since `revision`." })
  async correctSheet(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @SignedIn() user: AuthenticatedUser,
    @Body() dto: CorrectSheetDto,
  ): ReturnType<SheetReviewService["correct"]> {
    await this.access.assertCanSeeSong(user, songVersionId);
    return this.sheetReview.correct(user, songVersionId, attachmentId, dto);
  }

  /** Takes back the corrections saved last (issue #1054); again, the ones before. */
  @Post(":attachmentId/sheet-corrections/undo")
  @UseGuards(SongverseGuard)
  @ApiCreatedResponse({ type: AttachmentResponseDto, description: "The sheet as it was before them: a new file, with a new id. 404 when none can be taken back, 409 SHEET_CHANGED when it was corrected since `revision`." })
  async undoSheet(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @SignedIn() user: AuthenticatedUser,
    @Body() dto: UndoSheetDto,
  ): ReturnType<SheetReviewService["undo"]> {
    await this.access.assertCanSeeSong(user, songVersionId);
    return this.sheetReview.undo(user, songVersionId, attachmentId, dto.revision);
  }

  /**
   * Streamed, with byte ranges (issue #33). Not rate limited (issue #113):
   * a read of a file the user may already open, and a device keeping its
   * sets offline downloads every file of every song at once - counted, the
   * stem player's own downloads were refused behind them.
   */
  @RateLimit("none")
  @Get(":attachmentId/download")
  async download(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @SignedIn() user: AuthenticatedUser,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.access.assertCanSeeSong(user, songVersionId);
    const attachment = await this.attachmentsService.find(user, songVersionId, attachmentId);
    await sendFile(this.storage, attachment, req, res, "attachment");
  }

  /** A lossless upload's original, as FLAC (issue #182), kept beside the Opus copy that's played. */
  @RateLimit("none")
  @Get(":attachmentId/original")
  async original(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @SignedIn() user: AuthenticatedUser,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.access.assertCanSeeSong(user, songVersionId);
    const attachment = await this.attachmentsService.find(user, songVersionId, attachmentId);
    if (!attachment.originalStorageKey) throw new NotFoundException("This file has no original kept");
    await sendFile(
      this.storage,
      {
        storageKey: attachment.originalStorageKey,
        mimeType: attachment.originalMimeType ?? "audio/flac",
        filename: attachment.filename.replace(/\.[a-z0-9]{1,5}$/i, "") + ".flac",
        sizeBytes: attachment.originalSizeBytes,
        storedInOrganizationId: attachment.storedInOrganizationId,
      },
      req,
      res,
      "attachment",
    );
  }

  /**
   * A short-lived link to the file (GET /files/:id), for what can't send a
   * Bearer token - an <audio src> streaming and seeking (issue #33), and
   * pdf.js reading a PDF by byte ranges, its first page first (issue #156).
   * For audio and PDFs only (issue #112): anything else is downloaded with
   * the Bearer token. A PDF's link, opened in a tab, downloads it rather
   * than showing it there.
   */
  @Post(":attachmentId/link")
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: "`path` is under the API's own address; the link stops working at `expiresAt`." })
  async link(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @SignedIn() user: AuthenticatedUser,
  ): Promise<{ path: string; expiresAt: string }> {
    await this.access.assertCanSeeSong(user, songVersionId);
    const attachment = await this.attachmentsService.find(user, songVersionId, attachmentId);
    const pdf = attachment.mimeType === "application/pdf";
    if (attachment.type !== "AUDIO" && !pdf) throw new BadRequestException("Only audio files and PDFs have links");
    return this.links.create(attachment.id);
  }

  /** Resized for display, e.g. thumbnails: `w` snaps up to a fixed set of widths (32-2048) and never enlarges. */
  @RateLimit("none")
  @Get(":attachmentId/image")
  async image(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @Query("w") width: string | undefined,
    @SignedIn() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    if (width === undefined) throw new BadRequestException("The w (width) query parameter is required");
    await this.access.assertCanSeeSong(user, songVersionId);
    const { body, contentType } = await this.attachmentsService.resizedImage(user, songVersionId, attachmentId, Number(width));
    res.set({
      "Content-Type": contentType,
      // Attachments are never edited in place, so a rendition never changes.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    });
    return new StreamableFile(body);
  }

  @Delete(":attachmentId")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param("songVersionId") songVersionId: string,
    @Param("attachmentId") attachmentId: string,
    @SignedIn() user: AuthenticatedUser,
  ): Promise<void> {
    await this.access.assertCanSeeSong(user, songVersionId);
    return this.attachmentsService.remove(user, songVersionId, attachmentId);
  }
}

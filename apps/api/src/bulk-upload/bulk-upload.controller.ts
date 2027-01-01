import { Body, Controller, Param, PayloadTooLargeException, Post, UseGuards, UseInterceptors, UploadedFiles } from "@nestjs/common";
import { SongverseGuard } from "../common/guards/songverse.guard.js";
import { ApiBearerAuth, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { BULK_UPLOAD_MAX_FILES_PER_REQUEST } from "@oneverse/core";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { SongbookManagerGuard } from "../common/guards/songbook-manager.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { BulkUploadService } from "./bulk-upload.service.js";
import { BulkUploadCommitDto } from "./dto/bulk-upload-commit.dto.js";
import { BulkUploadPreviewDto } from "./dto/bulk-upload-preview.dto.js";
import { BulkUploadCommitResultDto, BulkUploadFileMatchDto } from "./dto/bulk-upload-response.dto.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { BYTES_PER_MB, fileSizeLimitsFor } from "../uploads/file-size-limits.js";
import type { UploadedDiskFile } from "../common/uploads.js";
import { largestSongFile, UploadInterceptor } from "../uploads/upload.interceptor.js";

/** How a kind is called in a message. */
const KIND_NAMES = { CHORDPRO: "ChordPro", PDF: "PDF", MUSICXML: "MusicXML" } as const;

@ApiTags("bulk-upload")
@ApiBearerAuth()
@Controller("songbooks/:songbookId/bulk-upload")
// Its owner's: a bulk upload writes into the owner's songs, not for someone it's shared with to edit (issue #211).
@UseGuards(SongbookManagerGuard, SongverseGuard)
export class BulkUploadController {
  constructor(private readonly bulkUploadService: BulkUploadService) {}

  @Post("preview")
  @ApiOkResponse({ type: BulkUploadFileMatchDto, isArray: true })
  preview(
    @Param("songbookId") songbookId: string,
    @Body() dto: BulkUploadPreviewDto,
  ): ReturnType<BulkUploadService["preview"]> {
    return this.bulkUploadService.preview(songbookId, dto.filenames, dto.type);
  }

  @RateLimit("heavy")
  @Post()
  @UseInterceptors(UploadInterceptor("files", { limit: largestSongFile, maxCount: BULK_UPLOAD_MAX_FILES_PER_REQUEST }))
  @ApiConsumes("multipart/form-data")
  @ApiCreatedResponse({ type: BulkUploadCommitResultDto })
  async commit(
    @Param("songbookId") songbookId: string,
    @Body() dto: BulkUploadCommitDto,
    @UploadedFiles() files: UploadedDiskFile[] | undefined,
    @SignedIn() user: AuthenticatedUser,
  ): Promise<Awaited<ReturnType<BulkUploadService["commit"]>>> {
    // Each file within its type's limit (issue #163), set in Admin > Storage.
    const limitMb = (await fileSizeLimitsFor(user))[dto.type];
    const tooBig = (files ?? []).find((file) => file.size > limitMb * BYTES_PER_MB);
    if (tooBig) throw new PayloadTooLargeException(`${tooBig.originalname}: ${KIND_NAMES[dto.type]} files can be up to ${limitMb} MB`);
    return this.bulkUploadService.commit(user.id, songbookId, dto.type, files ?? [], { bulkUploadId: dto.bulkUploadId, more: dto.more });
  }
}

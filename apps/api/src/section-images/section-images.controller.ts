import { BadRequestException, Controller, Get, Param, Post, Query, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiConsumes, ApiExcludeEndpoint, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { Public } from "../common/decorators/public.decorator.js";
import { GlobalAdminGuard } from "../common/guards/global-admin.guard.js";
import { SongbookOwnerGuard } from "../common/guards/songbook-owner.guard.js";
import { UPLOAD_OPTIONS } from "../common/uploads.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { SectionImagesService } from "./section-images.service.js";

const UPLOAD = { ...UPLOAD_OPTIONS, limits: { fileSize: 5 * 1024 * 1024 } };

/** Pictures for a songbook's or a catalogue's sections (issue #1075): sent here, then named by a section's `image` when the sections are saved. */
@ApiTags("songbooks")
@ApiBearerAuth()
@Controller()
export class SectionImagesController {
  constructor(private readonly images: SectionImagesService) {}

  @Post("songbooks/:songbookId/section-images")
  @UseGuards(SongbookOwnerGuard)
  @UseInterceptors(FileInterceptor("file", UPLOAD))
  @ApiConsumes("multipart/form-data")
  addToSongbook(@Param("songbookId") songbookId: string, @UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException("A file is required");
    return this.images.add({ songbookId }, file.buffer);
  }

  @Post("songbook-catalogs/:catalogId/section-images")
  @UseGuards(GlobalAdminGuard)
  @UseInterceptors(FileInterceptor("file", UPLOAD))
  @ApiConsumes("multipart/form-data")
  addToCatalog(@Param("catalogId") catalogId: string, @UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException("A file is required");
    return this.images.add({ catalogId }, file.buffer);
  }

  @Public()
  @RateLimit("none")
  @Get("section-images/:key")
  @ApiExcludeEndpoint()
  async serve(@Param("key") key: string, @Query("size") size: string | undefined, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const { body, contentType } = await this.images.get(key, size === undefined ? undefined : Number(size));
    res.set({
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    return new StreamableFile(body);
  }
}

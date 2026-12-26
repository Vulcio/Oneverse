import { BadRequestException, Body, Controller, Delete, Get, Param, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiConsumes, ApiExcludeEndpoint, ApiTags } from "@nestjs/swagger";
import { EventPictureQuerySchema, FileFromMediaSchema } from "@oneverse/core";
import type { Response } from "express";
import { Public } from "../common/decorators/public.decorator.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { UPLOAD_OPTIONS } from "../common/uploads.js";
import { zodDto } from "../common/zod-validation.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { dateParam } from "../team-events/team-events.controller.js";
import { EventPicturesService } from "./event-pictures.service.js";

class EventPictureQueryDto extends zodDto(EventPictureQuerySchema) {}
class PictureFromMediaDto extends zodDto(FileFromMediaSchema) {}

/** A phone's photo, before it's made smaller. */
const PICTURE_UPLOAD = { ...UPLOAD_OPTIONS, limits: { fileSize: 15 * 1024 * 1024 } };

const uploadOf = (file: Express.Multer.File | undefined) => {
  if (!file) throw new BadRequestException("A file is required");
  return { upload: file.buffer };
};

/**
 * Events' pictures (issue #947): a date's (`whole`: its event's, every date
 * of it) and an event type's, uploaded or picked from Media. `eventId`: a
 * team's event, or an organisation's.
 */
@ApiTags("event-pictures")
@ApiBearerAuth()
@Controller()
export class EventPicturesController {
  constructor(private readonly pictures: EventPicturesService) {}

  @Get("event-dates/:eventId/:date/picture")
  ofDate(@SignedIn() user: AuthenticatedUser, @Param("eventId") eventId: string, @Param("date") date: string) {
    return this.pictures.ofDate(user, eventId, dateParam(date));
  }

  @Put("event-dates/:eventId/:date/picture")
  @UseInterceptors(FileInterceptor("file", PICTURE_UPLOAD))
  @ApiConsumes("multipart/form-data")
  setDate(@SignedIn() user: AuthenticatedUser, @Param("eventId") eventId: string, @Param("date") date: string, @Query() { whole }: EventPictureQueryDto, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.pictures.setDate(user, eventId, dateParam(date), whole, uploadOf(file));
  }

  @Put("event-dates/:eventId/:date/picture/from-media")
  setDateFromMedia(@SignedIn() user: AuthenticatedUser, @Param("eventId") eventId: string, @Param("date") date: string, @Query() { whole }: EventPictureQueryDto, @Body() { mediaId }: PictureFromMediaDto) {
    return this.pictures.setDate(user, eventId, dateParam(date), whole, { mediaId });
  }

  @Delete("event-dates/:eventId/:date/picture")
  removeDate(@SignedIn() user: AuthenticatedUser, @Param("eventId") eventId: string, @Param("date") date: string, @Query() { whole }: EventPictureQueryDto) {
    return this.pictures.setDate(user, eventId, dateParam(date), whole, null);
  }

  @Put("event-types/:typeId/picture")
  @UseInterceptors(FileInterceptor("file", PICTURE_UPLOAD))
  @ApiConsumes("multipart/form-data")
  setType(@SignedIn() user: AuthenticatedUser, @Param("typeId") typeId: string, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.pictures.setType(user, typeId, uploadOf(file));
  }

  @Put("event-types/:typeId/picture/from-media")
  setTypeFromMedia(@SignedIn() user: AuthenticatedUser, @Param("typeId") typeId: string, @Body() { mediaId }: PictureFromMediaDto) {
    return this.pictures.setType(user, typeId, { mediaId });
  }

  @Delete("event-types/:typeId/picture")
  removeType(@SignedIn() user: AuthenticatedUser, @Param("typeId") typeId: string) {
    return this.pictures.setType(user, typeId, null);
  }

  @Public()
  @RateLimit("none")
  @Get("event-pictures/:kind/:id/:key")
  @ApiExcludeEndpoint()
  async serve(@Param("kind") kind: string, @Param("id") id: string, @Param("key") key: string, @Query("size") size: string | undefined, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const { body, contentType } = await this.pictures.read(kind, id, key, size === undefined ? undefined : Number(size));
    res.set({ "Content-Type": contentType, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "cross-origin" });
    return new StreamableFile(body);
  }
}

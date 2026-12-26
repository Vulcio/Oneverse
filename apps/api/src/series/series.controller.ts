import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiConsumes, ApiExcludeEndpoint, ApiTags } from "@nestjs/swagger";
import { isCalendarDate } from "@oneverse/core";
import type { Response } from "express";
import { Public } from "../common/decorators/public.decorator.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { UPLOAD_OPTIONS } from "../common/uploads.js";
import { PictureService } from "../images/picture.service.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { StorageService } from "../storage/storage.service.js";
import { dateParam } from "../team-events/team-events.controller.js";
import { AddSeriesDatesDto, CreateSeriesDto, DecideSeriesRequestDto, RequestSeriesDto, SetDateSeriesDto, UpdateSeriesDto } from "./dto/series.dto.js";
import { SeriesService } from "./series.service.js";

const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

/**
 * Series (issue #612): a theme some events share. An organisation's and a
 * team's lists, a series' page, its picture, a date's series, and the new
 * series people ask for.
 */
@ApiTags("series")
@ApiBearerAuth()
@Controller()
export class SeriesController {
  constructor(
    private readonly series: SeriesService,
    private readonly pictures: PictureService,
    private readonly storage: StorageService,
  ) {}

  @Get("organizations/:organizationId/series")
  listOfOrganization(@SignedIn() user: AuthenticatedUser, @Param("organizationId") organizationId: string) {
    return this.series.listOfOrganization(user, organizationId);
  }

  @Post("organizations/:organizationId/series")
  createForOrganization(@SignedIn() user: AuthenticatedUser, @Param("organizationId") organizationId: string, @Body() dto: CreateSeriesDto) {
    return this.series.create(user, { organizationId }, dto);
  }

  @Get("teams/:teamId/series")
  listOfTeam(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string) {
    return this.series.listOfTeam(user, teamId);
  }

  @Post("teams/:teamId/series")
  createForTeam(@SignedIn() user: AuthenticatedUser, @Param("teamId") teamId: string, @Body() dto: CreateSeriesDto) {
    return this.series.create(user, { teamId }, dto);
  }

  @Get("series/:seriesId")
  page(@SignedIn() user: AuthenticatedUser, @Param("seriesId") seriesId: string) {
    return this.series.page(user, seriesId);
  }

  @Patch("series/:seriesId")
  update(@SignedIn() user: AuthenticatedUser, @Param("seriesId") seriesId: string, @Body() dto: UpdateSeriesDto) {
    return this.series.update(user, seriesId, dto);
  }

  @Delete("series/:seriesId")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@SignedIn() user: AuthenticatedUser, @Param("seriesId") seriesId: string): Promise<void> {
    const picture = await this.series.remove(user, seriesId);
    if (picture) await this.storage.deleteUnreferenced([picture]);
  }

  /** The dates its admins may put in it, from a day (today, left out). */
  @Get("series/:seriesId/candidates")
  candidates(@SignedIn() user: AuthenticatedUser, @Param("seriesId") seriesId: string, @Query("from") from: string | undefined) {
    if (from !== undefined && !isCalendarDate(from)) throw new BadRequestException(["from must be a date, YYYY-MM-DD"]);
    return this.series.candidates(user, seriesId, from ?? new Date().toISOString().slice(0, 10));
  }

  @Post("series/:seriesId/dates")
  addDates(@SignedIn() user: AuthenticatedUser, @Param("seriesId") seriesId: string, @Body() dto: AddSeriesDatesDto) {
    return this.series.addDates(user, seriesId, dto);
  }

  @Put("series/:seriesId/avatar")
  @UseInterceptors(FileInterceptor("file", { ...UPLOAD_OPTIONS, limits: { fileSize: MAX_PICTURE_BYTES } }))
  @ApiConsumes("multipart/form-data")
  async setPicture(@SignedIn() user: AuthenticatedUser, @Param("seriesId") seriesId: string, @UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException("A file is required");
    await this.series.assertManages(user, seriesId);
    const set = await this.pictures.set("series", seriesId, file.buffer);
    await this.series.announce(seriesId);
    return set;
  }

  @Delete("series/:seriesId/avatar")
  @HttpCode(HttpStatus.NO_CONTENT)
  async removePicture(@SignedIn() user: AuthenticatedUser, @Param("seriesId") seriesId: string): Promise<void> {
    await this.series.assertManages(user, seriesId);
    await this.pictures.remove("series", seriesId);
    await this.series.announce(seriesId);
  }

  @Public()
  @RateLimit("none")
  @Get("series/:id/avatar/:key")
  @ApiExcludeEndpoint()
  async servePicture(@Param("id") id: string, @Param("key") key: string, @Query("size") size: string | undefined, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const { body, contentType } = await this.pictures.get("series", id, key, size === undefined ? undefined : Number(size));
    res.set({ "Content-Type": contentType, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "cross-origin" });
    return new StreamableFile(body);
  }

  /** A date's series, and what the viewer may do with it. `eventId`: a team's event (one group's, for an organisation's event). */
  @Get("event-dates/:eventId/:date/series")
  ofDate(@SignedIn() user: AuthenticatedUser, @Param("eventId") eventId: string, @Param("date") date: string) {
    return this.series.ofDate(user, eventId, dateParam(date));
  }

  @Put("event-dates/:eventId/:date/series")
  setDate(@SignedIn() user: AuthenticatedUser, @Param("eventId") eventId: string, @Param("date") date: string, @Body() dto: SetDateSeriesDto) {
    return this.series.setDate(user, eventId, dateParam(date), dto);
  }

  @Post("event-dates/:eventId/:date/series-requests")
  request(@SignedIn() user: AuthenticatedUser, @Param("eventId") eventId: string, @Param("date") date: string, @Body() dto: RequestSeriesDto) {
    return this.series.request(user, eventId, dateParam(date), dto);
  }

  @Delete("series-requests/:requestId")
  @HttpCode(HttpStatus.NO_CONTENT)
  withdraw(@SignedIn() user: AuthenticatedUser, @Param("requestId") requestId: string): Promise<void> {
    return this.series.withdraw(user, requestId);
  }

  @Post("series-requests/:requestId/decide")
  decide(@SignedIn() user: AuthenticatedUser, @Param("requestId") requestId: string, @Body() dto: DecideSeriesRequestDto) {
    return this.series.decide(user, requestId, dto);
  }
}

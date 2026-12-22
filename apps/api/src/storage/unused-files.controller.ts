import { Body, Controller, Get, HttpCode, HttpStatus, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { DeleteUnusedFilesSchema, type UnusedFilesReport } from "@oneverse/core";
import { GlobalAdminGuard } from "../common/guards/global-admin.guard.js";
import { zodDto } from "../common/zod-validation.js";
import { UnusedFilesService } from "./unused-files.service.js";

class DeleteUnusedFilesDto extends zodDto(DeleteUnusedFilesSchema) {}

/** Admin > Storage > Unused files (issue #794). */
@ApiTags("admin")
@ApiBearerAuth()
@Controller("admin/storage/unused-files")
@UseGuards(GlobalAdminGuard)
export class UnusedFilesController {
  constructor(private readonly unusedFiles: UnusedFilesService) {}

  /** The last report, null when there's none (or it's over a week old). */
  @Get()
  async report(): Promise<{ report: UnusedFilesReport | null }> {
    return { report: await this.unusedFiles.report() };
  }

  /** Has the Worker make a new report; nothing is deleted. */
  @Post("look")
  @HttpCode(HttpStatus.NO_CONTENT)
  look(): Promise<void> {
    return this.unusedFiles.look();
  }

  /** Has the Worker delete the files of the report read, each checked again. */
  @Post("delete")
  @HttpCode(HttpStatus.NO_CONTENT)
  delete(@Body() dto: DeleteUnusedFilesDto): Promise<void> {
    return this.unusedFiles.delete(dto.reportId);
  }
}

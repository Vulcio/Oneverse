import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { SHEET_CHARTS_QUEUE } from "../jobs/jobs.constants.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { SongVersionsModule } from "../song-versions/song-versions.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { SheetChartsController } from "./sheet-charts.controller.js";
import { SheetChartsProcessor } from "./sheet-charts.processor.js";
import { SheetChartsService } from "./sheet-charts.service.js";

/** A whole songbook's charts from its songs' sheet music (issue #1099). */
@Module({
  imports: [BullModule.registerQueue({ name: SHEET_CHARTS_QUEUE }), NotificationsModule, SongVersionsModule, StorageModule],
  controllers: [SheetChartsController],
  providers: [SheetChartsService, SheetChartsProcessor],
})
export class SheetChartsModule {}

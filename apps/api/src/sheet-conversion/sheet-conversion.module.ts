import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { AttachmentsModule } from "../attachments/attachments.module.js";
import { SHEET_CONVERSION_QUEUE } from "../jobs/jobs.constants.js";
import { SongVersionsModule } from "../song-versions/song-versions.module.js";
import { StemSeparationModule } from "../stem-separation/stem-separation.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { SheetConversionController } from "./sheet-conversion.controller.js";
import { SheetConversionProcessor, SheetConversionScheduler } from "./sheet-conversion.processor.js";
import { SheetConversionService } from "./sheet-conversion.service.js";
import { SongbookSheetConversionController } from "./songbook-sheet-conversion.controller.js";
import { SongbookSheetConversionService } from "./songbook-sheet-conversion.service.js";

/** Songs' PDFs made into sheet music by a Sonic server (issue #1062). */
@Module({
  imports: [BullModule.registerQueue({ name: SHEET_CONVERSION_QUEUE }), AttachmentsModule, SongVersionsModule, StorageModule, StemSeparationModule],
  controllers: [SheetConversionController, SongbookSheetConversionController],
  providers: [SheetConversionService, SongbookSheetConversionService, SheetConversionProcessor, SheetConversionScheduler],
})
export class SheetConversionModule {}

import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { UNUSED_FILES_QUEUE } from "../jobs/jobs.constants.js";
import { StorageModule } from "./storage.module.js";
import { UnusedFilesController } from "./unused-files.controller.js";
import { UnusedFilesProcessor } from "./unused-files.processor.js";
import { UnusedFilesService } from "./unused-files.service.js";

@Module({
  imports: [BullModule.registerQueue({ name: UNUSED_FILES_QUEUE }), StorageModule],
  controllers: [UnusedFilesController],
  providers: [UnusedFilesService, UnusedFilesProcessor],
})
export class UnusedFilesModule {}

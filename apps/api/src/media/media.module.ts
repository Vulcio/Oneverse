import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { MEDIA_QUEUE } from "../jobs/jobs.constants.js";
import { SetlistAccessService } from "../setlists/setlist-access.service.js";
import { StorageModule } from "../storage/storage.module.js";
import { MediaCollectionsController } from "./media-collections.controller.js";
import { MediaCollectionsService } from "./media-collections.service.js";
import { MediaController } from "./media.controller.js";
import { MediaProcessor, MediaScheduler } from "./media.processor.js";
import { MediaService } from "./media.service.js";

/** Media (issue #910): pictures, videos and sounds kept to be used again. */
@Module({
  imports: [StorageModule, BullModule.registerQueue({ name: MEDIA_QUEUE })],
  // Its collections first: /media/collections isn't something in Media called "collections".
  controllers: [MediaCollectionsController, MediaController],
  // SetlistAccessService: which of the sets showing something they can open.
  providers: [MediaService, MediaCollectionsService, MediaProcessor, MediaScheduler, SetlistAccessService],
  exports: [MediaService, MediaCollectionsService],
})
export class MediaModule {}

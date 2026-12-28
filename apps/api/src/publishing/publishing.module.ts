import { Module } from "@nestjs/common";
import { SongVersionsModule } from "../song-versions/song-versions.module.js";
import { PublishingService } from "./publishing.service.js";
import { SongFoldService } from "./song-fold.service.js";
import { SongMergeController } from "./song-merge.controller.js";
import { SongMergeService } from "./song-merge.service.js";
import { SongPublishingController, SubmissionsController } from "./publishing.controller.js";

@Module({
  imports: [SongVersionsModule],
  controllers: [SongMergeController, SongPublishingController, SubmissionsController],
  providers: [PublishingService, SongFoldService, SongMergeService],
})
export class PublishingModule {}

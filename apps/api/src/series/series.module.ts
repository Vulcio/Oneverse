import { Module } from "@nestjs/common";
import { ImagesModule } from "../images/images.module.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { TeamEventsModule } from "../team-events/team-events.module.js";
import { SeriesController } from "./series.controller.js";
import { SeriesService } from "./series.service.js";

/** Series (issue #612): themes some events share. */
@Module({
  imports: [TeamEventsModule, NotificationsModule, ImagesModule, StorageModule],
  controllers: [SeriesController],
  providers: [SeriesService],
  // An event's picture (issue #947) is seen and changed by the same people.
  exports: [SeriesService],
})
export class SeriesModule {}

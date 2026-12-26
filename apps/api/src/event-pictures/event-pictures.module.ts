import { Module } from "@nestjs/common";
import { ImagesModule } from "../images/images.module.js";
import { MediaModule } from "../media/media.module.js";
import { SeriesModule } from "../series/series.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { EventPicturesController } from "./event-pictures.controller.js";
import { EventPicturesService } from "./event-pictures.service.js";

/** Events' pictures (issue #947). */
@Module({ imports: [SeriesModule, MediaModule, ImagesModule, StorageModule], controllers: [EventPicturesController], providers: [EventPicturesService] })
export class EventPicturesModule {}

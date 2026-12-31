import { Module } from "@nestjs/common";
import { ImagesModule } from "../images/images.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { SectionImagesController } from "./section-images.controller.js";
import { SectionImagesService } from "./section-images.service.js";

@Module({
  imports: [ImagesModule, StorageModule],
  controllers: [SectionImagesController],
  providers: [SectionImagesService],
  exports: [SectionImagesService],
})
export class SectionImagesModule {}
